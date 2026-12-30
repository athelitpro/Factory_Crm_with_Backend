import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { describe, it } from 'node:test';

import * as backendExports from '../../functions/index.js';
import { validateSafeStorageUrl } from '../../functions/src/lib/attachments.js';
import { resolveStaffActor } from '../../functions/src/lib/auth.js';
import {
  getIstDateParts,
  getTodayIstISO,
} from '../../functions/src/lib/dates.js';
import {
  buildIdempotencyDocId,
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../../functions/src/lib/idempotency.js';
import { enforceRateLimit } from '../../functions/src/lib/rateLimit.js';
import { planOrderStageMigration } from '../../functions/src/stages/index.js';
import {
  collectReferencedStoragePaths,
  findOrphanedStoragePaths,
} from '../../functions/src/maintenance/index.js';
import { analyzeIntegritySnapshot } from '../../scripts/verify-integrity.js';
import { computeDailyUsageFromOrders } from '../../scripts/recalculate-daily-usage.js';
import {
  addDaysFromTodayISO,
  getTimeGreeting,
  getTodayISO,
  hasClientPermission,
  safeMediaUrl,
} from '../../../apps/factory/src/services/crmRepository.js';

const BACKEND_ROOT = path.resolve(import.meta.dirname, '../..');

function createMockDb(seed = {}) {
  const store = new Map(Object.entries(seed));

  const makeRef = (key) => ({
    id: key.split('/').slice(1).join('/'),
    path: key,
    async get() {
      const data = store.get(key);
      return {
        exists: data !== undefined,
        id: key.split('/').slice(1).join('/'),
        ref: makeRef(key),
        data: () => (data === undefined ? undefined : structuredClone(data)),
      };
    },
  });

  const db = {
    store,
    collection(colName) {
      return {
        doc(docId) {
          return makeRef(`${colName}/${docId}`);
        },
      };
    },
  };

  const tx = {
    async get(ref) {
      return ref.get();
    },
    set(ref, value) {
      store.set(ref.path, structuredClone(value));
    },
    update(ref, patch) {
      const prev = store.get(ref.path) || {};
      store.set(ref.path, { ...prev, ...structuredClone(patch) });
    },
    delete(ref) {
      store.delete(ref.path);
    },
  };

  return { db, tx };
}

describe('AthleitPRO Audit & Regression Unit Suite (Offline / No JRE Required)', () => {
  it('exports all 37 expected Firebase Functions (cleanupOrphanedStorageFiles deferred)', () => {
    const expected = [
      'healthCheck',
      'claimCustomerAccess',
      'previewNextNumbers',
      'createOrder',
      'updateOrder',
      'moveOrderStage',
      'deleteOrder',
      'markOrderDispatched',
      'rebuildCustomerProjections',
      'assignCuttingTable',
      'reassignCuttingTable',
      'startCutting',
      'pauseCutting',
      'resumeCutting',
      'completeCutting',
      'addCuttingTable',
      'renameCuttingTable',
      'toggleCuttingTableActive',
      'setCuttingTableStatus',
      'addWorkflowStage',
      'renameWorkflowStage',
      'moveWorkflowStageOrder',
      'deleteWorkflowStage',
      'resetWorkflowStages',
      'addCustomer',
      'updateCustomer',
      'unlinkCustomerLogin',
      'createStaffAccount',
      'updateStaffAccount',
      'resendStaffPasswordSetupEmail',
      'updateOwnProfile',
      'updateFactorySettings',
      'updateGarmentSizes',
      'updateStaffDepartments',
      'updateDepartmentTemplate',
      'sendCustomerMessage',
      'markMessageReviewed',
    ];
    assert.equal(backendExports.cleanupOrphanedStorageFiles, undefined);
    for (const fnName of expected) {
      assert.equal(typeof backendExports[fnName], 'function', `Missing export: ${fnName}`);
    }
    assert.equal(Object.keys(backendExports).length, expected.length);
  });

  it('healthCheck HTTP endpoint allows GET/HEAD and rejects POST with 405', async () => {
    const server = http.createServer((req, res) => {
      res.set = (k, v) => {
        res.setHeader(k, v);
        return res;
      };
      res.status = (code) => {
        res.statusCode = code;
        return res;
      };
      res.json = (payload) => {
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'application/json');
        }
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify(payload));
        return res;
      };
      return backendExports.healthCheck(req, res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address();
      const baseUrl = `http://127.0.0.1:${port}`;

      const getRes = await fetch(baseUrl, { method: 'GET' });
      assert.equal(getRes.status, 200);
      assert.equal(getRes.headers.get('cache-control'), 'no-store');
      const getJson = await getRes.json();
      assert.equal(getJson.ok, true);

      const postRes = await fetch(baseUrl, { method: 'POST' });
      assert.equal(postRes.status, 405);
      assert.equal(postRes.headers.get('allow'), 'GET, HEAD');
    } finally {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('validateSafeStorageUrl rejects dangerous schemes, external hosts, and path mismatches', () => {
    const storagePath = 'orders/ORD-2401/images/front.png';
    const validHttps =
      'https://firebasestorage.googleapis.com/v0/b/demo-athelitpro.appspot.com/o/orders%2FORD-2401%2Fimages%2Ffront.png?alt=media';
    assert.equal(validateSafeStorageUrl(validHttps, storagePath), validHttps);

    const dangerous = [
      'data:image/png;base64,AAAA',
      'DATA:image/png;base64,AAAA',
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'vbscript:msgbox(1)',
      'blob:https://example.com/1234',
      'file:///etc/passwd',
      'https://evil.example.com/orders/ORD-2401/images/front.png',
      'http://firebasestorage.googleapis.com/v0/b/demo/o/orders%2FORD-2401%2Fimages%2Ffront.png',
      'https://firebasestorage.googleapis.com/v0/b/demo/o/orders%2FORD-9999%2Fimages%2Fother.png',
      'not-a-url',
    ];

    for (const bad of dangerous) {
      assert.throws(() => validateSafeStorageUrl(bad, storagePath), /invalid-argument|HTTPS|forbidden|host|match|valid/i);
    }

    // Localhost HTTP allowed ONLY when Storage/Functions emulator env var is active
    const prevHost = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    delete process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    const prevFnEmu = process.env.FUNCTIONS_EMULATOR;
    delete process.env.FUNCTIONS_EMULATOR;

    const emuUrl =
      'http://127.0.0.1:9199/v0/b/demo-athelitpro.appspot.com/o/orders%2FORD-2401%2Fimages%2Ffront.png?alt=media';
    assert.throws(() => validateSafeStorageUrl(emuUrl, storagePath));

    process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
    assert.equal(validateSafeStorageUrl(emuUrl, storagePath), emuUrl);

    if (prevHost !== undefined) process.env.FIREBASE_STORAGE_EMULATOR_HOST = prevHost;
    else delete process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    if (prevFnEmu !== undefined) process.env.FUNCTIONS_EMULATOR = prevFnEmu;
    else delete process.env.FUNCTIONS_EMULATOR;
  });

  it('safeMediaUrl and IST date helpers enforce consistent Asia/Kolkata calculations', () => {
    assert.equal(safeMediaUrl('javascript:alert(1)'), null);
    assert.equal(safeMediaUrl('DATA:text/html,<script>'), null);
    assert.equal(safeMediaUrl('blob:https://localhost:3000/abc'), null);
    assert.equal(
      safeMediaUrl('blob:https://localhost:3000/abc', { allowBlob: true }),
      'blob:https://localhost:3000/abc'
    );
    assert.equal(
      safeMediaUrl('https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media'),
      'https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media'
    );

    // 2026-12-31T20:00:00.000Z is already 2027-01-01 01:30 AM in Asia/Kolkata (+05:30)
    const boundaryUtc = new Date('2026-12-31T20:00:00.000Z');
    assert.equal(getTodayIstISO(boundaryUtc), '2027-01-01');
    assert.equal(getTodayISO(boundaryUtc), '2027-01-01');
    assert.equal(addDaysFromTodayISO(1, boundaryUtc), '2027-01-02');
    assert.equal(getTimeGreeting(boundaryUtc), 'Good morning');

    const istParts = getIstDateParts(boundaryUtc);
    assert.equal(istParts.year, 2027);
    assert.equal(istParts.month, 0);
    assert.equal(istParts.dateKey, '2027-01-01');
  });

  it('idempotency helpers validate keys and replay stored results inside transactions', async () => {
    assert.equal(extractIdempotencyKey(undefined), null);
    assert.equal(extractIdempotencyKey('ord_123-ABC:1'), 'ord_123-ABC:1');
    assert.throws(() => extractIdempotencyKey('../bad-path'));
    assert.throws(() => extractIdempotencyKey('x'.repeat(129)));

    const { db, tx } = createMockDb();
    const rec1 = await readIdempotencyRecord(tx, db, {
      scope: 'createOrder',
      key: 'ord_retry_1',
      actorUid: 'uid-admin',
    });
    assert.equal(rec1.exists, false);

    writeIdempotencyRecord(tx, rec1.ref, {
      scope: 'createOrder',
      key: 'ord_retry_1',
      actorUid: 'uid-admin',
      result: { orderId: 'ORD-2401', billNo: 'AP-1081', customerId: 'cust-1' },
      now: '2026-12-20T10:00:00.000Z',
    });

    const rec2 = await readIdempotencyRecord(tx, db, {
      scope: 'createOrder',
      key: 'ord_retry_1',
      actorUid: 'uid-admin',
    });
    assert.equal(rec2.exists, true);
    assert.deepEqual(rec2.result, {
      orderId: 'ORD-2401',
      billNo: 'AP-1081',
      customerId: 'cust-1',
    });
    assert.match(buildIdempotencyDocId('createOrder', 'ord_retry_1', 'uid-admin'), /^createOrder_[a-f0-9]{32}$/);
  });

  it('enforceRateLimit enforces fixed-window limits and resets after window expiration', async () => {
    const { db, tx } = createMockDb();
    const baseMs = 1_700_000_000_000;

    for (let i = 0; i < 3; i += 1) {
      const rl = await enforceRateLimit(tx, db, {
        bucketKey: 'cust_msg_cust-1',
        maxRequests: 3,
        windowMs: 60_000,
        nowMs: baseMs + i * 1000,
      });
      rl.persist();
    }

    await assert.rejects(
      () =>
        enforceRateLimit(tx, db, {
          bucketKey: 'cust_msg_cust-1',
          maxRequests: 3,
          windowMs: 60_000,
          nowMs: baseMs + 5000,
        }),
      (err) => err.code === 'resource-exhausted'
    );

    // After window passes, next call succeeds cleanly
    const afterWindow = await enforceRateLimit(tx, db, {
      bucketKey: 'cust_msg_cust-1',
      maxRequests: 3,
      windowMs: 60_000,
      nowMs: baseMs + 61_000,
    });
    afterWindow.persist();
    const persisted = db.store.get('rateLimits/cust_msg_cust-1');
    assert.ok(persisted?.expiresAt instanceof Date);
    assert.ok(persisted.expiresAt.getTime() > baseMs + 61_000);
  });

  it('resolveStaffActor rejects missing, disabled, and role-mismatched staff docs', async () => {
    const { db, tx } = createMockDb({
      'staff/stf-active': { id: 'stf-active', name: 'A', authRole: 'staff', disabled: false },
      'staff/stf-disabled': { id: 'stf-disabled', name: 'B', authRole: 'staff', disabled: true },
      'staff/stf-promoted': { id: 'stf-promoted', name: 'C', authRole: 'admin', disabled: false },
    });

    const okActor = await resolveStaffActor(tx, db, {
      uid: 'u1',
      role: 'staff',
      staffId: 'stf-active',
    });
    assert.equal(okActor.staffId, 'stf-active');

    await assert.rejects(
      () => resolveStaffActor(tx, db, { uid: 'u2', role: 'staff', staffId: 'stf-missing' }),
      (err) => err.code === 'permission-denied'
    );
    await assert.rejects(
      () => resolveStaffActor(tx, db, { uid: 'u3', role: 'staff', staffId: 'stf-disabled' }),
      (err) => err.code === 'permission-denied'
    );
    await assert.rejects(
      () => resolveStaffActor(tx, db, { uid: 'u4', role: 'staff', staffId: 'stf-promoted' }),
      (err) => err.code === 'permission-denied'
    );
    await assert.rejects(
      () => resolveStaffActor(tx, db, { uid: 'u5', role: 'admin', staffId: null }),
      (err) => err.code === 'permission-denied'
    );
  });

  it('planOrderStageMigration releases occupied cuttingTables and scales past 420-write batch threshold', () => {
    const orders = [
      {
        id: 'ORD-1',
        customerId: 'c1',
        customerName: 'Party 1',
        title: 'Jerseys',
        productType: 'T-shirt',
        stageId: 'stg-cutting',
        cuttingTableId: 'tbl-01',
        cuttingStatus: 'In Progress',
        totalQty: 50,
      },
      ...Array.from({ length: 220 }, (_, i) => ({
        id: `ORD-BULK-${i}`,
        customerId: 'c1',
        customerName: 'Party 1',
        title: 'Bulk',
        productType: 'T-shirt',
        stageId: 'stg-cutting',
        cuttingTableId: null,
        totalQty: 10,
      })),
    ];
    const tables = [
      { id: 'tbl-01', status: 'Occupied', assignedOrderId: 'ORD-1' },
    ];

    const plan = planOrderStageMigration(orders, tables, 'stg-order-paper', '2026-12-20T00:00:00.000Z');
    assert.equal(plan.tableReleases.length, 1);
    assert.equal(plan.tableReleases[0].tableId, 'tbl-01');
    assert.equal(plan.tableReleases[0].patch.status, 'Available');
    assert.equal(plan.tableReleases[0].patch.assignedOrderId, null);
    assert.equal(plan.orderUpdates.length, 221);
    assert.equal(plan.orderUpdates[0].patch.cuttingTableId, null);
    assert.equal(plan.orderUpdates[0].patch.cuttingStatus, null);
    // Total writes = 1 + 221*2 = 443 (> 420 tx threshold handled automatically by caller)
    assert.ok(plan.tableReleases.length + plan.orderUpdates.length * 2 > 420);
  });

  it('cleanupOrphanedStorageFiles selectors identify only stale unreferenced files under orders/', () => {
    const referenced = collectReferencedStoragePaths([
      { images: [{ storagePath: 'orders/ORD-1/images/keep.png' }], documents: [] },
      { images: [], documents: [{ storagePath: 'orders/ORD-2/documents/spec.pdf' }] },
      { designImageMeta: { storagePath: 'orders/ORD-3/images/hero.webp' } },
    ]);
    assert.equal(referenced.size, 3);

    const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
    const orphans = findOrphanedStoragePaths({
      referencedPaths: referenced,
      nowMs,
      storageFiles: [
        { name: 'orders/ORD-1/images/keep.png', timeCreated: '2026-12-01T00:00:00.000Z' },
        { name: 'orders/ORD-2/documents/spec.pdf', timeCreated: '2026-12-01T00:00:00.000Z' },
        { name: 'orders/ORD-3/images/hero.webp', timeCreated: '2026-12-01T00:00:00.000Z' },
        { name: 'orders/ORD-1/images/recent-upload.png', timeCreated: '2026-12-20T06:00:00.000Z' },
        { name: 'orders/ORD-1/images/stale-orphan.png', timeCreated: '2026-12-18T00:00:00.000Z' },
        { name: 'exports/report.csv', timeCreated: '2026-12-01T00:00:00.000Z' },
      ],
    });

    assert.deepEqual(orphans, ['orders/ORD-1/images/stale-orphan.png']);
  });

  it('analyzeIntegritySnapshot passes valid state and catches counter, projection, and table drifts', () => {
    const valid = analyzeIntegritySnapshot({
      orders: [
        { id: 'ORD-2401', orderNumber: 'ORD-2401', billNo: 'AP-1081', customerId: 'c1', stageId: 'stg-cutting', cuttingTableId: 'tbl-01', totalQty: 20 },
      ],
      archivedOrders: [
        { id: 'ORD-2400', orderNumber: 'ORD-2400', billNo: 'AP-1080', customerId: 'c1', totalQty: 15 },
      ],
      customerOrders: [
        { id: 'ORD-2401', customerId: 'c1', stageId: 'stg-cutting', totalQty: 20, status: 'active' },
        { id: 'ORD-2400', customerId: 'c1', stageId: 'stg-despatch', totalQty: 15, status: 'dispatched' },
      ],
      cuttingTables: [{ id: 'tbl-01', assignedOrderId: 'ORD-2401' }],
      stages: [
        { id: 'stg-order-paper', name: 'Order Paper' },
        { id: 'stg-cutting', name: 'Cutting' },
      ],
      counters: { lastOrderNumber: 2401, lastBillNumber: 1081 },
    });
    assert.equal(valid.ok, true);

    const broken = analyzeIntegritySnapshot({
      orders: [
        { id: 'ORD-2405', orderNumber: 'ORD-2405', billNo: 'AP-1090', customerId: 'c1', stageId: 'stg-missing', cuttingTableId: 'tbl-01', totalQty: 20 },
      ],
      archivedOrders: [],
      customerOrders: [],
      cuttingTables: [{ id: 'tbl-01', assignedOrderId: null }],
      stages: [{ id: 'stg-order-paper', name: 'Order Paper' }],
      counters: { lastOrderNumber: 2400, lastBillNumber: 1080 },
    });
    assert.equal(broken.ok, false);
    const categories = new Set(broken.issues.map((i) => i.category));
    assert.ok(categories.has('counters'));
    assert.ok(categories.has('stages'));
    assert.ok(categories.has('orders'));
    assert.ok(categories.has('projections'));
    assert.ok(categories.has('cuttingTables'));
  });

  it('firestore.rules and storage.rules include portalEnabled gate, server-only denies, and strict MIME checks', () => {
    const fsRules = fs.readFileSync(path.join(BACKEND_ROOT, 'firestore.rules'), 'utf8');
    const stRules = fs.readFileSync(path.join(BACKEND_ROOT, 'storage.rules'), 'utf8');

    assert.match(fsRules, /function isCustomerPortalEnabled\(\)/);
    assert.match(fsRules, /portalEnabled == true/);
    assert.match(fsRules, /match \/rateLimits\/\{docId\}/);
    assert.match(fsRules, /match \/idempotencyKeys\/\{docId\}/);
    assert.match(fsRules, /match \/mail\/\{docId\}/);
    assert.match(fsRules, /allow read, write: if false;/);

    assert.match(stRules, /function orderExists\(orderId\)/);
    assert.match(stRules, /function canUploadOrderMedia\(\)/);
    assert.match(stRules, /'orders\.edit'/);
    assert.match(stRules, /'orders\.create'/);
    assert.match(stRules, /'image\/png'.*'image\/jpeg'.*'image\/webp'/);
    assert.match(stRules, /5 \* 1024 \* 1024/);
    assert.match(stRules, /10 \* 1024 \* 1024/);
  });

  it('computeDailyUsageFromOrders counts active and dispatched orders by factoryBookingDate and detects diffs', () => {
    const res = computeDailyUsageFromOrders({
      orders: [
        { id: 'ORD-1', factoryBookingDate: '2026-12-28', totalQty: 30 },
        { id: 'ORD-2', factoryBookingDate: '2026-12-29', totalQty: 20 },
        { id: 'ORD-BAD', factoryBookingDate: '', totalQty: 99 },
      ],
      archivedOrders: [
        { id: 'ORD-0', factoryBookingDate: '2026-12-28', totalQty: 15 },
      ],
      existingUsageDocs: [
        { id: '2026-12-28', date: '2026-12-28', totalPieces: 40 },
        { id: '2026-12-29', date: '2026-12-29', totalPieces: 20 },
      ],
    });

    assert.deepEqual(res.totalsByDate, {
      '2026-12-28': 45,
      '2026-12-29': 20,
    });
    assert.deepEqual(res.diffs, [
      { date: '2026-12-28', existing: 40, computed: 45 },
    ]);
    assert.deepEqual(res.skippedOrders, ['ORD-BAD']);
  });

  it('hasClientPermission grants admin all permissions and enforces granular staff permissions', () => {
    assert.equal(hasClientPermission('admin', [], 'orders.edit'), true);
    assert.equal(hasClientPermission('admin', null, 'dispatch.complete'), true);
    assert.equal(hasClientPermission('staff', ['orders.view', 'cutting.start'], 'cutting.start'), true);
    assert.equal(hasClientPermission('staff', ['orders.view', 'cutting.start'], 'orders.edit'), false);
    assert.equal(hasClientPermission('staff', [], 'production.advance'), false);
    assert.equal(hasClientPermission('staff', null, 'cutting.assign'), false);
  });
});
