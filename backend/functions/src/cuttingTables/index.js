import '../lib/init.js';
import crypto from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import {
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../lib/idempotency.js';
import { CUTTING_TABLE_STATUSES } from '../lib/constants.js';
import {
  assertPlainObject,
  optionalBoolean,
  rejectUnknownKeys,
  requireEnum,
  requireNonEmptyString,
} from '../lib/validators.js';

export const addCuttingTable = createCallable('addCuttingTable', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['name', 'idempotencyKey'], 'addCuttingTable');

  const name = requireNonEmptyString(data.name, 'name', { maxLength: 60 });
  const idempotencyKey = extractIdempotencyKey(data.idempotencyKey);
  const db = getFirestore();
  const tableId = `tbl-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  let tableNumber = 1;
  let idempotentResult = null;

  const nameLower = name.toLowerCase();

  // Pre-check legacy docs (without nameLower) outside the transaction to avoid a full scan inside tx
  const legacyTablesSnap = await db.collection('cuttingTables').select('name', 'tableNumber').get();
  const legacyDupIds = legacyTablesSnap.docs
    .filter((d) => String(d.data()?.name || '').trim().toLowerCase() === nameLower)
    .map((d) => d.id);
  const legacyMaxNum = legacyTablesSnap.docs.reduce(
    (max, d) => Math.max(max, Number(d.data()?.tableNumber) || 0),
    0
  );

  await db.runTransaction(async (tx) => {
    const [actor, idemRecord, dupLowerSnap, ...legacyDupSnaps] = await Promise.all([
      resolveStaffActor(tx, db, caller),
      readIdempotencyRecord(tx, db, {
        scope: 'addCuttingTable',
        key: idempotencyKey,
        actorUid: caller.uid,
      }),
      tx.get(db.collection('cuttingTables').where('nameLower', '==', nameLower).limit(1)),
      ...legacyDupIds.map((id) => tx.get(db.collection('cuttingTables').doc(id))),
    ]);
    if (idemRecord?.exists && idemRecord.result) {
      idempotentResult = idemRecord.result;
      return;
    }

    const hasLegacyDup = legacyDupSnaps.some(
      (s) => s.exists && String(s.data()?.name || '').trim().toLowerCase() === nameLower
    );
    if (!dupLowerSnap.empty || hasLegacyDup) {
      throw new HttpsError('already-exists', `Cutting table "${name}" already exists.`);
    }

    tableNumber = legacyMaxNum + 1;

    tx.set(db.collection('cuttingTables').doc(tableId), {
      id: tableId,
      name,
      nameLower,
      tableNumber,
      isActive: true,
      status: CUTTING_TABLE_STATUSES.AVAILABLE,
      assignedOrderId: null,
      assignedAt: null,
      startedAt: null,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_added',
        actionLabel: 'Added cutting table',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: name,
        previousValue: null,
        newValue: `${name} (Available)`,
        description: `Added cutting table ${name} (#${tableNumber}).`,
      },
      activity: {
        type: 'table_added',
        message: `Added cutting table ${name}`,
        entityId: tableId,
      },
    });

    if (idempotencyKey && idemRecord?.ref) {
      writeIdempotencyRecord(tx, idemRecord.ref, {
        scope: 'addCuttingTable',
        key: idempotencyKey,
        actorUid: caller.uid,
        result: { tableId, tableNumber },
        now,
      });
    }
  });

  if (idempotentResult) {
    return idempotentResult;
  }

  return { tableId, tableNumber };
});

export const renameCuttingTable = createCallable('renameCuttingTable', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['tableId', 'name'], 'renameCuttingTable');

  const tableId = requireNonEmptyString(data.tableId, 'tableId', { maxLength: 80 });
  const name = requireNonEmptyString(data.name, 'name', { maxLength: 60 });
  const db = getFirestore();
  const now = new Date().toISOString();

  const nameLower = name.toLowerCase();

  const legacyTablesSnap = await db.collection('cuttingTables').select('name').get();
  const legacyDupIds = legacyTablesSnap.docs
    .filter((d) => d.id !== tableId && String(d.data()?.name || '').trim().toLowerCase() === nameLower)
    .map((d) => d.id);

  await db.runTransaction(async (tx) => {
    const [actor, targetSnap, dupLowerSnap, ...legacyDupSnaps] = await Promise.all([
      resolveStaffActor(tx, db, caller),
      tx.get(db.collection('cuttingTables').doc(tableId)),
      tx.get(db.collection('cuttingTables').where('nameLower', '==', nameLower).limit(2)),
      ...legacyDupIds.map((id) => tx.get(db.collection('cuttingTables').doc(id))),
    ]);
    if (!targetSnap.exists) {
      throw new HttpsError('not-found', `Cutting table ${tableId} not found.`);
    }
    const target = { id: targetSnap.id, ...targetSnap.data() };

    const hasDuplicate =
      dupLowerSnap.docs.some((d) => d.id !== tableId) ||
      legacyDupSnaps.some(
        (s) => s.exists && String(s.data()?.name || '').trim().toLowerCase() === nameLower
      );
    if (hasDuplicate) {
      throw new HttpsError('already-exists', `Cutting table "${name}" already exists.`);
    }

    tx.update(db.collection('cuttingTables').doc(tableId), { name, nameLower });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_renamed',
        actionLabel: 'Renamed cutting table',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: name,
        previousValue: target.name,
        newValue: name,
        description: `Renamed cutting table "${target.name}" to "${name}".`,
      },
      activity: {
        type: 'table_renamed',
        message: `Renamed cutting table to ${name}`,
        entityId: tableId,
      },
    });
  });

  return { tableId, name };
});

export const toggleCuttingTableActive = createCallable('toggleCuttingTableActive', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['tableId', 'isActive'], 'toggleCuttingTableActive');

  const tableId = requireNonEmptyString(data.tableId, 'tableId', { maxLength: 80 });
  const explicitActive = optionalBoolean(data.isActive, 'isActive', undefined);
  const db = getFirestore();
  const now = new Date().toISOString();
  let finalActive = true;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const tableRef = db.collection('cuttingTables').doc(tableId);
    const tableSnap = await tx.get(tableRef);
    if (!tableSnap.exists) {
      throw new HttpsError('not-found', `Cutting table ${tableId} not found.`);
    }
    const target = tableSnap.data();

    if (target.assignedOrderId) {
      throw new HttpsError(
        'failed-precondition',
        `Complete or reassign order ${target.assignedOrderId} before changing table activation.`
      );
    }

    finalActive = explicitActive !== undefined ? explicitActive : !target.isActive;
    const nextStatus = finalActive ? CUTTING_TABLE_STATUSES.AVAILABLE : target.status;

    tx.update(tableRef, {
      isActive: finalActive,
      status: nextStatus,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_toggled',
        actionLabel: finalActive ? 'Activated cutting table' : 'Deactivated cutting table',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: target.name,
        previousValue: target.isActive ? 'Active' : 'Inactive',
        newValue: finalActive ? 'Active (Available)' : 'Inactive',
        description: `${finalActive ? 'Activated' : 'Deactivated'} cutting table ${target.name}.`,
      },
      activity: {
        type: 'table_updated',
        message: `${finalActive ? 'Activated' : 'Deactivated'} ${target.name}`,
        entityId: tableId,
      },
    });
  });

  return { tableId, isActive: finalActive };
});

export const setCuttingTableStatus = createCallable('setCuttingTableStatus', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['tableId', 'status'], 'setCuttingTableStatus');

  const tableId = requireNonEmptyString(data.tableId, 'tableId', { maxLength: 80 });
  const nextStatus = requireEnum(
    data.status,
    [CUTTING_TABLE_STATUSES.AVAILABLE, CUTTING_TABLE_STATUSES.MAINTENANCE],
    'status'
  );

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const tableRef = db.collection('cuttingTables').doc(tableId);
    const tableSnap = await tx.get(tableRef);
    if (!tableSnap.exists) {
      throw new HttpsError('not-found', `Cutting table ${tableId} not found.`);
    }
    const target = tableSnap.data();

    if (target.assignedOrderId) {
      throw new HttpsError(
        'failed-precondition',
        `Complete or reassign order ${target.assignedOrderId} before setting table to ${nextStatus}.`
      );
    }

    tx.update(tableRef, { status: nextStatus });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Cutting Tables',
        actionType: 'cutting_table_status_updated',
        actionLabel: 'Updated cutting table status',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: target.name,
        previousValue: target.status,
        newValue: nextStatus,
        description: `Set ${target.name} operational status to ${nextStatus}.`,
      },
      activity: {
        type: 'table_status',
        message: `Set ${target.name} status to ${nextStatus}`,
        entityId: tableId,
      },
    });
  });

  return { tableId, status: nextStatus };
});
