import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import {
  adminAuth,
  adminDb,
  assertHttpsError,
  callFn,
  callFnWithIdToken,
  clearAllEmulators,
  countAuditLogs,
  getClients,
  seedBaseline,
  signInAsAdmin,
  signInAsStaff,
  signInWithEmulatorPhone,
  signOutClient,
  teardownClients,
} from './helpers.mjs';

function futureDate(days = 5) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

describe('Auth Flows, RBAC Isolation, Customers, Staff, Settings & Messages', () => {
  beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseline();
  });

  after(async () => {
    await teardownClients();
  });

  it('blocks unauthenticated, customer, and staff callers per access matrix', async () => {
    // 1. Unauthenticated rejected across all callables
    await signOutClient();
    await assertHttpsError(callFn('previewNextNumbers', {}), 'unauthenticated');
    await assertHttpsError(callFn('claimCustomerAccess', {}), 'unauthenticated');
    await assertHttpsError(callFn('moveOrderStage', { orderId: 'ORD-1', targetStageId: 'stg-cutting' }), 'unauthenticated');
    await assertHttpsError(callFn('sendCustomerMessage', { orderId: 'ORD-1', message: 'hi' }), 'unauthenticated');

    // Seed an order as Admin for staff restriction test
    await signInAsAdmin();
    const created = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });

    // 2. Staff blocked from EVERY admin-only callable (and new-customer creation)
    await signInAsStaff();
    const adminOnlyCalls = [
      ['createOrder', { customerMode: 'new', partyName: 'Rogue Party', customerPhone: '9988776655', productTypes: ['T-shirt'], dueDate: futureDate(5), sizeGrid: { half: { 40: 5 }, full: {} } }],
      ['deleteOrder', { orderId: created.orderId }],
      ['rebuildCustomerProjections', {}],
      ['addCuttingTable', { name: 'Table X' }],
      ['renameCuttingTable', { tableId: 'tbl-01', name: 'T1X' }],
      ['toggleCuttingTableActive', { tableId: 'tbl-01', isActive: false }],
      ['setCuttingTableStatus', { tableId: 'tbl-01', status: 'Maintenance' }],
      ['addWorkflowStage', { name: 'QC Extra' }],
      ['renameWorkflowStage', { stageId: 'stg-printing', name: 'Print X' }],
      ['moveWorkflowStageOrder', { stageId: 'stg-printing', direction: 'up' }],
      ['deleteWorkflowStage', { stageId: 'stg-printing' }],
      ['resetWorkflowStages', {}],
      ['addCustomer', { name: 'Test', contactPerson: 'Test', phone: '9988776655' }],
      ['updateCustomer', { customerId: 'cust-1', patch: { city: 'Delhi' } }],
      ['createStaffAccount', { name: 'New', email: 'new@test.com', authRole: 'staff', role: 'Tailor', department: 'Sewing & Finishing', shift: 'General (09:00 - 18:00)' }],
      ['updateStaffAccount', { staffId: 'stf-staff', patch: { status: 'On Leave' } }],
      ['updateFactorySettings', { unitCode: 'AP-02' }],
      ['updateGarmentSizes', { garmentSizes: ['40', '38'] }],
      ['markMessageReviewed', { messageId: 'msg-1' }],
    ];

    for (const [fnName, payload] of adminOnlyCalls) {
      await assertHttpsError(callFn(fnName, payload), 'permission-denied');
    }

    // Staff cannot modify assignedStaffId or admin booking metadata via updateOrder
    await assertHttpsError(
      callFn('updateOrder', {
        orderId: created.orderId,
        patch: { assignedStaffId: 'stf-admin' },
      }),
      'permission-denied'
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId: created.orderId,
        patch: { dueDate: futureDate(12) },
      }),
      'permission-denied'
    );

    // Staff CAN update operational notes/attentionFlag & echo existing assignedStaffId
    await callFn('updateOrder', {
      orderId: created.orderId,
      patch: {
        assignedStaffId: '',
        internalNotes: 'Fabric batch checked',
        attentionFlag: true,
        attentionReason: 'Check collar trim',
      },
    });
    const ordSnap = await adminDb.collection('orders').doc(created.orderId).get();
    assert.equal(ordSnap.data().internalNotes, 'Fabric batch checked');
    assert.equal(ordSnap.data().attentionFlag, true);

    // 3. Customer blocked from all factory callables
    const custUser = await adminAuth.createUser({ uid: 'uid-cust-rbac', phoneNumber: '+919900112233' });
    await adminAuth.setCustomUserClaims(custUser.uid, { role: 'customer', customerId: 'cust-1' });
    const custToken = await (await import('./helpers.mjs')).signInAsUid(custUser.uid).then((u) => u.getIdToken(true));

    await assertHttpsError(callFnWithIdToken('moveOrderStage', { orderId: created.orderId, targetStageId: 'stg-cutting' }, custToken), 'permission-denied');
    await assertHttpsError(callFnWithIdToken('assignCuttingTable', { orderId: created.orderId, tableId: 'tbl-01' }, custToken), 'permission-denied');
    await assertHttpsError(callFnWithIdToken('updateOrder', { orderId: created.orderId, patch: { customerNote: 'hack' } }, custToken), 'permission-denied');
    await assertHttpsError(callFnWithIdToken('markOrderDispatched', { orderId: created.orderId }, custToken), 'permission-denied');
    await assertHttpsError(callFnWithIdToken('createStaffAccount', { name: 'Hack', email: 'hack@test.com', authRole: 'admin', role: 'Admin', department: 'Management', shift: 'General (09:00 - 18:00)' }, custToken), 'permission-denied');
  });

  it('enforces granular staff permissions, immediate revocation on cached JWT, admin creation, and audit logging', async () => {
    // 1. Default staff can preview numbers, create order for existing customer, and advance production
    await signInAsStaff();
    const staffUser = getClients().clientAuth.currentUser;
    const cachedStaffToken = await staffUser.getIdToken();

    const preview = await callFn('previewNextNumbers', {});
    assert.ok(preview.nextOrderNumber.startsWith('ORD-'));

    const staffCreated = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });
    assert.ok(staffCreated.orderId);

    // Advance forward (stg-order-paper -> stg-cutting) succeeds with default production.advance
    await callFn('moveOrderStage', { orderId: staffCreated.orderId, targetStageId: 'stg-cutting' });

    // Reverse backward (stg-cutting -> stg-order-paper) fails without production.reverse
    await assertHttpsError(
      callFn('moveOrderStage', { orderId: staffCreated.orderId, targetStageId: 'stg-order-paper' }),
      'permission-denied'
    );

    // Staff cannot promote themselves or modify their own/others' permissions
    await assertHttpsError(
      callFn('updateStaffAccount', { staffId: 'stf-staff', patch: { authRole: 'admin' } }),
      'permission-denied'
    );
    await assertHttpsError(
      callFn('updateStaffAccount', { staffId: 'stf-staff', patch: { permissions: ['production.reverse'] } }),
      'permission-denied'
    );

    // 2. Admin revokes orders.create and dispatch.complete, grants production.reverse -> enforced immediately even on cached JWT
    await signInAsAdmin();
    await callFn('updateStaffAccount', {
      staffId: 'stf-staff',
      patch: {
        permissions: ['orders.view', 'orders.edit', 'production.view', 'production.advance', 'production.reverse'],
        modules: ['overview', 'orders', 'production'],
      },
    });

    // Cached staff JWT immediately sees revoked orders.create and dispatch.complete
    await assertHttpsError(
      callFnWithIdToken(
        'createOrder',
        {
          customerMode: 'existing',
          customerId: 'cust-1',
          productTypes: ['T-shirt'],
          dueDate: futureDate(6),
          sizeGrid: { half: { 40: 5 }, full: {} },
        },
        cachedStaffToken
      ),
      'permission-denied'
    );
    await assertHttpsError(
      callFnWithIdToken('markOrderDispatched', { orderId: staffCreated.orderId }, cachedStaffToken),
      'permission-denied'
    );

    // Cached staff JWT immediately receives granted production.reverse
    await callFnWithIdToken(
      'moveOrderStage',
      { orderId: staffCreated.orderId, targetStageId: 'stg-order-paper' },
      cachedStaffToken
    );

    // 3. Admin can create a second admin account & audit logs capture permission/admin changes
    const secondAdmin = await callFn('createStaffAccount', {
      name: 'Second Admin',
      email: 'admin2@athelitpro.test',
      authRole: 'admin',
      role: 'Operations Director',
      department: 'Management',
      shift: 'General (09:00 - 18:00)',
    });
    assert.ok(secondAdmin.staffId);
    const secondAdminRec = await adminAuth.getUser(secondAdmin.uid);
    assert.equal(secondAdminRec.customClaims?.role, 'admin');

    const permAudits = await adminDb
      .collection('auditLogs')
      .where('actionType', '==', 'staff_permissions_updated')
      .get();
    assert.ok(permAudits.size >= 1);
  });

  it('handles Phone Auth claimCustomerAccess, sendCustomerMessage, markMessageReviewed & portal disablement revocation', async () => {
    await signInAsAdmin();
    const o1 = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 15 }, full: {} },
    });

    // 1. Unknown phone number returns generic not-found error
    const unknownAuth = await signInWithEmulatorPhone('+919999900000');
    await assertHttpsError(callFnWithIdToken('claimCustomerAccess', {}, unknownAuth.idToken), 'not-found');

    // 2. Disabled portal customer rejected
    const disabledAuth = await signInWithEmulatorPhone('+919820422222');
    await assertHttpsError(callFnWithIdToken('claimCustomerAccess', {}, disabledAuth.idToken), 'permission-denied');

    // 3. Enabled customer (+91 98204 11290 -> cust-1) claims access
    const phoneAuth1 = await signInWithEmulatorPhone('+919820411290');
    const claimed = await callFnWithIdToken('claimCustomerAccess', {}, phoneAuth1.idToken);
    assert.equal(claimed.customerId, 'cust-1');
    assert.equal(claimed.customerName, 'Apex Athletics FC');

    // Refresh token by signing in again as same uid (custom token preserves custom claims)
    const custUser = await (await import('./helpers.mjs')).signInAsUid(phoneAuth1.uid);
    const idTokenResult = await custUser.getIdTokenResult(true);
    assert.equal(idTokenResult.claims.role, 'customer');
    assert.equal(idTokenResult.claims.customerId, 'cust-1');

    // Another UID trying to claim same customer record while already bound is rejected
    const otherUid = await adminAuth.createUser({ uid: 'uid-attacker', phoneNumber: '+919820411290' }).catch(() => null);
    if (otherUid) {
      const attackerToken = await (await import('./helpers.mjs')).signInAsUid(otherUid.uid).then((u) => u.getIdToken(true));
      await assertHttpsError(callFnWithIdToken('claimCustomerAccess', {}, attackerToken), 'permission-denied');
    }

    // Re-sign in as cust-1 and send customer message
    await (await import('./helpers.mjs')).signInAsUid(phoneAuth1.uid);
    const msgRes = await callFn('sendCustomerMessage', {
      orderId: o1.orderId,
      message: 'Please prioritize size 40 jerseys first.',
    });
    assert.ok(msgRes.messageId);

    const msgSnap = (await adminDb.collection('customerMessages').doc(msgRes.messageId).get()).data();
    assert.equal(msgSnap.customerId, 'cust-1');
    assert.equal(msgSnap.status, 'new');

    // Admin marks message reviewed + writes audit log
    await signInAsAdmin();
    const auditBefore = await countAuditLogs();
    const revRes = await callFn('markMessageReviewed', { messageId: msgRes.messageId });
    assert.equal(revRes.status, 'reviewed');
    assert.equal(await countAuditLogs(), auditBefore + 1);

    // Admin disables cust-1 portal -> clears custom claims and revokes refresh tokens
    await callFn('updateCustomer', {
      customerId: 'cust-1',
      patch: { portalEnabled: false },
    });
    const updatedUserRecord = await adminAuth.getUser(phoneAuth1.uid);
    assert.deepEqual(updatedUserRecord.customClaims || {}, {});
    assert.ok(updatedUserRecord.tokensValidAfterTime);
  });

  it('creates/updates staff accounts with custom claims + token revocation and rolls back on duplicate customer/settings checks', async () => {
    await signInAsAdmin();
    const auditBefore = await countAuditLogs();

    // Create staff account
    const createdStaff = await callFn('createStaffAccount', {
      name: 'Priya Sharma',
      email: 'priya@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Sublimation Designer',
      department: 'Design & Printing',
      shift: 'General (09:00 - 18:00)',
    });
    assert.ok(createdStaff.staffId.startsWith('stf-'));
    let userRec = await adminAuth.getUser(createdStaff.uid);
    assert.deepEqual(userRec.customClaims, { role: 'staff', staffId: createdStaff.staffId });

    // Promote staff -> admin via updateStaffAccount -> updates claims & revokes refresh tokens
    await callFn('updateStaffAccount', {
      staffId: createdStaff.staffId,
      patch: { authRole: 'admin', status: 'Active' },
    });
    userRec = await adminAuth.getUser(createdStaff.uid);
    assert.deepEqual(userRec.customClaims, { role: 'admin', staffId: createdStaff.staffId });
    assert.ok(userRec.tokensValidAfterTime);

    // Customer duplicate phone rejected
    await assertHttpsError(
      callFn('addCustomer', {
        name: 'Dup Cust',
        contactPerson: 'Dup',
        phone: '9820411290',
      }),
      'already-exists'
    );

    // Settings & garment sizes
    await callFn('updateFactorySettings', {
      factoryName: 'AthleitPRO Unit 2',
      dailyCapacityUnits: 1200,
    });
    await callFn('updateGarmentSizes', {
      garmentSizes: ['XXL', 'XL', 'L', 'M', 'S'],
    });
    // Reject duplicate garment size
    await assertHttpsError(
      callFn('updateGarmentSizes', { garmentSizes: ['M', 'm'] }),
      'invalid-argument'
    );

    const settingsData = (await adminDb.collection('factorySettings').doc('default').get()).data();
    assert.equal(settingsData.factoryName, 'AthleitPRO Unit 2');
    assert.deepEqual(settingsData.garmentSizes, ['XXL', 'XL', 'L', 'M', 'S']);

    // Every mutating call wrote an audit log with server-verified actorStaffId
    assert.equal(await countAuditLogs(), auditBefore + 4);
    const auditsSnap = await adminDb.collection('auditLogs').get();
    for (const d of auditsSnap.docs) {
      assert.equal(d.data().actorStaffId, 'stf-admin');
    }
  });

  it('enforces disabled staff rejection, last-admin/self protection, resendStaffPasswordSetupEmail, customer sync, unlinkCustomerLogin, and message rate limits', async () => {
    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });

    // 1. Last active admin cannot be demoted or disabled, and caller cannot disable/demote self
    await assertHttpsError(
      callFn('updateStaffAccount', { staffId: 'stf-admin', patch: { authRole: 'staff' } }),
      'failed-precondition'
    );
    await assertHttpsError(
      callFn('updateStaffAccount', { staffId: 'stf-admin', patch: { disabled: true } }),
      'failed-precondition'
    );

    // 2. Capture active staff ID token, then disable staff account -> cached JWT rejected by resolveStaffActor
    await signInAsStaff();
    const staffIdToken = await getClients().clientAuth.currentUser.getIdToken();
    await signInAsAdmin();
    await callFn('updateStaffAccount', {
      staffId: 'stf-staff',
      patch: { disabled: true, status: 'Off Shift' },
    });
    const staffRec = await adminAuth.getUser('uid-staff');
    assert.equal(staffRec.disabled, true);

    await assertHttpsError(
      callFnWithIdToken(
        'moveOrderStage',
        { orderId: ord.orderId, targetStageId: 'stg-cutting' },
        staffIdToken
      ),
      'permission-denied'
    );
    await assert.rejects(signInAsStaff(), (err) => String(err.code || '').includes('auth/user-disabled'));

    // 3. Re-enable staff and test resendStaffPasswordSetupEmail
    await signInAsAdmin();
    await callFn('updateStaffAccount', {
      staffId: 'stf-staff',
      patch: { disabled: false, status: 'Active' },
    });
    const setupRes = await callFn('resendStaffPasswordSetupEmail', { staffId: 'stf-staff' });
    assert.equal(setupRes.staffId, 'stf-staff');
    assert.equal(typeof setupRes.sent, 'boolean');

    // 4. updateCustomer propagates customerName/customerPhone to active orders & customerOrders
    await callFn('updateCustomer', {
      customerId: 'cust-1',
      patch: { name: 'Apex Pro Athletics', phone: '+91 98204 99999' },
    });
    const syncedOrd = (await adminDb.collection('orders').doc(ord.orderId).get()).data();
    const syncedProj = (await adminDb.collection('customerOrders').doc(ord.orderId).get()).data();
    assert.equal(syncedOrd.customerName, 'Apex Pro Athletics');
    assert.equal(syncedOrd.customerPhone, '+91 98204 99999');
    assert.equal(syncedProj.customerName, 'Apex Pro Athletics');

    // 5. Claim customer access -> verify sendCustomerMessage rate limit -> unlinkCustomerLogin
    const phoneAuth = await signInWithEmulatorPhone('+919820499999');
    await callFnWithIdToken('claimCustomerAccess', {}, phoneAuth.idToken);
    const custUser = await (await import('./helpers.mjs')).signInAsUid(phoneAuth.uid);
    const custToken = await custUser.getIdToken(true);

    for (let i = 0; i < 5; i += 1) {
      await callFnWithIdToken(
        'sendCustomerMessage',
        { orderId: ord.orderId, message: `Rate check #${i + 1}` },
        custToken
      );
    }
    await assertHttpsError(
      callFnWithIdToken(
        'sendCustomerMessage',
        { orderId: ord.orderId, message: '6th message within 60s should fail' },
        custToken
      ),
      'resource-exhausted'
    );

    await signInAsAdmin();
    await callFn('unlinkCustomerLogin', { customerId: 'cust-1' });
    const unlinkedDoc = (await adminDb.collection('customers').doc('cust-1').get()).data();
    assert.equal(unlinkedDoc.authUid, null);
    const unlinkedAuthRec = await adminAuth.getUser(phoneAuth.uid);
    assert.deepEqual(unlinkedAuthRec.customClaims || {}, {});
  });
});
