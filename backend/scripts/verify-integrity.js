#!/usr/bin/env node

/**
 * Operational integrity verification tool for AthleitPRO Firestore & Auth.
 *
 * Works against both local Firebase Emulators and production Firebase projects:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node scripts/verify-integrity.js
 *   node scripts/verify-integrity.js --project my-client-prod
 */

import { pathToFileURL } from 'node:url';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function parseNumericSuffix(value, prefix) {
  const match = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(String(value || '').trim());
  return match ? Number.parseInt(match[1], 10) : 0;
}

function isCuttingStage(stage) {
  if (!stage) return false;
  return (
    stage.id === 'stg-cutting' ||
    String(stage.name || '').trim().toLowerCase() === 'cutting'
  );
}

/**
 * Pure integrity analyzer across fetched snapshots.
 * Returns { ok, summary, issues } so both CLI and offline unit tests can run it.
 */
export function analyzeIntegritySnapshot({
  orders = [],
  archivedOrders = [],
  customerOrders = [],
  cuttingTables = [],
  stages = [],
  counters = null,
  staffDocs = [],
  customerDocs = [],
  authUsersByUid = null,
}) {
  const issues = [];
  const pushIssue = (category, severity, message, extra = {}) => {
    issues.push({ category, severity, message, ...extra });
  };

  // 1. Counters vs Orders & Archived Orders
  let maxOrderNum = 0;
  let maxBillNum = 0;
  for (const o of [...orders, ...archivedOrders]) {
    maxOrderNum = Math.max(maxOrderNum, parseNumericSuffix(o.orderNumber || o.id, 'ORD'));
    maxBillNum = Math.max(maxBillNum, parseNumericSuffix(o.billNo || o.billNumber, 'AP'));
  }

  if (!counters) {
    pushIssue('counters', 'error', 'Missing factorySettings/counters document.');
  } else {
    if ((Number(counters.lastOrderNumber) || 0) < maxOrderNum) {
      pushIssue(
        'counters',
        'error',
        `counters.lastOrderNumber (${counters.lastOrderNumber}) is behind highest order (${maxOrderNum}).`
      );
    }
    if ((Number(counters.lastBillNumber) || 0) < maxBillNum) {
      pushIssue(
        'counters',
        'error',
        `counters.lastBillNumber (${counters.lastBillNumber}) is behind highest bill (${maxBillNum}).`
      );
    }
  }

  // 2. Stages validity
  const stageMap = new Map(stages.map((s) => [s.id, s]));
  if (stages.length < 2) {
    pushIssue('stages', 'error', `Expected at least 2 workflowStages, found ${stages.length}.`);
  }

  // 3. Orders & ArchivedOrders vs customerOrders projections
  const activeById = new Map(orders.map((o) => [o.id, o]));
  const archivedById = new Map(archivedOrders.map((o) => [o.id, o]));
  const projById = new Map(customerOrders.map((p) => [p.id, p]));

  for (const o of orders) {
    if (archivedById.has(o.id)) {
      pushIssue('orders', 'error', `Order ${o.id} exists in both orders and archivedOrders.`);
    }
    if (!stageMap.has(o.stageId)) {
      pushIssue('orders', 'error', `Order ${o.id} references unknown stageId "${o.stageId}".`);
    }
    const proj = projById.get(o.id);
    if (!proj) {
      pushIssue('projections', 'error', `Active order ${o.id} is missing customerOrders projection.`);
    } else {
      if (proj.status !== 'active') {
        pushIssue('projections', 'error', `Projection ${o.id} has status "${proj.status}", expected "active".`);
      }
      if (proj.customerId !== o.customerId || proj.stageId !== o.stageId || proj.totalQty !== o.totalQty) {
        pushIssue('projections', 'error', `Projection ${o.id} is out of sync with active order.`);
      }
    }
  }

  for (const a of archivedOrders) {
    const proj = projById.get(a.id);
    if (!proj) {
      pushIssue('projections', 'error', `Archived order ${a.id} is missing customerOrders projection.`);
    } else {
      if (proj.status !== 'dispatched') {
        pushIssue('projections', 'error', `Projection ${a.id} has status "${proj.status}", expected "dispatched".`);
      }
      if (proj.customerId !== a.customerId || proj.totalQty !== a.totalQty) {
        pushIssue('projections', 'error', `Projection ${a.id} is out of sync with archived order.`);
      }
    }
  }

  for (const p of customerOrders) {
    if (!activeById.has(p.id) && !archivedById.has(p.id)) {
      pushIssue('projections', 'warning', `Orphaned customerOrders projection ${p.id} has no backing order.`);
    }
  }

  // 4. Cutting Tables <-> Orders 1:1 invariants
  const tableById = new Map(cuttingTables.map((t) => [t.id, t]));
  const ordersPointingToTable = new Map();

  for (const o of orders) {
    if (o.cuttingTableId) {
      const stage = stageMap.get(o.stageId);
      if (!isCuttingStage(stage)) {
        pushIssue('cuttingTables', 'error', `Order ${o.id} has cuttingTableId=${o.cuttingTableId} outside Cutting stage.`);
      }
      const tbl = tableById.get(o.cuttingTableId);
      if (!tbl) {
        pushIssue('cuttingTables', 'error', `Order ${o.id} references missing cutting table ${o.cuttingTableId}.`);
      } else if (tbl.assignedOrderId !== o.id) {
        pushIssue(
          'cuttingTables',
          'error',
          `Order ${o.id} points to ${tbl.id}, whose assignedOrderId is ${tbl.assignedOrderId}.`
        );
      }
      const prev = ordersPointingToTable.get(o.cuttingTableId);
      if (prev) {
        pushIssue('cuttingTables', 'error', `Multiple orders (${prev}, ${o.id}) reference table ${o.cuttingTableId}.`);
      }
      ordersPointingToTable.set(o.cuttingTableId, o.id);
    }
  }

  for (const t of cuttingTables) {
    if (t.assignedOrderId) {
      const ord = activeById.get(t.assignedOrderId);
      if (!ord) {
        pushIssue('cuttingTables', 'error', `Table ${t.id} references missing/archived order ${t.assignedOrderId}.`);
      } else if (ord.cuttingTableId !== t.id) {
        pushIssue(
          'cuttingTables',
          'error',
          `Table ${t.id} points to order ${ord.id}, whose cuttingTableId is ${ord.cuttingTableId}.`
        );
      }
    }
  }

  // 5. Staff & Customer Auth parity (optional when authUsersByUid map provided)
  if (authUsersByUid instanceof Map) {
    const activeAdmins = staffDocs.filter(
      (s) => s.authRole === 'admin' && s.disabled !== true && s.status !== 'Inactive'
    );
    if (activeAdmins.length === 0) {
      pushIssue('auth', 'error', 'No active, non-disabled admin staff records exist.');
    }

    for (const s of staffDocs) {
      if (!s.uid) {
        pushIssue('auth', 'warning', `Staff ${s.id} is missing Firebase Auth uid.`);
        continue;
      }
      const userRec = authUsersByUid.get(s.uid);
      if (!userRec) {
        pushIssue('auth', 'error', `Staff ${s.id} references missing Auth UID ${s.uid}.`);
      } else {
        const claims = userRec.customClaims || {};
        if (claims.role !== s.authRole || claims.staffId !== s.id) {
          pushIssue('auth', 'error', `Staff ${s.id} claims mismatch (${JSON.stringify(claims)}).`);
        }
        if (Boolean(userRec.disabled) !== Boolean(s.disabled)) {
          pushIssue('auth', 'error', `Staff ${s.id} disabled state differs between Auth and Firestore.`);
        }
      }
    }

    for (const c of customerDocs) {
      if (!c.authUid) continue;
      const userRec = authUsersByUid.get(c.authUid);
      if (!userRec) {
        pushIssue('auth', 'warning', `Customer ${c.id} references missing Auth UID ${c.authUid}.`);
      } else if (c.portalEnabled === true) {
        const claims = userRec.customClaims || {};
        if (claims.role !== 'customer' || claims.customerId !== c.id) {
          pushIssue('auth', 'error', `Customer ${c.id} Auth claims out of sync.`);
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    summary: {
      ordersCount: orders.length,
      archivedOrdersCount: archivedOrders.length,
      customerOrdersCount: customerOrders.length,
      cuttingTablesCount: cuttingTables.length,
      stagesCount: stages.length,
      staffCount: staffDocs.length,
      customersCount: customerDocs.length,
      highestOrderNumber: maxOrderNum,
      highestBillNumber: maxBillNum,
      issuesCount: issues.length,
    },
    issues,
  };
}

function parseProjectArg(argv) {
  const idx = argv.indexOf('--project');
  if (idx >= 0 && argv[idx + 1]) return argv[idx + 1];
  return (
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    (process.env.FIRESTORE_EMULATOR_HOST ? 'demo-athelitpro' : '')
  );
}

async function listAllAuthUsers(auth) {
  const byUid = new Map();
  let pageToken;
  do {
    const page = await auth.listUsers(1000, pageToken);
    for (const u of page.users) {
      byUid.set(u.uid, u);
    }
    pageToken = page.pageToken;
  } while (pageToken);
  return byUid;
}

async function main() {
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const projectId = parseProjectArg(process.argv.slice(2));
  if (!projectId) {
    throw new Error('Specify --project <projectId> or set FIREBASE_PROJECT_ID.');
  }

  if (getApps().length === 0) {
    initializeApp(
      isEmulator
        ? { projectId }
        : { credential: applicationDefault(), projectId }
    );
  }

  const db = getFirestore();
  const auth = getAuth();

  const [
    ordersSnap,
    archivedSnap,
    projSnap,
    tablesSnap,
    stagesSnap,
    countersSnap,
    staffSnap,
    customersSnap,
    authUsersByUid,
  ] = await Promise.all([
    db.collection('orders').get(),
    db.collection('archivedOrders').get(),
    db.collection('customerOrders').get(),
    db.collection('cuttingTables').get(),
    db.collection('workflowStages').orderBy('orderIndex', 'asc').get(),
    db.collection('factorySettings').doc('counters').get(),
    db.collection('staff').get(),
    db.collection('customers').get(),
    listAllAuthUsers(auth),
  ]);

  const report = analyzeIntegritySnapshot({
    orders: ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    archivedOrders: archivedSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    customerOrders: projSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cuttingTables: tablesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    stages: stagesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    counters: countersSnap.exists ? countersSnap.data() : null,
    staffDocs: staffSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    customerDocs: customersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    authUsersByUid,
  });

  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((err) => {
    console.error('Integrity check failed:', err);
    process.exit(1);
  });
}
