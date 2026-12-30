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

  it('enforces exact restrictions across ALL departments: Cutting stage lock, Booking-only edits, Urgent lock, View-only, Billing dispatch, and Production bounds', async () => {
    await signInAsAdmin();

    // 1. Create order + staff accounts across departments
    const orderRes = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      markUrgent: true,
      sizeGrid: { half: { 40: 10 }, full: {} },
    });
    const orderId = orderRes.orderId;

    const cuttingStaff = await callFn('createStaffAccount', {
      name: 'Karan Cutter',
      email: 'karan.cutting@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Cutting Master',
      department: 'Cutting',
      shift: 'Morning (08:00 - 17:00)',
    });

    const accountsStaff = await callFn('createStaffAccount', {
      name: 'Neha Accounts',
      email: 'neha.accounts@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Accounts Executive',
      department: 'Accounts',
      shift: 'General (09:00 - 18:00)',
    });

    const bookingOnlyStaff = await callFn('createStaffAccount', {
      name: 'Vikram Coordinator',
      email: 'vikram.booking@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Operations Coordinator',
      department: 'Management',
      shift: 'General (09:00 - 18:00)',
      modules: ['overview', 'orders', 'production'],
      permissions: ['orders.view', 'orders.edit_booking', 'production.view', 'production.skip_stages', 'production.reverse'],
      approvalScopeMode: 'all',
      approvedStageIds: [],
    });

    const notesOnlyStaff = await callFn('createStaffAccount', {
      name: 'Pooja Order',
      email: 'pooja.order@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Order Coordinator',
      department: 'Order',
      shift: 'General (09:00 - 18:00)',
      modules: ['overview', 'orders', 'production'],
      permissions: ['orders.view', 'orders.edit', 'production.view', 'production.advance'],
      approvalScopeMode: 'assigned_stages',
      approvedStageIds: ['stg-order-paper'],
    });

    const prodStaff = await callFn('createStaffAccount', {
      name: 'Suresh Prod',
      email: 'suresh.prod@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Production Lead',
      department: 'Production',
      shift: 'General (09:00 - 18:00)',
    });

    const billingStaff = await callFn('createStaffAccount', {
      name: 'Anita Billing',
      email: 'anita.billing@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Billing Executive',
      department: 'Billing',
      shift: 'General (09:00 - 18:00)',
    });

    // Accounts (view-only) blocked from every mutation
    await signInAsUid(accountsStaff.uid);
    await assertHttpsError(callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' }), 'permission-denied');
    await assertHttpsError(callFn('updateOrder', { orderId, patch: { internalNotes: 'no' } }), 'permission-denied');
    await assertHttpsError(callFn('assignCuttingTable', { orderId, tableId: 'tbl-01' }), 'permission-denied');
    await assertHttpsError(callFn('deleteOrder', { orderId }), 'permission-denied');

    // Order staff (orders.edit, NO orders.edit_booking) CANNOT clear markUrgent on an Urgent order
    await signInAsUid(notesOnlyStaff.uid);
    await assertHttpsError(
      callFn('updateOrder', { orderId, patch: { markUrgent: false } }),
      'permission-denied'
    );
    await callFn('updateOrder', { orderId, patch: { internalNotes: 'Checked specs' } });
    // Order staff approves Order Paper -> Cutting
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' });
    // Now in Cutting, Order staff is blocked
    await assertHttpsError(callFn('moveOrderStage', { orderId, targetStageId: 'stg-designing' }), 'permission-denied');

    // Admin removes Cutting stage from Karan even though cutting.* permissions remain ON
    await signInAsAdmin();
    await callFn('updateStaffAccount', {
      staffId: cuttingStaff.staffId,
      patch: { approvalScopeMode: 'assigned_stages', approvedStageIds: [] },
    });
    await signInAsUid(cuttingStaff.uid);
    await assertHttpsError(callFn('assignCuttingTable', { orderId, tableId: 'tbl-01' }), 'permission-denied');

    // Admin restores Cutting stage -> Karan can assign, start, pause, resume, complete!
    await signInAsAdmin();
    await callFn('updateStaffAccount', {
      staffId: cuttingStaff.staffId,
      patch: { approvalScopeMode: 'assigned_stages', approvedStageIds: ['stg-cutting'] },
    });
    await signInAsUid(cuttingStaff.uid);
    await callFn('assignCuttingTable', { orderId, tableId: 'tbl-01' });
    await callFn('startCutting', { orderId });
    await callFn('pauseCutting', { orderId });
    await callFn('resumeCutting', { orderId });
    await callFn('completeCutting', { orderId }); // moves to Designing

    // Booking-only staff (NO orders.edit) CAN edit dueDate & markUrgent, CANNOT edit internalNotes or deleteOrder
    await signInAsUid(bookingOnlyStaff.uid);
    await callFn('updateOrder', { orderId, patch: { dueDate: futureDate(12), markUrgent: false } });
    await assertHttpsError(
      callFn('updateOrder', { orderId, patch: { internalNotes: 'nope' } }),
      'permission-denied'
    );
    await assertHttpsError(callFn('deleteOrder', { orderId }), 'permission-denied');

    // Skip forward Designing -> Fuzing (Production domain)
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-fuzing' });

    // Production staff advances through Fuzing..Packaging -> Ready For Despatch; blocked at Ready For Despatch
    await signInAsUid(prodStaff.uid);
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-shorting' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-on-machine' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-finishing' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-iron' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-packaging' });
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-ready-for-despatch' });
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-despatch' }),
      'permission-denied'
    );

    // Billing staff moves Ready For Despatch -> Despatch & marks dispatched!
    await signInAsUid(billingStaff.uid);
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-despatch' });
    await callFn('markOrderDispatched', { orderId });
    assert.equal((await adminDb.collection('archivedOrders').doc(orderId).get()).exists, true);
  });

  it('supports Admin setting initial/new staff password and returning copyable setupLink on reset', async () => {
    await signInAsAdmin();

    // 1. Explicit password on create skips reset link
    const createdWithPwd = await callFn('createStaffAccount', {
      name: 'Demo Staff',
      email: 'demo.pwd@athelitpro.test',
      password: 'DemoPassword123!',
      authRole: 'staff',
      role: 'Designer',
      department: 'Designing',
      shift: 'General (09:00 - 18:00)',
    });
    assert.equal(createdWithPwd.passwordSetByAdmin, true);
    assert.equal(createdWithPwd.setupLink, null);

    // 2. Admin can set new password on another staff account (and never stores password in Firestore)
    await callFn('updateStaffAccount', {
      staffId: createdWithPwd.staffId,
      patch: { password: 'NewDemoPassword456!' },
    });
    const staffSnap = (await adminDb.collection('staff').doc(createdWithPwd.staffId).get()).data();
    assert.equal('password' in staffSnap, false);

    // 3. Admin cannot bypass re-auth on self via updateStaffAccount password patch
    await assertHttpsError(
      callFn('updateStaffAccount', {
        staffId: 'stf-admin',
        patch: { password: 'ShouldNotWork123!' },
      }),
      'failed-precondition'
    );

    // 4. resendStaffPasswordSetupEmail returns a copyable setupLink
    const resetRes = await callFn('resendStaffPasswordSetupEmail', {
      staffId: createdWithPwd.staffId,
    });
    assert.equal(resetRes.staffId, createdWithPwd.staffId);
    assert.ok(typeof resetRes.setupLink === 'string' && resetRes.setupLink.length > 10);
  });
});
