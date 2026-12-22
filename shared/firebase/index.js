import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { getStorage, connectStorageEmulator } from 'firebase/storage';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'firebase/functions';
import {
  appCheckSiteKey,
  firebaseConfig,
  isFirebaseConfigured,
  assertFirebaseConfigured,
  useEmulators,
} from './firebaseConfig';

export {
  appCheckSiteKey,
  firebaseConfig,
  isFirebaseConfigured,
  assertFirebaseConfigured,
  useEmulators,
};

export const FUNCTIONS_REGION = 'asia-south1';

export const FIRESTORE_COLLECTIONS = {
  CUSTOMERS: 'customers',
  STAFF: 'staff',
  ORDERS: 'orders',
  CUSTOMER_ORDERS: 'customerOrders',
  ARCHIVED_ORDERS: 'archivedOrders',
  CUTTING_TABLES: 'cuttingTables',
  WORKFLOW_STAGES: 'workflowStages',
  AUDIT_LOGS: 'auditLogs',
  ACTIVITY_LOGS: 'activityLogs',
  CUSTOMER_MESSAGES: 'customerMessages',
  FACTORY_SETTINGS: 'factorySettings',
};

let app = null;
let auth = null;
let db = null;
let storage = null;
let functions = null;

if (isFirebaseConfigured()) {
  app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
  functions = getFunctions(app, FUNCTIONS_REGION);

  const globalFlagKey = '__athelitproEmulatorsConnected__';
  if (useEmulators && typeof globalThis !== 'undefined' && !globalThis[globalFlagKey]) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    if (auth.settings) {
      auth.settings.appVerificationDisabledForTesting = true;
    }
    globalThis[globalFlagKey] = true;
  }

  const appCheckFlagKey = '__athelitproAppCheckConnected__';
  if (
    !useEmulators &&
    appCheckSiteKey &&
    typeof window !== 'undefined' &&
    !globalThis[appCheckFlagKey]
  ) {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    globalThis[appCheckFlagKey] = true;
  }
}

export { app, auth, db, storage, functions };

export function extractFirebaseErrorMessage(err, fallback = 'Operation failed. Please try again.') {
  if (!err) return fallback;
  const code = String(err.code || '');
  const rawMessage = String(err.message || '').trim();

  // Strip Firebase prefix like "Firebase: Error (auth/...)." or "functions/..."
  if (code.includes('auth/invalid-credential') || code.includes('auth/wrong-password')) {
    return 'Incorrect email or password. Please verify your credentials and try again.';
  }
  if (code.includes('auth/user-not-found')) {
    return 'No factory account was found for that email address.';
  }
  if (code.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code.includes('auth/invalid-verification-code')) {
    return 'Invalid OTP code. Please check the 6-digit SMS code and try again.';
  }
  if (code.includes('auth/code-expired')) {
    return 'This verification code has expired. Please request a new OTP.';
  }
  if (code.includes('auth/invalid-phone-number')) {
    return 'Please enter a valid 10-digit Indian mobile number.';
  }
  if (code.includes('resource-exhausted')) {
    return rawMessage || 'Too many requests. Please wait a moment and try again.';
  }

  if (rawMessage) {
    return rawMessage.replace(/^Firebase:\s*/i, '').trim();
  }
  return fallback;
}

export async function callFunction(name, payload = undefined) {
  if (!functions) {
    throw new Error(
      'Firebase Functions is not initialized. Check your VITE_FIREBASE_* environment variables.'
    );
  }
  const fn = httpsCallable(functions, name);
  try {
    const res = payload === undefined ? await fn() : await fn(payload);
    return res?.data;
  } catch (err) {
    const message = extractFirebaseErrorMessage(err);
    const wrapped = new Error(message);
    wrapped.code = err?.code || 'unknown';
    wrapped.details = err?.details;
    throw wrapped;
  }
}
