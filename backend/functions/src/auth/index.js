import '../lib/init.js';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireAuth } from '../lib/auth.js';
import { createCallable } from '../lib/callable.js';
import { enforceRateLimit } from '../lib/rateLimit.js';
import { assertPlainObject, normalizePhone10, rejectUnknownKeys } from '../lib/validators.js';

export const claimCustomerAccess = createCallable('claimCustomerAccess', async (request) => {
  const authContext = requireAuth(request);
  const payload = request.data === undefined || request.data === null ? {} : request.data;
  assertPlainObject(payload, 'request');
  rejectUnknownKeys(payload, [], 'claimCustomerAccess');

  const rawPhone = authContext.token?.phone_number;
  if (typeof rawPhone !== 'string' || !rawPhone.trim()) {
    throw new HttpsError(
      'failed-precondition',
      'Phone verification is required to access the customer portal.'
    );
  }

  const normalized = normalizePhone10(rawPhone);
  if (!/^\d{10}$/.test(normalized)) {
    throw new HttpsError(
      'invalid-argument',
      'Your verified phone number could not be matched to a 10-digit mobile number.'
    );
  }

  const db = getFirestore();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  let claimedProfile = null;

  await db.runTransaction(async (tx) => {
    const rate = await enforceRateLimit(tx, db, {
      bucketKey: `claim_${authContext.uid}`,
      maxRequests: 20,
      windowMs: 60_000,
      nowMs,
      errorMessage: 'Too many portal verification attempts. Please wait a minute and try again.',
    });

    const snap = await tx.get(
      db.collection('customers').where('phoneNormalized', '==', normalized).limit(2)
    );

    if (snap.empty) {
      throw new HttpsError(
        'not-found',
        'This mobile number is not registered for customer portal access.'
      );
    }

    if (snap.size > 1) {
      throw new HttpsError(
        'failed-precondition',
        'Unable to verify customer account. Please contact factory support.'
      );
    }

    const docSnap = snap.docs[0];
    const customer = docSnap.data();

    if (customer.portalEnabled !== true) {
      throw new HttpsError(
        'permission-denied',
        'Customer portal access is currently disabled for your account.'
      );
    }

    if (customer.authUid && customer.authUid !== authContext.uid) {
      throw new HttpsError(
        'permission-denied',
        'This customer account is already linked to another login session. Please contact factory support.'
      );
    }

    rate.persist();
    tx.update(docSnap.ref, {
      authUid: authContext.uid,
      updatedAt: now,
    });

    claimedProfile = {
      customerId: docSnap.id,
      customerName: customer.name,
      contactPerson: customer.contactPerson,
      phone: customer.phone,
    };
  });

  await getAuth().setCustomUserClaims(authContext.uid, {
    role: 'customer',
    customerId: claimedProfile.customerId,
  });

  return claimedProfile;
});
