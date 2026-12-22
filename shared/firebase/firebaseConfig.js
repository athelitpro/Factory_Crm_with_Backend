/**
 * Shared Firebase configuration loader (environment-based).
 *
 * Both apps/factory and apps/customer read these Vite environment variables
 * to connect to the single shared AthleitPRO Firebase project.
 */

export const useEmulators =
  String(import.meta.env.VITE_USE_EMULATORS || '').toLowerCase() === 'true';

export const appCheckSiteKey = String(
  import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY || ''
).trim();

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || (useEmulators ? 'demo-api-key' : ''),
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    (useEmulators ? 'demo-athelitpro.firebaseapp.com' : ''),
  projectId:
    import.meta.env.VITE_FIREBASE_PROJECT_ID || (useEmulators ? 'demo-athelitpro' : ''),
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET ||
    (useEmulators ? 'demo-athelitpro.appspot.com' : ''),
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || (useEmulators ? '000000000000' : ''),
  appId: import.meta.env.VITE_FIREBASE_APP_ID || (useEmulators ? '1:000000000000:web:demo' : ''),
};

export function isFirebaseConfigured() {
  if (useEmulators) {
    return Boolean(firebaseConfig.projectId);
  }
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId
  );
}

export function assertFirebaseConfigured() {
  if (!isFirebaseConfigured()) {
    throw new Error(
      'Firebase environment variables are not configured. Copy .env.example to .env.local and fill in VITE_FIREBASE_* values.'
    );
  }
  return firebaseConfig;
}
