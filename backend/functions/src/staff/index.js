import '../lib/init.js';
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import {
  APPROVAL_SCOPE_MODES,
  AUTH_ROLES,
  DEFAULT_DEPARTMENT_TEMPLATES,
  DEFAULT_STAFF_MODULES,
  DEFAULT_STAFF_PERMISSIONS,
  STAFF_DEPARTMENTS,
  STAFF_MODULE_IDS,
  STAFF_PERMISSION_IDS,
  STAFF_SHIFTS,
  STAFF_STATUSES,
} from '../lib/constants.js';
import { loadOrderedStages } from '../lib/stages.js';
import { generateAndSendStaffPasswordSetupEmail } from '../lib/email.js';
import {
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../lib/idempotency.js';
import { enforceRateLimit } from '../lib/rateLimit.js';
import {
  assertPlainObject,
  optionalBoolean,
  optionalString,
  rejectUnknownKeys,
  requireEmail,
  requireEnum,
  requireNonEmptyString,
} from '../lib/validators.js';

function deriveUsername(name, email) {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  return slug || email.split('@')[0] || 'staff';
}

function sanitizeAllowedList(rawList, allowedList, fieldName) {
  if (!Array.isArray(rawList)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be an array.`);
  }
  const allowedSet = new Set(allowedList);
  const seen = new Set();
  const clean = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const val = requireNonEmptyString(rawList[i], `${fieldName}[${i}]`, { maxLength: 64 });
    if (!allowedSet.has(val)) {
      throw new HttpsError('invalid-argument', `Invalid ${fieldName} entry: ${val}`);
    }
    if (!seen.has(val)) {
      seen.add(val);
      clean.push(val);
    }
  }
  return clean;
}

function normalizeDeptKey(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+(departement|department)$/i, '');
}

function resolveDepartmentTemplate(settingsData, department) {
  const targetKey = normalizeDeptKey(department);
  const custom = settingsData?.departmentTemplates;
  if (custom && typeof custom === 'object') {
    const exactKey = Object.keys(custom).find((k) => normalizeDeptKey(k) === targetKey);
    if (exactKey && custom[exactKey]) return custom[exactKey];
  }
  const builtInKey = Object.keys(DEFAULT_DEPARTMENT_TEMPLATES).find(
    (k) => normalizeDeptKey(k) === targetKey
  );
  return builtInKey ? DEFAULT_DEPARTMENT_TEMPLATES[builtInKey] : null;
}

function sanitizeStageIdList(rawList, validStageIds, fieldName) {
  if (!Array.isArray(rawList)) {
    throw new HttpsError('invalid-argument', `${fieldName} must be an array.`);
  }
  const seen = new Set();
  const clean = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const val = requireNonEmptyString(rawList[i], `${fieldName}[${i}]`, { maxLength: 80 });
    if (validStageIds && validStageIds.size > 0 && !validStageIds.has(val)) {
      throw new HttpsError('invalid-argument', `Invalid workflow stage ID in ${fieldName}: ${val}`);
    }
    if (!seen.has(val)) {
      seen.add(val);
      clean.push(val);
    }
  }
  return clean;
}

export const createStaffAccount = createCallable('createStaffAccount', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(
    data,
    [
      'name',
      'email',
      'password',
      'authRole',
      'role',
      'department',
      'shift',
      'modules',
      'permissions',
      'approvalScopeMode',
      'approvedStageIds',
      'idempotencyKey',
    ],
    'createStaffAccount'
  );

  const idempotencyKey = extractIdempotencyKey(data.idempotencyKey);
  const name = requireNonEmptyString(data.name, 'name', { maxLength: 120 });
  const email = requireEmail(data.email, 'email');
  const authRole = requireEnum(data.authRole, AUTH_ROLES, 'authRole');
  const roleTitle = optionalString(data.role, 'role', { maxLength: 120 }) || '';
  const department = requireNonEmptyString(data.department, 'department', { maxLength: 80 });
  const shift = optionalString(data.shift, 'shift', { maxLength: 80 }) || '';

  const db = getFirestore();
  const auth = getAuth();

  if (idempotencyKey) {
    const existingIdem = await readIdempotencyRecord(db, db, {
      scope: 'createStaffAccount',
      key: idempotencyKey,
      actorUid: caller.uid,
    });
    if (existingIdem?.exists && existingIdem.result) {
      return existingIdem.result;
    }
  }

  // Load settings & live stages for defaults and stage validation
  const [settingsSnap, orderedStages] = await Promise.all([
    db.collection('factorySettings').doc('default').get(),
    loadOrderedStages(db, db),
  ]);
  const settingsData = settingsSnap.exists ? settingsSnap.data() : {};
  const validStageIds = new Set(orderedStages.map((s) => s.id));
  const deptTemplate = resolveDepartmentTemplate(settingsData, department);

  const modules =
    authRole === 'admin'
      ? [...STAFF_MODULE_IDS]
      : data.modules !== undefined
      ? sanitizeAllowedList(data.modules, STAFF_MODULE_IDS, 'modules')
      : Array.isArray(deptTemplate?.modules)
      ? sanitizeAllowedList(deptTemplate.modules, STAFF_MODULE_IDS, 'departmentTemplate.modules')
      : [...DEFAULT_STAFF_MODULES];

  const permissions =
    authRole === 'admin'
      ? [...STAFF_PERMISSION_IDS]
      : data.permissions !== undefined
      ? sanitizeAllowedList(data.permissions, STAFF_PERMISSION_IDS, 'permissions')
      : Array.isArray(deptTemplate?.permissions)
      ? sanitizeAllowedList(
          deptTemplate.permissions,
          STAFF_PERMISSION_IDS,
          'departmentTemplate.permissions'
        )
      : [...DEFAULT_STAFF_PERMISSIONS];

  const approvalScopeMode =
    authRole === 'admin'
      ? 'all'
      : data.approvalScopeMode !== undefined
      ? requireEnum(data.approvalScopeMode, APPROVAL_SCOPE_MODES, 'approvalScopeMode')
      : APPROVAL_SCOPE_MODES.includes(deptTemplate?.approvalScopeMode)
      ? deptTemplate.approvalScopeMode
      : 'assigned_stages';

  const approvedStageIds =
    authRole === 'admin' || approvalScopeMode === 'all'
      ? []
      : data.approvedStageIds !== undefined
      ? sanitizeStageIdList(data.approvedStageIds, validStageIds, 'approvedStageIds')
      : Array.isArray(deptTemplate?.approvedStageIds)
      ? deptTemplate.approvedStageIds.filter((id) =>
          validStageIds.size > 0 ? validStageIds.has(id) : true
        )
      : [];

  const hasExplicitPassword =
    data.password !== undefined && data.password !== null && data.password !== '';
  let password;
  if (hasExplicitPassword) {
    password = requireNonEmptyString(data.password, 'password', { maxLength: 128 });
    if (password.length < 6) {
      throw new HttpsError('invalid-argument', 'password must be at least 6 characters.');
    }
  } else {
    password = `${crypto.randomBytes(16).toString('hex')}Aa1!`;
  }

  // Pre-check Firestore uniqueness & caller active state before creating Auth user
  await resolveStaffActor(db, db, caller);
  const existingStaffEmail = await db
    .collection('staff')
    .where('email', '==', email)
    .limit(1)
    .get();
  if (!existingStaffEmail.empty) {
    throw new HttpsError('already-exists', `A staff account for ${email} already exists.`);
  }

  let userRecord;
  try {
    userRecord = await auth.createUser({
      email,
      password,
      displayName: name,
      emailVerified: false,
      disabled: false,
    });
  } catch (err) {
    if (err?.code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', `Email ${email} is already registered.`);
    }
    throw new HttpsError('internal', `Failed to create Auth user: ${err?.message || 'Unknown error'}`);
  }

  const staffId = `stf-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  let replayedResult = null;

  try {
    await auth.setCustomUserClaims(userRecord.uid, {
      role: authRole,
      staffId,
    });

    await db.runTransaction(async (tx) => {
      const actor = await resolveStaffActor(tx, db, caller);
      const idem = idempotencyKey
        ? await readIdempotencyRecord(tx, db, {
            scope: 'createStaffAccount',
            key: idempotencyKey,
            actorUid: caller.uid,
          })
        : null;
      if (idem?.exists && idem.result) {
        replayedResult = idem.result;
        return;
      }

      const staffDoc = {
        id: staffId,
        uid: userRecord.uid,
        name,
        username: deriveUsername(name, email),
        email,
        authRole,
        role: roleTitle,
        department,
        shift,
        modules,
        permissions,
        approvalScopeMode,
        approvedStageIds,
        status: 'Active',
        disabled: false,
        createdAt: now,
        updatedAt: now,
      };
      tx.set(db.collection('staff').doc(staffId), staffDoc);

      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Staff',
          actionType: 'staff_created',
          actionLabel: 'Created staff account',
          crmSection: 'Staff',
          partyName: null,
          orderNumber: null,
          affectedRecord: `${name} (${roleTitle})`,
          previousValue: null,
          newValue: `${name} · ${authRole} · ${department}`,
          description: `Created ${authRole} account for ${name} (${email}).`,
        },
        activity: {
          type: 'staff_added',
          message: `Added staff member ${name}`,
          entityId: staffId,
        },
      });

      if (idem?.ref) {
        writeIdempotencyRecord(tx, idem.ref, {
          scope: 'createStaffAccount',
          key: idempotencyKey,
          actorUid: caller.uid,
          result: { staffId, uid: userRecord.uid, passwordSetupEmailSent: false },
          now,
        });
      }
    });
  } catch (err) {
    await auth.deleteUser(userRecord.uid).catch(() => null);
    if (err instanceof HttpsError) throw err;
    throw new HttpsError('internal', `Failed to persist staff record: ${err?.message || 'Unknown error'}`);
  }

  if (replayedResult) {
    await auth.deleteUser(userRecord.uid).catch(() => null);
    return replayedResult;
  }

  let passwordSetupEmailSent = false;
  let setupLink = null;
  if (!hasExplicitPassword) {
    try {
      const emailResult = await generateAndSendStaffPasswordSetupEmail({ email, name });
      passwordSetupEmailSent = Boolean(emailResult?.sent);
      setupLink = emailResult?.setupLink || null;
    } catch {
      passwordSetupEmailSent = false;
      setupLink = null;
    }
  }

  return {
    staffId,
    uid: userRecord.uid,
    passwordSetupEmailSent,
    passwordSetByAdmin: hasExplicitPassword,
    setupLink,
  };
});

export const updateStaffAccount = createCallable('updateStaffAccount', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['staffId', 'patch'], 'updateStaffAccount');

  const staffId = requireNonEmptyString(data.staffId, 'staffId', { maxLength: 80 });
  const patch = assertPlainObject(data.patch, 'patch');
  rejectUnknownKeys(
    patch,
    [
      'name',
      'email',
      'authRole',
      'role',
      'department',
      'shift',
      'status',
      'disabled',
      'modules',
      'permissions',
      'approvalScopeMode',
      'approvedStageIds',
      'password',
    ],
    'updateStaffAccount.patch'
  );

  if (Object.keys(patch).length === 0) {
    throw new HttpsError('invalid-argument', 'At least one field must be provided in patch.');
  }

  const normalizedPatch = {};
  if (patch.name !== undefined) {
    normalizedPatch.name = requireNonEmptyString(patch.name, 'patch.name', { maxLength: 120 });
  }
  if (patch.email !== undefined) {
    normalizedPatch.email = requireEmail(patch.email, 'patch.email');
  }
  if (patch.authRole !== undefined) {
    normalizedPatch.authRole = requireEnum(patch.authRole, AUTH_ROLES, 'patch.authRole');
  }
  if (patch.role !== undefined) {
    normalizedPatch.role = optionalString(patch.role, 'patch.role', { maxLength: 120 }) || '';
  }
  if (patch.department !== undefined) {
    normalizedPatch.department = requireNonEmptyString(
      patch.department,
      'patch.department',
      { maxLength: 80 }
    );
  }
  if (patch.shift !== undefined) {
    normalizedPatch.shift = optionalString(patch.shift, 'patch.shift', { maxLength: 80 }) || '';
  }
  if (patch.status !== undefined) {
    normalizedPatch.status = requireEnum(patch.status, STAFF_STATUSES, 'patch.status');
  }
  if (patch.disabled !== undefined) {
    normalizedPatch.disabled = optionalBoolean(patch.disabled, 'patch.disabled', false);
  }
  if (patch.modules !== undefined) {
    normalizedPatch.modules = sanitizeAllowedList(patch.modules, STAFF_MODULE_IDS, 'patch.modules');
  }
  if (patch.permissions !== undefined) {
    normalizedPatch.permissions = sanitizeAllowedList(
      patch.permissions,
      STAFF_PERMISSION_IDS,
      'patch.permissions'
    );
  }
  if (patch.approvalScopeMode !== undefined) {
    normalizedPatch.approvalScopeMode = requireEnum(
      patch.approvalScopeMode,
      APPROVAL_SCOPE_MODES,
      'patch.approvalScopeMode'
    );
  }

  let newPassword = '';
  let passwordChanged = false;
  if (patch.password !== undefined && patch.password !== null && patch.password !== '') {
    newPassword = requireNonEmptyString(patch.password, 'patch.password', { maxLength: 128 });
    if (newPassword.length < 6) {
      throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
    }
    passwordChanged = true;
  }

  const db = getFirestore();
  const auth = getAuth();
  const now = new Date().toISOString();

  if (patch.approvedStageIds !== undefined) {
    const orderedStages = await loadOrderedStages(db, db);
    const validStageIds = new Set(orderedStages.map((s) => s.id));
    normalizedPatch.approvedStageIds = sanitizeStageIdList(
      patch.approvedStageIds,
      validStageIds,
      'patch.approvedStageIds'
    );
  }

  let targetUid = null;
  let nextAuthRole = null;
  let roleChanged = false;
  let authEmailChanged = false;
  let disabledChanged = false;
  let nextDisabled = false;
  let nextDisplayName = null;
  let nextEmail = null;
  let previousStaffRollback = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const staffRef = db.collection('staff').doc(staffId);
    const staffSnap = await tx.get(staffRef);
    if (!staffSnap.exists) {
      throw new HttpsError('not-found', `Staff member ${staffId} not found.`);
    }
    const existing = staffSnap.data();
    previousStaffRollback = {
      name: existing.name ?? '',
      email: existing.email ?? '',
      authRole: existing.authRole ?? 'staff',
      role: existing.role ?? '',
      department: existing.department ?? '',
      shift: existing.shift ?? '',
      status: existing.status ?? 'Active',
      disabled: Boolean(existing.disabled),
      modules: Array.isArray(existing.modules) ? existing.modules : DEFAULT_STAFF_MODULES,
      permissions: Array.isArray(existing.permissions)
        ? existing.permissions
        : DEFAULT_STAFF_PERMISSIONS,
      approvalScopeMode: existing.approvalScopeMode ?? null,
      approvedStageIds: Array.isArray(existing.approvedStageIds) ? existing.approvedStageIds : [],
      updatedAt: existing.updatedAt ?? null,
    };

    const effectiveNextRole = normalizedPatch.authRole || existing.authRole || 'staff';
    const effectiveNextDisabled =
      normalizedPatch.disabled !== undefined
        ? normalizedPatch.disabled
        : Boolean(existing.disabled);

    if (passwordChanged && actor.staffId === staffId) {
      throw new HttpsError(
        'failed-precondition',
        'Use Settings -> Account Profile to change your own password.'
      );
    }

    const losingAdminCapability =
      (existing.authRole === 'admin' && existing.disabled !== true) &&
      (effectiveNextRole !== 'admin' || effectiveNextDisabled === true);

    if (losingAdminCapability) {
      if (actor.staffId === staffId) {
        throw new HttpsError(
          'failed-precondition',
          'You cannot demote or disable your own admin account.'
        );
      }

      const activeAdminsSnap = await tx.get(
        db.collection('staff').where('authRole', '==', 'admin')
      );
      const remainingAdmins = activeAdminsSnap.docs.filter(
        (d) => d.id !== staffId && d.data().disabled !== true
      );
      if (remainingAdmins.length === 0) {
        throw new HttpsError(
          'failed-precondition',
          'At least one enabled Admin account must remain.'
        );
      }
    }

    if (normalizedPatch.email && normalizedPatch.email !== existing.email) {
      const dupEmailSnap = await tx.get(
        db.collection('staff').where('email', '==', normalizedPatch.email).limit(2)
      );
      if (dupEmailSnap.docs.some((d) => d.id !== staffId)) {
        throw new HttpsError(
          'already-exists',
          `Email ${normalizedPatch.email} is already in use by another staff member.`
        );
      }
      authEmailChanged = true;
      nextEmail = normalizedPatch.email;
    }

    if (normalizedPatch.name && normalizedPatch.name !== existing.name) {
      nextDisplayName = normalizedPatch.name;
    }

    targetUid = existing.uid;
    nextAuthRole = effectiveNextRole;
    nextDisabled = effectiveNextDisabled;
    roleChanged =
      normalizedPatch.authRole !== undefined && normalizedPatch.authRole !== existing.authRole;
    disabledChanged =
      normalizedPatch.disabled !== undefined &&
      normalizedPatch.disabled !== Boolean(existing.disabled);

    const prevPerms = Array.isArray(existing.permissions) ? existing.permissions : DEFAULT_STAFF_PERMISSIONS;
    const prevModules = Array.isArray(existing.modules) ? existing.modules : DEFAULT_STAFF_MODULES;
    const prevStages = Array.isArray(existing.approvedStageIds) ? existing.approvedStageIds : [];
    const stagesChanged =
      normalizedPatch.approvedStageIds !== undefined ||
      normalizedPatch.approvalScopeMode !== undefined;
    const permsChanged =
      normalizedPatch.permissions !== undefined ||
      normalizedPatch.modules !== undefined ||
      stagesChanged;

    if (effectiveNextRole === 'admin' && roleChanged) {
      normalizedPatch.modules = [...STAFF_MODULE_IDS];
      normalizedPatch.permissions = [...STAFF_PERMISSION_IDS];
      normalizedPatch.approvalScopeMode = 'all';
      normalizedPatch.approvedStageIds = [];
    } else if (normalizedPatch.approvalScopeMode === 'all') {
      normalizedPatch.approvedStageIds = [];
    }

    tx.update(staffRef, {
      ...normalizedPatch,
      updatedAt: now,
    });

    const prevSummary = permsChanged
      ? `${existing.authRole} · modules(${prevModules.length}) · perms(${prevPerms.length}) · stages(${existing.approvalScopeMode === 'all' ? 'all' : prevStages.length})`
      : `${existing.authRole} · ${existing.status}${existing.disabled ? ' · Disabled' : ''}`;
    const nextModules = normalizedPatch.modules || prevModules;
    const nextPerms = normalizedPatch.permissions || prevPerms;
    const nextScope = normalizedPatch.approvalScopeMode || existing.approvalScopeMode || 'assigned_stages';
    const nextStages = normalizedPatch.approvedStageIds || prevStages;
    const nextSummary = permsChanged
      ? `${nextAuthRole} · modules(${nextModules.length}) · perms(${nextPerms.length}) · stages(${nextScope === 'all' ? 'all' : nextStages.length})`
      : `${nextAuthRole} · ${normalizedPatch.status || existing.status}${effectiveNextDisabled ? ' · Disabled' : ''}`;

    const actionType = roleChanged
      ? nextAuthRole === 'admin'
        ? 'admin_role_granted'
        : 'admin_role_revoked'
      : disabledChanged
      ? effectiveNextDisabled
        ? 'staff_disabled'
        : 'staff_enabled'
      : permsChanged
      ? 'staff_permissions_updated'
      : passwordChanged
      ? 'staff_password_updated'
      : 'staff_updated';

    const actionLabel = roleChanged
      ? nextAuthRole === 'admin'
        ? 'Granted Admin role'
        : 'Revoked Admin role'
      : disabledChanged
      ? effectiveNextDisabled
        ? 'Disabled staff account'
        : 'Enabled staff account'
      : permsChanged
      ? 'Updated staff permissions'
      : passwordChanged
      ? 'Updated staff password'
      : 'Updated staff account';

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Staff',
        actionType,
        actionLabel,
        crmSection: 'Staff',
        partyName: null,
        orderNumber: null,
        affectedRecord: normalizedPatch.name || existing.name,
        previousValue: prevSummary,
        newValue: nextSummary,
        description: `${actionLabel} for ${normalizedPatch.name || existing.name}.`,
      },
      activity: {
        type: actionType,
        message: `${actionLabel} (${normalizedPatch.name || existing.name})`,
        entityId: staffId,
      },
    });
  });

  if (targetUid) {
    const authUpdates = {};
    if (authEmailChanged) authUpdates.email = nextEmail;
    if (nextDisplayName) authUpdates.displayName = nextDisplayName;
    if (disabledChanged) authUpdates.disabled = nextDisabled;
    if (passwordChanged) authUpdates.password = newPassword;

    let authUpdated = false;
    try {
      if (Object.keys(authUpdates).length > 0) {
        await auth.updateUser(targetUid, authUpdates);
        authUpdated = true;
      }

      if (roleChanged) {
        await auth.setCustomUserClaims(targetUid, {
          role: nextAuthRole,
          staffId,
        });
        await auth.revokeRefreshTokens(targetUid);
      } else if (authEmailChanged || disabledChanged || passwordChanged) {
        await auth.revokeRefreshTokens(targetUid);
      }
    } catch (err) {
      if (authUpdated && previousStaffRollback) {
        try {
          await auth.updateUser(targetUid, {
            ...(authEmailChanged ? { email: previousStaffRollback.email } : {}),
            ...(nextDisplayName ? { displayName: previousStaffRollback.name } : {}),
            ...(disabledChanged ? { disabled: previousStaffRollback.disabled } : {}),
          });
        } catch {
          // Best-effort Auth rollback
        }
      }
      if (previousStaffRollback) {
        try {
          await db.collection('staff').doc(staffId).update(previousStaffRollback);
        } catch {
          // Best-effort Firestore rollback
        }
      }
      if (err?.code === 'auth/email-already-exists') {
        throw new HttpsError('already-exists', `Email ${nextEmail} is already registered.`);
      }
      throw new HttpsError(
        'internal',
        `Failed to sync Auth account; changes were rolled back: ${err?.message || 'Unknown error'}`
      );
    }
  }

  return { staffId };
});

export const resendStaffPasswordSetupEmail = createCallable(
  'resendStaffPasswordSetupEmail',
  { maxInstances: 2 },
  async (request) => {
    const caller = requireRole(request, ['admin']);
    const data = assertPlainObject(request.data, 'request');
    rejectUnknownKeys(data, ['staffId'], 'resendStaffPasswordSetupEmail');

    const staffId = requireNonEmptyString(data.staffId, 'staffId', { maxLength: 80 });
    const db = getFirestore();
    const now = new Date().toISOString();

    let targetStaff = null;

    await db.runTransaction(async (tx) => {
      const actor = await resolveStaffActor(tx, db, caller);
      const staffSnap = await tx.get(db.collection('staff').doc(staffId));
      if (!staffSnap.exists) {
        throw new HttpsError('not-found', `Staff member ${staffId} not found.`);
      }
      const staff = staffSnap.data();
      if (staff.disabled === true) {
        throw new HttpsError(
          'failed-precondition',
          'Cannot send a password setup email to a disabled staff account.'
        );
      }
      if (!staff.email) {
        throw new HttpsError(
          'failed-precondition',
          'Staff account does not have an email address.'
        );
      }
      targetStaff = staff;

      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Staff',
          actionType: 'staff_password_reset_sent',
          actionLabel: 'Sent password setup link',
          crmSection: 'Staff',
          partyName: null,
          orderNumber: null,
          affectedRecord: staff.name,
          previousValue: null,
          newValue: staff.email,
          description: `Generated password setup link for ${staff.name} (${staff.email}).`,
        },
        activity: {
          type: 'staff_updated',
          message: `Sent password setup link to ${staff.name}`,
          entityId: staffId,
        },
      });
    });

    const emailResult = await generateAndSendStaffPasswordSetupEmail({
      email: targetStaff.email,
      name: targetStaff.name,
    });

    return {
      staffId,
      sent: Boolean(emailResult?.sent),
      setupLink: emailResult?.setupLink || null,
    };
  }
);

export const updateOwnProfile = createCallable(
  'updateOwnProfile',
  { maxInstances: 2 },
  async (request) => {
    const caller = requireRole(request, ['admin', 'staff']);
    const data = assertPlainObject(request.data, 'request');
    rejectUnknownKeys(data, ['name', 'email', 'password'], 'updateOwnProfile');

    const name = requireNonEmptyString(data.name, 'name', { maxLength: 120 });
    const email = requireEmail(data.email, 'email');
    let password = '';
    if (data.password !== undefined && data.password !== null && data.password !== '') {
      password = requireNonEmptyString(data.password, 'password', { maxLength: 128 });
      if (password.length < 6) {
        throw new HttpsError('invalid-argument', 'Password must be at least 6 characters.');
      }
    }

    const db = getFirestore();
    const auth = getAuth();
    const now = new Date().toISOString();
    const authTimeSec = Number(request.auth?.token?.auth_time) || 0;
    const nowSec = Math.floor(Date.now() / 1000);

    let targetStaffId = caller.staffId || null;
    let emailChanged = false;
    let nameChanged = false;
    let previousProfileRollback = null;

    await db.runTransaction(async (tx) => {
      const rateLimit = await enforceRateLimit(tx, db, {
        bucketKey: `own_profile_${caller.uid}`,
        maxRequests: 10,
        windowMs: 60_000,
      });
      const actor = await resolveStaffActor(tx, db, caller);
      targetStaffId = actor.staffId;
      const staffRef = db.collection('staff').doc(targetStaffId);
      const staffSnap = await tx.get(staffRef);
      if (!staffSnap.exists) {
        throw new HttpsError('not-found', 'Staff profile not found.');
      }
      const existing = staffSnap.data();

      if (email !== existing.email) {
        const dupEmailSnap = await tx.get(
          db.collection('staff').where('email', '==', email).limit(2)
        );
        if (dupEmailSnap.docs.some((d) => d.id !== targetStaffId)) {
          throw new HttpsError(
            'already-exists',
            `Email ${email} is already in use by another account.`
          );
        }
        emailChanged = true;
      }

      if ((emailChanged || Boolean(password)) && (!authTimeSec || nowSec - authTimeSec > 300)) {
        throw new HttpsError(
          'failed-precondition',
          'Recent re-authentication is required before changing your email or password.'
        );
      }

      if (name !== existing.name) {
        nameChanged = true;
      }

      previousProfileRollback = {
        name: existing.name ?? '',
        email: existing.email ?? '',
        updatedAt: existing.updatedAt ?? null,
      };

      rateLimit.persist();

      tx.update(staffRef, {
        name,
        email,
        updatedAt: now,
      });

      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Staff',
          actionType: 'own_profile_updated',
          actionLabel: 'Updated own account profile',
          crmSection: 'Settings',
          partyName: null,
          orderNumber: null,
          affectedRecord: name,
          previousValue: `${existing.name} (${existing.email})`,
          newValue: `${name} (${email})${password ? ' · password changed' : ''}`,
          description: `${name} updated their own account profile.`,
        },
        activity: {
          type: 'staff_updated',
          message: `${name} updated their account profile`,
          entityId: targetStaffId,
        },
      });
    });

    const authUpdate = {};
    if (nameChanged) authUpdate.displayName = name;
    if (emailChanged) authUpdate.email = email;
    if (password) authUpdate.password = password;

    if (Object.keys(authUpdate).length > 0) {
      try {
        await auth.updateUser(caller.uid, authUpdate);
      } catch (err) {
        if (previousProfileRollback && targetStaffId) {
          try {
            await db.collection('staff').doc(targetStaffId).update(previousProfileRollback);
          } catch {
            // Best-effort Firestore rollback
          }
        }
        if (err?.code === 'auth/email-already-exists') {
          throw new HttpsError('already-exists', `Email ${email} is already registered.`);
        }
        throw new HttpsError(
          'internal',
          `Failed to update Auth profile; changes were rolled back: ${err?.message || 'Unknown error'}`
        );
      }
    }

    return {
      staffId: targetStaffId,
      name,
      email,
      passwordUpdated: Boolean(password),
    };
  }
);
