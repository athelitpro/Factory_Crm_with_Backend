import { HttpsError } from 'firebase-functions/v2/https';
import {
  DEFAULT_STAFF_MODULES,
  DEFAULT_STAFF_PERMISSIONS,
  STAFF_MODULE_IDS,
  STAFF_PERMISSION_IDS,
} from './constants.js';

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

    const isAdmin = caller.role === 'admin';
    return {
      staffId: staffSnap.id,
      isAdmin,
      name: data.name || caller.name || caller.email || 'Factory User',
      roleTitle: data.role || (isAdmin ? 'Factory Operations Admin' : 'Factory Staff'),
      authRole: caller.role,
      modules: isAdmin
        ? [...STAFF_MODULE_IDS]
        : Array.isArray(data.modules)
        ? data.modules
        : [...DEFAULT_STAFF_MODULES],
      permissions: isAdmin
        ? [...STAFF_PERMISSION_IDS]
        : Array.isArray(data.permissions)
        ? data.permissions
        : [...DEFAULT_STAFF_PERMISSIONS],
    };
  }

  const isAdmin = caller.role === 'admin';
  return {
    staffId: caller.uid,
    isAdmin,
    name: caller.name || caller.email || (isAdmin ? 'Factory Admin' : 'Factory Staff'),
    roleTitle: isAdmin ? 'Factory Operations Admin' : 'Factory Staff',
    authRole: caller.role,
    modules: isAdmin ? [...STAFF_MODULE_IDS] : [...DEFAULT_STAFF_MODULES],
    permissions: isAdmin ? [...STAFF_PERMISSION_IDS] : [...DEFAULT_STAFF_PERMISSIONS],
  };
}

/**
 * Enforces a granular action permission on a resolved staff/admin actor.
 * Admins always pass; staff must have the permission in their `staff/{id}.permissions`.
 */
export function assertStaffPermission(actor, permission) {
  if (actor?.isAdmin || actor?.authRole === 'admin') return;
  const perms = Array.isArray(actor?.permissions) ? actor.permissions : [];
  if (!perms.includes(permission)) {
    throw new HttpsError(
      'permission-denied',
      `You do not have the "${permission}" permission required for this operation.`
    );
  }
}
