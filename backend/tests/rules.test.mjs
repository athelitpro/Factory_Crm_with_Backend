import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { deleteObject, getBytes, ref, uploadBytes } from 'firebase/storage';

const BACKEND_ROOT = path.resolve(import.meta.dirname, '..');
const FIRESTORE_RULES = fs.readFileSync(path.join(BACKEND_ROOT, 'firestore.rules'), 'utf8');
const STORAGE_RULES = fs.readFileSync(path.join(BACKEND_ROOT, 'storage.rules'), 'utf8');

let testEnv;

function unauthCtx() {
  return testEnv.unauthenticatedContext();
}

function customerCtx(customerId = 'cust-1', uid = `uid-${customerId}`) {
  return testEnv.authenticatedContext(uid, {
    role: 'customer',
    customerId,
  });
}

function staffCtx(staffId = 'stf-1', uid = `uid-${staffId}`) {
  return testEnv.authenticatedContext(uid, {
    role: 'staff',
    staffId,
  });
}

function adminCtx(staffId = 'stf-5', uid = `uid-${staffId}`) {
  return testEnv.authenticatedContext(uid, {
    role: 'admin',
    staffId,
  });
}

async function seedBaselineData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    await setDoc(doc(db, 'workflowStages', 'stg-cutting'), {
      id: 'stg-cutting',
      name: 'Cutting',
      description: 'Fabric layup and cutting',
      orderIndex: 1,
    });

    await setDoc(doc(db, 'factorySettings', 'default'), {
      factoryName: 'AthleitPRO Unit',
      unitCode: 'AP-MUM-01',
      garmentSizes: ['46', '44', '42', '40'],
    });

    await setDoc(doc(db, 'factorySettings', 'counters'), {
      lastOrderNumber: 2401,
      lastBillNumber: 1081,
    });

    await setDoc(doc(db, 'customers', 'cust-1'), {
      id: 'cust-1',
      name: 'Apex Athletics Club',
      phone: '+91 98204 11290',
      phoneNormalized: '9820411290',
      portalEnabled: true,
    });

    await setDoc(doc(db, 'customers', 'cust-disabled'), {
      id: 'cust-disabled',
      name: 'Blocked Sports Club',
      phone: '+91 98204 22222',
      phoneNormalized: '9820422222',
      portalEnabled: false,
    });

    await setDoc(doc(db, 'staff', 'stf-1'), {
      id: 'stf-1',
      uid: 'uid-stf-1',
      name: 'Suresh Patil',
      email: 'staff@example.com',
      authRole: 'staff',
      status: 'Active',
      disabled: false,
      permissions: ['orders.view', 'orders.create', 'orders.edit'],
    });

    await setDoc(doc(db, 'staff', 'stf-readonly'), {
      id: 'stf-readonly',
      uid: 'uid-stf-readonly',
      name: 'Readonly Staff',
      email: 'readonly@example.com',
      authRole: 'staff',
      status: 'Active',
      disabled: false,
      permissions: ['orders.view', 'production.view'],
    });

    await setDoc(doc(db, 'staff', 'stf-designer'), {
      id: 'stf-designer',
      uid: 'uid-stf-designer',
      name: 'Asha Designer',
      email: 'designer@example.com',
      authRole: 'staff',
      department: 'Designing',
      status: 'Active',
      disabled: false,
      permissions: ['orders.view', 'orders.media_upload', 'production.view'],
    });

    await setDoc(doc(db, 'stageApprovals', 'apr-stf1'), {
      id: 'apr-stf1',
      orderId: 'ORD-2401',
      actorStaffId: 'stf-1',
      actorDepartment: 'Cutting',
      stageId: 'stg-cutting',
      stageName: 'Cutting',
      action: 'cutting_completed',
      timestamp: '2026-12-30T06:00:00.000Z',
    });

    await setDoc(doc(db, 'stageApprovals', 'apr-designer'), {
      id: 'apr-designer',
      orderId: 'ORD-2401',
      actorStaffId: 'stf-designer',
      actorDepartment: 'Designing',
      stageId: 'stg-designing',
      stageName: 'Designing',
      action: 'approved_and_moved',
      timestamp: '2026-12-30T06:30:00.000Z',
    });

    await setDoc(doc(db, 'staff', 'stf-disabled'), {
      id: 'stf-disabled',
      uid: 'uid-stf-disabled',
      name: 'Disabled Staff',
      email: 'disabled@example.com',
      authRole: 'staff',
      status: 'Off Shift',
      disabled: true,
      permissions: ['orders.view', 'orders.create', 'orders.edit'],
    });

    await setDoc(doc(db, 'cuttingTables', 'tbl-01'), {
      id: 'tbl-01',
      name: 'Table 01',
      tableNumber: 1,
      isActive: true,
      status: 'Available',
      assignedOrderId: null,
    });

    await setDoc(doc(db, 'orders', 'ORD-2401'), {
      id: 'ORD-2401',
      orderNumber: 'ORD-2401',
      customerId: 'cust-1',
      customerName: 'Apex Athletics Club',
      internalNotes: 'Factory eyes only',
      stageId: 'stg-cutting',
      totalQty: 20,
    });

    await setDoc(doc(db, 'archivedOrders', 'ORD-2400'), {
      id: 'ORD-2400',
      orderId: 'ORD-2400',
      orderNumber: 'ORD-2400',
      customerId: 'cust-1',
      customerName: 'Apex Athletics Club',
      dispatchedAt: '2026-12-16T16:15:00.000Z',
      dispatchYear: 2026,
      dispatchMonth: 11,
      dispatchDateKey: '2026-12-16',
      isDispatched: true,
    });

    await setDoc(doc(db, 'customerOrders', 'ORD-2401'), {
      id: 'ORD-2401',
      orderNumber: 'ORD-2401',
      customerId: 'cust-1',
      customerName: 'Apex Athletics Club',
      title: 'Pro-Dry T-shirt',
      stageId: 'stg-cutting',
      totalQty: 20,
      status: 'active',
      dispatchedAt: null,
    });

    await setDoc(doc(db, 'customerOrders', 'ORD-2402'), {
      id: 'ORD-2402',
      orderNumber: 'ORD-2402',
      customerId: 'cust-2',
      customerName: 'Vanguard Corporate',
      title: 'Corporate Pique',
      stageId: 'stg-sewing',
      totalQty: 450,
      status: 'active',
      dispatchedAt: null,
    });

    await setDoc(doc(db, 'auditLogs', 'aud-101'), {
      auditId: 'aud-101',
      actorStaffId: 'stf-5',
      category: 'Orders',
      actionType: 'order_created',
      timestamp: '2026-12-16T10:00:00.000Z',
    });

    await setDoc(doc(db, 'activityLogs', 'act-101'), {
      id: 'act-101',
      type: 'order_created',
      actor: 'Arjun Menon',
      entityId: 'ORD-2401',
      timestamp: '2026-12-16T10:00:00.000Z',
    });

    await setDoc(doc(db, 'customerOrders', 'ORD-2403'), {
      id: 'ORD-2403',
      orderNumber: 'ORD-2403',
      customerId: 'cust-disabled',
      customerName: 'Blocked Sports Club',
      title: 'Blocked Order',
      stageId: 'stg-cutting',
      totalQty: 50,
      status: 'active',
      dispatchedAt: null,
    });

    await setDoc(doc(db, 'customerMessages', 'msg-101'), {
      id: 'msg-101',
      customerId: 'cust-1',
      orderId: 'ORD-2401',
      message: 'Please confirm delivery window.',
      status: 'new',
    });

    await setDoc(doc(db, 'rateLimits', 'rl-1'), { count: 1, windowStartMs: Date.now() });
    await setDoc(doc(db, 'idempotencyKeys', 'idem-1'), { scope: 'createOrder', key: 'k1' });
    await setDoc(doc(db, 'mail', 'mail-1'), { to: ['admin@example.com'] });

    const storage = ctx.storage();
    await uploadBytes(ref(storage, 'orders/ORD-2401/images/img-1.png'), new Uint8Array([137, 80, 78, 71]), {
      contentType: 'image/png',
    });
    await uploadBytes(ref(storage, 'orders/ORD-2401/documents/doc-1.pdf'), new Uint8Array([37, 80, 68, 70]), {
      contentType: 'application/pdf',
    });
  });
}

describe('AthleitPRO Security Rules', () => {
  before(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: 'demo-athelitpro',
      firestore: {
        rules: FIRESTORE_RULES,
      },
      storage: {
        rules: STORAGE_RULES,
      },
    });
  });

  after(async () => {
    await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.clearStorage();
    await seedBaselineData();
  });

  describe('Unauthenticated access', () => {
    it('denies all Firestore reads and writes', async () => {
      const db = unauthCtx().firestore();

      await assertFails(getDoc(doc(db, 'workflowStages', 'stg-cutting')));
      await assertFails(getDoc(doc(db, 'orders', 'ORD-2401')));
      await assertFails(getDoc(doc(db, 'archivedOrders', 'ORD-2400')));
      await assertFails(getDoc(doc(db, 'customerOrders', 'ORD-2401')));
      await assertFails(getDoc(doc(db, 'customers', 'cust-1')));
      await assertFails(getDoc(doc(db, 'staff', 'stf-1')));
      await assertFails(getDoc(doc(db, 'cuttingTables', 'tbl-01')));
      await assertFails(getDoc(doc(db, 'auditLogs', 'aud-101')));
      await assertFails(getDoc(doc(db, 'activityLogs', 'act-101')));
      await assertFails(getDoc(doc(db, 'customerMessages', 'msg-101')));
      await assertFails(getDoc(doc(db, 'factorySettings', 'default')));
      await assertFails(getDoc(doc(db, 'factorySettings', 'counters')));

      await assertFails(setDoc(doc(db, 'orders', 'ORD-9999'), { id: 'ORD-9999' }));
      await assertFails(setDoc(doc(db, 'customerMessages', 'msg-unauth'), { message: 'hi' }));
    });

    it('denies all Storage reads and writes', async () => {
      const storage = unauthCtx().storage();
      await assertFails(getBytes(ref(storage, 'orders/ORD-2401/images/img-1.png')));
      await assertFails(
        uploadBytes(ref(storage, 'orders/ORD-2401/images/unauth.png'), new Uint8Array([1, 2, 3]), {
          contentType: 'image/png',
        })
      );
    });
  });

  describe('Customer role isolation', () => {
    it('allows reading own customerOrders (get and scoped query) and workflowStages', async () => {
      const db = customerCtx('cust-1').firestore();

      await assertSucceeds(getDoc(doc(db, 'customerOrders', 'ORD-2401')));
      const snap = await assertSucceeds(
        getDocs(query(collection(db, 'customerOrders'), where('customerId', '==', 'cust-1')))
      );
      assert.equal(snap.size, 1);
      assert.equal(snap.docs[0].id, 'ORD-2401');

      await assertSucceeds(getDoc(doc(db, 'workflowStages', 'stg-cutting')));
    });

    it('denies disabled customer (portalEnabled: false) from reading own customerOrders even with valid claims', async () => {
      const db = customerCtx('cust-disabled').firestore();

      await assertFails(getDoc(doc(db, 'customerOrders', 'ORD-2403')));
      await assertFails(
        getDocs(query(collection(db, 'customerOrders'), where('customerId', '==', 'cust-disabled')))
      );
    });

    it('denies reading another customer order or unscoped customerOrders list', async () => {
      const db = customerCtx('cust-1').firestore();

      await assertFails(getDoc(doc(db, 'customerOrders', 'ORD-2402')));
      await assertFails(getDocs(collection(db, 'customerOrders')));
      await assertFails(
        getDocs(query(collection(db, 'customerOrders'), where('customerId', '==', 'cust-2')))
      );
    });

    it('denies reading all factory collections and PII', async () => {
      const db = customerCtx('cust-1').firestore();

      await assertFails(getDoc(doc(db, 'orders', 'ORD-2401')));
      await assertFails(getDoc(doc(db, 'archivedOrders', 'ORD-2400')));
      await assertFails(getDoc(doc(db, 'customers', 'cust-1')));
      await assertFails(getDoc(doc(db, 'staff', 'stf-1')));
      await assertFails(getDoc(doc(db, 'cuttingTables', 'tbl-01')));
      await assertFails(getDoc(doc(db, 'auditLogs', 'aud-101')));
      await assertFails(getDoc(doc(db, 'activityLogs', 'act-101')));
      await assertFails(getDoc(doc(db, 'customerMessages', 'msg-101')));
      await assertFails(getDoc(doc(db, 'factorySettings', 'default')));
      await assertFails(getDoc(doc(db, 'factorySettings', 'counters')));
    });

    it('denies all client writes and all Storage access for customers', async () => {
      const ctx = customerCtx('cust-1');
      const db = ctx.firestore();
      const storage = ctx.storage();

      await assertFails(setDoc(doc(db, 'customerMessages', 'msg-new'), { customerId: 'cust-1' }));
      await assertFails(updateDoc(doc(db, 'customerOrders', 'ORD-2401'), { totalQty: 1 }));
      await assertFails(deleteDoc(doc(db, 'customerOrders', 'ORD-2401')));

      await assertFails(getBytes(ref(storage, 'orders/ORD-2401/images/img-1.png')));
      await assertFails(
        uploadBytes(ref(storage, 'orders/ORD-2401/images/cust.png'), new Uint8Array([1, 2, 3]), {
          contentType: 'image/png',
        })
      );
    });
  });

  describe('Staff role permissions', () => {
    it('allows reading operational factory collections and factorySettings/default', async () => {
      const db = staffCtx('stf-1').firestore();

      await assertSucceeds(getDoc(doc(db, 'orders', 'ORD-2401')));
      await assertSucceeds(getDoc(doc(db, 'archivedOrders', 'ORD-2400')));
      await assertSucceeds(getDoc(doc(db, 'cuttingTables', 'tbl-01')));
      await assertSucceeds(getDoc(doc(db, 'workflowStages', 'stg-cutting')));
      await assertSucceeds(getDoc(doc(db, 'activityLogs', 'act-101')));
      await assertSucceeds(getDoc(doc(db, 'factorySettings', 'default')));
    });

    it('denies reading admin-only collections, customerOrders, and factorySettings/counters', async () => {
      const db = staffCtx('stf-1').firestore();

      await assertFails(getDoc(doc(db, 'customers', 'cust-1')));
      await assertSucceeds(getDoc(doc(db, 'staff', 'stf-1')));
      await assertFails(getDoc(doc(db, 'staff', 'stf-5')));
      await assertFails(getDocs(collection(db, 'staff')));
      await assertFails(getDoc(doc(db, 'auditLogs', 'aud-101')));
      await assertFails(getDoc(doc(db, 'customerMessages', 'msg-101')));
      await assertFails(getDoc(doc(db, 'customerOrders', 'ORD-2401')));
      await assertFails(getDoc(doc(db, 'factorySettings', 'counters')));
    });

    it('denies direct Firestore writes from staff clients', async () => {
      const db = staffCtx('stf-1').firestore();

      await assertFails(updateDoc(doc(db, 'orders', 'ORD-2401'), { stageId: 'stg-printing' }));
      await assertFails(updateDoc(doc(db, 'cuttingTables', 'tbl-01'), { status: 'Occupied' }));
      await assertFails(setDoc(doc(db, 'auditLogs', 'aud-forged'), { auditId: 'aud-forged' }));
    });
  });

  describe('Admin role permissions', () => {
    it('allows reading every collection including admin-only collections and counters', async () => {
      const db = adminCtx('stf-5').firestore();

      await assertSucceeds(getDoc(doc(db, 'orders', 'ORD-2401')));
      await assertSucceeds(getDoc(doc(db, 'archivedOrders', 'ORD-2400')));
      await assertSucceeds(getDoc(doc(db, 'customerOrders', 'ORD-2401')));
      await assertSucceeds(getDoc(doc(db, 'customers', 'cust-1')));
      await assertSucceeds(getDoc(doc(db, 'staff', 'stf-1')));
      await assertSucceeds(getDoc(doc(db, 'cuttingTables', 'tbl-01')));
      await assertSucceeds(getDoc(doc(db, 'workflowStages', 'stg-cutting')));
      await assertSucceeds(getDoc(doc(db, 'auditLogs', 'aud-101')));
      await assertSucceeds(getDoc(doc(db, 'activityLogs', 'act-101')));
      await assertSucceeds(getDoc(doc(db, 'customerMessages', 'msg-101')));
      await assertSucceeds(getDoc(doc(db, 'factorySettings', 'default')));
      await assertSucceeds(getDoc(doc(db, 'factorySettings', 'counters')));
    });

    it('denies direct Firestore writes and internal server collections even for admin clients', async () => {
      const db = adminCtx('stf-5').firestore();

      await assertFails(setDoc(doc(db, 'orders', 'ORD-9999'), { id: 'ORD-9999' }));
      await assertFails(updateDoc(doc(db, 'factorySettings', 'default'), { unitCode: 'NEW' }));
      await assertFails(deleteDoc(doc(db, 'auditLogs', 'aud-101')));
      await assertFails(setDoc(doc(db, 'customers', 'cust-99'), { id: 'cust-99' }));

      await assertFails(getDoc(doc(db, 'rateLimits', 'rl-1')));
      await assertFails(getDoc(doc(db, 'idempotencyKeys', 'idem-1')));
      await assertFails(getDoc(doc(db, 'mail', 'mail-1')));
      await assertFails(setDoc(doc(db, 'rateLimits', 'rl-2'), { count: 0 }));
    });
  });

  describe('Storage rules (images, PDFs, MIME & size limits, RBAC)', () => {
    it('allows staff to read and create new images/PDFs, but denies staff overwrite and deletion', async () => {
      const staffStorage = staffCtx('stf-1').storage();

      await assertSucceeds(getBytes(ref(staffStorage, 'orders/ORD-2401/images/img-1.png')));
      await assertSucceeds(getBytes(ref(staffStorage, 'orders/ORD-2401/documents/doc-1.pdf')));

      // Staff can create new files
      await assertSucceeds(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/images/front.webp'), new Uint8Array(1024), {
          contentType: 'image/webp',
        })
      );

      // Staff cannot overwrite existing files
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/images/img-1.png'), new Uint8Array(512), {
          contentType: 'image/png',
        })
      );
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/documents/doc-1.pdf'), new Uint8Array(512), {
          contentType: 'application/pdf',
        })
      );

      // Staff cannot delete files
      await assertFails(deleteObject(ref(staffStorage, 'orders/ORD-2401/images/front.webp')));
      await assertFails(deleteObject(ref(staffStorage, 'orders/ORD-2401/documents/doc-1.pdf')));
    });

    it('allows admin to read, create, overwrite, and delete valid images and PDFs', async () => {
      const adminStorage = adminCtx('stf-5').storage();

      await assertSucceeds(getBytes(ref(adminStorage, 'orders/ORD-2401/documents/doc-1.pdf')));
      await assertSucceeds(
        uploadBytes(ref(adminStorage, 'orders/ORD-2401/documents/spec.pdf'), new Uint8Array(2048), {
          contentType: 'application/pdf',
        })
      );
      // Admin can overwrite and delete
      await assertSucceeds(
        uploadBytes(ref(adminStorage, 'orders/ORD-2401/documents/spec.pdf'), new Uint8Array(1024), {
          contentType: 'application/pdf',
        })
      );
      await assertSucceeds(deleteObject(ref(adminStorage, 'orders/ORD-2401/documents/spec.pdf')));
    });

    it('rejects invalid MIME types, oversized uploads, and unauthorized paths', async () => {
      const staffStorage = staffCtx('stf-1').storage();

      // Wrong MIME type for image path
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/images/bad.svg'), new Uint8Array(128), {
          contentType: 'image/svg+xml',
        })
      );

      // Denies uploads from staff without orders.create/orders.edit permission
      const readonlyStorage = staffCtx('stf-readonly').storage();
      await assertFails(
        uploadBytes(ref(readonlyStorage, 'orders/ORD-2401/images/no-perm.webp'), new Uint8Array(512), {
          contentType: 'image/webp',
        })
      );

      // Allows image upload (NOT PDF upload) for Designer with orders.media_upload
      const designerStorage = staffCtx('stf-designer').storage();
      await assertSucceeds(
        uploadBytes(ref(designerStorage, 'orders/ORD-2401/images/artwork.png'), new Uint8Array(512), {
          contentType: 'image/png',
        })
      );
      await assertFails(
        uploadBytes(ref(designerStorage, 'orders/ORD-2401/documents/spec.pdf'), new Uint8Array(512), {
          contentType: 'application/pdf',
        })
      );

      // Denies uploads from disabled staff even if they have permissions
      const disabledStorage = staffCtx('stf-disabled').storage();
      await assertFails(
        uploadBytes(ref(disabledStorage, 'orders/ORD-2401/images/disabled.webp'), new Uint8Array(512), {
          contentType: 'image/webp',
        })
      );

      // Denies uploads to nonexistent orders for both staff and admin
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-DOES-NOT-EXIST/images/orphan.webp'), new Uint8Array(512), {
          contentType: 'image/webp',
        })
      );
      const adminStorage = adminCtx('stf-5').storage();
      await assertFails(
        uploadBytes(ref(adminStorage, 'orders/ORD-DOES-NOT-EXIST/images/orphan.webp'), new Uint8Array(512), {
          contentType: 'image/webp',
        })
      );

      // Wrong MIME type for documents path
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/documents/bad.png'), new Uint8Array(128), {
          contentType: 'image/png',
        })
      );

      // Image > 5 MB
      const oversizedImage = new Uint8Array(5 * 1024 * 1024 + 1);
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/images/huge.jpg'), oversizedImage, {
          contentType: 'image/jpeg',
        })
      );

      // PDF > 10 MB
      const oversizedPdf = new Uint8Array(10 * 1024 * 1024 + 1);
      await assertFails(
        uploadBytes(ref(staffStorage, 'orders/ORD-2401/documents/huge.pdf'), oversizedPdf, {
          contentType: 'application/pdf',
        })
      );

      // Arbitrary bucket path denied
      await assertFails(
        uploadBytes(ref(staffStorage, 'misc/unlisted.png'), new Uint8Array(64), {
          contentType: 'image/png',
        })
      );
    });
  });

  describe('stageApprovals access rules', () => {
    it('lets Admin read all approvals, active Staff read only their own, and denies everyone else and all writes', async () => {
      const adminDb = adminCtx('stf-5').firestore();
      const designerDb = staffCtx('stf-designer').firestore();
      const disabledDb = staffCtx('stf-disabled').firestore();
      const customerDb = customerCtx('cust-1').firestore();
      const unauthDb = unauthCtx().firestore();

      // Admin reads all
      await assertSucceeds(getDoc(doc(adminDb, 'stageApprovals', 'apr-stf1')));
      await assertSucceeds(getDoc(doc(adminDb, 'stageApprovals', 'apr-designer')));
      await assertSucceeds(getDocs(collection(adminDb, 'stageApprovals')));

      // Active Staff reads own only
      await assertSucceeds(getDoc(doc(designerDb, 'stageApprovals', 'apr-designer')));
      await assertSucceeds(
        getDocs(
          query(
            collection(designerDb, 'stageApprovals'),
            where('actorStaffId', '==', 'stf-designer')
          )
        )
      );
      await assertFails(getDoc(doc(designerDb, 'stageApprovals', 'apr-stf1')));
      await assertFails(getDocs(collection(designerDb, 'stageApprovals')));

      // Disabled Staff, Customer, Unauth denied
      await assertFails(getDoc(doc(disabledDb, 'stageApprovals', 'apr-designer')));
      await assertFails(getDoc(doc(customerDb, 'stageApprovals', 'apr-designer')));
      await assertFails(getDoc(doc(unauthDb, 'stageApprovals', 'apr-designer')));

      // All client writes denied (including Admin)
      await assertFails(
        setDoc(doc(adminDb, 'stageApprovals', 'apr-fake'), { actorStaffId: 'stf-5' })
      );
      await assertFails(
        updateDoc(doc(designerDb, 'stageApprovals', 'apr-designer'), { action: 'tampered' })
      );
      await assertFails(deleteDoc(doc(adminDb, 'stageApprovals', 'apr-designer')));
    });
  });
});
