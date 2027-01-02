import { HttpsError } from 'firebase-functions/v2/https';
import {
  APPROVAL_SCOPE_MODES,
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
  if (!caller?.staffId) {
    throw new HttpsError(
      'permission-denied',
      'Missing staffId claim on account. Please sign out and sign back in.'
    );
  }

  const ref = db.collection('staff').doc(caller.staffId);
  const staffSnap = typeof txOrDb.get === 'function' ? await txOrDb.get(ref) : await ref.get();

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
  const hasExplicitScope =
    data.approvalScopeMode !== undefined && APPROVAL_SCOPE_MODES.includes(data.approvalScopeMode);
  const approvalScopeMode = isAdmin
    ? 'all'
    : hasExplicitScope
    ? data.approvalScopeMode
    : Array.isArray(data.approvedStageIds)
    ? 'assigned_stages'
    : 'all';
  const approvedStageIds =
    isAdmin || approvalScopeMode === 'all'
      ? []
      : Array.isArray(data.approvedStageIds)
      ? data.approvedStageIds.filter((s) => typeof s === 'string' && s.trim() !== '')
      : [];

  return {
    staffId: staffSnap.id,
    isAdmin,
    name: data.name || caller.name || caller.email || 'Factory User',
    roleTitle: data.role || (isAdmin ? 'Factory Operations Admin' : 'Factory Staff'),
    department: data.department || '',
    authRole: caller.role,
    approvalScopeMode,
    approvedStageIds,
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

export function actorHasPermission(actor, permission) {
  if (actor?.isAdmin || actor?.authRole === 'admin') return true;
  const perms = Array.isArray(actor?.permissions) ? actor.permissions : [];
  return perms.includes(permission);
}

export function canEditBookingMeta(actor) {
  return (
    actorHasPermission(actor, 'orders.edit_booking') ||
    actorHasPermission(actor, 'production.override')
  );
}

export function canSkipStages(actor) {
  return (
    actorHasPermission(actor, 'production.skip_stages') ||
    actorHasPermission(actor, 'production.override')
  );
}

export function canReverseAnyStage(actor) {
  return (
    actor?.isAdmin ||
    actor?.authRole === 'admin' ||
    actorHasPermission(actor, 'production.reverse_any')
  );
}

export function canUpdateStageStatus(actor) {
  return (
    actorHasPermission(actor, 'production.stage_status') ||
    actorHasPermission(actor, 'production.advance')
  );
}

export function actorCanApproveStage(actor, stageId) {
  if (actor?.isAdmin || actor?.authRole === 'admin') return true;
  if (actor?.approvalScopeMode === 'all') return true;
  if (!stageId) return false;
  const allowed = Array.isArray(actor?.approvedStageIds) ? actor.approvedStageIds : [];
  return allowed.includes(stageId);
}

/**
 * Enforces that a staff actor is authorized to approve / act on a specific workflow stage.
 */
export function assertCanApproveStage(actor, stageId, stageName = '') {
  if (actorCanApproveStage(actor, stageId)) return;
  const label = stageName ? `"${stageName}"` : `"${stageId}"`;
  throw new HttpsError(
    'permission-denied',
    `You are not authorized to approve or modify the ${label} stage.`
  );
}
