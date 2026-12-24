import '../lib/init.js';
import crypto from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import { CUSTOMER_SEGMENTS } from '../lib/constants.js';
import {
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../lib/idempotency.js';
import {
  assertPlainObject,
  optionalBoolean,
  optionalEmail,
  optionalString,
  rejectUnknownKeys,
  requireEnum,
  requireNonEmptyString,
  requirePhone10,
} from '../lib/validators.js';

export const addCustomer = createCallable('addCustomer', { maxInstances: 3 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(
    data,
    ['name', 'contactPerson', 'email', 'phone', 'city', 'segment', 'portalEnabled', 'idempotencyKey'],
    'addCustomer'
  );

  const idempotencyKey = extractIdempotencyKey(data.idempotencyKey);
  const name = requireNonEmptyString(data.name, 'name', { maxLength: 160 });
  const contactPerson = requireNonEmptyString(data.contactPerson, 'contactPerson', { maxLength: 120 });
  const email = optionalEmail(data.email, 'email', '');
  const { raw: phone, normalized: phoneNormalized } = requirePhone10(data.phone, 'phone');
  const city = optionalString(data.city, 'city', { defaultValue: 'Mumbai, MH', maxLength: 120 });
  const segment =
    data.segment === undefined
      ? 'Sports Academy'
      : requireEnum(data.segment, CUSTOMER_SEGMENTS, 'segment');
  const portalEnabled = optionalBoolean(data.portalEnabled, 'portalEnabled', true);

  const db = getFirestore();
  const customerId = `cust-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  let result = { customerId };

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const idem = idempotencyKey
      ? await readIdempotencyRecord(tx, db, {
          scope: 'addCustomer',
          key: idempotencyKey,
          actorUid: caller.uid,
        })
      : null;

    if (idem?.exists && idem.result) {
      result = idem.result;
      return;
    }

    const dupPhoneSnap = await tx.get(
      db.collection('customers').where('phoneNormalized', '==', phoneNormalized).limit(1)
    );
    if (!dupPhoneSnap.empty) {
      throw new HttpsError(
        'already-exists',
        `A customer with mobile number ${phone} is already registered.`
      );
    }

    const customerDoc = {
      id: customerId,
      name,
      contactPerson,
      email,
      phone,
      phoneNormalized,
      city,
      segment,
      portalEnabled,
      authUid: null,
      createdAt: now,
      updatedAt: now,
    };

    tx.set(db.collection('customers').doc(customerId), customerDoc);

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Customers',
        actionType: 'customer_added',
        actionLabel: 'Added customer account',
        crmSection: 'Customers',
        partyName: name,
        orderNumber: null,
        affectedRecord: name,
        previousValue: null,
        newValue: `${name} · ${phone} (Portal: ${portalEnabled ? 'Enabled' : 'Disabled'})`,
        description: `Registered customer ${name} (${contactPerson}).`,
      },
      activity: {
        type: 'customer_added',
        message: `Added customer ${name}`,
        entityId: customerId,
      },
    });

    if (idem?.ref) {
      writeIdempotencyRecord(tx, idem.ref, {
        scope: 'addCustomer',
        key: idempotencyKey,
        actorUid: caller.uid,
        result,
        now,
      });
    }
  });

  return result;
});

export const updateCustomer = createCallable('updateCustomer', { maxInstances: 3 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['customerId', 'patch'], 'updateCustomer');

  const customerId = requireNonEmptyString(data.customerId, 'customerId', { maxLength: 80 });
  const patch = assertPlainObject(data.patch, 'patch');
  rejectUnknownKeys(
    patch,
    ['name', 'contactPerson', 'email', 'phone', 'city', 'segment', 'portalEnabled'],
    'updateCustomer.patch'
  );

  if (Object.keys(patch).length === 0) {
    throw new HttpsError('invalid-argument', 'At least one field must be provided in patch.');
  }

  const normalizedPatch = {};
  if (patch.name !== undefined) {
    normalizedPatch.name = requireNonEmptyString(patch.name, 'patch.name', { maxLength: 160 });
  }
  if (patch.contactPerson !== undefined) {
    normalizedPatch.contactPerson = requireNonEmptyString(patch.contactPerson, 'patch.contactPerson', {
      maxLength: 120,
    });
  }
  if (patch.email !== undefined) {
    normalizedPatch.email = optionalEmail(patch.email, 'patch.email', '');
  }
  if (patch.phone !== undefined) {
    const { raw, normalized } = requirePhone10(patch.phone, 'patch.phone');
    normalizedPatch.phone = raw;
    normalizedPatch.phoneNormalized = normalized;
  }
  if (patch.city !== undefined) {
    normalizedPatch.city = optionalString(patch.city, 'patch.city', { defaultValue: '', maxLength: 120 });
  }
  if (patch.segment !== undefined) {
    normalizedPatch.segment = requireEnum(patch.segment, CUSTOMER_SEGMENTS, 'patch.segment');
  }
  if (patch.portalEnabled !== undefined) {
    normalizedPatch.portalEnabled = optionalBoolean(patch.portalEnabled, 'patch.portalEnabled', true);
  }

  const db = getFirestore();
  const now = new Date().toISOString();
  let authUidToRevoke = null;
  let syncOrdersPatch = null;
  let syncProjectionPatch = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const custRef = db.collection('customers').doc(customerId);
    const custSnap = await tx.get(custRef);
    if (!custSnap.exists) {
      throw new HttpsError('not-found', `Customer ${customerId} not found.`);
    }
    const existing = custSnap.data();

    if (
      normalizedPatch.phoneNormalized &&
      normalizedPatch.phoneNormalized !== existing.phoneNormalized
    ) {
      const dupSnap = await tx.get(
        db
          .collection('customers')
          .where('phoneNormalized', '==', normalizedPatch.phoneNormalized)
          .limit(2)
      );
      const conflict = dupSnap.docs.find((d) => d.id !== customerId);
      if (conflict) {
        throw new HttpsError(
          'already-exists',
          `Mobile number ${normalizedPatch.phone} is already assigned to another customer.`
        );
      }
      if (existing.authUid) {
        authUidToRevoke = existing.authUid;
        normalizedPatch.authUid = null;
      }
    }

    const portalDisabledNow =
      normalizedPatch.portalEnabled === false && existing.portalEnabled !== false;
    if (portalDisabledNow && existing.authUid) {
      authUidToRevoke = existing.authUid;
    }

    const nameChanged =
      normalizedPatch.name !== undefined && normalizedPatch.name !== existing.name;
    const phoneChanged =
      normalizedPatch.phone !== undefined && normalizedPatch.phone !== existing.phone;

    if (nameChanged || phoneChanged) {
      syncOrdersPatch = { updatedAt: now };
      if (nameChanged) syncOrdersPatch.customerName = normalizedPatch.name;
      if (phoneChanged) syncOrdersPatch.customerPhone = normalizedPatch.phone;

      if (nameChanged) {
        syncProjectionPatch = {
          customerName: normalizedPatch.name,
          updatedAt: now,
        };
      }
    }

    const prevPortalLabel = existing.portalEnabled ? 'Enabled' : 'Disabled';
    const nextPortal =
      normalizedPatch.portalEnabled !== undefined
        ? normalizedPatch.portalEnabled
        : existing.portalEnabled;
    const nextPortalLabel = nextPortal ? 'Enabled' : 'Disabled';

    tx.update(custRef, {
      ...normalizedPatch,
      updatedAt: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Customers',
        actionType: 'customer_updated',
        actionLabel:
          portalDisabledNow || (normalizedPatch.portalEnabled === true && !existing.portalEnabled)
            ? `Customer portal ${nextPortalLabel.toLowerCase()}`
            : 'Updated customer account',
        crmSection: 'Customers',
        partyName: normalizedPatch.name || existing.name,
        orderNumber: null,
        affectedRecord: normalizedPatch.name || existing.name,
        previousValue:
          normalizedPatch.portalEnabled !== undefined
            ? `Portal: ${prevPortalLabel}`
            : existing.phone,
        newValue:
          normalizedPatch.portalEnabled !== undefined
            ? `Portal: ${nextPortalLabel}`
            : normalizedPatch.phone || existing.phone,
        description: `Updated customer ${normalizedPatch.name || existing.name}.`,
      },
      activity: {
        type: 'customer_updated',
        message: `Updated customer ${normalizedPatch.name || existing.name}`,
        entityId: customerId,
      },
    });
  });

  if (syncOrdersPatch) {
    const ops = [];
    const activeOrdersSnap = await db
      .collection('orders')
      .where('customerId', '==', customerId)
      .get();
    for (const d of activeOrdersSnap.docs) {
      ops.push({ ref: d.ref, patch: syncOrdersPatch });
    }
    if (syncProjectionPatch) {
      const custOrdersSnap = await db
        .collection('customerOrders')
        .where('customerId', '==', customerId)
        .get();
      for (const d of custOrdersSnap.docs) {
        ops.push({ ref: d.ref, patch: syncProjectionPatch });
      }
    }
    for (let i = 0; i < ops.length; i += 400) {
      const batch = db.batch();
      for (const op of ops.slice(i, i + 400)) {
        batch.update(op.ref, op.patch);
      }
      await batch.commit();
    }
  }

  if (authUidToRevoke) {
    try {
      const auth = getAuth();
      await auth.setCustomUserClaims(authUidToRevoke, {});
      await auth.revokeRefreshTokens(authUidToRevoke);
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') {
        throw err;
      }
    }
  }

  return { customerId };
});

export const unlinkCustomerLogin = createCallable('unlinkCustomerLogin', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['customerId'], 'unlinkCustomerLogin');

  const customerId = requireNonEmptyString(data.customerId, 'customerId', { maxLength: 80 });
  const db = getFirestore();
  const now = new Date().toISOString();
  let previousAuthUid = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const custRef = db.collection('customers').doc(customerId);
    const custSnap = await tx.get(custRef);
    if (!custSnap.exists) {
      throw new HttpsError('not-found', `Customer ${customerId} not found.`);
    }
    const existing = custSnap.data();
    previousAuthUid = existing.authUid || null;

    if (previousAuthUid) {
      tx.update(custRef, {
        authUid: null,
        updatedAt: now,
      });
    }

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Customers',
        actionType: 'customer_login_unlinked',
        actionLabel: 'Unlinked customer portal login',
        crmSection: 'Customers',
        partyName: existing.name,
        orderNumber: null,
        affectedRecord: existing.name,
        previousValue: previousAuthUid ? 'Linked session' : 'Not linked',
        newValue: 'Unlinked',
        description: `Unlinked customer portal session for ${existing.name}.`,
      },
      activity: {
        type: 'customer_updated',
        message: `Unlinked portal login for ${existing.name}`,
        entityId: customerId,
      },
    });
  });

  if (previousAuthUid) {
    try {
      const auth = getAuth();
      await auth.setCustomUserClaims(previousAuthUid, {});
      await auth.revokeRefreshTokens(previousAuthUid);
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') {
        throw err;
      }
    }
  }

  return { customerId, unlinked: Boolean(previousAuthUid) };
});
