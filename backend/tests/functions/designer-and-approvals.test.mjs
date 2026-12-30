import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import {
  adminDb,
  assertHttpsError,
  callFn,
  clearAllEmulators,
  seedBaseline,
  signInAsAdmin,
  signInAsUid,
  teardownClients,
  uploadOrderTestFile,
} from './helpers.mjs';

function futureDate(days = 5) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

describe('Designer Stage Authority, Department Templates & Approval Logs', () => {
  beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseline();
  });

  after(async () => {
    await teardownClients();
  });

  it('enforces Designer forward/backward authority strictly within Designing, Export & Printing + image upload only + stageApprovals logging', async () => {
    await signInAsAdmin();

    // 1. Admin creates a Designer using Designing department defaults (no manual perms needed!)
    const createdDesigner = await callFn('createStaffAccount', {
      name: 'Meera Designer',
      email: 'meera.designer@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Designer',
      department: 'Designing',
      shift: 'General (09:00 - 18:00)',
    });

    const designerDoc = (await adminDb.collection('staff').doc(createdDesigner.staffId).get()).data();
    assert.equal(designerDoc.approvalScopeMode, 'assigned_stages');
    assert.deepEqual(designerDoc.approvedStageIds, [
      'stg-designing',
      'stg-export',
      'stg-printing',
    ]);
    assert.ok(designerDoc.permissions.includes('orders.media_upload'));
    assert.ok(designerDoc.permissions.includes('production.advance'));
    assert.ok(designerDoc.permissions.includes('production.reverse'));
    assert.ok(!designerDoc.permissions.includes('orders.edit'));

    // 2. Admin creates an order and moves it to Designing
    const createdOrder = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(8),
      sizeGrid: { half: { 40: 25 }, full: {} },
    });
    const orderId = createdOrder.orderId;

    // 3. Sign in as Designer — blocked from approving Order Paper (outside Designer domain)
    await signInAsUid(createdDesigner.uid);
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' }),
      'permission-denied'
    );
    await assertHttpsError(
      callFn('moveOrderStage', {
        orderId,
        targetStageId: 'stg-order-paper',
        targetStageStatus: 'in_progress',
      }),
      'permission-denied'
    );
    await assertHttpsError(callFn('deleteOrder', { orderId }), 'permission-denied');

    // Admin advances Order Paper -> Cutting -> Designing
    await signInAsAdmin();
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-designing' });

    // 4. Designer uploads design image (allowed), blocked from editing internal notes
    await signInAsUid(createdDesigner.uid);
    const imgPath = `orders/${orderId}/images/design-v1.png`;
    const imgUrl = await uploadOrderTestFile(imgPath, 'image/png', 128);
    await callFn('updateOrder', {
      orderId,
      patch: {
        images: [
          {
            imageId: 'design-v1.png',
            label: 'design-v1.png',
            mimeType: 'image/png',
            storagePath: imgPath,
            url: imgUrl,
            uploadedAt: new Date().toISOString(),
          },
        ],
        designImage: imgUrl,
        designImageName: 'design-v1.png',
      },
    });
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: { internalNotes: 'Should be rejected' },
      }),
      'permission-denied'
    );

    // 5. Designer CANNOT push Designing backward into Cutting!
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' }),
      'permission-denied'
    );

    // 6. Designer CAN move forward & backward within Designing <-> Export <-> Printing
    await callFn('moveOrderStage', {
      orderId,
      targetStageId: 'stg-designing',
      targetStageStatus: 'in_progress',
    });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-export' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-printing' });
    // Backward inside domain: Printing -> Export -> Designing
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-export' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-designing' });
    // Move forward again and hand off Printing -> Fuzing
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-export' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-printing' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-fuzing' });

    // 7. Once in Fuzing, Designer CANNOT approve forward OR pull backward!
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-shorting' }),
      'permission-denied'
    );
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-printing' }),
      'permission-denied'
    );

    // 8. Verify stageApprovals logged & order.stageHistory enriched while customerOrders stays clean
    const approvalsSnap = await adminDb
      .collection('stageApprovals')
      .where('actorStaffId', '==', createdDesigner.staffId)
      .get();
    assert.ok(approvalsSnap.size >= 8, `Expected >= 8 designer approvals, got ${approvalsSnap.size}`);
    const actions = approvalsSnap.docs.map((d) => d.data().action);
    assert.ok(actions.includes('marked_in_progress'));
    assert.ok(actions.includes('approved_and_moved'));
    assert.ok(actions.includes('reversed'));

    const orderDoc = (await adminDb.collection('orders').doc(orderId).get()).data();
    const designerHistoryEntry = orderDoc.stageHistory.find((h) => h.stageId === 'stg-designing');
    assert.equal(designerHistoryEntry.approvedByName, 'Meera Designer');
    assert.equal(designerHistoryEntry.approvedByDepartment, 'Designing');

    const custOrderDoc = (await adminDb.collection('customerOrders').doc(orderId).get()).data();
    for (const h of custOrderDoc.stageHistory) {
      assert.equal('approvedByName' in h, false);
      assert.equal('approvedByStaffId' in h, false);
    }

    // 9. Admin CAN move backward and forward across ALL domains and delete the order
    await signInAsAdmin();
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-printing' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' });
    await callFn('deleteOrder', { orderId });
    assert.equal((await adminDb.collection('orders').doc(orderId).get()).exists, false);
  });

  it('persists custom department defaults via updateDepartmentTemplate and applies them to new staff', async () => {
    await signInAsAdmin();

    await callFn('updateDepartmentTemplate', {
      department: 'Order',
      modules: ['overview', 'orders', 'new-order'],
      permissions: ['orders.view', 'orders.create', 'production.advance'],
      approvalScopeMode: 'assigned_stages',
      approvedStageIds: ['stg-order-paper'],
    });

    const newOrderStaff = await callFn('createStaffAccount', {
      name: 'Riya Order Taker',
      email: 'riya.order@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Order Coordinator',
      department: 'Order',
      shift: 'General (09:00 - 18:00)',
    });

    const docData = (await adminDb.collection('staff').doc(newOrderStaff.staffId).get()).data();
    assert.deepEqual(docData.modules, ['overview', 'orders', 'new-order']);
    assert.deepEqual(docData.permissions, ['orders.view', 'orders.create', 'production.advance']);
    assert.equal(docData.approvalScopeMode, 'assigned_stages');
    assert.deepEqual(docData.approvedStageIds, ['stg-order-paper']);
  });
});
