import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import {
  adminDb,
  assertHttpsError,
  callFn,
  clearAllEmulators,
  countAuditLogs,
  seedBaseline,
  signInAsAdmin,
  signInAsStaff,
  storageFileExists,
  teardownClients,
  uploadOrderTestFile,
} from './helpers.mjs';

const ALLOWED_PROJECTION_KEYS = new Set([
  'id',
  'orderNumber',
  'customerId',
  'customerName',
  'title',
  'productType',
  'productTypes',
  'dueDate',
  'createdAt',
  'updatedAt',
  'stageId',
  'currentStageStatus',
  'stageHistory',
  'totalQty',
  'items',
  'customerNote',
  'status',
  'dispatchedAt',
]);

const FORBIDDEN_CUSTOMER_KEYS = new Set([
  'billNo',
  'billNumber',
  'internalNotes',
  'attentionFlag',
  'attentionReason',
  'designer',
  'cuttingMaster',
  'assignedStaffId',
  'cuttingTableId',
  'cuttingStatus',
  'designImage',
  'images',
  'documents',
  'customerPhone',
]);

function assertStrictCustomerProjection(projDoc, expectedStatus) {
  const keys = Object.keys(projDoc);
  for (const k of keys) {
    assert.ok(ALLOWED_PROJECTION_KEYS.has(k), `Unexpected key on customerOrders: ${k}`);
    assert.ok(!FORBIDDEN_CUSTOMER_KEYS.has(k), `Forbidden factory key leaked: ${k}`);
  }
  assert.equal(keys.length, ALLOWED_PROJECTION_KEYS.size);
  assert.equal(projDoc.status, expectedStatus);
  if (expectedStatus === 'active') {
    assert.equal(projDoc.dispatchedAt, null);
  } else {
    assert.ok(typeof projDoc.dispatchedAt === 'string' && projDoc.dispatchedAt.length > 0);
  }
  for (const h of projDoc.stageHistory || []) {
    assert.deepEqual(Object.keys(h).sort(), ['completedAt', 'stageId', 'stageName']);
  }
  for (const item of projDoc.items || []) {
    assert.deepEqual(
      Object.keys(item).sort(),
      ['name', 'productType', 'qty', 'sizeGrid', 'sku', 'specs']
    );
  }
}

function futureIstDate(daysAhead = 5) {
  const d = new Date(Date.now() + daysAhead * 86400000);
  return d.toISOString().slice(0, 10);
}

describe('Orders Lifecycle, Counters, Attachments & Projections', () => {
  beforeEach(async () => {
    await clearAllEmulators();
    await seedBaseline();
  });

  after(async () => {
    await teardownClients();
  });

  it('previewNextNumbers and createOrder skip collisions across both orders and archivedOrders', async () => {
    await signInAsAdmin();

    // Seed ORD-2401 + AP-1081 in archivedOrders and ORD-2402 + AP-1082 in orders
    await adminDb.collection('archivedOrders').doc('ORD-2401').set({
      id: 'ORD-2401',
      orderId: 'ORD-2401',
      orderNumber: 'ORD-2401',
      billNo: 'AP-1081',
      billNumber: 'AP-1081',
      customerId: 'cust-1',
      customerName: 'Apex Athletics FC',
      dispatchedAt: new Date().toISOString(),
    });
    await adminDb.collection('orders').doc('ORD-2402').set({
      id: 'ORD-2402',
      orderNumber: 'ORD-2402',
      billNo: 'AP-1082',
      customerId: 'cust-1',
      customerName: 'Apex Athletics FC',
      stageId: 'stg-order-paper',
      totalQty: 10,
    });

    const preview = await callFn('previewNextNumbers', {});
    assert.equal(preview.nextOrderNumber, 'ORD-2403');
    assert.equal(preview.nextBillNumber, 'AP-1083');

    const auditBefore = await countAuditLogs();
    const res = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt', 'Shorts'],
      dueDate: futureIstDate(10),
      sizeGrid: {
        half: { 38: 15, 40: 10 },
        full: { 42: 5 },
      },
      internalNotes: 'Factory internal spec note - must stay private',
    });

    assert.equal(res.orderId, 'ORD-2403');
    assert.equal(res.billNo, 'AP-1083');
    assert.equal(res.customerId, 'cust-1');

    const orderSnap = await adminDb.collection('orders').doc('ORD-2403').get();
    assert.ok(orderSnap.exists);
    assert.equal(orderSnap.data().totalQty, 30);
    assert.equal(orderSnap.data().priority, 'Normal');
    assert.equal(orderSnap.data().stageId, 'stg-order-paper');
    assert.equal(orderSnap.data().currentStageStatus, 'pending');
    assert.deepEqual(orderSnap.data().stageHistory, []);

    const projSnap = await adminDb.collection('customerOrders').doc('ORD-2403').get();
    assert.ok(projSnap.exists);
    assertStrictCustomerProjection(projSnap.data(), 'active');
    assert.equal(projSnap.data().totalQty, 30);

    // Duplicate explicit orderNumber against archivedOrders is rejected
    await assertHttpsError(
      callFn('createOrder', {
        orderNumber: 'ORD-2401',
        customerMode: 'existing',
        customerId: 'cust-1',
        productTypes: ['T-shirt'],
        dueDate: futureIstDate(5),
        sizeGrid: { half: { 40: 5 }, full: {} },
      }),
      'already-exists'
    );

    assert.equal(await countAuditLogs(), auditBefore + 1);
  });

  it('createOrder with new party requires valid 10-digit phone and rejects duplicates', async () => {
    await signInAsAdmin();

    // Missing phone rejected
    await assertHttpsError(
      callFn('createOrder', {
        customerMode: 'new',
        partyName: 'No Phone Club',
        productTypes: ['T-shirt'],
        dueDate: futureIstDate(5),
        sizeGrid: { half: { 40: 12 }, full: {} },
      }),
      'invalid-argument'
    );

    // Duplicate phone with cust-1 (+91 98204 11290) rejected
    await assertHttpsError(
      callFn('createOrder', {
        customerMode: 'new',
        partyName: 'Duplicate Phone Club',
        customerPhone: '9820411290',
        productTypes: ['T-shirt'],
        dueDate: futureIstDate(5),
        sizeGrid: { half: { 40: 12 }, full: {} },
      }),
      'already-exists'
    );

    // Valid new party creates both customer + order + projection atomically
    const res = await callFn('createOrder', {
      customerMode: 'new',
      partyName: 'Titans Running Club',
      contactPerson: 'Rohan Desai',
      customerPhone: '+91 98765 43210',
      customerCity: 'Bengaluru, KA',
      customerSegment: 'Sports Academy',
      productTypes: ['Tracks'],
      dueDate: futureIstDate(0), // <= today + 1 => Urgent
      sizeGrid: { half: {}, full: { 40: 25 } },
    });

    const newCustSnap = await adminDb.collection('customers').doc(res.customerId).get();
    assert.ok(newCustSnap.exists);
    assert.equal(newCustSnap.data().phoneNormalized, '9876543210');
    assert.equal(newCustSnap.data().portalEnabled, true);

    const ordSnap = await adminDb.collection('orders').doc(res.orderId).get();
    assert.equal(ordSnap.data().priority, 'Urgent');
  });

  it('validates attachments strictly and cleans up removed/deleted Storage files', async () => {
    await signInAsAdmin();

    const { nextOrderNumber } = await callFn('previewNextNumbers', {});
    const created = await callFn('createOrder', {
      orderNumber: nextOrderNumber,
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureIstDate(7),
      sizeGrid: { half: { 38: 10 }, full: {} },
    });
    const orderId = created.orderId;

    // 1. Reject base64 data: URL (both lowercase and uppercase) and javascript: / external URLs
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: { designImage: 'data:image/png;base64,AAAA' },
      }),
      'invalid-argument'
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: { designImage: 'DATA:image/png;base64,AAAA' },
      }),
      'invalid-argument'
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: { designImage: 'javascript:alert(1)' },
      }),
      'invalid-argument'
    );
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: { designImage: 'https://evil.example.com/payload.png' },
      }),
      'invalid-argument'
    );

    // 2. Reject wrong order Storage prefix
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: {
          images: [
            {
              imageId: 'img-1',
              label: 'Wrong Path',
              mimeType: 'image/png',
              storagePath: 'orders/ORD-OTHER/images/img-1.png',
              url: 'https://example.com/fake.png',
            },
          ],
        },
      }),
      'invalid-argument'
    );

    // 3. Reject missing Storage object
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: {
          images: [
            {
              imageId: 'img-missing',
              label: 'Missing',
              mimeType: 'image/png',
              storagePath: `orders/${orderId}/images/missing.png`,
              url: `http://127.0.0.1:9199/v0/b/demo-athelitpro.appspot.com/o/${encodeURIComponent(`orders/${orderId}/images/missing.png`)}?alt=media`,
            },
          ],
        },
      }),
      'failed-precondition'
    );

    // 4. Reject invalid MIME type (e.g., text/plain uploaded to images path)
    const badPath = `orders/${orderId}/images/bad.txt`;
    const badUrl = await uploadOrderTestFile(badPath, 'text/plain', 32);
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: {
          images: [
            {
              imageId: 'img-bad',
              label: 'Bad Mime',
              mimeType: 'image/png',
              storagePath: badPath,
              url: badUrl,
            },
          ],
        },
      }),
      'invalid-argument'
    );

    // 5. Reject oversized PDF (> 10 MB)
    const bigPdfPath = `orders/${orderId}/documents/too-big.pdf`;
    const bigPdfUrl = await uploadOrderTestFile(bigPdfPath, 'application/pdf', 10 * 1024 * 1024 + 128);
    await assertHttpsError(
      callFn('updateOrder', {
        orderId,
        patch: {
          documents: [
            {
              documentId: 'doc-big',
              fileName: 'too-big.pdf',
              fileSize: 100,
              mimeType: 'application/pdf',
              storagePath: bigPdfPath,
              url: bigPdfUrl,
            },
          ],
        },
      }),
      'invalid-argument'
    );

    // 6. Upload valid PNG + PDF and attach via updateOrder
    const img1Path = `orders/${orderId}/images/front.png`;
    const img2Path = `orders/${orderId}/images/back.webp`;
    const doc1Path = `orders/${orderId}/documents/spec.pdf`;
    const img1Url = await uploadOrderTestFile(img1Path, 'image/png', 128);
    const img2Url = await uploadOrderTestFile(img2Path, 'image/webp', 128);
    const doc1Url = await uploadOrderTestFile(doc1Path, 'application/pdf', 256);

    await callFn('updateOrder', {
      orderId,
      patch: {
        images: [
          { imageId: 'i1', label: 'Front', storagePath: img1Path, url: img1Url },
          { imageId: 'i2', label: 'Back', storagePath: img2Path, url: img2Url },
        ],
        documents: [
          { documentId: 'd1', fileName: 'spec.pdf', storagePath: doc1Path, url: doc1Url },
        ],
      },
    });

    assert.equal(await storageFileExists(img1Path), true);
    assert.equal(await storageFileExists(img2Path), true);
    assert.equal(await storageFileExists(doc1Path), true);

    // Customer projection MUST NOT expose images or documents
    const proj = (await adminDb.collection('customerOrders').doc(orderId).get()).data();
    assertStrictCustomerProjection(proj, 'active');

    // Remove img2Path via updateOrder -> should delete img2Path from Storage, keep img1Path
    await callFn('updateOrder', {
      orderId,
      patch: {
        images: [{ imageId: 'i1', label: 'Front', storagePath: img1Path, url: img1Url }],
      },
    });
    assert.equal(await storageFileExists(img2Path), false);
    assert.equal(await storageFileExists(img1Path), true);

    // deleteOrder -> removes Firestore orders + customerOrders + remaining Storage files + writes audit
    const auditBefore = await countAuditLogs();
    await callFn('deleteOrder', { orderId });
    assert.equal((await adminDb.collection('orders').doc(orderId).get()).exists, false);
    assert.equal((await adminDb.collection('customerOrders').doc(orderId).get()).exists, false);
    assert.equal(await storageFileExists(img1Path), false);
    assert.equal(await storageFileExists(doc1Path), false);
    assert.equal(await countAuditLogs(), auditBefore + 1);
  });

  it('moveOrderStage and markOrderDispatched enforce final stage, IST archive keys, table release & projection sync', async () => {
    await signInAsAdmin();
    const created = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['Jacket'],
      dueDate: futureIstDate(4),
      sizeGrid: { half: {}, full: { 42: 20 } },
    });
    const orderId = created.orderId;

    // Cannot dispatch while in stg-order-paper
    await assertHttpsError(callFn('markOrderDispatched', { orderId }), 'failed-precondition');

    // Staff moves order into Cutting -> cuttingQueue initialized
    await signInAsStaff();
    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-cutting' });
    let ord = (await adminDb.collection('orders').doc(orderId).get()).data();
    assert.equal(ord.stageId, 'stg-cutting');
    assert.equal(ord.currentStageStatus, 'pending');
    assert.equal(ord.cuttingStatus, 'Pending');
    assert.equal(ord.customerNote, 'Order moved to Cutting stage.');
    assert.equal(ord.stageHistory.length, 1);

    // Staff cannot skip stages directly to Despatch without production.override
    await callFn('assignCuttingTable', { orderId, tableId: 'tbl-01' });
    await assertHttpsError(
      callFn('moveOrderStage', { orderId, targetStageId: 'stg-despatch' }),
      'failed-precondition'
    );

    // Admin (with override) moves out of Cutting via moveOrderStage -> releases table!
    await signInAsAdmin();
    await callFn('moveOrderStage', {
      orderId,
      targetStageId: 'stg-ready-for-despatch',
      overrideReason: 'Fast-forward to Ready For Despatch',
    });
    // Ready For Despatch does NOT allow markOrderDispatched
    await assertHttpsError(callFn('markOrderDispatched', { orderId }), 'failed-precondition');

    await callFn('moveOrderStage', { orderId, targetStageId: 'stg-despatch' });

    ord = (await adminDb.collection('orders').doc(orderId).get()).data();
    assert.equal(ord.stageId, 'stg-despatch');
    assert.equal(ord.cuttingTableId, null);
    const tbl1 = (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data();
    assert.equal(tbl1.status, 'Available');
    assert.equal(tbl1.assignedOrderId, null);

    // Partial dispatch payload rejected
    await assertHttpsError(
      callFn('markOrderDispatched', { orderId, partialQty: 5 }),
      'invalid-argument'
    );

    // Dispatch from final Despatch stage
    await signInAsStaff();
    const auditBefore = await countAuditLogs();
    const dispatchRes = await callFn('markOrderDispatched', { orderId });
    assert.equal(dispatchRes.orderId, orderId);
    assert.match(dispatchRes.dispatchDateKey, /^\d{4}-\d{2}-\d{2}$/);

    // Verify orders deleted, archivedOrders written with IST keys & customerPhone, customerOrders updated
    assert.equal((await adminDb.collection('orders').doc(orderId).get()).exists, false);
    const archSnap = await adminDb.collection('archivedOrders').doc(orderId).get();
    assert.ok(archSnap.exists);
    const arch = archSnap.data();
    assert.equal(arch.isDispatched, true);
    assert.equal(arch.customerPhone, '+91 98204 11290');
    assert.equal(arch.dispatchDateKey, dispatchRes.dispatchDateKey);
    assert.equal(typeof arch.dispatchYear, 'number');
    assert.ok(arch.dispatchMonth >= 0 && arch.dispatchMonth <= 11);
    assert.equal(arch.dispatchedByStaffId, 'stf-staff');

    const projSnap = await adminDb.collection('customerOrders').doc(orderId).get();
    assert.ok(projSnap.exists);
    assertStrictCustomerProjection(projSnap.data(), 'dispatched');
    assert.equal(await countAuditLogs(), auditBefore + 1);

    // Admin can rebuild customerOrders projections safely
    await signInAsAdmin();
    await adminDb.collection('customerOrders').doc(orderId).delete();
    const rebuilt = await callFn('rebuildCustomerProjections', { orderId });
    assert.equal(rebuilt.rebuiltCount, 1);
    const restoredProj = (await adminDb.collection('customerOrders').doc(orderId).get()).data();
    assertStrictCustomerProjection(restoredProj, 'dispatched');
  });

  it('createOrder idempotencyKey prevents duplicate order creation on retry', async () => {
    await signInAsAdmin();
    const key = `idem-order-${Date.now()}`;
    const payload = {
      idempotencyKey: key,
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureIstDate(8),
      sizeGrid: { half: { 40: 14 }, full: {} },
    };

    const first = await callFn('createOrder', payload);
    const second = await callFn('createOrder', payload);

    assert.equal(second.orderId, first.orderId);
    assert.equal(second.billNo, first.billNo);
    const allOrders = await adminDb.collection('orders').get();
    assert.equal(allOrders.size, 1);
  });

  it('allocates ORD-1/AP-1 and ORD-2/AP-2 atomically under concurrent createOrder calls when counters start at 0', async () => {
    await signInAsAdmin();
    await adminDb.collection('factorySettings').doc('counters').set({
      lastOrderNumber: 0,
      lastBillNumber: 0,
      updatedAt: new Date().toISOString(),
    });

    const preview = await callFn('previewNextNumbers');
    assert.equal(preview.nextOrderNumber, 'ORD-1');
    assert.equal(preview.nextBillNumber, 'AP-1');

    const [resA, resB] = await Promise.all([
      callFn('createOrder', {
        customerMode: 'existing',
        customerId: 'cust-1',
        productTypes: ['T-shirt'],
        dueDate: futureIstDate(5),
        sizeGrid: { half: { 40: 10 }, full: {} },
      }),
      callFn('createOrder', {
        customerMode: 'existing',
        customerId: 'cust-1',
        productTypes: ['Tracks'],
        dueDate: futureIstDate(6),
        sizeGrid: { half: {}, full: { 38: 12 } },
      }),
    ]);

    const orderIds = [resA.orderId, resB.orderId].sort();
    const billNos = [resA.billNo, resB.billNo].sort();
    assert.deepEqual(orderIds, ['ORD-1', 'ORD-2']);
    assert.deepEqual(billNos, ['AP-1', 'AP-2']);

    const countersSnap = (await adminDb.collection('factorySettings').doc('counters').get()).data();
    assert.equal(countersSnap.lastOrderNumber, 2);
    assert.equal(countersSnap.lastBillNumber, 2);
  });

  it('verifies 13-stage client workflow labels, stage statuses, and workflow versioning across pipeline edits', async () => {
    const stagesSnap = await adminDb.collection('workflowStages').orderBy('orderIndex', 'asc').get();
    const stageNames = stagesSnap.docs.map((d) => d.data().name);
    assert.deepEqual(stageNames, [
      'Order Paper',
      'Cutting',
      'Designing',
      'Export',
      'Printing',
      'Fuzing',
      'Shorting',
      'On Machine',
      'Finishing',
      'Iron',
      'Packaging',
      'Ready For Despatch',
      'Despatch',
    ]);

    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureIstDate(7),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });
    const initialOrd = (await adminDb.collection('orders').doc(ord.orderId).get()).data();
    assert.equal(initialOrd.stageId, 'stg-order-paper');
    assert.equal(initialOrd.currentStageStatus, 'pending');
    assert.equal(initialOrd.workflowVersion, 1);
    assert.equal(initialOrd.workflowStagesSnapshot.length, 13);

    // Update status on Order Paper: pending -> in_progress
    await callFn('moveOrderStage', {
      orderId: ord.orderId,
      targetStageId: 'stg-order-paper',
      targetStageStatus: 'in_progress',
    });
    assert.equal(
      (await adminDb.collection('orders').doc(ord.orderId).get()).data().currentStageStatus,
      'in_progress'
    );

    // Admin adds a custom stage to default pipeline -> bumps workflowVersion to 2, existing order keeps v1 snapshot!
    await callFn('addWorkflowStage', { name: 'Special QC' });
    const settingsDoc = (await adminDb.collection('factorySettings').doc('default').get()).data();
    assert.equal(settingsDoc.workflowVersion, 2);

    const existingAfterEdit = (await adminDb.collection('orders').doc(ord.orderId).get()).data();
    assert.equal(existingAfterEdit.workflowVersion, 1);
    assert.equal(existingAfterEdit.workflowStagesSnapshot.length, 13);
  });

  it('updateOrder enforces dailyCapacityUnits and updates dailyBookingUsage on qty and date changes', async () => {
    await signInAsAdmin();
    await callFn('updateFactorySettings', { dailyCapacityUnits: 50 });

    const day1 = futureIstDate(4);
    const day2 = futureIstDate(5);

    const ordA = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      factoryBookingDate: day1,
      dueDate: futureIstDate(10),
      sizeGrid: { half: { 40: 30 }, full: {} },
    });

    // Updating qty from 30 -> 60 exceeds daily limit 50 on day1
    await assertHttpsError(
      callFn('updateOrder', {
        orderId: ordA.orderId,
        patch: { sizeGrid: { half: { 40: 60 }, full: {} } },
      }),
      'failed-precondition'
    );

    // Updating qty from 30 -> 45 succeeds and updates dailyBookingUsage[day1] to 45
    await callFn('updateOrder', {
      orderId: ordA.orderId,
      patch: { sizeGrid: { half: { 40: 45 }, full: {} } },
    });
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(day1).get()).data().totalPieces,
      45
    );

    // Moving order to day2 with qty 40 updates day1 -> 0 and day2 -> 40
    await callFn('updateOrder', {
      orderId: ordA.orderId,
      patch: {
        factoryBookingDate: day2,
        sizeGrid: { half: { 40: 40 }, full: {} },
      },
    });
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(day1).get()).data().totalPieces,
      0
    );
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(day2).get()).data().totalPieces,
      40
    );
  });

  it('moveOrderStage requires orders.edit or production.advance for same-stage customerNote-only edits', async () => {
    await signInAsAdmin();
    const ord = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      dueDate: futureIstDate(7),
      sizeGrid: { half: { 40: 10 }, full: {} },
    });

    // Restrict staff to read-only permissions (no orders.edit, no production.advance)
    await adminDb.collection('staff').doc('stf-staff').update({
      permissions: ['orders.view', 'production.view'],
    });
    await signInAsStaff();

    await assertHttpsError(
      callFn('moveOrderStage', {
        orderId: ord.orderId,
        targetStageId: 'stg-order-paper',
        customerNote: 'Unauthorized note change',
      }),
      'permission-denied'
    );

    // Grant orders.edit -> same-stage customerNote update succeeds
    await adminDb.collection('staff').doc('stf-staff').update({
      permissions: ['orders.view', 'orders.edit'],
    });
    await callFn('moveOrderStage', {
      orderId: ord.orderId,
      targetStageId: 'stg-order-paper',
      customerNote: 'Authorized note change',
    });
    assert.equal(
      (await adminDb.collection('orders').doc(ord.orderId).get()).data().customerNote,
      'Authorized note change'
    );
  });

  it('end-to-end lifecycle: create, edit, cut, advance, and dispatch', async () => {
    await signInAsAdmin();
    await callFn('updateFactorySettings', { dailyCapacityUnits: 200 });
    const bookingDate = futureIstDate(1);
    const dueDate = futureIstDate(8);

    // 1. Create
    const created = await callFn('createOrder', {
      customerMode: 'existing',
      customerId: 'cust-1',
      productTypes: ['T-shirt'],
      title: 'E2E Lifecycle Jersey',
      factoryBookingDate: bookingDate,
      dueDate,
      sizeGrid: { half: { 40: 20 }, full: {} },
    });
    assert.ok(created.orderId);
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(bookingDate).get()).data().totalPieces,
      20
    );

    // 2. Edit
    await callFn('updateOrder', {
      orderId: created.orderId,
      patch: {
        sizeGrid: { half: { 40: 25, 42: 5 }, full: {} },
        customerNote: 'Updated qty to 30',
      },
    });
    const afterEdit = (await adminDb.collection('orders').doc(created.orderId).get()).data();
    assert.equal(afterEdit.totalQty, 30);
    assert.equal(afterEdit.customerNote, 'Updated qty to 30');
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(bookingDate).get()).data().totalPieces,
      30
    );
    assert.equal(
      (await adminDb.collection('customerOrders').doc(created.orderId).get()).data().totalQty,
      30
    );

    // 3. Cut (move to Cutting -> assign table -> start -> pause -> resume -> complete)
    await callFn('moveOrderStage', {
      orderId: created.orderId,
      targetStageId: 'stg-cutting',
    });
    await callFn('assignCuttingTable', {
      orderId: created.orderId,
      tableId: 'tbl-01',
    });
    await callFn('startCutting', { orderId: created.orderId });
    await callFn('pauseCutting', { orderId: created.orderId });
    await callFn('resumeCutting', { orderId: created.orderId });
    await callFn('completeCutting', { orderId: created.orderId });

    const afterCut = (await adminDb.collection('orders').doc(created.orderId).get()).data();
    assert.equal(afterCut.stageId, 'stg-designing');
    assert.equal(afterCut.cuttingTableId, null);
    assert.equal(
      (await adminDb.collection('cuttingTables').doc('tbl-01').get()).data().status,
      'Available'
    );

    // 4. Advance to final stage
    const remainingStages = [
      'stg-export',
      'stg-printing',
      'stg-fuzing',
      'stg-shorting',
      'stg-on-machine',
      'stg-finishing',
      'stg-iron',
      'stg-packaging',
      'stg-ready-for-despatch',
      'stg-despatch',
    ];
    for (const stgId of remainingStages) {
      await callFn('moveOrderStage', {
        orderId: created.orderId,
        targetStageId: stgId,
      });
    }
    assert.equal(
      (await adminDb.collection('orders').doc(created.orderId).get()).data().stageId,
      'stg-despatch'
    );

    // 5. Dispatch
    const dispatched = await callFn('markOrderDispatched', { orderId: created.orderId });
    assert.equal(dispatched.orderId, created.orderId);
    assert.equal((await adminDb.collection('orders').doc(created.orderId).get()).exists, false);

    const archivedSnap = await adminDb.collection('archivedOrders').doc(created.orderId).get();
    assert.ok(archivedSnap.exists);
    assert.equal(archivedSnap.data().totalQty, 30);
    assert.equal(archivedSnap.data().factoryBookingDate, bookingDate);

    const projSnap = await adminDb.collection('customerOrders').doc(created.orderId).get();
    assertStrictCustomerProjection(projSnap.data(), 'dispatched');

    // Dispatched order remains counted in dailyBookingUsage for its factoryBookingDate
    assert.equal(
      (await adminDb.collection('dailyBookingUsage').doc(bookingDate).get()).data().totalPieces,
      30
    );
  });
});
