import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import {
  adminDb,
  assertHttpsError,
  callFn,
  clearAllEmulators,
  seedBaseline,
  signInAsAdmin,
  signInAsStaff,
  teardownClients,
} from './helpers.mjs';

function futureDate(days = 6) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

describe('Cutting Queue, Table Concurrency & Workflow Stages', () => {
  beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseline();
  });

  after(async () => {
    await teardownClients();
  });

  it('enforces 1-order-per-table under concurrent assignCuttingTable calls', async () => {
    await signInAsAdmin();
    const o1 = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 15 }, full: {} },
    });
    const o2 = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['Shorts'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 38: 12 }, full: {} },
    });

    await signInAsStaff();
    await Promise.all([
      callFn('moveOrderStage', { orderId: o1.orderId, targetStageId: 'stg-cutting' }),
      callFn('moveOrderStage', { orderId: o2.orderId, targetStageId: 'stg-cutting' }),
    ]);

    // Race two concurrent assignments to tbl-01
    const results = await Promise.allSettled([
      callFn('assignCuttingTable', { orderId: o1.orderId, tableId: 'tbl-01' }),
      callFn('assignCuttingTable', { orderId: o2.orderId, tableId: 'tbl-01' }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent assignment must succeed');
    assert.equal(rejected.length, 1, 'Second concurrent assignment must fail');
    assert.equal(rejected[0].reason.code, 'functions/failed-precondition');

    const tbl1 = (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data();
    assert.equal(tbl1.status, 'Occupied');
    assert.equal(tbl1.assignedOrderId, fulfilled[0].value.orderId);
  });

  it('start/pause/resume/reassign preserves cuttingStartedAt & Paused status; completeCutting advances dynamically', async () => {
    await signInAsAdmin();
    // Insert a custom stage immediately after Cutting so completeCutting cannot hardcode stg-printing
    const customStage = await callFn('addWorkflowStage', {
      name: 'Quality Pre-Check',
      description: 'Post-cutting verification',
    });
    // Move custom stage up right after Cutting (from index 13 down to index 2)
    for (let i = 0; i < 11; i += 1) {
      await callFn('moveWorkflowStageOrder', { stageId: customStage.stageId, direction: 'up' });
    }

    const created = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['Tracks'],
      dueDate: futureDate(6),
      sizeGrid: { half: {}, full: { 40: 25 } },
    });
    const orderId = created.orderId;

    await signInAsStaff();
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' });
    await callFn('assignCuttingTable', { orderId, tableId: 'tbl-01' });
    const started = await callFn('startCutting', { orderId });
    assert.ok(started.cuttingStartedAt);

    await callFn('pauseCutting', { orderId });
    let tbl1 = (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data();
    assert.equal(tbl1.status, 'Paused');

    // Reassign while Paused -> preserves Paused status and cuttingStartedAt
    await callFn('reassignCuttingTable', { orderId, newTableId: 'tbl-02' });
    tbl1 = (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data();
    const tbl2 = (await adminDb.collection('cuttingTables').doc('tbl-02').get()).data();
    let ord = (await adminDb.collection('orders').doc(orderId).get()).data();

    assert.equal(tbl1.status, 'Available');
    assert.equal(tbl1.assignedOrderId, null);
    assert.equal(tbl2.status, 'Paused');
    assert.equal(tbl2.assignedOrderId, orderId);
    assert.equal(tbl2.startedAt, started.cuttingStartedAt);
    assert.equal(ord.cuttingStartedAt, started.cuttingStartedAt);

    // Resume and complete cutting -> moves to customStage.stageId (dynamic next stage!)
    await callFn('resumeCutting', { orderId });
    const done = await callFn('completeCutting', { orderId });
    assert.equal(done.nextStageId, customStage.stageId);

    ord = (await adminDb.collection('orders').doc(orderId).get()).data();
    assert.equal(ord.stageId, customStage.stageId);
    assert.equal(ord.cuttingTableId, null);
    assert.equal(ord.cuttingStatus, 'Completed');
    assert.equal((await adminDb.collection('cuttingTables').doc('tbl-02').get()).data().status, 'Available');

    const proj = (await adminDb.collection('customerOrders').doc(orderId).get()).data();
    assert.equal(proj.stageId, customStage.stageId);
  });

  it('enforces cuttingTable management invariants (unique names, occupied protection, reactivate reset)', async () => {
    await signInAsAdmin();

    // Case-insensitive duplicate rejected
    await assertHttpsError(callFn('addCuttingTable', { name: 'table 1' }), 'already-exists');

    const added = await callFn('addCuttingTable', { name: 'Table 4' });
    assert.equal(added.tableNumber, 4);

    // Occupy Table 4
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(5),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });
    await callFn('moveOrderStage', { orderId: ord.orderId, targetStageId: 'stg-cutting' });
    await callFn('assignCuttingTable', { orderId: ord.orderId, tableId: added.tableId });

    // Cannot set occupied table to Maintenance or deactivate it
    await assertHttpsError(
      callFn('setCuttingTableStatus', { tableId: added.tableId, status: 'Maintenance' }),
      'failed-precondition'
    );
    await assertHttpsError(
      callFn('toggleCuttingTableActive', { tableId: added.tableId, isActive: false }),
      'failed-precondition'
    );

    // Complete cutting to release Table 4
    await callFn('completeCutting', { orderId: ord.orderId });

    // Now Maintenance -> Deactivate -> Reactivate resets to Available
    await callFn('setCuttingTableStatus', { tableId: added.tableId, status: 'Maintenance' });
    await callFn('toggleCuttingTableActive', { tableId: added.tableId, isActive: false });
    await callFn('toggleCuttingTableActive', { tableId: added.tableId, isActive: true });

    const t4 = (await adminDb.collection('cuttingTables').doc(added.tableId).get()).data();
    assert.equal(t4.isActive, true);
    assert.equal(t4.status, 'Available');
  });

  it('deleteWorkflowStage migrates orders + customerOrders, enforces min 2 stages, and resetWorkflowStages restores 9 defaults', async () => {
    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(5),
      sizeGrid: { half: { 40: 8 }, full: {} },
    });

    await callFn('moveOrderStage', { orderId: ord.orderId, targetStageId: 'stg-printing' });
    const delRes = await callFn('deleteWorkflowStage', { stageId: 'stg-printing' });
    assert.equal(delRes.fallbackStageId, 'stg-export');
    assert.equal(delRes.migratedOrdersCount, 1);

    const updatedOrder = (await adminDb.collection('orders').doc(ord.orderId).get()).data();
    const updatedProj = (await adminDb.collection('customerOrders').doc(ord.orderId).get()).data();
    assert.equal(updatedOrder.stageId, 'stg-export');
    assert.equal(updatedProj.stageId, 'stg-export');

    // Delete down to 2 stages and verify deleting another throws failed-precondition
    const stageSnap = await adminDb.collection('workflowStages').orderBy('orderIndex', 'asc').get();
    for (const s of stageSnap.docs.slice(2)) {
      await callFn('deleteWorkflowStage', { stageId: s.id });
    }
    const remaining = await adminDb.collection('workflowStages').get();
    assert.equal(remaining.size, 2);

    await assertHttpsError(
      callFn('deleteWorkflowStage', { stageId: remaining.docs[0].id }),
      'failed-precondition'
    );

    // Reset restores 13 canonical stages
    const resetRes = await callFn('resetWorkflowStages', {});
    assert.equal(resetRes.stagesCount, 13);
    assert.equal((await adminDb.collection('workflowStages').get()).size, 13);
  });

  it('deleteWorkflowStage releases occupied cuttingTables when removing the Cutting stage', async () => {
    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['Tracks'],
      dueDate: futureDate(6),
      sizeGrid: { half: {}, full: { 40: 12 } },
    });

    await callFn('moveOrderStage', { orderId: ord.orderId, targetStageId: 'stg-cutting' });
    await callFn('assignCuttingTable', { orderId: ord.orderId, tableId: 'tbl-01' });

    const delRes = await callFn('deleteWorkflowStage', { stageId: 'stg-cutting' });
    assert.equal(delRes.migratedOrdersCount, 1);

    const updatedOrder = (await adminDb.collection('orders').doc(ord.orderId).get()).data();
    const updatedTable = (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data();
    assert.equal(updatedOrder.cuttingTableId, null);
    assert.equal(updatedTable.status, 'Available');
    assert.equal(updatedTable.assignedOrderId, null);
  });

  it('prevents assigning one order to multiple tables and rejects Maintenance tables', async () => {
    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['Shorts'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 38: 10 }, full: {} },
    });

    await callFn('moveOrderStage', { orderId: ord.orderId, targetStageId: 'stg-cutting' });
    await callFn('setCuttingTableStatus', { tableId: 'tbl-02', status: 'Maintenance' });

    await assertHttpsError(
      callFn('assignCuttingTable', { orderId: ord.orderId, tableId: 'tbl-02' }),
      'failed-precondition'
    );

    await callFn('assignCuttingTable', { orderId: ord.orderId, tableId: 'tbl-01' });
    await assertHttpsError(
      callFn('assignCuttingTable', { orderId: ord.orderId, tableId: 'tbl-03' }),
      'failed-precondition'
    );
  });
});
