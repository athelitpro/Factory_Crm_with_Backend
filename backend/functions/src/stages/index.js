import '../lib/init.js';
import crypto from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import { CUTTING_TABLE_STATUSES, DEFAULT_STAGES } from '../lib/constants.js';
import {
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../lib/idempotency.js';
import { buildCustomerOrderProjection } from '../lib/projection.js';
import { isCuttingStage, loadOrderedStages } from '../lib/stages.js';
import {
  assertPlainObject,
  optionalString,
  rejectUnknownKeys,
  requireEnum,
  requireNonEmptyString,
} from '../lib/validators.js';

function buildTableReleasePatch(tableData) {
  return {
    status:
      tableData?.status === CUTTING_TABLE_STATUSES.MAINTENANCE
        ? CUTTING_TABLE_STATUSES.MAINTENANCE
        : CUTTING_TABLE_STATUSES.AVAILABLE,
    assignedOrderId: null,
    assignedAt: null,
    startedAt: null,
  };
}

/**
 * Pure helper computing order/projection/cutting-table updates when migrating orders
 * off removed or reset workflow stages, including releasing occupied cutting tables.
 */
export function planOrderStageMigration(ordersToMigrate, cuttingTables, fallbackStageId, now) {
  const tableById = new Map((cuttingTables || []).map((t) => [t.id, t]));
  const tablesByAssignedOrderId = new Map();
  for (const t of cuttingTables || []) {
    if (t.assignedOrderId) {
      if (!tablesByAssignedOrderId.has(t.assignedOrderId)) {
        tablesByAssignedOrderId.set(t.assignedOrderId, []);
      }
      tablesByAssignedOrderId.get(t.assignedOrderId).push(t);
    }
  }

  const orderUpdates = [];
  const tableReleases = [];
  const releasedTableIds = new Set();

  for (const order of ordersToMigrate) {
    const patch = {
      stageId: fallbackStageId,
      updatedAt: now,
    };

    const assignedTables = new Map();
    if (order.cuttingTableId && tableById.has(order.cuttingTableId)) {
      assignedTables.set(order.cuttingTableId, tableById.get(order.cuttingTableId));
    }
    for (const t of tablesByAssignedOrderId.get(order.id) || []) {
      assignedTables.set(t.id, t);
    }

    if (order.cuttingTableId || assignedTables.size > 0 || order.cuttingStatus) {
      patch.cuttingTableId = null;
      if (order.cuttingStatus && order.cuttingStatus !== 'Completed') {
        patch.cuttingStatus = null;
      }
    }

    for (const [tableId, tableData] of assignedTables.entries()) {
      if (!releasedTableIds.has(tableId)) {
        releasedTableIds.add(tableId);
        tableReleases.push({
          tableId,
          patch: buildTableReleasePatch(tableData),
        });
      }
    }

    const updatedOrder = { ...order, ...patch };
    orderUpdates.push({
      orderId: order.id,
      patch,
      projection: buildCustomerOrderProjection(updatedOrder, 'active', null),
    });
  }

  return { orderUpdates, tableReleases };
}

async function commitMigrationOpsInBatches(db, orderUpdates, tableReleases) {
  const ops = [];
  for (const item of tableReleases) {
    ops.push({
      type: 'update',
      ref: db.collection('cuttingTables').doc(item.tableId),
      data: item.patch,
    });
  }
  for (const item of orderUpdates) {
    ops.push({
      type: 'update',
      ref: db.collection('orders').doc(item.orderId),
      data: item.patch,
    });
    ops.push({
      type: 'set',
      ref: db.collection('customerOrders').doc(item.orderId),
      data: item.projection,
    });
  }

  const CHUNK = 380;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const batch = db.batch();
    for (const op of ops.slice(i, i + CHUNK)) {
      if (op.type === 'set') batch.set(op.ref, op.data);
      else batch.update(op.ref, op.data);
    }
    await batch.commit();
  }
}

async function bumpWorkflowVersion(tx, db, now) {
  const settingsRef = db.collection('factorySettings').doc('default');
  const snap = await tx.get(settingsRef);
  const prevVersion =
    snap.exists && Number.isInteger(snap.data()?.workflowVersion)
      ? snap.data().workflowVersion
      : 1;
  const nextVersion = prevVersion + 1;
  tx.set(
    settingsRef,
    {
      workflowVersion: nextVersion,
      updatedAt: now,
    },
    { merge: true }
  );
  return nextVersion;
}

export const addWorkflowStage = createCallable('addWorkflowStage', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['name', 'description', 'idempotencyKey'], 'addWorkflowStage');

  const idempotencyKey = extractIdempotencyKey(data.idempotencyKey);
  const name = requireNonEmptyString(data.name, 'name', { maxLength: 80 });
  const description = optionalString(data.description, 'description', {
    defaultValue: 'Custom production stage',
    maxLength: 240,
  }) || 'Custom production stage';

  const db = getFirestore();
  const stageId = `stg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  let result = { stageId };

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const idem = idempotencyKey
      ? await readIdempotencyRecord(tx, db, {
          scope: 'addWorkflowStage',
          key: idempotencyKey,
          actorUid: caller.uid,
        })
      : null;

    if (idem?.exists && idem.result) {
      result = idem.result;
      return;
    }

    const existingStages = await loadOrderedStages(tx, db);

    if (existingStages.some((s) => String(s.name || '').trim().toLowerCase() === name.toLowerCase())) {
      throw new HttpsError('already-exists', `Stage "${name}" already exists.`);
    }
    await bumpWorkflowVersion(tx, db, now);

    const maxIndex = existingStages.reduce(
      (max, s) => Math.max(max, typeof s.orderIndex === 'number' ? s.orderIndex : -1),
      -1
    );

    tx.set(db.collection('workflowStages').doc(stageId), {
      id: stageId,
      name,
      description,
      orderIndex: maxIndex + 1,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Workflow',
        actionType: 'workflow_stage_modified',
        actionLabel: 'Added workflow stage',
        crmSection: 'Workflow Stages',
        partyName: null,
        orderNumber: null,
        affectedRecord: name,
        previousValue: `${existingStages.length} stages`,
        newValue: `${existingStages.length + 1} stages (+ ${name})`,
        description: `Added workflow stage "${name}".`,
      },
      activity: {
        type: 'workflow_stage_added',
        message: `Added workflow stage ${name}`,
        entityId: stageId,
      },
    });

    if (idem?.ref) {
      writeIdempotencyRecord(tx, idem.ref, {
        scope: 'addWorkflowStage',
        key: idempotencyKey,
        actorUid: caller.uid,
        result,
        now,
      });
    }
  });

  return result;
});

export const renameWorkflowStage = createCallable('renameWorkflowStage', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['stageId', 'name', 'description'], 'renameWorkflowStage');

  const stageId = requireNonEmptyString(data.stageId, 'stageId', { maxLength: 80 });
  const name = requireNonEmptyString(data.name, 'name', { maxLength: 80 });
  const hasDesc = data.description !== undefined;
  const description = hasDesc
    ? optionalString(data.description, 'description', { defaultValue: '', maxLength: 240 })
    : undefined;

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const stages = await loadOrderedStages(tx, db);
    const target = stages.find((s) => s.id === stageId);
    if (!target) {
      throw new HttpsError('not-found', `Workflow stage ${stageId} not found.`);
    }
    await bumpWorkflowVersion(tx, db, now);

    if (
      stages.some(
        (s) => s.id !== stageId && String(s.name || '').trim().toLowerCase() === name.toLowerCase()
      )
    ) {
      throw new HttpsError('already-exists', `Stage "${name}" already exists.`);
    }

    const updates = { name };
    if (hasDesc) updates.description = description;

    tx.update(db.collection('workflowStages').doc(stageId), updates);

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Workflow',
        actionType: 'workflow_stage_modified',
        actionLabel: 'Renamed workflow stage',
        crmSection: 'Workflow Stages',
        partyName: null,
        orderNumber: null,
        affectedRecord: name,
        previousValue: target.name,
        newValue: name,
        description: `Renamed workflow stage "${target.name}" to "${name}".`,
      },
      activity: {
        type: 'workflow_stage_renamed',
        message: `Renamed stage ${target.name} to ${name}`,
        entityId: stageId,
      },
    });
  });

  return { stageId };
});

export const moveWorkflowStageOrder = createCallable('moveWorkflowStageOrder', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['stageId', 'direction'], 'moveWorkflowStageOrder');

  const stageId = requireNonEmptyString(data.stageId, 'stageId', { maxLength: 80 });
  const direction = requireEnum(data.direction, ['up', 'down'], 'direction');

  const db = getFirestore();
  const now = new Date().toISOString();
  let orderedStageIds = [];

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const stages = await loadOrderedStages(tx, db);
    const idx = stages.findIndex((s) => s.id === stageId);
    if (idx < 0) {
      throw new HttpsError('not-found', `Workflow stage ${stageId} not found.`);
    }
    await bumpWorkflowVersion(tx, db, now);

    const offset = direction === 'up' ? -1 : 1;
    const targetIdx = idx + offset;
    if (targetIdx < 0 || targetIdx >= stages.length) {
      throw new HttpsError(
        'failed-precondition',
        `Stage "${stages[idx].name}" cannot be moved further ${direction}.`
      );
    }

    const reordered = [...stages];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    reordered.forEach((stage, i) => {
      tx.update(db.collection('workflowStages').doc(stage.id), { orderIndex: i });
    });
    orderedStageIds = reordered.map((s) => s.id);

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Workflow',
        actionType: 'workflow_stage_modified',
        actionLabel: 'Reordered workflow stages',
        crmSection: 'Workflow Stages',
        partyName: null,
        orderNumber: null,
        affectedRecord: moved.name,
        previousValue: `Position ${idx + 1}`,
        newValue: `Position ${targetIdx + 1}`,
        description: `Moved workflow stage "${moved.name}" ${direction} to position ${targetIdx + 1}.`,
      },
      activity: {
        type: 'workflow_stage_reordered',
        message: `Moved stage ${moved.name} ${direction}`,
        entityId: stageId,
      },
    });
  });

  return { orderedStageIds };
});

export const deleteWorkflowStage = createCallable('deleteWorkflowStage', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['stageId'], 'deleteWorkflowStage');

  const stageId = requireNonEmptyString(data.stageId, 'stageId', { maxLength: 80 });
  const db = getFirestore();
  const now = new Date().toISOString();

  let fallbackStageId = '';
  let migratedOrdersCount = 0;
  let overflowOrderUpdates = [];
  let overflowTableReleases = [];

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const [stages, affectedSnap] = await Promise.all([
      loadOrderedStages(tx, db),
      tx.get(db.collection('orders').where('stageId', '==', stageId)),
    ]);

    const idx = stages.findIndex((s) => s.id === stageId);
    if (idx < 0) {
      throw new HttpsError('not-found', `Workflow stage ${stageId} not found.`);
    }

    if (stages.length <= 2) {
      throw new HttpsError(
        'failed-precondition',
        'At least 2 production stages are required.'
      );
    }

    const removedStage = stages[idx];
    const remaining = stages.filter((s) => s.id !== stageId);
    const fallbackStage = remaining[Math.max(0, idx - 1)] || remaining[0];
    fallbackStageId = fallbackStage.id;

    const ordersToMigrate = affectedSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    let cuttingTables = [];
    if (isCuttingStage(removedStage)) {
      const tableIds = Array.from(
        new Set(ordersToMigrate.map((o) => o.cuttingTableId).filter(Boolean))
      );
      if (tableIds.length > 0) {
        const tableSnaps = await Promise.all(
          tableIds.map((tid) => tx.get(db.collection('cuttingTables').doc(tid)))
        );
        cuttingTables = tableSnaps
          .filter((s) => s.exists)
          .map((s) => ({ id: s.id, ...s.data() }));
      }
    }

    await bumpWorkflowVersion(tx, db, now);
    const plan = isCuttingStage(removedStage)
      ? planOrderStageMigration(ordersToMigrate, cuttingTables, fallbackStage.id, now)
      : planOrderStageMigration(ordersToMigrate, [], fallbackStage.id, now);

    migratedOrdersCount = plan.orderUpdates.length;

    // Delete stage and compact orderIndex
    tx.delete(db.collection('workflowStages').doc(stageId));
    remaining.forEach((s, i) => {
      tx.update(db.collection('workflowStages').doc(s.id), { orderIndex: i });
    });

    const totalTxWrites =
      1 +
      remaining.length +
      plan.orderUpdates.length * 2 +
      plan.tableReleases.length +
      2;

    if (totalTxWrites <= 420) {
      for (const rel of plan.tableReleases) {
        tx.update(db.collection('cuttingTables').doc(rel.tableId), rel.patch);
      }
      for (const upd of plan.orderUpdates) {
        tx.update(db.collection('orders').doc(upd.orderId), upd.patch);
        tx.set(db.collection('customerOrders').doc(upd.orderId), upd.projection);
      }
    } else {
      overflowOrderUpdates = plan.orderUpdates;
      overflowTableReleases = plan.tableReleases;
    }

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Workflow',
        actionType: 'workflow_stage_modified',
        actionLabel: 'Removed workflow stage',
        crmSection: 'Workflow Stages',
        partyName: null,
        orderNumber: null,
        affectedRecord: removedStage.name,
        previousValue: `${stages.length} stages`,
        newValue: `${remaining.length} stages (migrated ${migratedOrdersCount} orders to ${fallbackStage.name})`,
        description: `Deleted workflow stage "${removedStage.name}" and migrated ${migratedOrdersCount} order(s) to "${fallbackStage.name}".`,
      },
      activity: {
        type: 'workflow_stage_deleted',
        message: `Removed stage ${removedStage.name}`,
        entityId: stageId,
      },
    });
  });

  if (overflowOrderUpdates.length > 0 || overflowTableReleases.length > 0) {
    await commitMigrationOpsInBatches(db, overflowOrderUpdates, overflowTableReleases);
  }

  return { fallbackStageId, migratedOrdersCount };
});

export const resetWorkflowStages = createCallable('resetWorkflowStages', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const payload = request.data === undefined || request.data === null ? {} : request.data;
  assertPlainObject(payload, 'request');
  rejectUnknownKeys(payload, [], 'resetWorkflowStages');

  const db = getFirestore();
  const now = new Date().toISOString();
  const defaultIds = new Set(DEFAULT_STAGES.map((s) => s.id));
  const defaultFirstId = DEFAULT_STAGES[0].id;

  let overflowOrderUpdates = [];
  let overflowTableReleases = [];

  // Pre-read stage IDs outside the transaction to avoid scanning all orders inside runTransaction
  const candidateOrdersSnap = await db.collection('orders').select('stageId').get();
  const invalidOrderIds = candidateOrdersSnap.docs
    .filter((d) => !defaultIds.has(d.data()?.stageId))
    .map((d) => d.id);

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const [existingStages, invalidOrderSnaps] = await Promise.all([
      loadOrderedStages(tx, db),
      Promise.all(invalidOrderIds.map((oid) => tx.get(db.collection('orders').doc(oid)))),
    ]);

    const invalidOrders = invalidOrderSnaps
      .filter((s) => s.exists && !defaultIds.has(s.data()?.stageId))
      .map((s) => ({ id: s.id, ...s.data() }));

    const tableIds = Array.from(
      new Set(invalidOrders.map((o) => o.cuttingTableId).filter(Boolean))
    );
    const tableSnaps =
      tableIds.length > 0
        ? await Promise.all(tableIds.map((tid) => tx.get(db.collection('cuttingTables').doc(tid))))
        : [];
    const cuttingTables = tableSnaps
      .filter((s) => s.exists)
      .map((s) => ({ id: s.id, ...s.data() }));

    await bumpWorkflowVersion(tx, db, now);
    const plan = planOrderStageMigration(invalidOrders, cuttingTables, defaultFirstId, now);

    const removedStageCount = existingStages.filter((s) => !defaultIds.has(s.id)).length;
    for (const s of existingStages) {
      if (!defaultIds.has(s.id)) {
        tx.delete(db.collection('workflowStages').doc(s.id));
      }
    }

    for (const def of DEFAULT_STAGES) {
      tx.set(db.collection('workflowStages').doc(def.id), def);
    }

    const totalTxWrites =
      removedStageCount +
      DEFAULT_STAGES.length +
      plan.orderUpdates.length * 2 +
      plan.tableReleases.length +
      2;

    if (totalTxWrites <= 420) {
      for (const rel of plan.tableReleases) {
        tx.update(db.collection('cuttingTables').doc(rel.tableId), rel.patch);
      }
      for (const upd of plan.orderUpdates) {
        tx.update(db.collection('orders').doc(upd.orderId), upd.patch);
        tx.set(db.collection('customerOrders').doc(upd.orderId), upd.projection);
      }
    } else {
      overflowOrderUpdates = plan.orderUpdates;
      overflowTableReleases = plan.tableReleases;
    }

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Workflow',
        actionType: 'workflow_stage_modified',
        actionLabel: 'Reset default workflow stages',
        crmSection: 'Workflow Stages',
        partyName: null,
        orderNumber: null,
        affectedRecord: 'Workflow Stages',
        previousValue: `${existingStages.length} stages`,
        newValue: `${DEFAULT_STAGES.length} default stages (migrated ${plan.orderUpdates.length} orders)`,
        description: `Reset workflow stages to the 13 defaults and migrated ${plan.orderUpdates.length} order(s) with invalid stage IDs.`,
      },
      activity: {
        type: 'workflow_stages_reset',
        message: 'Reset workflow stages to defaults',
        entityId: null,
      },
    });
  });

  if (overflowOrderUpdates.length > 0 || overflowTableReleases.length > 0) {
    await commitMigrationOpsInBatches(db, overflowOrderUpdates, overflowTableReleases);
  }

  return { stagesCount: DEFAULT_STAGES.length };
});
