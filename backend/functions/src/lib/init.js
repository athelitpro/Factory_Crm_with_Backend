import { getApps, initializeApp } from 'firebase-admin/app';
import { setGlobalOptions } from 'firebase-functions/v2';

if (getApps().length === 0) {
  initializeApp();
}

setGlobalOptions({
  region: 'asia-south1',
  timeoutSeconds: 60,
  memory: '256MiB',
  maxInstances: 40,
  minInstances: 0,
});
