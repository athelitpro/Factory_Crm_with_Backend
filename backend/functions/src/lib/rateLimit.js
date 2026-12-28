import { HttpsError } from 'firebase-functions/v2/https';

/**
 * Enforces a Firestore-backed fixed-window rate limit inside a transaction.
 * Must be called during the transaction READ phase; writes the updated counter via `tx.set`.
 */
export async function enforceRateLimit(
  tx,
  db,
  {
    bucketKey,
    maxRequests,
    windowMs,
    nowMs = Date.now(),
    errorMessage = 'Too many requests. Please wait a moment and try again.',
  }
) {
  const ref = db.collection('rateLimits').doc(bucketKey);
  const snap = await tx.get(ref);
  const existing = snap.exists ? snap.data() : null;

  let windowStartMs = nowMs;
  let count = 1;

  if (existing && typeof existing.windowStartMs === 'number') {
    const elapsed = nowMs - existing.windowStartMs;
    if (elapsed >= 0 && elapsed < windowMs) {
      windowStartMs = existing.windowStartMs;
      count = (Number(existing.count) || 0) + 1;
    }
  }

  if (count > maxRequests) {
    throw new HttpsError('resource-exhausted', errorMessage);
  }

  return {
    persist() {
      tx.set(ref, {
        bucketKey,
        windowStartMs,
        count,
        updatedAt: new Date(nowMs).toISOString(),
        expiresAt: new Date(windowStartMs + windowMs * 2),
      });
    },
  };
}
