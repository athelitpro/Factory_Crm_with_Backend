import '../lib/init.js';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import { DEFAULT_GARMENT_SIZES, STAFF_DEPARTMENTS } from '../lib/constants.js';
import {
  assertPlainObject,
  optionalBoolean,
  optionalString,
  rejectUnknownKeys,
  requireNonEmptyString,
  requireNumberInRange,
} from '../lib/validators.js';

const DEFAULT_SETTINGS_BASE = {
  factoryName: 'AthleitPRO Manufacturing Unit',
  unitCode: 'AP-UNIT-01',
  defaultLeadTimeDays: 10,
  dailyCapacityUnits: 850,
  qualityTargetPercent: 98.5,
  notifyOnStageDelay: true,
  customerPortalPublicTracking: false,
  garmentSizes: DEFAULT_GARMENT_SIZES,
};

export const updateFactorySettings = createCallable('updateFactorySettings', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(
    data,
    [
      'factoryName',
      'unitCode',
      'dailyCapacityUnits',
      'defaultLeadTimeDays',
      'qualityTargetPercent',
      'notifyOnStageDelay',
      'customerPortalPublicTracking',
    ],
    'updateFactorySettings'
  );

  if (Object.keys(data).length === 0) {
    throw new HttpsError('invalid-argument', 'At least one settings field must be provided.');
  }

  const patch = {};
  if (data.factoryName !== undefined) {
    patch.factoryName = requireNonEmptyString(data.factoryName, 'factoryName', { maxLength: 160 });
  }
  if (data.unitCode !== undefined) {
    patch.unitCode = optionalString(data.unitCode, 'unitCode', { maxLength: 40 });
    if (!patch.unitCode) {
      throw new HttpsError('invalid-argument', 'unitCode is required.');
    }
  }
  if (data.dailyCapacityUnits !== undefined) {
    patch.dailyCapacityUnits = requireNumberInRange(
      data.dailyCapacityUnits,
      'dailyCapacityUnits',
      { min: 1, max: 1000000, integer: true }
    );
  }
  if (data.defaultLeadTimeDays !== undefined) {
    patch.defaultLeadTimeDays = requireNumberInRange(
      data.defaultLeadTimeDays,
      'defaultLeadTimeDays',
      { min: 1, max: 365, integer: true }
    );
  }
  if (data.qualityTargetPercent !== undefined) {
    patch.qualityTargetPercent = requireNumberInRange(
      data.qualityTargetPercent,
      'qualityTargetPercent',
      { min: 0, max: 100, integer: false }
    );
  }
  if (data.notifyOnStageDelay !== undefined) {
    patch.notifyOnStageDelay = optionalBoolean(data.notifyOnStageDelay, 'notifyOnStageDelay', true);
  }
  if (data.customerPortalPublicTracking !== undefined) {
    patch.customerPortalPublicTracking = optionalBoolean(
      data.customerPortalPublicTracking,
      'customerPortalPublicTracking',
      false
    );
  }

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const settingsRef = db.collection('factorySettings').doc('default');
    const settingsSnap = await tx.get(settingsRef);
    const prev = settingsSnap.exists ? settingsSnap.data() : DEFAULT_SETTINGS_BASE;

    const next = {
      ...DEFAULT_SETTINGS_BASE,
      ...prev,
      ...patch,
      updatedAt: now,
    };

    tx.set(settingsRef, next);

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Settings',
        actionType: 'settings_updated',
        actionLabel: 'Updated factory settings',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: next.unitCode || 'Factory Settings',
        previousValue: `${prev.unitCode || '—'} · ${prev.dailyCapacityUnits ?? '—'} u/day`,
        newValue: `${next.unitCode || '—'} · ${next.dailyCapacityUnits ?? '—'} u/day`,
        description: `Updated factory unit configuration (${next.factoryName}).`,
      },
      activity: {
        type: 'settings_updated',
        message: `Updated factory settings (${next.unitCode})`,
        entityId: 'default',
      },
    });
  });

  return { updatedAt: now };
});

export const updateGarmentSizes = createCallable('updateGarmentSizes', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['garmentSizes'], 'updateGarmentSizes');

  if (!Array.isArray(data.garmentSizes) || data.garmentSizes.length === 0) {
    throw new HttpsError('invalid-argument', 'At least 1 garment size is required.');
  }
  if (data.garmentSizes.length > 50) {
    throw new HttpsError('invalid-argument', 'At most 50 garment sizes are allowed.');
  }

  const normalizedSizes = [];
  const seenLower = new Set();
  for (let i = 0; i < data.garmentSizes.length; i += 1) {
    const label = requireNonEmptyString(data.garmentSizes[i], `garmentSizes[${i}]`, {
      maxLength: 16,
    });
    const key = label.toLowerCase();
    if (seenLower.has(key)) {
      throw new HttpsError('invalid-argument', `Duplicate garment size "${label}".`);
    }
    seenLower.add(key);
    normalizedSizes.push(label);
  }

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const settingsRef = db.collection('factorySettings').doc('default');
    const settingsSnap = await tx.get(settingsRef);
    const prev = settingsSnap.exists ? settingsSnap.data() : DEFAULT_SETTINGS_BASE;
    const prevSizes = Array.isArray(prev.garmentSizes) ? prev.garmentSizes : DEFAULT_GARMENT_SIZES;

    tx.set(
      settingsRef,
      {
        ...DEFAULT_SETTINGS_BASE,
        ...prev,
        garmentSizes: normalizedSizes,
        updatedAt: now,
      },
      { merge: true }
    );

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Settings',
        actionType: 'size_updated',
        actionLabel: 'Updated garment sizes',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: `Garment Sizes (${normalizedSizes.length})`,
        previousValue: prevSizes.join(', '),
        newValue: normalizedSizes.join(', '),
        description: `Updated garment size matrix (${normalizedSizes.length} sizes).`,
      },
      activity: {
        type: 'sizes_updated',
        message: `Updated garment sizes (${normalizedSizes.length} sizes)`,
        entityId: 'default',
      },
    });
  });

  return { garmentSizes: normalizedSizes };
});

export const updateStaffDepartments = createCallable('updateStaffDepartments', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['staffDepartments'], 'updateStaffDepartments');

  if (!Array.isArray(data.staffDepartments) || data.staffDepartments.length === 0) {
    throw new HttpsError('invalid-argument', 'At least 1 department is required.');
  }
  if (data.staffDepartments.length > 50) {
    throw new HttpsError('invalid-argument', 'At most 50 departments are allowed.');
  }

  const normalizedDepts = [];
  const seenLower = new Set();
  for (let i = 0; i < data.staffDepartments.length; i += 1) {
    const label = requireNonEmptyString(data.staffDepartments[i], `staffDepartments[${i}]`, {
      maxLength: 80,
    });
    const key = label.toLowerCase();
    if (seenLower.has(key)) {
      throw new HttpsError('invalid-argument', `Duplicate department "${label}".`);
    }
    seenLower.add(key);
    normalizedDepts.push(label);
  }

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const settingsRef = db.collection('factorySettings').doc('default');
    const settingsSnap = await tx.get(settingsRef);
    const prev = settingsSnap.exists ? settingsSnap.data() : DEFAULT_SETTINGS_BASE;
    const prevDepts = Array.isArray(prev.staffDepartments)
      ? prev.staffDepartments
      : STAFF_DEPARTMENTS;

    tx.set(
      settingsRef,
      {
        ...DEFAULT_SETTINGS_BASE,
        ...prev,
        staffDepartments: normalizedDepts,
        updatedAt: now,
      },
      { merge: true }
    );

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Settings',
        actionType: 'departments_updated',
        actionLabel: 'Updated staff departments',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: null,
        affectedRecord: `Departments (${normalizedDepts.length})`,
        previousValue: prevDepts.join(', '),
        newValue: normalizedDepts.join(', '),
        description: `Updated staff departments (${normalizedDepts.length} options).`,
      },
      activity: {
        type: 'settings_updated',
        message: `Updated staff departments (${normalizedDepts.length} options)`,
        entityId: 'default',
      },
    });
  });

  return { staffDepartments: normalizedDepts };
});
