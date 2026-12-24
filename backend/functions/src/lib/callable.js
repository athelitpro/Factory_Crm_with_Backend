import { HttpsError, onCall } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';

/**
 * Wraps `firebase-functions/v2/https` `onCall` with:
 * - Optional App Check enforcement when `ENFORCE_APP_CHECK === 'true'`
 * - Region `asia-south1` and bounded timeout/memory defaults
 * - Structured, PII-free telemetry & error logging
 */
export function createCallable(name, optionsOrHandler, maybeHandler) {
  const hasOptions = typeof optionsOrHandler === 'object' && optionsOrHandler !== null;
  const options = hasOptions ? optionsOrHandler : {};
  const handler = hasOptions ? maybeHandler : optionsOrHandler;

  if (typeof handler !== 'function') {
    throw new Error(`createCallable("${name}") requires a handler function.`);
  }

  const enforceAppCheck =
    options.enforceAppCheck !== undefined
      ? Boolean(options.enforceAppCheck)
      : process.env.ENFORCE_APP_CHECK === 'true';

  const callableOptions = {
    region: 'asia-south1',
    minInstances: 0,
    maxInstances: 5,
    timeoutSeconds: 60,
    memory: '256MiB',
    ...options,
    enforceAppCheck,
  };

  return onCall(callableOptions, async (request) => {
    const startMs = Date.now();
    const uid = request.auth?.uid || null;
    const role = request.auth?.token?.role || null;

    try {
      const result = await handler(request);
      logger.info('callable_ok', {
        fn: name,
        uid,
        role,
        durationMs: Date.now() - startMs,
      });
      return result;
    } catch (err) {
      const durationMs = Date.now() - startMs;
      if (err instanceof HttpsError) {
        logger.warn('callable_rejected', {
          fn: name,
          uid,
          role,
          code: err.code,
          durationMs,
        });
        throw err;
      }

      logger.error('callable_error', {
        fn: name,
        uid,
        role,
        message: err?.message || 'Unexpected internal error',
        durationMs,
      });
      throw new HttpsError('internal', 'An unexpected server error occurred. Please try again.');
    }
  });
}
