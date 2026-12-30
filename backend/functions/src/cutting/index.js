import '../lib/init.js';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { assertCanApproveStage, assertStaffPermission, requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity, writeStageApproval } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import { CUTTING_PROGRESS_STATUSES, CUTTING_TABLE_STATUSES, STAGE_STATUSES } from '../lib/constants.js';
import { buildCustomerOrderProjection } from '../lib/projection.js';
import { appendStageCompletion, isCuttingStage, loadOrderedStages } from '../lib/stages.js';
import {
  assertPlainObject,
  rejectUnknownKeys,
  requireNonEmptyString,
} from '../lib/validators.js';

export const assignCuttingTable = createCallable('assignCuttingTable', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId', 'tableId'], 'assignCuttingTable');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const tableId = requireNonEmptyString(data.tableId, 'tableId', { maxLength: 80 });

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.assign');
    const orderRef = db.collection('orders').doc(orderId);
    const tableRef = db.collection('cuttingTables').doc(tableId);

    const [orderSnap, tableSnap, stages] = await Promise.all([
      tx.get(orderRef),
      tx.get(tableRef),
      loadOrderedStages(tx, db),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    if (!tableSnap.exists) {
      throw new HttpsError('not-found', `Cutting table ${tableId} not found.`);
    }

    const order = orderSnap.data();
    const table = tableSnap.data();
    const currentStage = stages.find((s) => s.id === order.stageId);

    if (!isCuttingStage(currentStage)) {
      throw new HttpsError(
        'failed-precondition',
        `Order ${orderId} is not in the Cutting stage.`
      );
    }
    assertCanApproveStage(actor, currentStage.id, currentStage.name);
    if (order.cuttingTableId) {
      throw new HttpsError(
        'failed-precondition',
        `Order ${orderId} is already assigned to table ${order.cuttingTableId}. Use reassignCuttingTable instead.`
      );
    }
    if (
      table.isActive !== true ||
      table.status !== CUTTING_TABLE_STATUSES.AVAILABLE ||
      table.assignedOrderId
    ) {
      throw new HttpsError(
        'failed-precondition',
        `${table.name || tableId} is not available for assignment.`
      );
    }

    tx.update(tableRef, {
      status: CUTTING_TABLE_STATUSES.OCCUPIED,
      assignedOrderId: orderId,
      assignedAt: now,
      startedAt: null,
    });

    tx.update(orderRef, {
      cuttingTableId: tableId,
      cuttingStatus: CUTTING_PROGRESS_STATUSES.PENDING,
      cuttingAssignedAt: now,
      cuttingStartedAt: null,
      updatedAt: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_assigned',
        actionLabel: 'Assigned cutting table',
        crmSection: 'Collection Line',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: 'Unassigned (Collection Line)',
        newValue: `${table.name} (Occupied)`,
        description: `Assigned ${order.customerName} (${order.id}) to ${table.name}.`,
      },
      activity: {
        type: 'cutting_assigned',
        message: `Assigned ${order.customerName} (${order.id}) to ${table.name}`,
        entityId: orderId,
      },
    });
  });

  return { orderId, tableId };
});

export const reassignCuttingTable = createCallable('reassignCuttingTable', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId', 'newTableId'], 'reassignCuttingTable');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const newTableId = requireNonEmptyString(data.newTableId, 'newTableId', { maxLength: 80 });

  const db = getFirestore();
  const now = new Date().toISOString();
  let oldTableId = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.assign');
    const orderRef = db.collection('orders').doc(orderId);
    const newTableRef = db.collection('cuttingTables').doc(newTableId);

    const [orderSnap, newTableSnap, assignedTablesSnap, stages] = await Promise.all([
      tx.get(orderRef),
      tx.get(newTableRef),
      tx.get(db.collection('cuttingTables').where('assignedOrderId', '==', orderId)),
      loadOrderedStages(tx, db),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    if (!newTableSnap.exists) {
      throw new HttpsError('not-found', `Cutting table ${newTableId} not found.`);
    }

    const order = orderSnap.data();
    const newTable = newTableSnap.data();
    const currentStage = stages.find((s) => s.id === order.stageId) || { id: order.stageId, name: 'Cutting' };
    assertCanApproveStage(actor, currentStage.id, currentStage.name);

    let oldTableSnap = assignedTablesSnap.docs[0] || null;
    if (!oldTableSnap && order.cuttingTableId) {
      const fallbackSnap = await tx.get(db.collection('cuttingTables').doc(order.cuttingTableId));
      if (fallbackSnap.exists) oldTableSnap = fallbackSnap;
    }

    if (!oldTableSnap) {
      throw new HttpsError(
        'failed-precondition',
        `Order ${orderId} is not currently assigned to a cutting table.`
      );
    }

    oldTableId = oldTableSnap.id;
    if (oldTableId === newTableId) {
      throw new HttpsError(
        'invalid-argument',
        'New cutting table must be different from the currently assigned table.'
      );
    }

    if (
      newTable.isActive !== true ||
      newTable.status !== CUTTING_TABLE_STATUSES.AVAILABLE ||
      newTable.assignedOrderId
    ) {
      throw new HttpsError(
        'failed-precondition',
        `${newTable.name || newTableId} is not available for reassignment.`
      );
    }

    const oldTable = oldTableSnap.data();
    const isPaused =
      order.cuttingStatus === CUTTING_PROGRESS_STATUSES.PAUSED ||
      oldTable.status === CUTTING_TABLE_STATUSES.PAUSED;
    const nextTableStatus = isPaused
      ? CUTTING_TABLE_STATUSES.PAUSED
      : CUTTING_TABLE_STATUSES.OCCUPIED;
    const preservedStart = order.cuttingStartedAt || oldTable.startedAt || null;

    tx.update(oldTableSnap.ref, {
      status: CUTTING_TABLE_STATUSES.AVAILABLE,
      assignedOrderId: null,
      assignedAt: null,
      startedAt: null,
    });

    tx.update(newTableRef, {
      status: nextTableStatus,
      assignedOrderId: orderId,
      assignedAt: now,
      startedAt: preservedStart,
    });

    tx.update(orderRef, {
      cuttingTableId: newTableId,
      cuttingAssignedAt: now,
      cuttingStartedAt: preservedStart,
      updatedAt: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_reassigned',
        actionLabel: 'Reassigned cutting table',
        crmSection: 'Cutting Tables',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: oldTable.name || oldTableId,
        newValue: newTable.name,
        description: `Reassigned ${order.customerName} (${order.id}) from ${oldTable.name || 'previous table'} to ${newTable.name}.`,
      },
      activity: {
        type: 'cutting_reassigned',
        message: `Reassigned ${order.customerName} (${order.id}) from ${oldTable.name || 'previous table'} to ${newTable.name}`,
        entityId: orderId,
      },
    });
  });

  return { orderId, oldTableId, newTableId };
});

export const startCutting = createCallable('startCutting', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId'], 'startCutting');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.start');
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const order = orderSnap.data();
    const currentStage = stages.find((s) => s.id === order.stageId) || { id: order.stageId, name: 'Cutting' };
    assertCanApproveStage(actor, currentStage.id, currentStage.name);

    if (!order.cuttingTableId) {
      throw new HttpsError(
        'failed-precondition',
        'Assign a cutting table before starting cutting.'
      );
    }

    const tableRef = db.collection('cuttingTables').doc(order.cuttingTableId);
    const tableSnap = await tx.get(tableRef);
    if (!tableSnap.exists || tableSnap.data().assignedOrderId !== orderId) {
      throw new HttpsError(
        'failed-precondition',
        'Assigned cutting table mismatch for this order.'
      );
    }

    if (
      order.cuttingStatus &&
      order.cuttingStatus !== CUTTING_PROGRESS_STATUSES.PENDING
    ) {
      throw new HttpsError(
        'failed-precondition',
        `Cutting cannot be started when status is ${order.cuttingStatus}.`
      );
    }

    const table = tableSnap.data();
    tx.update(orderRef, {
      cuttingStatus: CUTTING_PROGRESS_STATUSES.IN_PROGRESS,
      cuttingStartedAt: now,
      updatedAt: now,
    });
    tx.update(tableRef, {
      status: CUTTING_TABLE_STATUSES.OCCUPIED,
      startedAt: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_started',
        actionLabel: 'Started cutting',
        crmSection: 'Cutting Tables',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: `${table.name} · Pending`,
        newValue: `${table.name} · In Progress`,
        description: `Started cutting for ${order.customerName} (${order.id}) on ${table.name}.`,
      },
      activity: {
        type: 'cutting_started',
        message: `Started cutting for ${order.customerName} (${order.id})`,
        entityId: orderId,
      },
    });
  });

  return { orderId, cuttingStartedAt: now };
});

export const pauseCutting = createCallable('pauseCutting', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId'], 'pauseCutting');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.pause');
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const order = orderSnap.data();
    const currentStage = stages.find((s) => s.id === order.stageId) || { id: order.stageId, name: 'Cutting' };
    assertCanApproveStage(actor, currentStage.id, currentStage.name);

    if (!order.cuttingTableId) {
      throw new HttpsError('failed-precondition', 'Order is not assigned to a cutting table.');
    }
    if (order.cuttingStatus !== CUTTING_PROGRESS_STATUSES.IN_PROGRESS) {
      throw new HttpsError(
        'failed-precondition',
        'Only in-progress cutting can be paused.'
      );
    }

    const tableRef = db.collection('cuttingTables').doc(order.cuttingTableId);
    const tableSnap = await tx.get(tableRef);
    if (!tableSnap.exists || tableSnap.data().assignedOrderId !== orderId) {
      throw new HttpsError('failed-precondition', 'Assigned cutting table mismatch.');
    }

    const table = tableSnap.data();
    tx.update(orderRef, {
      cuttingStatus: CUTTING_PROGRESS_STATUSES.PAUSED,
      updatedAt: now,
    });
    tx.update(tableRef, {
      status: CUTTING_TABLE_STATUSES.PAUSED,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_paused',
        actionLabel: 'Paused cutting',
        crmSection: 'Cutting Tables',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: `${table.name} · In Progress`,
        newValue: `${table.name} · Paused`,
        description: `Paused cutting for ${order.customerName} (${order.id}) on ${table.name}.`,
      },
      activity: {
        type: 'cutting_paused',
        message: `Paused cutting for ${order.customerName} (${order.id})`,
        entityId: orderId,
      },
    });
  });

  return { orderId, cuttingStatus: CUTTING_PROGRESS_STATUSES.PAUSED };
});

export const resumeCutting = createCallable('resumeCutting', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId'], 'resumeCutting');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.resume');
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const order = orderSnap.data();
    const currentStage = stages.find((s) => s.id === order.stageId) || { id: order.stageId, name: 'Cutting' };
    assertCanApproveStage(actor, currentStage.id, currentStage.name);

    if (!order.cuttingTableId) {
      throw new HttpsError('failed-precondition', 'Order is not assigned to a cutting table.');
    }
    if (order.cuttingStatus !== CUTTING_PROGRESS_STATUSES.PAUSED) {
      throw new HttpsError(
        'failed-precondition',
        'Only paused cutting can be resumed.'
      );
    }

    const tableRef = db.collection('cuttingTables').doc(order.cuttingTableId);
    const tableSnap = await tx.get(tableRef);
    if (!tableSnap.exists || tableSnap.data().assignedOrderId !== orderId) {
      throw new HttpsError('failed-precondition', 'Assigned cutting table mismatch.');
    }

    const table = tableSnap.data();
    tx.update(orderRef, {
      cuttingStatus: CUTTING_PROGRESS_STATUSES.IN_PROGRESS,
      updatedAt: now,
    });
    tx.update(tableRef, {
      status: CUTTING_TABLE_STATUSES.OCCUPIED,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_resumed',
        actionLabel: 'Resumed cutting',
        crmSection: 'Cutting Tables',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: `${table.name} · Paused`,
        newValue: `${table.name} · In Progress`,
        description: `Resumed cutting for ${order.customerName} (${order.id}) on ${table.name}.`,
      },
      activity: {
        type: 'cutting_resumed',
        message: `Resumed cutting for ${order.customerName} (${order.id})`,
        entityId: orderId,
      },
    });
  });

  return { orderId, cuttingStatus: CUTTING_PROGRESS_STATUSES.IN_PROGRESS };
});

export const completeCutting = createCallable('completeCutting', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId'], 'completeCutting');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const db = getFirestore();
  const now = new Date().toISOString();
  let nextStageId = '';

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'cutting.complete');
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages, assignedTablesSnap] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
      tx.get(db.collection('cuttingTables').where('assignedOrderId', '==', orderId)),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const order = orderSnap.data();

    const orderStages =
      Array.isArray(order.workflowStagesSnapshot) && order.workflowStagesSnapshot.length > 0
        ? order.workflowStagesSnapshot
        : stages;

    const currentIdx = orderStages.findIndex((s) => s.id === order.stageId);
    const currentStage = currentIdx >= 0 ? orderStages[currentIdx] : null;
    if (!isCuttingStage(currentStage)) {
      throw new HttpsError(
        'failed-precondition',
        `Order ${orderId} is not currently in the Cutting stage.`
      );
    }
    assertCanApproveStage(actor, currentStage.id, currentStage.name);

    const nextStage = orderStages[currentIdx + 1];
    if (!nextStage) {
      throw new HttpsError(
        'failed-precondition',
        'No subsequent workflow stage exists after Cutting.'
      );
    }
    nextStageId = nextStage.id;

    let tableSnap = assignedTablesSnap.docs[0] || null;
    if (!tableSnap && order.cuttingTableId) {
      const fallback = await tx.get(db.collection('cuttingTables').doc(order.cuttingTableId));
      if (fallback.exists) tableSnap = fallback;
    }

    if (tableSnap) {
      const tData = tableSnap.data();
      tx.update(tableSnap.ref, {
        status:
          tData.status === CUTTING_TABLE_STATUSES.MAINTENANCE
            ? CUTTING_TABLE_STATUSES.MAINTENANCE
            : CUTTING_TABLE_STATUSES.AVAILABLE,
        assignedOrderId: null,
        assignedAt: null,
        startedAt: null,
      });
    }

    const nextHistory = appendStageCompletion(order.stageHistory, currentStage, now, actor);
    const nextNote = `Cutting completed. Order moved to ${nextStage.name} stage.`;

    const updatedOrder = {
      ...order,
      cuttingStatus: CUTTING_PROGRESS_STATUSES.COMPLETED,
      cuttingTableId: null,
      cuttingCompletedAt: now,
      stageHistory: nextHistory,
      stageId: nextStage.id,
      currentStageStatus: STAGE_STATUSES.PENDING,
      customerNote: nextNote,
      updatedAt: now,
    };

    tx.update(orderRef, {
      cuttingStatus: CUTTING_PROGRESS_STATUSES.COMPLETED,
      cuttingTableId: null,
      cuttingCompletedAt: now,
      stageHistory: nextHistory,
      stageId: nextStage.id,
      currentStageStatus: STAGE_STATUSES.PENDING,
      customerNote: nextNote,
      updatedAt: now,
    });

    tx.set(
      db.collection('customerOrders').doc(orderId),
      buildCustomerOrderProjection(updatedOrder, 'active', null)
    );

    const tableName = tableSnap?.data()?.name || 'Table';
    writeStageApproval(tx, db, {
      actor,
      order,
      stageId: currentStage.id,
      stageName: currentStage.name,
      nextStageId: nextStage.id,
      nextStageName: nextStage.name,
      action: 'cutting_completed',
      timestamp: now,
      note: `Completed on ${tableName}`,
    });
    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_completed',
        actionLabel: 'Completed cutting & released table',
        crmSection: 'Cutting Tables',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: `${tableName} · ${order.cuttingStatus || 'In Progress'}`,
        newValue: `Completed → ${nextStage.name}`,
        description: `Completed cutting for ${order.customerName} (${order.id}) and released ${tableName}.`,
      },
      activity: {
        type: 'cutting_completed',
        message: `Completed cutting for ${order.customerName} (${order.id}) on ${tableName} → ${nextStage.name}`,
        entityId: orderId,
      },
    });
  });

  return { orderId, nextStageId };
});
