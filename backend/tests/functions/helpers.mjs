import assert from 'node:assert/strict';
import { getApps, initializeApp as initAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';
import { deleteApp, initializeApp as initClientApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth as getClientAuth,
  signInWithCustomToken,
  signOut,
} from 'firebase/auth';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';
import {
  connectStorageEmulator,
  getStorage as getClientStorage,
  ref as storageRef,
  uploadBytes,
} from 'firebase/storage';

export const PROJECT_ID = process.env.GCLOUD_PROJECT || 'demo-athelitpro';
export const BUCKET_NAME = `${PROJECT_ID}.appspot.com`;
export const API_KEY = 'demo-api-key';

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

export const adminApp =
  getApps().length > 0
    ? getApps()[0]
    : initAdminApp({
        projectId: PROJECT_ID,
        storageBucket: BUCKET_NAME,
      });

export const adminAuth = getAdminAuth(adminApp);
export const adminDb = getAdminFirestore(adminApp);
export const adminStorage = getAdminStorage(adminApp);

let clientApp;
let clientAuth;
let clientFunctions;
let clientStorage;

export function getClients() {
  if (!clientApp) {
    clientApp = initClientApp({
      apiKey: API_KEY,
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
      storageBucket: BUCKET_NAME,
      appId: '1:123456:web:demo',
    });
    clientAuth = getClientAuth(clientApp);
    clientFunctions = getFunctions(clientApp, 'asia-south1');
    clientStorage = getClientStorage(clientApp);

    connectAuthEmulator(clientAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFunctionsEmulator(clientFunctions, '127.0.0.1', 5001);
    connectStorageEmulator(clientStorage, '127.0.0.1', 9199);
  }
  return { clientApp, clientAuth, clientFunctions, clientStorage };
}

export async function teardownClients() {
  if (clientApp) {
    await signOut(clientAuth).catch(() => null);
    await deleteApp(clientApp).catch(() => null);
    clientApp = null;
    clientAuth = null;
    clientFunctions = null;
    clientStorage = null;
  }
}

export async function clearAllEmulators() {
  const firestoreRes = await fetch(
    `http://127.0.0.1:8080/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`,
    { method: 'DELETE' }
  );
  if (!firestoreRes.ok) {
    throw new Error(`Failed to clear Firestore emulator: ${firestoreRes.status}`);
  }

  const authRes = await fetch(
    `http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/accounts`,
    { method: 'DELETE' }
  );
  if (!authRes.ok) {
    throw new Error(`Failed to clear Auth emulator: ${authRes.status}`);
  }

  try {
    await adminStorage.bucket(BUCKET_NAME).deleteFiles({ force: true });
  } catch {
    // Ignore when bucket is empty
  }
}

export async function seedBaseline() {
  const now = new Date().toISOString();

  // Create Admin & Staff Auth accounts + Firestore staff docs
  const adminUser = await adminAuth.createUser({
    uid: 'uid-admin',
    email: 'admin@athelitpro.test',
    password: 'Password123!',
    displayName: 'Arjun Menon',
  });
  await adminAuth.setCustomUserClaims(adminUser.uid, {
    role: 'admin',
    staffId: 'stf-admin',
  });

  const staffUser = await adminAuth.createUser({
    uid: 'uid-staff',
    email: 'staff@athelitpro.test',
    password: 'Password123!',
    displayName: 'Imran Shaikh',
  });
  await adminAuth.setCustomUserClaims(staffUser.uid, {
    role: 'staff',
    staffId: 'stf-staff',
  });

  const batch = adminDb.batch();

  batch.set(adminDb.collection('staff').doc('stf-admin'), {
    id: 'stf-admin',
    uid: adminUser.uid,
    name: 'Arjun Menon',
    username: 'arjun.menon',
    email: 'admin@athelitpro.test',
    authRole: 'admin',
    role: 'Factory Operations Admin',
    department: 'Management',
    shift: 'General (09:00 - 18:00)',
    status: 'Active',
    createdAt: now,
    updatedAt: now,
  });

  batch.set(adminDb.collection('staff').doc('stf-staff'), {
    id: 'stf-staff',
    uid: staffUser.uid,
    name: 'Imran Shaikh',
    username: 'imran.shaikh',
    email: 'staff@athelitpro.test',
    authRole: 'staff',
    role: 'Cutting Master',
    department: 'Cutting',
    shift: 'Morning (08:00 - 17:00)',
    status: 'Active',
    approvalScopeMode: 'all',
    approvedStageIds: [],
    permissions: [
      'orders.view',
      'orders.create',
      'orders.edit',
      'orders.media_upload',
      'production.view',
      'production.stage_status',
      'production.advance',
      'cutting.view',
      'cutting.assign',
      'cutting.start',
      'cutting.pause',
      'cutting.resume',
      'cutting.complete',
      'dispatch.view',
      'dispatch.complete',
      'reports.view',
    ],
    createdAt: now,
    updatedAt: now,
  });

  for (const stage of DEFAULT_STAGES) {
    batch.set(adminDb.collection('workflowStages').doc(stage.id), stage);
  }

  batch.set(adminDb.collection('factorySettings').doc('default'), {
    factoryName: 'AthleitPRO Manufacturing Unit',
    unitCode: 'AP-UNIT-01',
    defaultLeadTimeDays: 10,
    dailyCapacityUnits: 850,
    qualityTargetPercent: 98.5,
    notifyOnStageDelay: true,
    customerPortalPublicTracking: false,
    garmentSizes: ['46', '44', '42', '40', '38', '36', '34', '32', '30', '28', '26', '24', '22', '20', '18'],
    updatedAt: now,
  });

  batch.set(adminDb.collection('factorySettings').doc('counters'), {
    lastOrderNumber: 2400,
    lastBillNumber: 1080,
    updatedAt: now,
  });

  for (const t of [
    { id: 'tbl-01', name: 'Table 1', tableNumber: 1 },
    { id: 'tbl-02', name: 'Table 2', tableNumber: 2 },
    { id: 'tbl-03', name: 'Table 3', tableNumber: 3 },
  ]) {
    batch.set(adminDb.collection('cuttingTables').doc(t.id), {
      id: t.id,
      name: t.name,
      tableNumber: t.tableNumber,
      isActive: true,
      status: 'Available',
      assignedOrderId: null,
      assignedAt: null,
      startedAt: null,
    });
  }

  batch.set(adminDb.collection('customers').doc('cust-1'), {
    id: 'cust-1',
    name: 'Apex Athletics FC',
    contactPerson: 'Vikram Singh',
    email: 'vikram@apexathletics.in',
    phone: '+91 98204 11290',
    phoneNormalized: '9820411290',
    city: 'Mumbai, MH',
    segment: 'Sports Academy',
    portalEnabled: true,
    authUid: null,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(adminDb.collection('customers').doc('cust-disabled'), {
    id: 'cust-disabled',
    name: 'Blocked Sports Club',
    contactPerson: 'No Access',
    email: 'blocked@club.in',
    phone: '+91 98204 22222',
    phoneNormalized: '9820422222',
    city: 'Pune, MH',
    segment: 'Sports Academy',
    portalEnabled: false,
    authUid: null,
    createdAt: now,
    updatedAt: now,
  });

  await batch.commit();
}

export async function signInAsUid(uid) {
  const { clientAuth } = getClients();
  const token = await adminAuth.createCustomToken(uid);
  const cred = await signInWithCustomToken(clientAuth, token);
  await cred.user.getIdToken(true);
  return cred.user;
}

export async function signInAsAdmin() {
  return signInAsUid('uid-admin');
}

export async function signInAsStaff() {
  return signInAsUid('uid-staff');
}

export async function signOutClient() {
  const { clientAuth } = getClients();
  await signOut(clientAuth);
}

/**
 * Signs into Auth Emulator via Phone OTP REST endpoints so ID token includes `phone_number`.
 */
export async function signInWithEmulatorPhone(phoneNumberE164) {
  const sendRes = await fetch(
    `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phoneNumber: phoneNumberE164, recaptchaToken: 'test' }),
    }
  );
  const sendJson = await sendRes.json();
  if (!sendRes.ok) {
    throw new Error(`sendVerificationCode failed: ${JSON.stringify(sendJson)}`);
  }

  const [verifyCodeRes, oobRes] = await Promise.all([
    fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/verificationCodes`),
    fetch(`http://127.0.0.1:9099/emulator/v1/projects/${PROJECT_ID}/oobCodes`),
  ]);
  const verifyCodeJson = verifyCodeRes.ok ? await verifyCodeRes.json() : {};
  const oobJson = oobRes.ok ? await oobRes.json() : {};
  const codes = [
    ...(verifyCodeJson.verificationCodes || []),
    ...(oobJson.oobCodes || []),
  ].filter((c) => c.phoneNumber === phoneNumberE164);
  const latest = codes[codes.length - 1];
  if (!latest) {
    throw new Error(`No emulator SMS code found for ${phoneNumberE164}`);
  }

  const verifyRes = await fetch(
    `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=${API_KEY}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionInfo: sendJson.sessionInfo,
        code: latest.code,
      }),
    }
  );
  const verifyJson = await verifyRes.json();
  if (!verifyRes.ok) {
    throw new Error(`signInWithPhoneNumber failed: ${JSON.stringify(verifyJson)}`);
  }

  return {
    uid: verifyJson.localId,
    idToken: verifyJson.idToken,
    refreshToken: verifyJson.refreshToken,
  };
}

/**
 * Calls a callable function directly via client SDK (`httpsCallable`) using current clientAuth user.
 */
export async function callFn(name, data) {
  const { clientFunctions } = getClients();
  const fn = httpsCallable(clientFunctions, name);
  const res = await fn(data);
  return res.data;
}

/**
 * Calls a callable Cloud Function via HTTP using an arbitrary raw ID token (useful for phone auth flow).
 */
export async function callFnWithIdToken(name, data = {}, idToken = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  const url = `http://127.0.0.1:5001/${PROJECT_ID}/asia-south1/${name}`;
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data }),
  });
  const body = await res.json();
  if (!res.ok || body.error) {
    const err = new Error(body?.error?.message || `HTTP ${res.status}`);
    const statusMap = {
      UNAUTHENTICATED: 'functions/unauthenticated',
      PERMISSION_DENIED: 'functions/permission-denied',
      INVALID_ARGUMENT: 'functions/invalid-argument',
      NOT_FOUND: 'functions/not-found',
      ALREADY_EXISTS: 'functions/already-exists',
      FAILED_PRECONDITION: 'functions/failed-precondition',
      RESOURCE_EXHAUSTED: 'functions/resource-exhausted',
      INTERNAL: 'functions/internal',
    };
    err.code = statusMap[body?.error?.status] || `functions/${String(body?.error?.status || 'unknown').toLowerCase()}`;
    throw err;
  }
  return body.result;
}

export async function assertHttpsError(promise, expectedCode) {
  let caught = null;
  try {
    await promise;
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `Expected HttpsError(${expectedCode}), but call succeeded.`);
  assert.equal(
    caught.code,
    `functions/${expectedCode}`,
    `Expected code functions/${expectedCode}, got ${caught.code} (${caught.message})`
  );
  return caught;
}

export async function uploadOrderTestFile(storagePath, contentType, byteLength = 64) {
  const buf = Buffer.alloc(byteLength, 65);
  await adminStorage.bucket(BUCKET_NAME).file(storagePath).save(buf, {
    metadata: { contentType },
  });
  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET_NAME}/o/${encodeURIComponent(storagePath)}?alt=media`;
}

export async function storageFileExists(storagePath) {
  const [exists] = await adminStorage.bucket(BUCKET_NAME).file(storagePath).exists();
  return exists;
}

export async function countAuditLogs() {
  const snap = await adminDb.collection('auditLogs').get();
  return snap.size;
}
