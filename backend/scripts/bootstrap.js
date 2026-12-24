#!/usr/bin/env node

/**
 * Idempotent Admin SDK bootstrap script for AthleitPRO Firebase Backend.
 *
 * Works against both:
 *  - Local Firebase Emulators (when FIRESTORE_EMULATOR_HOST / FIREBASE_AUTH_EMULATOR_HOST are set)
 *  - Real Firebase projects (via GOOGLE_APPLICATION_CREDENTIALS or Application Default Credentials)
 *
 * Usage:
 *   node scripts/bootstrap.js --email admin@example.com --password "StrongPassword123!" --name "Arjun Menon"
 *   node scripts/bootstrap.js --project my-client-prod --email admin@client.com --password "..." --name "..."
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node scripts/bootstrap.js --demo
 *
 * Flags:
 *   --project <id>           Firebase project ID (falls back to GCLOUD_PROJECT / FIREBASE_PROJECT_ID / demo-athelitpro in emulator)
 *   --email <email>          First admin account email (or env BOOTSTRAP_ADMIN_EMAIL)
 *   --password <password>    First admin account password (or env BOOTSTRAP_ADMIN_PASSWORD, min 6 chars)
 *   --name <fullName>        First admin display name (default: "Factory Operations Admin")
 *   --start-order-num <int>  Initial ORD counter seed if counters doc does not exist (default: 2400)
 *   --start-bill-num <int>   Initial AP counter seed if counters doc does not exist (default: 1080)
 *   --demo                   EMULATOR-ONLY: also seeds demo customers, staff, active/archived orders, and customerOrders
 */

import { initializeApp, getApps, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

function parseArgs(argv) {
  const args = {
    demo: false,
    startOrderNum: 2400,
    startBillNum: 1080,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--demo') {
      args.demo = true;
    } else if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error(`Missing value for argument --${key}`);
      }
      i += 1;
      switch (key) {
        case 'project':
          args.project = next;
          break;
        case 'email':
          args.email = next;
          break;
        case 'password':
          args.password = next;
          break;
        case 'name':
          args.name = next;
          break;
        case 'start-order-num':
          args.startOrderNum = Number.parseInt(next, 10);
          break;
        case 'start-bill-num':
          args.startBillNum = Number.parseInt(next, 10);
          break;
        default:
          throw new Error(`Unknown argument: --${key}`);
      }
    }
  }
  return args;
}

const DEFAULT_STAGES = [
  { id: 'stg-order-paper', name: 'Order Paper', description: 'Order specs, sizing & artwork confirmed', orderIndex: 0 },
  { id: 'stg-cutting', name: 'Cutting', description: 'Fabric layup and precision pattern cutting', orderIndex: 1 },
  { id: 'stg-designing', name: 'Designing', description: 'Artwork layout and pattern designing', orderIndex: 2 },
  { id: 'stg-export', name: 'Export', description: 'Print file preparation and export', orderIndex: 3 },
  { id: 'stg-printing', name: 'Printing', description: 'Sublimation, DTF, or screen printing', orderIndex: 4 },
  { id: 'stg-fuzing', name: 'Fuzing', description: 'Heat transfer & interlining fuzing', orderIndex: 5 },
  { id: 'stg-shorting', name: 'Shorting', description: 'Panel sorting and batch shorting', orderIndex: 6 },
  { id: 'stg-on-machine', name: 'On Machine', description: 'Stitching and machine assembly', orderIndex: 7 },
  { id: 'stg-finishing', name: 'Finishing', description: 'Thread trimming, labels & QC inspection', orderIndex: 8 },
  { id: 'stg-iron', name: 'Iron', description: 'Steam ironing & pressing', orderIndex: 9 },
  { id: 'stg-packaging', name: 'Packaging', description: 'Size sorting, polybagging & barcoding', orderIndex: 10 },
  { id: 'stg-ready-for-despatch', name: 'Ready For Despatch', description: 'Packed and staged for carrier pickup', orderIndex: 11 },
  { id: 'stg-despatch', name: 'Despatch', description: 'Carton sealing & carrier handover', orderIndex: 12 },
];

const DEFAULT_GARMENT_SIZES = [
  '46', '44', '42', '40', '38', '36', '34', '32', '30', '28', '26', '24', '22', '20', '18',
];

const DEFAULT_FACTORY_SETTINGS = {
  factoryName: 'AthleitPRO Manufacturing Unit',
  unitCode: 'AP-UNIT-01',
  defaultLeadTimeDays: 10,
  dailyCapacityUnits: 850,
  qualityTargetPercent: 98.5,
  notifyOnStageDelay: true,
  customerPortalPublicTracking: false,
  workflowVersion: 1,
  garmentSizes: DEFAULT_GARMENT_SIZES,
};

function buildDefaultCuttingTables() {
  return [1, 2, 3, 4, 5, 6].map((num) => ({
    id: `tbl-${String(num).padStart(2, '0')}`,
    name: `Table ${String(num).padStart(2, '0')}`,
    tableNumber: num,
    isActive: true,
    status: 'Available',
    assignedOrderId: null,
    assignedAt: null,
    startedAt: null,
  }));
}

function normalizePhone10(phone) {
  return String(phone || '').replace(/\D/g, '').slice(-10);
}

function toUsername(name, email) {
  const base = (name || email.split('@')[0] || 'admin')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return base || 'admin';
}

async function createIfMissing(docRef, data) {
  const snap = await docRef.get();
  if (snap.exists) {
    return false;
  }
  await docRef.set(data);
  return true;
}

async function upsertAdminUser(auth, db, { email, password, name }) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanName = (name || 'Factory Operations Admin').trim();
  const now = new Date().toISOString();

  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(cleanEmail);
    await auth.updateUser(userRecord.uid, {
      displayName: cleanName,
      disabled: false,
      ...(password ? { password } : {}),
    });
  } catch (err) {
    if (err.code === 'auth/user-not-found') {
      if (!password || password.length < 6) {
        throw new Error('Admin password (min 6 characters) is required when creating a new admin user.');
      }
      userRecord = await auth.createUser({
        email: cleanEmail,
        password,
        displayName: cleanName,
        emailVerified: true,
      });
    } else {
      throw err;
    }
  }

  // Reuse existing staff doc linked to uid/email if present, failing visibly on conflicts
  const existingByUid = await db.collection('staff').where('uid', '==', userRecord.uid).limit(1).get();
  const existingByEmail = await db.collection('staff').where('email', '==', cleanEmail).limit(1).get();

  if (!existingByUid.empty && existingByUid.docs[0].data()?.email !== cleanEmail) {
    throw new Error(
      `Conflict: Auth UID ${userRecord.uid} is already linked to staff doc ${existingByUid.docs[0].id} with a different email (${existingByUid.docs[0].data()?.email}).`
    );
  }
  if (!existingByEmail.empty && existingByEmail.docs[0].data()?.uid && existingByEmail.docs[0].data()?.uid !== userRecord.uid) {
    throw new Error(
      `Conflict: Staff doc ${existingByEmail.docs[0].id} for ${cleanEmail} is already linked to a different Auth UID (${existingByEmail.docs[0].data()?.uid}).`
    );
  }

  const matchedSnap = !existingByUid.empty ? existingByUid : existingByEmail;

  let staffId;
  if (!matchedSnap.empty) {
    staffId = matchedSnap.docs[0].id;
    await matchedSnap.docs[0].ref.set(
      {
        uid: userRecord.uid,
        name: cleanName,
        email: cleanEmail,
        authRole: 'admin',
        status: 'Active',
        disabled: false,
        updatedAt: now,
      },
      { merge: true }
    );
  } else {
    staffId = `stf-${userRecord.uid.slice(0, 12)}`;
    await db.collection('staff').doc(staffId).set({
      id: staffId,
      uid: userRecord.uid,
      name: cleanName,
      username: toUsername(cleanName, cleanEmail),
      email: cleanEmail,
      authRole: 'admin',
      role: 'Factory Operations Admin',
      department: 'Management',
      shift: 'General (09:00 - 18:00)',
      status: 'Active',
      disabled: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  await auth.setCustomUserClaims(userRecord.uid, {
    role: 'admin',
    staffId,
  });

  return { uid: userRecord.uid, staffId, email: cleanEmail, name: cleanName };
}

async function seedDemoEmulatorData(auth, db) {
  const now = new Date().toISOString();

  const demoCustomers = [
    {
      id: 'cust-1',
      name: 'Apex Athletics Club',
      contactPerson: 'Rohan Deshmukh',
      email: 'customer@apexathletics.in',
      phone: '+91 98204 11290',
      phoneNormalized: normalizePhone10('+91 98204 11290'),
      city: 'Mumbai, MH',
      segment: 'Sports Academy',
      portalEnabled: true,
      authUid: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-2',
      name: 'Vanguard Corporate Solutions',
      contactPerson: 'Meera Nair',
      email: 'procurement@vanguardcorp.in',
      phone: '+91 98450 77412',
      phoneNormalized: normalizePhone10('+91 98450 77412'),
      city: 'Bengaluru, KA',
      segment: 'Corporate Uniforms',
      portalEnabled: true,
      authUid: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'cust-4',
      name: 'Crestwood International School',
      contactPerson: 'Ananya Kulkarni',
      email: 'sports@crestwood.edu.in',
      phone: '+91 97654 33821',
      phoneNormalized: normalizePhone10('+91 97654 33821'),
      city: 'Pune, MH',
      segment: 'School Uniforms',
      portalEnabled: false,
      authUid: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const c of demoCustomers) {
    await createIfMissing(db.collection('customers').doc(c.id), c);
  }

  // Demo staff user in emulator auth + Firestore
  const staffDemoEmail = 'staff.demo@example.invalid';
  let staffUser;
  try {
    staffUser = await auth.getUserByEmail(staffDemoEmail);
  } catch (err) {
    if (err.code === 'auth/user-not-found') {
      staffUser = await auth.createUser({
        email: staffDemoEmail,
        password: 'EmulatorOnlyDemoPassword!1',
        displayName: 'Suresh Patil',
      });
    } else {
      throw err;
    }
  }
  await auth.setCustomUserClaims(staffUser.uid, { role: 'staff', staffId: 'stf-1' });
  await createIfMissing(db.collection('staff').doc('stf-1'), {
    id: 'stf-1',
    uid: staffUser.uid,
    name: 'Suresh Patil',
    username: 'suresh.p',
    email: staffDemoEmail,
    authRole: 'staff',
    role: 'Production Floor Lead',
    department: 'Sewing & Finishing',
    shift: 'Morning (08:00 - 17:00)',
    status: 'Active',
    disabled: false,
    createdAt: now,
    updatedAt: now,
  });

  const demoOrder = {
    id: 'ORD-2404',
    orderNumber: 'ORD-2404',
    billNo: 'AP-1084',
    customerId: 'cust-4',
    customerName: 'Crestwood International School',
    customerPhone: '+91 97654 33821',
    productType: 'Tracks',
    productTypes: ['Tracks'],
    title: 'Inter-House Stretch Tracks',
    designer: 'Priya Sharma',
    cuttingMaster: 'Imran Shaikh',
    orderPlacedBy: 'Ananya Kulkarni',
    partyBookingDate: '2026-11-28',
    factoryBookingDate: '2026-11-29',
    dueDate: '2026-12-14',
    createdAt: '2026-11-29',
    updatedAt: now,
    sizeGrid: {
      half: {},
      full: { '34': 40, '32': 60, '30': 60, '28': 55, '26': 45, '24': 40 },
    },
    garmentItems: [
      {
        productType: 'Tracks',
        sizeGrid: {
          half: {},
          full: { '34': 40, '32': 60, '30': 60, '28': 55, '26': 45, '24': 40 },
        },
        qty: 300,
      },
    ],
    items: [{ sku: 'AP-TRK-01', name: 'Tracks (4-Way Stretch)', productType: 'Tracks', qty: 300, sizeGrid: null, specs: '' }],
    totalQty: 300,
    stageId: 'stg-cutting',
    currentStageStatus: 'in_progress',
    workflowVersion: 1,
    stageHistory: [
      { stageId: 'stg-order-paper', stageName: 'Order Paper', status: 'Completed', completedAt: '2026-11-29T09:00:00.000Z' },
    ],
    cuttingTableId: 'tbl-02',
    cuttingStatus: 'In Progress',
    cuttingQueuedAt: '2026-12-15T09:15:00.000Z',
    cuttingAssignedAt: '2026-12-15T09:40:00.000Z',
    cuttingStartedAt: '2026-12-15T10:05:00.000Z',
    cuttingCompletedAt: null,
    priority: 'Normal',
    assignedStaffId: 'stf-1',
    attentionFlag: false,
    attentionReason: '',
    internalNotes: '4-way stretch fabric relaxed for 24h prior to layup.',
    customerNote: 'Order specs confirmed. Fabric cutting is underway.',
    designImage: null,
    designImageName: null,
    images: [],
    documents: [],
  };

  const createdOrder = await createIfMissing(db.collection('orders').doc(demoOrder.id), demoOrder);
  if (createdOrder) {
    await db.collection('cuttingTables').doc('tbl-02').set(
      {
        status: 'Occupied',
        assignedOrderId: demoOrder.id,
        assignedAt: demoOrder.cuttingAssignedAt,
        startedAt: demoOrder.cuttingStartedAt,
      },
      { merge: true }
    );
    await db.collection('customerOrders').doc(demoOrder.id).set({
      id: demoOrder.id,
      orderNumber: demoOrder.orderNumber,
      customerId: demoOrder.customerId,
      customerName: demoOrder.customerName,
      title: demoOrder.title,
      productType: demoOrder.productType,
      productTypes: demoOrder.productTypes,
      dueDate: demoOrder.dueDate,
      createdAt: demoOrder.createdAt,
      updatedAt: demoOrder.updatedAt,
      stageId: demoOrder.stageId,
      stageHistory: demoOrder.stageHistory.map(({ stageId, stageName, completedAt }) => ({
        stageId,
        stageName,
        completedAt,
      })),
      totalQty: demoOrder.totalQty,
      items: demoOrder.items,
      customerNote: demoOrder.customerNote,
      status: 'active',
      dispatchedAt: null,
    });
  }

  const demoArchived = {
    orderId: 'ORD-2400',
    id: 'ORD-2400',
    orderNumber: 'ORD-2400',
    billNumber: 'AP-1080',
    billNo: 'AP-1080',
    customerId: 'cust-1',
    partyName: 'Apex Athletics Club',
    customerName: 'Apex Athletics Club',
    customerPhone: '+91 98204 11290',
    productType: 'T-shirt',
    productTypes: ['T-shirt'],
    title: 'Pro-Mesh Training Jersey',
    orderCreatedAt: '2026-12-08T09:30:00.000Z',
    createdAt: '2026-12-08',
    dueDate: '2026-12-16',
    dispatchedAt: '2026-12-16T16:15:00.000Z',
    dispatchYear: 2026,
    dispatchMonth: 11,
    dispatchDateKey: '2026-12-16',
    isDispatched: true,
    totalQty: 240,
    sizeGrid: { half: { '36': 50, '38': 80, '40': 70, '42': 40 }, full: {} },
    garmentItems: [],
    items: [
      {
        sku: 'AP-TSH-05',
        name: 'Pro-Mesh Training Jersey',
        productType: 'T-shirt',
        category: 'T-shirt',
        sizes: '36 (50), 38 (80), 40 (70), 42 (40)',
        qty: 240,
        sizeGrid: null,
        specs: '160 GSM micro-mesh, full sublimation print',
      },
    ],
    images: [],
    documents: [],
    customerNote: 'Dispatched via carrier.',
    internalNotes: '',
    dispatchedByStaffId: 'stf-1',
    stageHistory: [
      { stageId: 'stg-order-paper', stageName: 'Order Paper', status: 'Completed', completedAt: '2026-12-08T09:30:00.000Z' },
      { stageId: 'stg-despatch', stageName: 'Despatch', status: 'Completed', completedAt: '2026-12-16T16:15:00.000Z' },
    ],
  };

  const createdArchive = await createIfMissing(db.collection('archivedOrders').doc(demoArchived.id), demoArchived);
  if (createdArchive) {
    await db.collection('customerOrders').doc(demoArchived.id).set({
      id: demoArchived.id,
      orderNumber: demoArchived.orderNumber,
      customerId: demoArchived.customerId,
      customerName: demoArchived.customerName,
      title: demoArchived.title,
      productType: demoArchived.productType,
      productTypes: demoArchived.productTypes,
      dueDate: demoArchived.dueDate,
      createdAt: demoArchived.createdAt,
      updatedAt: demoArchived.dispatchedAt,
      stageId: 'stg-despatch',
      currentStageStatus: 'completed',
      stageHistory: demoArchived.stageHistory.map(({ stageId, stageName, completedAt }) => ({
        stageId,
        stageName,
        completedAt,
      })),
      totalQty: demoArchived.totalQty,
      items: demoArchived.items.map(({ sku, name, productType, qty, sizeGrid, specs }) => ({
        sku,
        name,
        productType,
        qty,
        sizeGrid,
        specs,
      })),
      customerNote: demoArchived.customerNote,
      status: 'dispatched',
      dispatchedAt: demoArchived.dispatchedAt,
    });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

  // Guard: --demo MUST refuse to run against non-emulator projects
  if (args.demo && !isEmulator) {
    console.error(
      'ERROR: --demo flag is strictly restricted to the local Firebase Emulator Suite.\n' +
        'FIRESTORE_EMULATOR_HOST is not set. Aborting to prevent seeding demo data into a real project.'
    );
    process.exit(1);
  }

  if (args.demo && !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    console.error(
      'ERROR: --demo requires FIREBASE_AUTH_EMULATOR_HOST to be set alongside FIRESTORE_EMULATOR_HOST.'
    );
    process.exit(1);
  }

  const projectId =
    args.project ||
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID ||
    (isEmulator ? 'demo-athelitpro' : '');

  if (!projectId) {
    throw new Error(
      'Firebase project ID is required. Pass --project <projectId> or set GCLOUD_PROJECT / FIREBASE_PROJECT_ID.'
    );
  }

  if (!Number.isInteger(args.startOrderNum) || args.startOrderNum < 0) {
    throw new Error('--start-order-num must be a non-negative integer.');
  }
  if (!Number.isInteger(args.startBillNum) || args.startBillNum < 0) {
    throw new Error('--start-bill-num must be a non-negative integer.');
  }

  if (getApps().length === 0) {
    if (isEmulator) {
      initializeApp({ projectId });
    } else {
      initializeApp({
        credential: applicationDefault(),
        projectId,
      });
    }
  }

  const db = getFirestore();
  const auth = getAuth();
  const now = new Date().toISOString();

  console.log(`Bootstrapping AthleitPRO backend on project "${projectId}" (${isEmulator ? 'EMULATOR' : 'CLOUD'})...`);

  // 1. Seed 9 workflowStages idempotently (preserve admin customizations if docs exist)
  let stagesCreated = 0;
  for (const stage of DEFAULT_STAGES) {
    const created = await createIfMissing(db.collection('workflowStages').doc(stage.id), stage);
    if (created) stagesCreated += 1;
  }

  // 2. Seed factorySettings/default idempotently
  const settingsCreated = await createIfMissing(db.collection('factorySettings').doc('default'), {
    ...DEFAULT_FACTORY_SETTINGS,
    updatedAt: now,
  });

  // 3. Seed factorySettings/counters idempotently (never overwrite existing counters)
  const countersCreated = await createIfMissing(db.collection('factorySettings').doc('counters'), {
    lastOrderNumber: args.startOrderNum,
    lastBillNumber: args.startBillNum,
    updatedAt: now,
  });

  // 4. Seed 6 cuttingTables idempotently (all Available when not --demo)
  let tablesCreated = 0;
  for (const table of buildDefaultCuttingTables()) {
    const created = await createIfMissing(db.collection('cuttingTables').doc(table.id), table);
    if (created) tablesCreated += 1;
  }

  // 5. Provision first Admin user (if email/password provided or --demo fallback)
  const adminEmail = args.email || process.env.BOOTSTRAP_ADMIN_EMAIL || (args.demo ? 'admin.demo@example.invalid' : null);
  const adminPassword =
    args.password || process.env.BOOTSTRAP_ADMIN_PASSWORD || (args.demo ? 'EmulatorOnlyDemoPassword!1' : null);
  const adminName = args.name || process.env.BOOTSTRAP_ADMIN_NAME || 'Factory Operations Admin';

  let adminResult = null;
  if (adminEmail) {
    adminResult = await upsertAdminUser(auth, db, {
      email: adminEmail,
      password: adminPassword,
      name: adminName,
    });
  } else {
    console.warn(
      'WARN: No --email / BOOTSTRAP_ADMIN_EMAIL supplied; skipped creating first admin user. ' +
        'Re-run with --email --password --name to provision the initial admin.'
    );
  }

  // 6. Optional emulator-only demo dataset
  if (args.demo) {
    await seedDemoEmulatorData(auth, db);
  }

  console.log('Bootstrap complete:', {
    projectId,
    mode: isEmulator ? 'emulator' : 'cloud',
    stagesCreated,
    settingsCreated,
    countersCreated,
    tablesCreated,
    adminProvisioned: adminResult ? `${adminResult.email} (${adminResult.staffId})` : null,
    demoSeeded: args.demo,
  });
}

main().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
