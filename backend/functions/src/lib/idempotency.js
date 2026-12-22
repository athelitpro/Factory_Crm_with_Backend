import crypto from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';

export function extractIdempotencyKey(rawKey) {
  if (rawKey === undefined || rawKey === null || rawKey === '') {
    return null;
  }
  if (typeof rawKey !== 'string') {
    throw new HttpsError('invalid-argument', 'idempotencyKey must be a string.');
  }
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  if (trimmed.length > 128 || !/^[A-Za-z0-9:._-]+$/.test(trimmed)) {
    throw new HttpsError(
      'invalid-argument',
      'idempotencyKey must be 1..128 characters using letters, numbers, ":", ".", "_", or "-".'
    );
  }
  return trimmed;
}

export function buildIdempotencyDocId(scope, key, actorUid = 'anon') {
  const hash = crypto
    .createHash('sha256')
    .update(`${scope}:${actorUid}:${key}`)
    .digest('hex')
    .slice(0, 32);
  return `${scope}_${hash}`;
}

/**
 * Checks if an idempotencyKey was already committed inside the current transaction.
 * Call during the transaction READ phase (before any writes).
 */
export async function readIdempotencyRecord(txOrDb, db, { scope, key, actorUid }) {
  if (!key) return null;
  const docId = buildIdempotencyDocId(scope, key, actorUid);
  const ref = db.collection('idempotencyKeys').doc(docId);
  const snap = typeof txOrDb.get === 'function' ? await txOrDb.get(ref) : await ref.get();
  return {
    ref,
    exists: snap.exists,
    result: snap.exists ? snap.data()?.result ?? null : null,
  };
}

export function writeIdempotencyRecord(tx, ref, { scope, key, actorUid, result, now }) {
  if (!ref || !key) return;
  tx.set(ref, {
    scope,
    key,
    actorUid,
    result,
    createdAt: now,
    expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
  });
}
