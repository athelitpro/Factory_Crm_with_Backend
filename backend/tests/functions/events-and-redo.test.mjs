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

function futureDate(days = 7) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

describe('CRM v2: Whole Event Orders, Media-Only Team Photos, Order-Only Delete & Option B Redo', () => {
  beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseline();
  });

  after(async () => {
    await teardownClients();
  });

  it('creates multi-team event order, derives server totals, enforces team photo-only upload, respects capacity, and archives teams on dispatch', async () => {
    await signInAsAdmin();

    // Update daily limit to verify capacity enforcement across event grand total
    await callFn('updateFactorySettings', { dailyCapacityUnits: 100 });

    const bookingDate = futureDate(0);
    const overLimitTeams = [
      {
        id: 'team-1',
        name: 'Team Over 1',
        productTypes: ['T-shirt'],
        garmentItems: [{ productType: 'T-shirt', sizeGrid: { half: { 40: 60 }, full: {} } }],
      },
      {
        id: 'team-2',
        name: 'Team Over 2',
        productTypes: ['Tracks'],
        garmentItems: [{ productType: 'Tracks', sizeGrid: { half: { 38: 50 }, full: {} } }],
      },
    ];
    await assertHttpsError(
      callFn('createOrder', {
        orderKind: 'event',
        orderNumber: 'EVT-OVER',
        customerMode: 'existing',
        customerId: 'cust-1',
        factoryBookingDate: bookingDate,
        dueDate: futureDate(10),
        teams: overLimitTeams,
      }),
      'failed-precondition'
    );

    // Upload Team 1 photo under orders/EVT-1001/images/
    const t1Path = 'orders/EVT-1001/images/team1-jersey.png';
    const t1Url = await uploadOrderTestFile(t1Path, 'image/png', 160);
    const t1Photo = {
      imageId: 'team1-jersey.png',
      label: 'team1-jersey.png',
      mimeType: 'image/png',
      storagePath: t1Path,
      url: t1Url,
      uploadedAt: new Date().toISOString(),
    };

    const created = await callFn('createOrder', {
      orderKind: 'event',
      orderNumber: 'EVT-1001',
      billNo: 'AP-E101',
      customerMode: 'existing',
      customerId: 'cust-1',
      title: 'Mumbai Cup 2027',
      factoryBookingDate: bookingDate,
      dueDate: futureDate(10),
      orderSpecs: { fabric: 'Dot Knit 180gsm', collar: 'Round' },
      teams: [
        {
          id: 'team-1',
          name: 'Mumbai Strikers',
          productTypes: ['T-shirt', 'Tracks'],
          garmentItems: [
            { productType: 'T-shirt', sizeGrid: { half: { 40: 12, 42: 8 }, full: {} } },
            { productType: 'Tracks', sizeGrid: { half: { 38: 10 }, full: {} } },
          ],
          photo: t1Photo,
        },
        {
          id: 'team-2',
          name: 'Pune Warriors',
          productTypes: ['T-shirt', 'Shorts'],
          garmentItems: [
            { productType: 'T-shirt', sizeGrid: { half: { 40: 10 }, full: { 42: 5 } } },
            { productType: 'Shorts', sizeGrid: { half: { 36: 12 }, full: {} } },
          ],
          photo: null,
        },
        {
          id: 'team-3',
          name: 'Nashik Titans',
          productTypes: ['Jacket'],
          garmentItems: [
            { productType: 'Jacket', sizeGrid: { half: {}, full: { 40: 8 } } },
          ],
          photo: null,
        },
      ],
    });

    assert.equal(created.orderId, 'EVT-1001');
    const saved = (await adminDb.collection('orders').doc('EVT-1001').get()).data();
    assert.equal(saved.orderKind, 'event');
    assert.equal(saved.teamCount, 3);
    assert.equal(saved.totalQty, 65);
    assert.deepEqual(saved.productTypes, ['T-shirt', 'Tracks', 'Shorts', 'Jacket']);
    assert.equal(saved.teams[0].photo.storagePath, t1Path);
    assert.equal(saved.orderSpecs.fabric, 'Dot Knit 180gsm');

    // Customer portal projection includes event metadata cleanly without leaking internal team photos
    const proj = (await adminDb.collection('customerOrders').doc('EVT-1001').get()).data();
    assert.equal(proj.orderKind, 'event');
    assert.equal(proj.teamCount, 3);
    assert.deepEqual(proj.teamNames, ['Mumbai Strikers', 'Pune Warriors', 'Nashik Titans']);
    assert.equal('teams' in proj, false);

    // Designer with orders.media_upload (NO orders.edit) can update Team 2 photo ONLY
    const designer = await callFn('createStaffAccount', {
      name: 'Kira Designer',
      email: 'kira.event@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Designer',
      department: 'Designing',
      shift: 'General (09:00 - 18:00)',
    });

    await signInAsUid(designer.uid);
    const t2Path = 'orders/EVT-1001/images/team2-jersey.png';
    const t2Url = await uploadOrderTestFile(t2Path, 'image/png', 160);
    const t2Photo = {
      imageId: 'team2-jersey.png',
      label: 'team2-jersey.png',
      mimeType: 'image/png',
      storagePath: t2Path,
      url: t2Url,
      uploadedAt: new Date().toISOString(),
    };

    const teamsWithPhotoOnly = saved.teams.map((t) => ({
      id: t.id,
      name: t.name,
      productTypes: t.productTypes,
      garmentItems: t.garmentItems.map((g) => ({
        productType: g.productType,
        sizeGrid: g.sizeGrid,
      })),
      photo: t.id === 'team-2' ? t2Photo : t.photo,
    }));
    await callFn('updateOrder', {
      orderId: 'EVT-1001',
      patch: { teams: teamsWithPhotoOnly },
    });

    // Designer CANNOT rename team or change quantities or orderSpecs
    const teamsWithRename = teamsWithPhotoOnly.map((t) =>
      t.id === 'team-2' ? { ...t, name: 'Hacked Team Name' } : t
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId: 'EVT-1001',
        patch: { teams: teamsWithRename },
      }),
      'permission-denied'
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId: 'EVT-1001',
        patch: { orderSpecs: { fabric: 'Changed' } },
      }),
      'permission-denied'
    );

    // Admin advances event as one single order to final stage and dispatches it
    await signInAsAdmin();
    await callFn('updateOrder', {
      orderId: 'EVT-1001',
      patch: { orderSpecs: { collar: 'Polo', trackFabric1: 'Micro NS' } },
    });
    await callFn('moveOrderStage', { orderId: 'EVT-1001', targetStageId: 'stg-despatch' });
    await callFn('markOrderDispatched', { orderId: 'EVT-1001' });

    const archived = (await adminDb.collection('archivedOrders').doc('EVT-1001').get()).data();
    assert.equal(archived.orderKind, 'event');
    assert.equal(archived.teamCount, 3);
    assert.equal(archived.teams.length, 3);
    assert.equal(archived.teams[1].photo.storagePath, t2Path);
    assert.equal(archived.orderSpecs.trackFabric1, 'Micro NS');
  });

  it('enforces Admin-only order deletion that leaves customer record, mobile number, and other orders intact', async () => {
    await signInAsAdmin();
    const custBefore = (await adminDb.collection('customers').doc('cust-1').get()).data();

    await callFn('createOrder', {
      orderNumber: 'ORD-KEEP-1',
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(6),
      sizeGrid: { half: { 40: 15 }, full: {} },
    });
    await callFn('createOrder', {
      orderKind: 'event',
      orderNumber: 'EVT-DEL-1',
      customerMode: 'existing',
      customerId: 'cust-1',
      dueDate: futureDate(8),
      teams: [
        {
          id: 'team-1',
          name: 'Temp Team',
          productTypes: ['T-shirt'],
          garmentItems: [{ productType: 'T-shirt', sizeGrid: { half: { 40: 10 }, full: {} } }],
        },
      ],
    });

    const orderTaker = await callFn('createStaffAccount', {
      name: 'Maya Order Taker',
      email: 'maya.order@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Order Coordinator',
      department: 'Order',
      shift: 'General (09:00 - 18:00)',
    });

    await signInAsUid(orderTaker.uid);
    await assertHttpsError(callFn('deleteOrder', { orderId: 'EVT-DEL-1' }), 'permission-denied');

    await signInAsAdmin();
    await callFn('deleteOrder', { orderId: 'EVT-DEL-1' });

    assert.equal((await adminDb.collection('orders').doc('EVT-DEL-1').get()).exists, false);
    assert.equal((await adminDb.collection('customerOrders').doc('EVT-DEL-1').get()).exists, false);
    assert.equal((await adminDb.collection('orders').doc('ORD-KEEP-1').get()).exists, true);
    assert.equal((await adminDb.collection('customerOrders').doc('ORD-KEEP-1').get()).exists, true);

    const custAfter = (await adminDb.collection('customers').doc('cust-1').get()).data();
    assert.equal(custAfter.phone, custBefore.phone);
    assert.equal(custAfter.name, custBefore.name);
  });

  it('enforces Option B Redo matrix across Admin, Order Taker, Designer, and Production Lead with stageHistory truncation', async () => {
    await signInAsAdmin();

    const orderTaker = await callFn('createStaffAccount', {
      name: 'Rohan Order',
      email: 'rohan.ot@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Order Coordinator',
      department: 'Order',
      shift: 'General (09:00 - 18:00)',
    });
    const designer = await callFn('createStaffAccount', {
      name: 'Tia Designer',
      email: 'tia.des@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Designer',
      department: 'Designing',
      shift: 'General (09:00 - 18:00)',
    });
    const prodLead = await callFn('createStaffAccount', {
      name: 'Ajay Prod',
      email: 'ajay.prod@athelitpro.test',
      password: 'Password123!',
      authRole: 'staff',
      role: 'Production Lead',
      department: 'Production',
      shift: 'General (09:00 - 18:00)',
    });

    await callFn('createOrder', {
      orderNumber: 'ORD-REDO-1',
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureDate(9),
      sizeGrid: { half: { 40: 20 }, full: {} },
    });

    // Advance sequentially to Fuzing so stageHistory is populated
    for (const stg of ['stg-cutting', 'stg-designing', 'stg-export', 'stg-printing', 'stg-fuzing']) {
      await callFn('moveOrderStage', { orderId: 'ORD-REDO-1', targetStageId: stg });
    }

    // Production Lead & Designer CANNOT reverse from Fuzing
    await signInAsUid(prodLead.uid);
    await assertHttpsError(
      callFn('moveOrderStage', { orderId: 'ORD-REDO-1', targetStageId: 'stg-printing' }),
      'permission-denied'
    );

    await signInAsUid(designer.uid);
    await assertHttpsError(
      callFn('moveOrderStage', { orderId: 'ORD-REDO-1', targetStageId: 'stg-printing' }),
      'permission-denied'
    );

    // Order Taker CAN redo from Fuzing -> Printing across domains with reason
    await signInAsUid(orderTaker.uid);
    await callFn('moveOrderStage', {
      orderId: 'ORD-REDO-1',
      targetStageId: 'stg-printing',
      overrideReason: 'Color mismatch flagged by client',
    });

    let docData = (await adminDb.collection('orders').doc('ORD-REDO-1').get()).data();
    assert.equal(docData.stageId, 'stg-printing');
    assert.deepEqual(
      docData.stageHistory.map((h) => h.stageId),
      ['stg-order-paper', 'stg-cutting', 'stg-designing', 'stg-export']
    );

    // Verify reversed stageApproval log recorded the reason
    const revSnap = await adminDb
      .collection('stageApprovals')
      .where('orderId', '==', 'ORD-REDO-1')
      .where('action', '==', 'reversed')
      .get();
    assert.equal(revSnap.size, 1);
    assert.equal(revSnap.docs[0].data().note, 'Color mismatch flagged by client');
    assert.equal(revSnap.docs[0].data().actorStaffId, orderTaker.staffId);

    // Designer CAN reverse inside domain (Printing -> Export -> Designing), BLOCKED pulling back to Cutting
    await signInAsUid(designer.uid);
    await callFn('moveOrderStage', {
      orderId: 'ORD-REDO-1',
      targetStageId: 'stg-export',
      overrideReason: 'Fix bleed margin',
    });
    await callFn('moveOrderStage', {
      orderId: 'ORD-REDO-1',
      targetStageId: 'stg-designing',
      overrideReason: 'Update collar artwork',
    });
    await assertHttpsError(
      callFn('moveOrderStage', {
        orderId: 'ORD-REDO-1',
        targetStageId: 'stg-cutting',
      }),
      'permission-denied'
    );

    // Admin CAN reverse all the way back to Order Paper, trimming stageHistory to []
    await signInAsAdmin();
    await callFn('moveOrderStage', {
      orderId: 'ORD-REDO-1',
      targetStageId: 'stg-order-paper',
      overrideReason: 'Full order revision',
    });
    docData = (await adminDb.collection('orders').doc('ORD-REDO-1').get()).data();
    assert.equal(docData.stageId, 'stg-order-paper');
    assert.deepEqual(docData.stageHistory, []);
  });
});
