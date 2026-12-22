import { HttpsError } from 'firebase-functions/v2/https';

/**
 * Ensures the caller is authenticated via Firebase Auth.
 */
export function requireAuth(request) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', 'Authentication is required to perform this action.');
  }
  return request.auth;
}

/**
 * Ensures the caller holds one of the allowed custom-claim roles.
 */
export function requireRole(request, allowedRoles) {
  const auth = requireAuth(request);
  const role = auth.token?.role;
  if (!role || !allowedRoles.includes(role)) {
    throw new HttpsError(
      'permission-denied',
      'You do not have permission to perform this action.'
    );
  }
  return {
    uid: auth.uid,
    role,
    staffId: typeof auth.token?.staffId === 'string' ? auth.token.staffId : null,
    customerId: typeof auth.token?.customerId === 'string' ? auth.token.customerId : null,
    email: typeof auth.token?.email === 'string' ? auth.token.email : null,
    name: typeof auth.token?.name === 'string' ? auth.token.name : null,
    token: auth.token,
  };
}

/**
 * Resolves verified actor metadata from the `staff` collection (read-before-write in TX)
 * and rejects disabled or removed staff accounts even if a JWT has not expired yet.
 */
export async function resolveStaffActor(txOrDb, db, caller) {
  let staffSnap = null;
  if (caller.staffId) {
    const ref = db.collection('staff').doc(caller.staffId);
    staffSnap = typeof txOrDb.get === 'function' ? await txOrDb.get(ref) : await ref.get();

    if (!staffSnap.exists) {
      throw new HttpsError(
        'permission-denied',
        'Staff account record was not found or has been removed.'
      );
    }

    const data = staffSnap.data();
    if (data.disabled === true) {
      throw new HttpsError(
        'permission-denied',
        'Your staff account has been disabled by an administrator.'
      );
    }
    if (data.authRole && data.authRole !== caller.role) {
      throw new HttpsError(
        'permission-denied',
        'Your access role has changed. Please sign out and sign back in.'
      );
    }

    return {
      staffId: staffSnap.id,
      name: data.name || caller.name || caller.email || 'Factory User',
      roleTitle: data.role || (caller.role === 'admin' ? 'Factory Operations Admin' : 'Factory Staff'),
      authRole: caller.role,
    };
  }

  return {
    staffId: caller.uid,
    name: caller.name || caller.email || (caller.role === 'admin' ? 'Factory Admin' : 'Factory Staff'),
    roleTitle: caller.role === 'admin' ? 'Factory Operations Admin' : 'Factory Staff',
    authRole: caller.role,
  };
}
