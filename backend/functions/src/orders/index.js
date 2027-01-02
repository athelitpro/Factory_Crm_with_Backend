import '../lib/init.js';
import crypto from 'node:crypto';
import { getApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/v2/https';
import {
  actorCanApproveStage,
  actorHasPermission,
  assertCanApproveStage,
  assertStaffPermission,
  canEditBookingMeta,
  canReverseAnyStage,
  canSkipStages,
  canUpdateStageStatus,
  requireRole,
  resolveStaffActor,
} from '../lib/auth.js';
import { writeAuditAndActivity, writeStageApproval } from '../lib/audit.js';
import {
  collectRemovedStoragePaths,
  deleteStoragePathsBestEffort,
  validateOrderAttachments,
  validateSafeStorageUrl,
  validateSingleImageEntry,
} from '../lib/attachments.js';
import { createCallable } from '../lib/callable.js';
import {
  extractIdempotencyKey,
  readIdempotencyRecord,
  writeIdempotencyRecord,
} from '../lib/idempotency.js';
import {
  CUSTOMER_SEGMENTS,
  CUTTING_PROGRESS_STATUSES,
  CUTTING_TABLE_STATUSES,
  EVENT_MAX_TEAMS,
  MEDIA_LIMITS,
  ORDER_KINDS,
  PRODUCT_TYPES,
  STAGE_STATUSES,
} from '../lib/constants.js';
import {
  computeOrderPriority,
  getIstDateParts,
  getTodayIstISO,
} from '../lib/dates.js';
import {
  allocateOrderAndBillNumbers,
  billNoExists,
  peekNextOrderAndBillNumbers,
} from '../lib/numbers.js';
import { buildCustomerOrderProjection } from '../lib/projection.js';
import {
  appendStageCompletion,
  isCuttingStage,
  loadOrderedStages,
  truncateStageHistoryOnReverse,
} from '../lib/stages.js';
import {
  assertPlainObject,
  normalizePhone10,
  optionalBoolean,
  optionalEmail,
  optionalIsoDate,
  optionalNullableString,
  optionalString,
  rejectUnknownKeys,
  requireEnum,
  requireIsoDate,
  requireNonEmptyString,
  requireNumberInRange,
  requirePhone10,
  sanitizeAndTotalSizeGrid,
} from '../lib/validators.js';

function assertSafeOptionalDesignImage(value, fieldName) {
  if (value === undefined || value === null || value === '') return;
  validateSafeStorageUrl(value, null, fieldName);
}

function sanitizeProductTypes(rawTypes) {
  if (!Array.isArray(rawTypes) || rawTypes.length === 0) {
    throw new HttpsError('invalid-argument', 'productTypes must be a non-empty array.');
  }
  const seen = new Set();
  const clean = [];
  for (let i = 0; i < rawTypes.length; i += 1) {
    const val = requireEnum(rawTypes[i], PRODUCT_TYPES, `productTypes[${i}]`);
    if (!seen.has(val)) {
      seen.add(val);
      clean.push(val);
    }
  }
  return clean;
}

function sanitizeGarmentItems(rawGarmentItems) {
  if (rawGarmentItems === undefined) return undefined;
  if (!Array.isArray(rawGarmentItems)) {
    throw new HttpsError('invalid-argument', 'garmentItems must be an array.');
  }
  if (rawGarmentItems.length > 10) {
    throw new HttpsError('invalid-argument', 'At most 10 garmentItems are allowed.');
  }
  return rawGarmentItems.map((entry, idx) => {
    const obj = assertPlainObject(entry, `garmentItems[${idx}]`);
    rejectUnknownKeys(obj, ['productType', 'sizeGrid', 'qty'], `garmentItems[${idx}]`);
    const productType = requireEnum(
      obj.productType,
      PRODUCT_TYPES,
      `garmentItems[${idx}].productType`
    );
    const { sizeGrid, totalQty } = sanitizeAndTotalSizeGrid(
      obj.sizeGrid || { half: {}, full: {} },
      `garmentItems[${idx}].sizeGrid`
    );
    return {
      productType,
      sizeGrid,
      qty: totalQty,
    };
  });
}

function sanitizeOrderItems(rawItems, fallbackProductType, fallbackTitle) {
  if (rawItems === undefined) return undefined;
  if (!Array.isArray(rawItems)) {
    throw new HttpsError('invalid-argument', 'items must be an array.');
  }
  if (rawItems.length > 50) {
    throw new HttpsError('invalid-argument', 'At most 50 line items are allowed.');
  }
  return rawItems.map((entry, idx) => {
    const obj = assertPlainObject(entry, `items[${idx}]`);
    rejectUnknownKeys(
      obj,
      ['sku', 'name', 'productType', 'category', 'qty', 'sizeGrid', 'sizes', 'specs'],
      `items[${idx}]`
    );
    const productType = obj.productType
      ? requireNonEmptyString(obj.productType, `items[${idx}].productType`, { maxLength: 80 })
      : obj.category
      ? requireNonEmptyString(obj.category, `items[${idx}].category`, { maxLength: 80 })
      : fallbackProductType;
    const name = obj.name
      ? requireNonEmptyString(obj.name, `items[${idx}].name`, { maxLength: 160 })
      : productType;
    const sku = optionalString(obj.sku, `items[${idx}].sku`, {
      defaultValue: `AP-${String(idx + 1).padStart(2, '0')}`,
      maxLength: 64,
    });
    const specs = optionalString(obj.specs, `items[${idx}].specs`, {
      defaultValue: fallbackTitle,
      maxLength: 500,
    });

    let cleanGrid = null;
    let qty = 0;
    if (obj.sizeGrid !== undefined && obj.sizeGrid !== null) {
      const parsed = sanitizeAndTotalSizeGrid(obj.sizeGrid, `items[${idx}].sizeGrid`);
      cleanGrid = parsed.sizeGrid;
      qty = parsed.totalQty;
    } else if (obj.qty !== undefined) {
      qty = requireNumberInRange(obj.qty, `items[${idx}].qty`, {
        min: 0,
        max: 1000000,
        integer: true,
      });
    }

    return {
      sku,
      name,
      productType,
      category: productType,
      qty,
      sizeGrid: cleanGrid,
      specs,
    };
  });
}

function combineSizeGridsFromGarments(garmentItems) {
  const half = {};
  const full = {};
  let total = 0;
  for (const g of garmentItems) {
    for (const [sz, qty] of Object.entries(g.sizeGrid?.half || {})) {
      half[sz] = (half[sz] || 0) + qty;
      total += qty;
    }
    for (const [sz, qty] of Object.entries(g.sizeGrid?.full || {})) {
      full[sz] = (full[sz] || 0) + qty;
      total += qty;
    }
  }
  return { sizeGrid: { half, full }, totalQty: total };
}

const ORDER_SPEC_KEYS = [
  'serial',
  'label',
  'ourSrc',
  'partyTime',
  'factoryTime',
  'fabric',
  'collar',
  'sleeve',
  'bottom',
  'front',
  'back',
  'packing',
  'button',
  'trackFabric1',
  'trackFabric2',
  'zipperButton',
  'frontNote',
  'backNote',
];

function sanitizeOrderSpecs(rawSpecs) {
  if (rawSpecs === undefined) return undefined;
  if (rawSpecs === null) return {};
  const obj = assertPlainObject(rawSpecs, 'orderSpecs');
  rejectUnknownKeys(obj, ORDER_SPEC_KEYS, 'orderSpecs');
  const clean = {};
  for (const key of ORDER_SPEC_KEYS) {
    if (obj[key] !== undefined) {
      clean[key] = optionalString(obj[key], `orderSpecs.${key}`, {
        defaultValue: '',
        maxLength: 200,
      });
    }
  }
  return clean;
}

function normalizeGridMapForCompare(mapObj) {
  const out = {};
  if (!mapObj || typeof mapObj !== 'object') return out;
  for (const [k, v] of Object.entries(mapObj)) {
    const n = Number(v) || 0;
    if (n > 0) out[k] = n;
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

function normalizeTeamsForDataCompare(teams = []) {
  return (Array.isArray(teams) ? teams : []).map((t) => ({
    id: String(t?.id || ''),
    name: String(t?.name || '').trim(),
    productTypes: [...(Array.isArray(t?.productTypes) ? t.productTypes : [])],
    totalQty: Number(t?.totalQty) || 0,
    garmentItems: (Array.isArray(t?.garmentItems) ? t.garmentItems : [])
      .filter((g) => (Number(g?.qty) || 0) > 0)
      .map((g) => ({
        productType: String(g?.productType || ''),
        qty: Number(g?.qty) || 0,
        half: normalizeGridMapForCompare(g?.sizeGrid?.half),
        full: normalizeGridMapForCompare(g?.sizeGrid?.full),
      })),
  }));
}

function didTeamDataChangeBeyondPhotos(prevTeams, nextTeams) {
  return (
    JSON.stringify(normalizeTeamsForDataCompare(prevTeams)) !==
    JSON.stringify(normalizeTeamsForDataCompare(nextTeams))
  );
}

async function sanitizeAndAggregateEventTeams(rawTeams, orderIdForPhotos = null) {
  if (!Array.isArray(rawTeams) || rawTeams.length === 0) {
    throw new HttpsError('invalid-argument', 'teams must be a non-empty array for event orders.');
  }
  if (rawTeams.length > EVENT_MAX_TEAMS) {
    throw new HttpsError(
      'invalid-argument',
      `An event order can have at most ${EVENT_MAX_TEAMS} teams.`
    );
  }

  const seenTeamIds = new Set();
  const cleanTeams = [];
  const aggByType = new Map();

  for (let i = 0; i < rawTeams.length; i += 1) {
    const entry = assertPlainObject(rawTeams[i], `teams[${i}]`);
    rejectUnknownKeys(
      entry,
      ['id', 'name', 'productTypes', 'garmentItems', 'photo'],
      `teams[${i}]`
    );
    const rawId =
      entry.id !== undefined && entry.id !== null && String(entry.id).trim() !== ''
        ? requireNonEmptyString(String(entry.id).trim(), `teams[${i}].id`, { maxLength: 64 })
        : `team-${i + 1}`;
    if (seenTeamIds.has(rawId)) {
      throw new HttpsError('invalid-argument', `Duplicate team id "${rawId}" in event order.`);
    }
    seenTeamIds.add(rawId);

    const name = requireNonEmptyString(entry.name, `teams[${i}].name`, { maxLength: 100 });
    const rawTypes = Array.isArray(entry.productTypes) ? entry.productTypes : [];
    const teamProductTypes = [];
    for (let t = 0; t < rawTypes.length; t += 1) {
      const pType = requireEnum(rawTypes[t], PRODUCT_TYPES, `teams[${i}].productTypes[${t}]`);
      if (!teamProductTypes.includes(pType)) {
        teamProductTypes.push(pType);
      }
    }

    const rawGarments = sanitizeGarmentItems(entry.garmentItems) || [];
    const teamGarmentMap = new Map();
    let teamTotalQty = 0;
    for (const g of rawGarments) {
      teamTotalQty += g.qty;
      if (!teamProductTypes.includes(g.productType) && g.qty > 0) {
        teamProductTypes.push(g.productType);
      }
      const prevG = teamGarmentMap.get(g.productType);
      if (!prevG) {
        teamGarmentMap.set(g.productType, {
          productType: g.productType,
          sizeGrid: {
            half: { ...(g.sizeGrid?.half || {}) },
            full: { ...(g.sizeGrid?.full || {}) },
          },
          qty: g.qty,
        });
      } else {
        for (const [sz, q] of Object.entries(g.sizeGrid?.half || {})) {
          prevG.sizeGrid.half[sz] = (prevG.sizeGrid.half[sz] || 0) + q;
        }
        for (const [sz, q] of Object.entries(g.sizeGrid?.full || {})) {
          prevG.sizeGrid.full[sz] = (prevG.sizeGrid.full[sz] || 0) + q;
        }
        prevG.qty += g.qty;
      }

      if (g.qty > 0) {
        const agg = aggByType.get(g.productType) || {
          productType: g.productType,
          sizeGrid: { half: {}, full: {} },
          qty: 0,
        };
        for (const [sz, q] of Object.entries(g.sizeGrid?.half || {})) {
          agg.sizeGrid.half[sz] = (agg.sizeGrid.half[sz] || 0) + q;
        }
        for (const [sz, q] of Object.entries(g.sizeGrid?.full || {})) {
          agg.sizeGrid.full[sz] = (agg.sizeGrid.full[sz] || 0) + q;
        }
        agg.qty += g.qty;
        aggByType.set(g.productType, agg);
      }
    }

    const cleanGarments = Array.from(teamGarmentMap.values());
    let validatedPhoto = null;
    if (entry.photo !== undefined && entry.photo !== null) {
      if (!orderIdForPhotos) {
        throw new HttpsError(
          'invalid-argument',
          'orderNumber is required when attaching team photos on event order creation.'
        );
      }
      validatedPhoto = await validateSingleImageEntry(
        null,
        entry.photo,
        orderIdForPhotos,
        `teams[${i}].photo`
      );
    }

    cleanTeams.push({
      id: rawId,
      name,
      productTypes: teamProductTypes,
      garmentItems: cleanGarments,
      totalQty: teamTotalQty,
      photo: validatedPhoto,
    });
  }

  const orderedAggGarments = [];
  for (const pType of PRODUCT_TYPES) {
    const agg = aggByType.get(pType);
    if (agg && agg.qty > 0) {
      orderedAggGarments.push(agg);
    }
  }
  const productTypes = orderedAggGarments.map((g) => g.productType);
  const { sizeGrid, totalQty } = combineSizeGridsFromGarments(orderedAggGarments);

  if (totalQty <= 0) {
    throw new HttpsError(
      'invalid-argument',
      'Event order total quantity across all teams must be greater than 0.'
    );
  }

  return {
    teams: cleanTeams,
    teamCount: cleanTeams.length,
    productTypes,
    garmentItems: orderedAggGarments,
    sizeGrid,
    totalQty,
  };
}

function buildItemsFromGarments(garmentItems, specsText) {
  return garmentItems
    .filter((g) => g.qty > 0)
    .map((g, idx) => {
      const prefix =
        g.productType === 'T-shirt'
          ? 'AP-TSH'
          : g.productType === 'Tracks'
          ? 'AP-TRK'
          : g.productType === 'Shorts'
          ? 'AP-SHT'
          : 'AP-JKT';
      return {
        sku: `${prefix}-0${idx + 1}`,
        name: g.productType,
        productType: g.productType,
        category: g.productType,
        qty: g.qty,
        sizeGrid: g.sizeGrid,
        specs: specsText,
      };
    });
}

function getBucketForOrderPrefix() {
  const app = getApp();
  const configuredBucket =
    app.options?.storageBucket ||
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.STORAGE_BUCKET ||
    `${app.options?.projectId || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-no-project'}.appspot.com`;
  return getStorage().bucket(configuredBucket);
}

async function resolveAssignedTablesForOrder(tx, db, orderId, currentCuttingTableId) {
  const assignedSnap = await tx.get(
    db.collection('cuttingTables').where('assignedOrderId', '==', orderId)
  );
  const refsById = new Map();
  const docs = [];
  for (const d of assignedSnap.docs) {
    refsById.set(d.id, d);
    docs.push(d);
  }
  if (currentCuttingTableId && !refsById.has(currentCuttingTableId)) {
    const fallbackSnap = await tx.get(
      db.collection('cuttingTables').doc(currentCuttingTableId)
    );
    if (fallbackSnap.exists && fallbackSnap.data().assignedOrderId === orderId) {
      docs.push(fallbackSnap);
    }
  }
  return docs;
}

function releaseCuttingTableInTx(tx, tableDoc) {
  const data = tableDoc.data();
  tx.update(tableDoc.ref, {
    status:
      data.status === CUTTING_TABLE_STATUSES.MAINTENANCE
        ? CUTTING_TABLE_STATUSES.MAINTENANCE
        : CUTTING_TABLE_STATUSES.AVAILABLE,
    assignedOrderId: null,
    assignedAt: null,
    startedAt: null,
  });
}

/**
 * Reads booked piece count for a given factoryBookingDate, falling back to
 * summing active `orders` + dispatched `archivedOrders` when `dailyBookingUsage`
 * has not been materialized yet.
 */
async function readDailyBookedPieces(tx, db, dateKey, prefetchedSnap = null) {
  if (!dateKey) return 0;
  const usageSnap =
    prefetchedSnap ?? (await tx.get(db.collection('dailyBookingUsage').doc(dateKey)));
  if (usageSnap.exists) {
    return Number(usageSnap.data()?.totalPieces) || 0;
  }
  const [activeDaySnap, archivedDaySnap] = await Promise.all([
    tx.get(db.collection('orders').where('factoryBookingDate', '==', dateKey)),
    tx.get(db.collection('archivedOrders').where('factoryBookingDate', '==', dateKey)),
  ]);
  let total = 0;
  activeDaySnap.forEach((docSnap) => {
    total += Number(docSnap.data()?.totalQty) || 0;
  });
  archivedDaySnap.forEach((docSnap) => {
    total += Number(docSnap.data()?.totalQty) || 0;
  });
  return total;
}

export const previewNextNumbers = createCallable(
  'previewNextNumbers',
  { maxInstances: 3 },
  async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const payload = request.data === undefined || request.data === null ? {} : request.data;
  assertPlainObject(payload, 'request');
  rejectUnknownKeys(payload, [], 'previewNextNumbers');

  const db = getFirestore();
  const actor = await resolveStaffActor(db, db, caller);
  assertStaffPermission(actor, 'orders.create');
  return peekNextOrderAndBillNumbers(db);
});

export const createOrder = createCallable('createOrder', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(
    data,
    [
      'idempotencyKey',
      'orderKind',
      'orderNumber',
      'billNo',
      'customerMode',
      'customerId',
      'partyName',
      'contactPerson',
      'customerPhone',
      'customerEmail',
      'customerCity',
      'customerSegment',
      'productTypes',
      'title',
      'designer',
      'cuttingMaster',
      'orderPlacedBy',
      'partyBookingDate',
      'factoryBookingDate',
      'dueDate',
      'markUrgent',
      'sizeGrid',
      'garmentItems',
      'items',
      'teams',
      'orderSpecs',
      'internalNotes',
      'customerNote',
      'assignedStaffId',
      'designImage',
      'designImageName',
      'designImageMeta',
      'images',
      'documents',
    ],
    'createOrder'
  );

  const idempotencyKey = extractIdempotencyKey(data.idempotencyKey);

  const requestedOrderNumber =
    data.orderNumber !== undefined && data.orderNumber !== null && data.orderNumber !== ''
      ? requireNonEmptyString(data.orderNumber, 'orderNumber', { maxLength: 32 }).toUpperCase()
      : null;
  const requestedBillNo =
    data.billNo !== undefined && data.billNo !== null && data.billNo !== ''
      ? requireNonEmptyString(data.billNo, 'billNo', { maxLength: 32 }).toUpperCase()
      : null;

  const customerMode = requireEnum(
    data.customerMode || 'existing',
    ['existing', 'new'],
    'customerMode'
  );

  let existingCustomerId = null;
  let newCustomerInput = null;

  if (customerMode === 'existing') {
    existingCustomerId = requireNonEmptyString(data.customerId, 'customerId', { maxLength: 80 });
  } else {
    const partyName = requireNonEmptyString(data.partyName, 'partyName', { maxLength: 160 });
    const { raw: customerPhone, normalized: phoneNormalized } = requirePhone10(
      data.customerPhone,
      'customerPhone'
    );
    const contactPerson = optionalString(data.contactPerson, 'contactPerson', {
      defaultValue: partyName,
      maxLength: 120,
    }) || partyName;
    const customerEmail = optionalEmail(data.customerEmail, 'customerEmail', '');
    const customerCity = optionalString(data.customerCity, 'customerCity', {
      defaultValue: 'India',
      maxLength: 120,
    });
    const customerSegment =
      data.customerSegment === undefined
        ? 'Apparel Partner'
        : requireEnum(data.customerSegment, CUSTOMER_SEGMENTS, 'customerSegment');
    newCustomerInput = {
      name: partyName,
      contactPerson,
      email: customerEmail,
      phone: customerPhone,
      phoneNormalized,
      city: customerCity,
      segment: customerSegment,
    };
  }

  const orderKind =
    data.orderKind === undefined || data.orderKind === null || data.orderKind === ''
      ? 'standard'
      : requireEnum(data.orderKind, ORDER_KINDS, 'orderKind');
  const isEventOrder = orderKind === 'event';
  const cleanOrderSpecs = sanitizeOrderSpecs(data.orderSpecs);

  let eventAgg = null;
  let productTypes;
  let productSummary;
  let sanitizedGarmentItems;
  let cleanSizeGrid;
  let totalQty;

  if (isEventOrder) {
    eventAgg = await sanitizeAndAggregateEventTeams(data.teams, requestedOrderNumber);
    productTypes = eventAgg.productTypes;
    productSummary = productTypes.join(' + ');
    sanitizedGarmentItems = eventAgg.garmentItems;
    cleanSizeGrid = eventAgg.sizeGrid;
    totalQty = eventAgg.totalQty;
  } else {
    productTypes = sanitizeProductTypes(data.productTypes);
    productSummary = productTypes.join(' + ');
    sanitizedGarmentItems = sanitizeGarmentItems(data.garmentItems);
    if (data.sizeGrid !== undefined && data.sizeGrid !== null) {
      const parsed = sanitizeAndTotalSizeGrid(data.sizeGrid, 'sizeGrid');
      cleanSizeGrid = parsed.sizeGrid;
      totalQty = parsed.totalQty;
    } else if (sanitizedGarmentItems && sanitizedGarmentItems.length > 0) {
      const combined = combineSizeGridsFromGarments(sanitizedGarmentItems);
      cleanSizeGrid = combined.sizeGrid;
      totalQty = combined.totalQty;
    } else {
      throw new HttpsError('invalid-argument', 'sizeGrid is required.');
    }
    if (totalQty <= 0) {
      throw new HttpsError(
        'invalid-argument',
        'Order total quantity must be greater than 0.'
      );
    }
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const todayIst = getTodayIstISO(nowDate);
  const dueDate = requireIsoDate(data.dueDate, 'dueDate');
  const partyBookingDate = optionalIsoDate(data.partyBookingDate, 'partyBookingDate', todayIst);
  const factoryBookingDate = optionalIsoDate(data.factoryBookingDate, 'factoryBookingDate', todayIst);
  const markUrgent = optionalBoolean(data.markUrgent, 'markUrgent', false);
  const priority = computeOrderPriority(dueDate, markUrgent, nowDate);

  const designer = optionalString(data.designer, 'designer', { defaultValue: '', maxLength: 120 });
  const cuttingMaster = optionalString(data.cuttingMaster, 'cuttingMaster', {
    defaultValue: '',
    maxLength: 120,
  });
  const orderPlacedByInput = optionalString(data.orderPlacedBy, 'orderPlacedBy', {
    defaultValue: '',
    maxLength: 120,
  });
  const internalNotes = optionalString(data.internalNotes, 'internalNotes', {
    defaultValue: '',
    maxLength: 4000,
  });
  const customerNote =
    optionalString(data.customerNote, 'customerNote', {
      defaultValue: 'Order received and queued for production.',
      maxLength: 2000,
    }) || 'Order received and queued for production.';
  const explicitStaffId = optionalString(data.assignedStaffId, 'assignedStaffId', {
    defaultValue: '',
    maxLength: 80,
  });

  // Media validation (Storage uploads must happen under orders/{orderNumber}/... before TX)
  assertSafeOptionalDesignImage(data.designImage, 'designImage');
  let rawImages = data.images;
  if (data.designImageMeta !== undefined && data.designImageMeta !== null) {
    const metaObj = assertPlainObject(data.designImageMeta, 'designImageMeta');
    if (rawImages === undefined) {
      rawImages = [metaObj];
    } else if (Array.isArray(rawImages)) {
      rawImages = [metaObj, ...rawImages];
    }
  }

  const hasPendingImages = Array.isArray(rawImages) && rawImages.length > 0;
  const hasPendingDocs = Array.isArray(data.documents) && data.documents.length > 0;

  if ((hasPendingImages || hasPendingDocs || data.designImage) && !requestedOrderNumber) {
    throw new HttpsError(
      'invalid-argument',
      'orderNumber is required when attaching uploaded images or documents on order creation.'
    );
  }

  let validatedImages = [];
  let validatedDocuments = [];
  if (requestedOrderNumber && (rawImages !== undefined || data.documents !== undefined)) {
    const checked = await validateOrderAttachments(requestedOrderNumber, {
      images: rawImages,
      documents: data.documents,
    });
    validatedImages = checked.images || [];
    validatedDocuments = checked.documents || [];
  }

  if (data.designImage) {
    const allowedUrls = new Set(validatedImages.map((img) => img.url));
    if (!allowedUrls.has(data.designImage)) {
      throw new HttpsError(
        'invalid-argument',
        'designImage must match one of the validated Storage image URLs.'
      );
    }
  }

  const db = getFirestore();
  let createdOrderId = '';
  let createdBillNo = '';
  let resolvedCustomerId = '';
  let idempotentResult = null;

  await db.runTransaction(async (tx) => {
    const dailyUsageRef = db.collection('dailyBookingUsage').doc(factoryBookingDate);
    const [actor, idemRecord, stages, settingsSnap, dailyUsageSnap] = await Promise.all([
      resolveStaffActor(tx, db, caller),
      readIdempotencyRecord(tx, db, {
        scope: 'createOrder',
        key: idempotencyKey,
        actorUid: caller.uid,
      }),
      loadOrderedStages(tx, db),
      tx.get(db.collection('factorySettings').doc('default')),
      tx.get(dailyUsageRef),
    ]);
    const workflowVersion =
      settingsSnap.exists && Number.isInteger(settingsSnap.data()?.workflowVersion)
        ? settingsSnap.data().workflowVersion
        : 1;
    if (idemRecord?.exists && idemRecord.result) {
      idempotentResult = idemRecord.result;
      return;
    }
    assertStaffPermission(actor, 'orders.create');
    if (customerMode === 'new' && !actor.isAdmin) {
      throw new HttpsError(
        'permission-denied',
        'Only administrators may create new customer records during order creation.'
      );
    }
    if (stages.length === 0) {
      throw new HttpsError(
        'failed-precondition',
        'Workflow stages are not initialized. Run bootstrap first.'
      );
    }

    const currentBookedPieces = await readDailyBookedPieces(
      tx,
      db,
      factoryBookingDate,
      dailyUsageSnap
    );

    const rawDailyLimit = settingsSnap.exists ? settingsSnap.data()?.dailyCapacityUnits : null;
    const dailyLimit =
      Number.isInteger(rawDailyLimit) && rawDailyLimit > 0 ? rawDailyLimit : null;
    if (dailyLimit !== null && currentBookedPieces + totalQty > dailyLimit) {
      const remainingPieces = Math.max(0, dailyLimit - currentBookedPieces);
      throw new HttpsError(
        'failed-precondition',
        `Daily order limit exceeded for ${factoryBookingDate}. ${currentBookedPieces} / ${dailyLimit} pcs already booked (${remainingPieces} pcs remaining), and this order has ${totalQty} pcs. Update the daily order limit in Admin Settings to place this order.`
      );
    }

    const numbers = await allocateOrderAndBillNumbers(tx, db, {
      requestedOrderNumber,
      requestedBillNo,
      allowEmptyBillNo: data.billNo === '' || data.billNo === null,
      now,
    });
    createdOrderId = numbers.orderId;
    createdBillNo = numbers.billNo;

    let customerName;
    let customerPhone;
    let defaultOrderPlacedBy;

    if (customerMode === 'existing') {
      const custSnap = await tx.get(db.collection('customers').doc(existingCustomerId));
      if (!custSnap.exists) {
        throw new HttpsError('not-found', `Customer ${existingCustomerId} not found.`);
      }
      const cust = custSnap.data();
      resolvedCustomerId = custSnap.id;
      customerName = cust.name;
      customerPhone = cust.phone || '';
      defaultOrderPlacedBy = cust.contactPerson || cust.name;
    } else {
      const dupPhoneSnap = await tx.get(
        db
          .collection('customers')
          .where('phoneNormalized', '==', newCustomerInput.phoneNormalized)
          .limit(1)
      );
      if (!dupPhoneSnap.empty) {
        throw new HttpsError(
          'already-exists',
          `A customer with mobile number ${newCustomerInput.phone} is already registered.`
        );
      }
      resolvedCustomerId = `cust-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      customerName = newCustomerInput.name;
      customerPhone = newCustomerInput.phone;
      defaultOrderPlacedBy = newCustomerInput.contactPerson;
    }

    // Optional staff assignment resolution
    let finalAssignedStaffId = explicitStaffId;
    if (finalAssignedStaffId) {
      const staffSnap = await tx.get(db.collection('staff').doc(finalAssignedStaffId));
      if (!staffSnap.exists) {
        throw new HttpsError('not-found', `Assigned staff ${finalAssignedStaffId} not found.`);
      }
    } else if (cuttingMaster) {
      const matchedStaffSnap = await tx.get(
        db.collection('staff').where('name', '==', cuttingMaster).limit(1)
      );
      if (!matchedStaffSnap.empty) {
        finalAssignedStaffId = matchedStaffSnap.docs[0].id;
      }
    }

    const cleanTitle =
      optionalString(data.title, 'title', { defaultValue: '', maxLength: 200 }) ||
      `${customerName} ${productSummary}`;

    const sanitizedItems = isEventOrder ? null : sanitizeOrderItems(data.items, productSummary, cleanTitle);
    const finalItems = isEventOrder
      ? buildItemsFromGarments(
          sanitizedGarmentItems,
          `Event (${eventAgg.teamCount} teams) · ${cleanTitle}`
        )
      : sanitizedItems && sanitizedItems.length > 0
      ? sanitizedItems
      : sanitizedGarmentItems && sanitizedGarmentItems.length > 0
      ? buildItemsFromGarments(sanitizedGarmentItems, cleanTitle)
      : [
          {
            sku: 'AP-01',
            name: productSummary,
            productType: productSummary,
            category: productSummary,
            qty: totalQty,
            sizeGrid: cleanSizeGrid,
            specs: cleanTitle,
          },
        ];

    const firstStage = stages[0];
    const startsInCutting = isCuttingStage(firstStage);

    const designImage =
      optionalNullableString(data.designImage, 'designImage', { maxLength: 2048 }) ||
      validatedImages[0]?.url ||
      null;
    const designImageName =
      optionalNullableString(data.designImageName, 'designImageName', { maxLength: 240 }) ||
      validatedImages[0]?.label ||
      null;

    const orderDoc = {
      id: createdOrderId,
      orderNumber: createdOrderId,
      billNo: createdBillNo,
      customerId: resolvedCustomerId,
      customerName,
      customerPhone,
      productType: productSummary,
      productTypes,
      title: cleanTitle,
      designer,
      cuttingMaster,
      orderPlacedBy: orderPlacedByInput || defaultOrderPlacedBy,
      partyBookingDate,
      factoryBookingDate,
      dueDate,
      createdAt: todayIst,
      updatedAt: now,
      sizeGrid: cleanSizeGrid,
      garmentItems: sanitizedGarmentItems || [],
      items: finalItems,
      totalQty,
      stageId: firstStage.id,
      currentStageStatus: STAGE_STATUSES.PENDING,
      workflowVersion,
      workflowStagesSnapshot: stages.map((s, idx) => ({
        id: s.id,
        name: s.name,
        orderIndex: Number.isInteger(s.orderIndex) ? s.orderIndex : idx,
      })),
      stageHistory: [],
      priority,
      assignedStaffId: finalAssignedStaffId,
      cuttingTableId: null,
      cuttingStatus: startsInCutting ? CUTTING_PROGRESS_STATUSES.PENDING : null,
      cuttingQueuedAt: startsInCutting ? now : null,
      cuttingAssignedAt: null,
      cuttingStartedAt: null,
      cuttingCompletedAt: null,
      attentionFlag: false,
      attentionReason: '',
      internalNotes,
      customerNote,
      designImage,
      designImageName,
      images: validatedImages,
      documents: validatedDocuments,
      ...(isEventOrder
        ? {
            orderKind: 'event',
            teams: eventAgg.teams,
            teamCount: eventAgg.teamCount,
          }
        : {}),
      ...(cleanOrderSpecs !== undefined ? { orderSpecs: cleanOrderSpecs } : {}),
    };

    // Writes begin after all reads
    numbers.persistCounters();
    tx.set(
      dailyUsageRef,
      {
        date: factoryBookingDate,
        totalPieces: currentBookedPieces + totalQty,
        updatedAt: now,
      },
      { merge: true }
    );

    if (customerMode === 'new') {
      tx.set(db.collection('customers').doc(resolvedCustomerId), {
        id: resolvedCustomerId,
        name: newCustomerInput.name,
        contactPerson: newCustomerInput.contactPerson,
        email: newCustomerInput.email,
        phone: newCustomerInput.phone,
        phoneNormalized: newCustomerInput.phoneNormalized,
        city: newCustomerInput.city,
        segment: newCustomerInput.segment,
        portalEnabled: true,
        authUid: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    tx.set(db.collection('orders').doc(createdOrderId), orderDoc);
    tx.set(
      db.collection('customerOrders').doc(createdOrderId),
      buildCustomerOrderProjection(orderDoc, 'active', null)
    );

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Orders',
        actionType: 'order_created',
        actionLabel: 'Created new order',
        crmSection: 'New Order',
        partyName: customerName,
        orderNumber: createdOrderId,
        previousValue: null,
        newValue: `${totalQty} pcs · ${cleanTitle}`,
        description: `Created order ${createdOrderId} (Bill ${createdBillNo}) for ${customerName}.`,
      },
      activity: {
        type: 'order_created',
        message: `Booked ${createdOrderId} (${productSummary} · ${totalQty} pcs) for ${customerName}`,
        entityId: createdOrderId,
      },
    });

    if (idempotencyKey && idemRecord?.ref) {
      writeIdempotencyRecord(tx, idemRecord.ref, {
        scope: 'createOrder',
        key: idempotencyKey,
        actorUid: caller.uid,
        result: {
          orderId: createdOrderId,
          billNo: createdBillNo,
          customerId: resolvedCustomerId,
        },
        now,
      });
    }
  });

  if (idempotentResult) {
    return idempotentResult;
  }

  return {
    orderId: createdOrderId,
    billNo: createdBillNo,
    customerId: resolvedCustomerId,
  };
});

const STAFF_FORBIDDEN_PATCH_KEYS = [
  'assignedStaffId',
  'dueDate',
  'title',
  'designer',
  'cuttingMaster',
  'orderPlacedBy',
  'customerPhone',
  'partyBookingDate',
  'factoryBookingDate',
  'markUrgent',
];

export const updateOrder = createCallable('updateOrder', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId', 'patch'], 'updateOrder');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const patch = assertPlainObject(data.patch, 'patch');
  rejectUnknownKeys(
    patch,
    [
      'stageId',
      'currentStageStatus',
      'overrideReason',
      'sizeGrid',
      'garmentItems',
      'items',
      'customerNote',
      'internalNotes',
      'attentionFlag',
      'attentionReason',
      'assignedStaffId',
      'designImage',
      'designImageName',
      'images',
      'documents',
      'orderSheetPhotos',
      'teams',
      'orderSpecs',
      'dueDate',
      'billNo',
      'title',
      'designer',
      'cuttingMaster',
      'orderPlacedBy',
      'customerPhone',
      'partyBookingDate',
      'factoryBookingDate',
      'markUrgent',
    ],
    'updateOrder.patch'
  );

  if (Object.keys(patch).length === 0) {
    throw new HttpsError('invalid-argument', 'At least one field must be provided in patch.');
  }

  assertSafeOptionalDesignImage(patch.designImage, 'patch.designImage');

  // Pre-validate Storage media & optional event teams before opening transaction
  const mediaValidated = await validateOrderAttachments(orderId, {
    images: patch.images,
    documents: patch.documents,
    orderSheetPhotos: patch.orderSheetPhotos,
  });
  const validatedEventTeams =
    patch.teams !== undefined ? await sanitizeAndAggregateEventTeams(patch.teams, orderId) : null;
  const cleanOrderSpecs =
    patch.orderSpecs !== undefined ? sanitizeOrderSpecs(patch.orderSpecs) : undefined;

  const db = getFirestore();
  const nowDate = new Date();
  const now = nowDate.toISOString();

  const IMAGE_ONLY_KEYS = new Set(['images', 'designImage', 'designImageName', 'orderSheetPhotos']);
  const STAGE_ONLY_KEYS = new Set(['stageId', 'currentStageStatus', 'overrideReason']);
  const BOOKING_KEYS = new Set(STAFF_FORBIDDEN_PATCH_KEYS);
  const patchKeys = Object.keys(patch);
  const hasDetailEditKeys = patchKeys.some(
    (k) =>
      k !== 'teams' &&
      !IMAGE_ONLY_KEYS.has(k) &&
      !STAGE_ONLY_KEYS.has(k) &&
      !BOOKING_KEYS.has(k)
  );
  const hasImageKeys = patchKeys.some((k) => IMAGE_ONLY_KEYS.has(k));
  const hasBookingKeys = patchKeys.some((k) => BOOKING_KEYS.has(k));

  let previousOrderSnapshot = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    if (hasDetailEditKeys) {
      assertStaffPermission(actor, 'orders.edit');
    }
    if (hasImageKeys && !actorHasPermission(actor, 'orders.edit')) {
      assertStaffPermission(actor, 'orders.media_upload');
    }
    if (patch.documents !== undefined && !actorHasPermission(actor, 'orders.edit')) {
      assertStaffPermission(actor, 'orders.edit');
    }
    if (hasBookingKeys && !canEditBookingMeta(actor) && !actorHasPermission(actor, 'orders.edit')) {
      throw new HttpsError(
        'permission-denied',
        'You do not have the "orders.edit_booking" permission required to modify booking details.'
      );
    }
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const existing = orderSnap.data();
    previousOrderSnapshot = existing;

    const assignedTables = await resolveAssignedTablesForOrder(
      tx,
      db,
      orderId,
      existing.cuttingTableId
    );

    // Optional staff existence read before writes
    let nextAssignedStaffId;
    if (patch.assignedStaffId !== undefined) {
      nextAssignedStaffId = optionalString(patch.assignedStaffId, 'patch.assignedStaffId', {
        defaultValue: '',
        maxLength: 80,
      });
      if (nextAssignedStaffId && nextAssignedStaffId !== (existing.assignedStaffId || '')) {
        if (!canEditBookingMeta(actor)) {
          throw new HttpsError(
            'permission-denied',
            'Only admins or staff with orders.edit_booking permission can change assigned staff.'
          );
        }
        const staffSnap = await tx.get(db.collection('staff').doc(nextAssignedStaffId));
        if (!staffSnap.exists) {
          throw new HttpsError('not-found', `Assigned staff ${nextAssignedStaffId} not found.`);
        }
      }
    }

    // Enforce staff write restrictions for other admin-only booking fields
    if (!canEditBookingMeta(actor)) {
      for (const restrictedKey of STAFF_FORBIDDEN_PATCH_KEYS) {
        if (restrictedKey === 'assignedStaffId') continue;
        if (patch[restrictedKey] === undefined) continue;
        if (restrictedKey === 'markUrgent') {
          if (Boolean(patch.markUrgent) !== (existing.priority === 'Urgent')) {
            throw new HttpsError(
              'permission-denied',
              'Only admins or staff with orders.edit_booking permission can change order urgency/priority settings.'
            );
          }
          continue;
        }
        const incomingStr = String(patch[restrictedKey] ?? '').trim();
        const currentStr = String(existing[restrictedKey] ?? '').trim();
        if (incomingStr !== currentStr) {
          throw new HttpsError(
            'permission-denied',
            `Only admins can modify "${restrictedKey}" on an order.`
          );
        }
      }
    }

    const updates = { updatedAt: now };

    if (cleanOrderSpecs !== undefined) {
      updates.orderSpecs = {
        ...(existing.orderSpecs || {}),
        ...cleanOrderSpecs,
      };
    }

    let qtyChanged = false;
    if (validatedEventTeams) {
      if (existing.orderKind !== 'event') {
        throw new HttpsError(
          'failed-precondition',
          'Teams can only be updated on event orders.'
        );
      }
      const teamDataChanged = didTeamDataChangeBeyondPhotos(
        existing.teams || [],
        validatedEventTeams.teams
      );
      if (teamDataChanged) {
        assertStaffPermission(actor, 'orders.edit');
      } else if (!actorHasPermission(actor, 'orders.edit')) {
        assertStaffPermission(actor, 'orders.media_upload');
      }
      updates.teams = validatedEventTeams.teams;
      updates.teamCount = validatedEventTeams.teamCount;
      if (teamDataChanged) {
        const nextProductSummary = validatedEventTeams.productTypes.join(' + ');
        updates.productTypes = validatedEventTeams.productTypes;
        updates.productType = nextProductSummary;
        updates.garmentItems = validatedEventTeams.garmentItems;
        updates.sizeGrid = validatedEventTeams.sizeGrid;
        updates.totalQty = validatedEventTeams.totalQty;
        updates.items = buildItemsFromGarments(
          validatedEventTeams.garmentItems,
          `Event (${validatedEventTeams.teamCount} teams) · ${patch.title || existing.title || ''}`
        );
        qtyChanged = validatedEventTeams.totalQty !== existing.totalQty;
      }
    }

    if (nextAssignedStaffId !== undefined) {
      updates.assignedStaffId = nextAssignedStaffId;
    }
    if (patch.customerNote !== undefined) {
      updates.customerNote = optionalString(patch.customerNote, 'patch.customerNote', {
        defaultValue: '',
        maxLength: 2000,
      });
    }
    if (patch.internalNotes !== undefined) {
      updates.internalNotes = optionalString(patch.internalNotes, 'patch.internalNotes', {
        defaultValue: '',
        maxLength: 4000,
      });
    }
    if (patch.attentionFlag !== undefined) {
      const flag = optionalBoolean(patch.attentionFlag, 'patch.attentionFlag', false);
      updates.attentionFlag = flag;
      if (!flag) {
        updates.attentionReason = '';
      }
    }
    if (patch.attentionReason !== undefined) {
      const nextFlag =
        updates.attentionFlag !== undefined ? updates.attentionFlag : Boolean(existing.attentionFlag);
      updates.attentionReason = nextFlag
        ? optionalString(patch.attentionReason, 'patch.attentionReason', {
            defaultValue: '',
            maxLength: 500,
          })
        : '';
    }

    if (patch.billNo !== undefined) {
      const cleanBill =
        patch.billNo === null ? '' : String(patch.billNo).trim().toUpperCase();
      if (cleanBill !== '') {
        if (!/^[A-Z0-9-]+$/.test(cleanBill) || cleanBill.length > 32) {
          throw new HttpsError(
            'invalid-argument',
            'Bill number may only contain uppercase letters, numbers, and hyphens.'
          );
        }
        if (cleanBill !== String(existing.billNo || '').trim().toUpperCase()) {
          if (await billNoExists(tx, db, cleanBill)) {
            throw new HttpsError(
              'already-exists',
              `Bill number ${cleanBill} already exists. Please choose a unique bill number.`
            );
          }
        }
      }
      updates.billNo = cleanBill;
    }

    if (patch.title !== undefined) {
      updates.title = requireNonEmptyString(patch.title, 'patch.title', { maxLength: 200 });
    }
    if (patch.designer !== undefined) {
      updates.designer = optionalString(patch.designer, 'patch.designer', {
        defaultValue: '',
        maxLength: 120,
      });
    }
    if (patch.cuttingMaster !== undefined) {
      updates.cuttingMaster = optionalString(patch.cuttingMaster, 'patch.cuttingMaster', {
        defaultValue: '',
        maxLength: 120,
      });
    }
    if (patch.orderPlacedBy !== undefined) {
      updates.orderPlacedBy = optionalString(patch.orderPlacedBy, 'patch.orderPlacedBy', {
        defaultValue: '',
        maxLength: 120,
      });
    }
    if (patch.customerPhone !== undefined) {
      const cleanPhone =
        patch.customerPhone === null ? '' : String(patch.customerPhone).trim();
      if (cleanPhone === '') {
        updates.customerPhone = '';
      } else {
        const { raw } = requirePhone10(cleanPhone, 'patch.customerPhone');
        updates.customerPhone = raw;
      }
    }
    if (patch.partyBookingDate !== undefined) {
      updates.partyBookingDate = requireIsoDate(patch.partyBookingDate, 'patch.partyBookingDate');
    }
    if (patch.factoryBookingDate !== undefined) {
      updates.factoryBookingDate = requireIsoDate(
        patch.factoryBookingDate,
        'patch.factoryBookingDate'
      );
    }

    const nextDueDate =
      patch.dueDate !== undefined ? requireIsoDate(patch.dueDate, 'patch.dueDate') : existing.dueDate;
    if (patch.dueDate !== undefined) {
      updates.dueDate = nextDueDate;
    }
    if (patch.dueDate !== undefined || patch.markUrgent !== undefined) {
      const markUrgent = optionalBoolean(patch.markUrgent, 'patch.markUrgent', false);
      updates.priority = computeOrderPriority(nextDueDate, markUrgent, nowDate);
    }

    if (!validatedEventTeams && patch.garmentItems !== undefined) {
      updates.garmentItems = sanitizeGarmentItems(patch.garmentItems);
    }

    if (!validatedEventTeams && patch.sizeGrid !== undefined) {
      const parsed = sanitizeAndTotalSizeGrid(patch.sizeGrid, 'patch.sizeGrid');
      if (parsed.totalQty <= 0) {
        throw new HttpsError(
          'invalid-argument',
          'Order total quantity must be greater than 0.'
        );
      }
      updates.sizeGrid = parsed.sizeGrid;
      updates.totalQty = parsed.totalQty;
      qtyChanged = parsed.totalQty !== existing.totalQty;
    }

    if (!validatedEventTeams && patch.items !== undefined) {
      updates.items = sanitizeOrderItems(
        patch.items,
        existing.productType,
        updates.title || existing.title
      );
    }

    // Media fields
    const nextImages =
      mediaValidated.images !== undefined ? mediaValidated.images : existing.images || [];
    if (mediaValidated.images !== undefined) {
      updates.images = mediaValidated.images;
    }
    if (mediaValidated.documents !== undefined) {
      updates.documents = mediaValidated.documents;
    }
    if (mediaValidated.orderSheetPhotos !== undefined) {
      updates.orderSheetPhotos = mediaValidated.orderSheetPhotos;
    }

    if (patch.designImage !== undefined) {
      const cleanDesignImg = optionalNullableString(patch.designImage, 'patch.designImage', {
        maxLength: 2048,
      });
      if (cleanDesignImg) {
        const validUrls = new Set(nextImages.map((img) => img.url));
        if (!validUrls.has(cleanDesignImg)) {
          throw new HttpsError(
            'invalid-argument',
            'patch.designImage must match one of the validated Storage image URLs.'
          );
        }
      }
      updates.designImage = cleanDesignImg;
    } else if (mediaValidated.images !== undefined) {
      updates.designImage = mediaValidated.images[0]?.url || null;
      updates.designImageName = mediaValidated.images[0]?.label || null;
    }

    if (patch.designImageName !== undefined) {
      updates.designImageName = optionalNullableString(
        patch.designImageName,
        'patch.designImageName',
        { maxLength: 240 }
      );
    }

    // Stage transition logic (uses order's assigned workflow snapshot if present)
    const orderStages =
      Array.isArray(existing.workflowStagesSnapshot) && existing.workflowStagesSnapshot.length > 0
        ? existing.workflowStagesSnapshot
        : stages;
    const overrideReason =
      patch.overrideReason !== undefined
        ? optionalString(patch.overrideReason, 'patch.overrideReason', { defaultValue: '', maxLength: 500 })
        : '';

    let stageChanged = false;
    let stageStatusChangedOnly = false;
    let stageMoveAction = null;
    let prevStage = null;
    let nextStage = null;
    if (patch.stageId !== undefined) {
      const targetStageId = requireNonEmptyString(patch.stageId, 'patch.stageId', {
        maxLength: 80,
      });
      nextStage = orderStages.find((s) => s.id === targetStageId);
      if (!nextStage) {
        throw new HttpsError('not-found', `Workflow stage ${targetStageId} not found.`);
      }
      if (targetStageId !== existing.stageId) {
        stageChanged = true;
        prevStage = orderStages.find((s) => s.id === existing.stageId) || {
          id: existing.stageId,
          name: existing.stageId,
          orderIndex: 0,
        };
        if (nextStage.orderIndex < prevStage.orderIndex) {
          assertStaffPermission(actor, 'production.reverse');
          if (!canReverseAnyStage(actor)) {
            assertCanApproveStage(actor, prevStage.id, prevStage.name);
            assertCanApproveStage(actor, nextStage.id, nextStage.name);
          }
          stageMoveAction = 'reversed';
        } else if (nextStage.orderIndex > prevStage.orderIndex + 1) {
          if (!canSkipStages(actor)) {
            throw new HttpsError(
              'failed-precondition',
              `Cannot skip stages from "${prevStage.name}" to "${nextStage.name}" without production.skip_stages permission.`
            );
          }
          assertCanApproveStage(actor, prevStage.id, prevStage.name);
          stageMoveAction = 'approved_and_moved';
        } else {
          assertStaffPermission(actor, 'production.advance');
          assertCanApproveStage(actor, prevStage.id, prevStage.name);
          stageMoveAction = 'approved_and_moved';
        }
        updates.stageId = nextStage.id;
        updates.currentStageStatus =
          patch.currentStageStatus !== undefined
            ? requireEnum(
                patch.currentStageStatus,
                Object.values(STAGE_STATUSES),
                'patch.currentStageStatus'
              )
            : STAGE_STATUSES.PENDING;
        updates.stageHistory =
          stageMoveAction === 'reversed'
            ? truncateStageHistoryOnReverse(existing.stageHistory, orderStages, nextStage.orderIndex)
            : appendStageCompletion(existing.stageHistory, prevStage, now, actor);

        const enteringCutting = isCuttingStage(nextStage);
        const leavingCutting = isCuttingStage(prevStage);

        if (leavingCutting) {
          for (const tDoc of assignedTables) {
            releaseCuttingTableInTx(tx, tDoc);
          }
          updates.cuttingTableId = null;
        }
        if (enteringCutting) {
          updates.cuttingTableId = null;
          updates.cuttingStatus = CUTTING_PROGRESS_STATUSES.PENDING;
          updates.cuttingQueuedAt = now;
          updates.cuttingAssignedAt = null;
          updates.cuttingStartedAt = null;
        }
      }
    }
    if (!stageChanged && patch.currentStageStatus !== undefined) {
      const nextStatusVal = requireEnum(
        patch.currentStageStatus,
        Object.values(STAGE_STATUSES),
        'patch.currentStageStatus'
      );
      if (nextStatusVal !== (existing.currentStageStatus || STAGE_STATUSES.PENDING)) {
        const curStage = orderStages.find((s) => s.id === existing.stageId) || {
          id: existing.stageId,
          name: existing.stageId,
        };
        if (!canUpdateStageStatus(actor)) {
          throw new HttpsError(
            'permission-denied',
            'You do not have permission to update stage status.'
          );
        }
        assertCanApproveStage(actor, curStage.id, curStage.name);
        stageStatusChangedOnly = true;
        prevStage = curStage;
      }
      updates.currentStageStatus = nextStatusVal;
    }

    // Enforce daily capacity and prepare atomic dailyBookingUsage updates when qty or date changes
    const oldBookingDate = existing.factoryBookingDate || '';
    const nextBookingDate =
      updates.factoryBookingDate !== undefined ? updates.factoryBookingDate : oldBookingDate;
    const oldQty = Number(existing.totalQty) || 0;
    const nextQty = updates.totalQty !== undefined ? updates.totalQty : oldQty;
    const bookingChanged = nextBookingDate !== oldBookingDate || nextQty !== oldQty;

    const dailyUsageWrites = [];
    if (bookingChanged) {
      const settingsSnap = await tx.get(db.collection('factorySettings').doc('default'));
      const rawDailyLimit = settingsSnap.exists ? settingsSnap.data()?.dailyCapacityUnits : null;
      const dailyLimit =
        Number.isInteger(rawDailyLimit) && rawDailyLimit > 0 ? rawDailyLimit : null;

      if (nextBookingDate === oldBookingDate) {
        if (nextBookingDate) {
          const currentBooked = await readDailyBookedPieces(tx, db, nextBookingDate);
          const deltaQty = nextQty - oldQty;
          if (deltaQty > 0 && dailyLimit !== null && currentBooked + deltaQty > dailyLimit) {
            const remainingPieces = Math.max(0, dailyLimit - currentBooked);
            throw new HttpsError(
              'failed-precondition',
              `Daily order limit exceeded for ${nextBookingDate}. ${currentBooked} / ${dailyLimit} pcs already booked (${remainingPieces} pcs remaining), and this update adds ${deltaQty} pcs.`
            );
          }
          dailyUsageWrites.push({
            ref: db.collection('dailyBookingUsage').doc(nextBookingDate),
            date: nextBookingDate,
            totalPieces: Math.max(0, currentBooked + deltaQty),
          });
        }
      } else {
        const [oldSnap, newSnap] = await Promise.all([
          oldBookingDate
            ? tx.get(db.collection('dailyBookingUsage').doc(oldBookingDate))
            : Promise.resolve(null),
          nextBookingDate
            ? tx.get(db.collection('dailyBookingUsage').doc(nextBookingDate))
            : Promise.resolve(null),
        ]);
        const [oldBooked, newBooked] = await Promise.all([
          oldBookingDate
            ? readDailyBookedPieces(tx, db, oldBookingDate, oldSnap)
            : Promise.resolve(0),
          nextBookingDate
            ? readDailyBookedPieces(tx, db, nextBookingDate, newSnap)
            : Promise.resolve(0),
        ]);

        if (nextBookingDate && dailyLimit !== null && newBooked + nextQty > dailyLimit) {
          const remainingPieces = Math.max(0, dailyLimit - newBooked);
          throw new HttpsError(
            'failed-precondition',
            `Daily order limit exceeded for ${nextBookingDate}. ${newBooked} / ${dailyLimit} pcs already booked (${remainingPieces} pcs remaining), and this order has ${nextQty} pcs.`
          );
        }

        if (oldBookingDate) {
          dailyUsageWrites.push({
            ref: db.collection('dailyBookingUsage').doc(oldBookingDate),
            date: oldBookingDate,
            totalPieces: Math.max(0, oldBooked - oldQty),
          });
        }
        if (nextBookingDate) {
          dailyUsageWrites.push({
            ref: db.collection('dailyBookingUsage').doc(nextBookingDate),
            date: nextBookingDate,
            totalPieces: Math.max(0, newBooked + nextQty),
          });
        }
      }
    }

    const updatedOrder = { ...existing, ...updates };
    tx.update(orderRef, updates);
    tx.set(
      db.collection('customerOrders').doc(orderId),
      buildCustomerOrderProjection(updatedOrder, 'active', null)
    );
    for (const usageWrite of dailyUsageWrites) {
      tx.set(
        usageWrite.ref,
        {
          date: usageWrite.date,
          totalPieces: usageWrite.totalPieces,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    if (stageChanged && prevStage && nextStage) {
      writeStageApproval(tx, db, {
        actor,
        order: existing,
        stageId: prevStage.id,
        stageName: prevStage.name,
        nextStageId: nextStage.id,
        nextStageName: nextStage.name,
        action: stageMoveAction || 'approved_and_moved',
        timestamp: now,
        note: overrideReason,
      });
    } else if (stageStatusChangedOnly && prevStage) {
      writeStageApproval(tx, db, {
        actor,
        order: existing,
        stageId: prevStage.id,
        stageName: prevStage.name,
        action:
          updates.currentStageStatus === STAGE_STATUSES.COMPLETED
            ? 'marked_completed'
            : 'marked_in_progress',
        timestamp: now,
      });
    }

    if (qtyChanged) {
      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Orders',
          actionType: 'quantity_updated',
          actionLabel: 'Order quantity updated',
          crmSection: 'Orders',
          partyName: existing.customerName,
          orderNumber: existing.id,
          previousValue: `${existing.totalQty} pcs`,
          newValue: `${updatedOrder.totalQty} pcs`,
          description: `Updated total quantity for ${existing.customerName} (${existing.id}).`,
        },
        activity: {
          type: 'order_updated',
          message: `Updated quantity for ${orderId} (${updatedOrder.totalQty} pcs)`,
          entityId: orderId,
        },
      });
    } else if (stageChanged) {
      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Production',
          actionType: 'stage_updated',
          actionLabel: 'Production stage updated',
          crmSection: 'Production Board',
          partyName: existing.customerName,
          orderNumber: existing.id,
          previousValue: prevStage?.name || existing.stageId,
          newValue: nextStage?.name || updatedOrder.stageId,
          description: `Moved ${existing.customerName} (${existing.id}) from ${prevStage?.name || existing.stageId} to ${nextStage?.name || updatedOrder.stageId}.`,
        },
        activity: {
          type: 'stage_moved',
          message: `Moved ${orderId} to ${nextStage?.name || updatedOrder.stageId}`,
          entityId: orderId,
        },
      });
    } else {
      writeAuditAndActivity(tx, db, {
        actor,
        timestamp: now,
        audit: {
          category: 'Orders',
          actionType: 'order_modified',
          actionLabel: 'Updated order details',
          crmSection: 'Orders',
          partyName: existing.customerName,
          orderNumber: existing.id,
          previousValue: null,
          newValue: 'Order details updated',
          description: `Saved updates to ${existing.customerName} (${existing.id}).`,
        },
        activity: {
          type: 'order_updated',
          message: `Updated order ${orderId}`,
          entityId: orderId,
        },
      });
    }
  });

  if (previousOrderSnapshot) {
    const removedPaths = collectRemovedStoragePaths(
      previousOrderSnapshot,
      mediaValidated.images,
      mediaValidated.documents,
      mediaValidated.orderSheetPhotos,
      validatedEventTeams?.teams
    );
    await deleteStoragePathsBestEffort(removedPaths);
  }

  return { orderId, updatedAt: now };
});

export const moveOrderStage = createCallable('moveOrderStage', async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(
    data,
    ['orderId', 'targetStageId', 'targetStageStatus', 'customerNote', 'overrideReason'],
    'moveOrderStage'
  );

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const targetStageId = requireNonEmptyString(data.targetStageId, 'targetStageId', {
    maxLength: 80,
  });
  const targetStageStatus =
    data.targetStageStatus !== undefined
      ? requireEnum(data.targetStageStatus, Object.values(STAGE_STATUSES), 'targetStageStatus')
      : STAGE_STATUSES.PENDING;
  const overrideReason =
    data.overrideReason !== undefined
      ? optionalString(data.overrideReason, 'overrideReason', { defaultValue: '', maxLength: 500 })
      : '';
  const hasExplicitNote = data.customerNote !== undefined;
  const explicitNote = hasExplicitNote
    ? optionalString(data.customerNote, 'customerNote', { defaultValue: '', maxLength: 2000 })
    : undefined;

  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const existing = orderSnap.data();
    const orderStages =
      Array.isArray(existing.workflowStagesSnapshot) && existing.workflowStagesSnapshot.length > 0
        ? existing.workflowStagesSnapshot
        : stages;

    const targetStage = orderStages.find((s) => s.id === targetStageId);
    if (!targetStage) {
      throw new HttpsError('not-found', `Workflow stage ${targetStageId} not found.`);
    }

    const assignedTables = await resolveAssignedTablesForOrder(
      tx,
      db,
      orderId,
      existing.cuttingTableId
    );

    if (existing.stageId === targetStageId) {
      const prevStatus = existing.currentStageStatus || STAGE_STATUSES.PENDING;
      const statusChanged =
        data.targetStageStatus !== undefined && targetStageStatus !== prevStatus;
      const noteChanged = hasExplicitNote && explicitNote !== existing.customerNote;

      if (statusChanged) {
        if (!canUpdateStageStatus(actor)) {
          throw new HttpsError(
            'permission-denied',
            'You do not have permission to update stage status.'
          );
        }
        assertCanApproveStage(actor, targetStage.id, targetStage.name);
      }
      if (noteChanged && !actor.isAdmin) {
        const canEditNotes =
          actorHasPermission(actor, 'orders.edit') ||
          ((actorHasPermission(actor, 'production.advance') ||
            actorHasPermission(actor, 'production.stage_status')) &&
            actorCanApproveStage(actor, targetStage.id));
        if (!canEditNotes) {
          throw new HttpsError(
            'permission-denied',
            'You do not have permission to update customer notes for this stage.'
          );
        }
      }

      if (statusChanged || noteChanged) {
        const patch = {
          ...(statusChanged ? { currentStageStatus: targetStageStatus } : {}),
          ...(noteChanged ? { customerNote: explicitNote } : {}),
          updatedAt: now,
        };
        const updatedOrder = { ...existing, ...patch };
        tx.update(orderRef, patch);
        tx.set(
          db.collection('customerOrders').doc(orderId),
          buildCustomerOrderProjection(updatedOrder, 'active', null)
        );
        if (statusChanged) {
          writeStageApproval(tx, db, {
            actor,
            order: existing,
            stageId: targetStage.id,
            stageName: targetStage.name,
            action:
              targetStageStatus === STAGE_STATUSES.COMPLETED
                ? 'marked_completed'
                : 'marked_in_progress',
            timestamp: now,
            note: explicitNote || '',
          });
          writeAuditAndActivity(tx, db, {
            actor,
            timestamp: now,
            audit: {
              category: 'Production',
              actionType: 'stage_status_updated',
              actionLabel: 'Stage status updated',
              crmSection: 'Production Board',
              partyName: existing.customerName,
              orderNumber: existing.id,
              previousValue: `${targetStage.name} (${prevStatus})`,
              newValue: `${targetStage.name} (${targetStageStatus})`,
              description: `Updated ${existing.customerName} (${existing.id}) ${targetStage.name} status from ${prevStatus} to ${targetStageStatus} (workflow v${existing.workflowVersion || 1}).`,
            },
            activity: {
              type: 'stage_status_updated',
              message: `${orderId} · ${targetStage.name} marked ${targetStageStatus}`,
              entityId: orderId,
            },
          });
        }
      }
      return;
    }

    const prevStage = orderStages.find((s) => s.id === existing.stageId) || {
      id: existing.stageId,
      name: existing.stageId,
      orderIndex: 0,
    };
    const prevStatus = existing.currentStageStatus || STAGE_STATUSES.PENDING;

    let stageMoveAction = 'approved_and_moved';
    if (targetStage.orderIndex < prevStage.orderIndex) {
      assertStaffPermission(actor, 'production.reverse');
      if (!canReverseAnyStage(actor)) {
        assertCanApproveStage(actor, prevStage.id, prevStage.name);
        assertCanApproveStage(actor, targetStage.id, targetStage.name);
      }
      stageMoveAction = 'reversed';
    } else if (targetStage.orderIndex > prevStage.orderIndex + 1) {
      if (!canSkipStages(actor)) {
        throw new HttpsError(
          'failed-precondition',
          `Cannot skip stages from "${prevStage.name}" to "${targetStage.name}" without production.skip_stages permission.`
        );
      }
      assertCanApproveStage(actor, prevStage.id, prevStage.name);
    } else {
      assertStaffPermission(actor, 'production.advance');
      assertCanApproveStage(actor, prevStage.id, prevStage.name);
    }

    const enteringCutting = isCuttingStage(targetStage);
    const leavingCutting = isCuttingStage(prevStage);

    const updates = {
      stageId: targetStage.id,
      currentStageStatus: targetStageStatus,
      stageHistory:
        stageMoveAction === 'reversed'
          ? truncateStageHistoryOnReverse(existing.stageHistory, orderStages, targetStage.orderIndex)
          : appendStageCompletion(existing.stageHistory, prevStage, now, actor),
      customerNote: hasExplicitNote
        ? explicitNote
        : stageMoveAction === 'reversed'
        ? `Order returned to ${targetStage.name} stage for redo.`
        : `Order moved to ${targetStage.name} stage.`,
      updatedAt: now,
    };

    if (leavingCutting) {
      for (const tDoc of assignedTables) {
        releaseCuttingTableInTx(tx, tDoc);
      }
      updates.cuttingTableId = null;
    }
    if (enteringCutting) {
      updates.cuttingTableId = null;
      updates.cuttingStatus = CUTTING_PROGRESS_STATUSES.PENDING;
      updates.cuttingQueuedAt = now;
      updates.cuttingAssignedAt = null;
      updates.cuttingStartedAt = null;
    }

    const updatedOrder = { ...existing, ...updates };
    tx.update(orderRef, updates);
    tx.set(
      db.collection('customerOrders').doc(orderId),
      buildCustomerOrderProjection(updatedOrder, 'active', null)
    );

    writeStageApproval(tx, db, {
      actor,
      order: existing,
      stageId: prevStage.id,
      stageName: prevStage.name,
      nextStageId: targetStage.id,
      nextStageName: targetStage.name,
      action: stageMoveAction,
      timestamp: now,
      note: overrideReason || (hasExplicitNote ? explicitNote : ''),
    });

    const workflowVer = existing.workflowVersion || 1;
    const overrideNote = overrideReason ? ` Reason: ${overrideReason}` : '';
    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Production',
        actionType: stageMoveAction === 'reversed' ? 'stage_reversed' : 'stage_updated',
        actionLabel: stageMoveAction === 'reversed' ? 'Production stage moved back' : 'Production stage updated',
        crmSection: 'Production Board',
        partyName: existing.customerName,
        orderNumber: existing.id,
        previousValue: `${prevStage.name} (${prevStatus})`,
        newValue: `${targetStage.name} (${targetStageStatus})`,
        description: `Moved ${existing.customerName} (${existing.id}) from ${prevStage.name} (${prevStatus}) to ${targetStage.name} (${targetStageStatus}) [workflow v${workflowVer}].${overrideNote}`,
      },
      activity: {
        type: 'stage_moved',
        message: `Moved ${orderId} to ${targetStage.name}`,
        entityId: orderId,
      },
    });
  });

  return { orderId, stageId: targetStageId };
});

export const deleteOrder = createCallable(
  'deleteOrder',
  { maxInstances: 2 },
  async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId'], 'deleteOrder');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const db = getFirestore();
  const now = new Date().toISOString();

  let deletedOrderSnapshot = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const orderRef = db.collection('orders').doc(orderId);
    const orderSnap = await tx.get(orderRef);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const existing = orderSnap.data();
    deletedOrderSnapshot = existing;

    const assignedTables = await resolveAssignedTablesForOrder(
      tx,
      db,
      orderId,
      existing.cuttingTableId
    );
    const dailyUsageRef = existing.factoryBookingDate
      ? db.collection('dailyBookingUsage').doc(existing.factoryBookingDate)
      : null;
    const dailyUsageSnap = dailyUsageRef ? await tx.get(dailyUsageRef) : null;

    for (const tDoc of assignedTables) {
      releaseCuttingTableInTx(tx, tDoc);
    }

    if (dailyUsageRef && dailyUsageSnap?.exists) {
      const prevTotal = Number(dailyUsageSnap.data()?.totalPieces) || 0;
      const nextTotal = Math.max(0, prevTotal - (Number(existing.totalQty) || 0));
      tx.set(
        dailyUsageRef,
        {
          date: existing.factoryBookingDate,
          totalPieces: nextTotal,
          updatedAt: now,
        },
        { merge: true }
      );
    }

    tx.delete(orderRef);
    tx.delete(db.collection('customerOrders').doc(orderId));

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Orders',
        actionType: 'order_deleted',
        actionLabel: 'Deleted order',
        crmSection: 'Orders',
        partyName: existing.customerName || null,
        orderNumber: existing.id,
        affectedRecord: `${existing.customerName || 'Party'} (Order No. ${existing.id})`,
        previousValue: `${existing.totalQty || 0} pcs · Stage ${existing.stageId} · ${existing.title || ''}`,
        newValue: 'Deleted',
        description: `Deleted order ${existing.id} (${existing.customerName || 'Party'}, ${existing.totalQty || 0} pcs).`,
      },
      activity: {
        type: 'order_deleted',
        message: `Deleted order ${orderId}`,
        entityId: orderId,
      },
    });
  });

  if (deletedOrderSnapshot) {
    const knownPaths = [
      ...(deletedOrderSnapshot.images || []).map((i) => i?.storagePath),
      ...(deletedOrderSnapshot.documents || []).map((d) => d?.storagePath),
      deletedOrderSnapshot.orderSheetPhotos?.upper?.storagePath,
      deletedOrderSnapshot.orderSheetPhotos?.lower?.storagePath,
      ...(deletedOrderSnapshot.teams || []).map((t) => t?.photo?.storagePath),
    ].filter(Boolean);
    await deleteStoragePathsBestEffort(knownPaths);
    try {
      const bucket = getBucketForOrderPrefix();
      await bucket.deleteFiles({ prefix: `orders/${orderId}/` });
    } catch {
      // Best-effort cleanup outside transaction
    }
  }

  return { deletedOrderId: orderId };
});

export const markOrderDispatched = createCallable(
  'markOrderDispatched',
  { maxInstances: 3 },
  async (request) => {
  const caller = requireRole(request, ['admin', 'staff']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId', 'pendingMedia'], 'markOrderDispatched');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });

  let pendingMediaInput = null;
  let validatedMedia = { images: undefined, documents: undefined };
  if (data.pendingMedia !== undefined && data.pendingMedia !== null) {
    pendingMediaInput = assertPlainObject(data.pendingMedia, 'pendingMedia');
    rejectUnknownKeys(
      pendingMediaInput,
      ['images', 'documents', 'designImage', 'designImageName'],
      'pendingMedia'
    );
    assertSafeOptionalDesignImage(pendingMediaInput.designImage, 'pendingMedia.designImage');
    validatedMedia = await validateOrderAttachments(orderId, {
      images: pendingMediaInput.images,
      documents: pendingMediaInput.documents,
    });
  }

  const db = getFirestore();
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const { year: dispatchYear, month: dispatchMonth, dateKey: dispatchDateKey } =
    getIstDateParts(nowDate);

  let previousOrderSnapshot = null;

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    assertStaffPermission(actor, 'dispatch.complete');
    const orderRef = db.collection('orders').doc(orderId);
    const [orderSnap, stages] = await Promise.all([
      tx.get(orderRef),
      loadOrderedStages(tx, db),
    ]);

    if (!orderSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} not found.`);
    }
    const order = orderSnap.data();
    previousOrderSnapshot = order;

    const orderStages =
      Array.isArray(order.workflowStagesSnapshot) && order.workflowStagesSnapshot.length > 0
        ? order.workflowStagesSnapshot
        : stages;

    if (orderStages.length === 0) {
      throw new HttpsError('failed-precondition', 'Workflow stages are not configured.');
    }

    const finalStage = orderStages[orderStages.length - 1];
    if (order.stageId !== finalStage.id) {
      throw new HttpsError(
        'failed-precondition',
        `Order ${orderId} must be in the final "${finalStage.name}" stage before dispatching.`
      );
    }
    assertCanApproveStage(actor, finalStage.id, finalStage.name);

    const [customerSnap, assignedTables] = await Promise.all([
      order.customerId ? tx.get(db.collection('customers').doc(order.customerId)) : Promise.resolve(null),
      resolveAssignedTablesForOrder(tx, db, orderId, order.cuttingTableId),
    ]);

    for (const tDoc of assignedTables) {
      releaseCuttingTableInTx(tx, tDoc);
    }

    const resolvedImages =
      validatedMedia.images !== undefined
        ? validatedMedia.images
        : Array.isArray(order.images)
        ? order.images
        : [];
    const resolvedDocuments =
      validatedMedia.documents !== undefined
        ? validatedMedia.documents
        : Array.isArray(order.documents)
        ? order.documents
        : [];

    let resolvedDesignImage = order.designImage || null;
    let resolvedDesignImageName = order.designImageName || null;
    if (pendingMediaInput?.designImage !== undefined) {
      const cleanDesignImg = optionalNullableString(
        pendingMediaInput.designImage,
        'pendingMedia.designImage',
        { maxLength: 2048 }
      );
      if (cleanDesignImg) {
        const validUrls = new Set(resolvedImages.map((img) => img.url));
        if (!validUrls.has(cleanDesignImg)) {
          throw new HttpsError(
            'invalid-argument',
            'pendingMedia.designImage must match one of the validated Storage image URLs.'
          );
        }
      }
      resolvedDesignImage = cleanDesignImg;
      resolvedDesignImageName =
        optionalNullableString(pendingMediaInput.designImageName, 'pendingMedia.designImageName', {
          maxLength: 240,
        }) || resolvedImages[0]?.label || null;
    } else if (validatedMedia.images !== undefined) {
      resolvedDesignImage = resolvedImages[0]?.url || null;
      resolvedDesignImageName = resolvedImages[0]?.label || null;
    }

    const nextStageHistory = appendStageCompletion(order.stageHistory, finalStage, now, actor);
    const resolvedCustomerPhone =
      order.customerPhone || (customerSnap?.exists ? customerSnap.data().phone || '' : '');

    const archivedItems =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items.map((item) => ({
            sku: item.sku || '',
            name: item.name || order.productType || 'Garment Order',
            productType: item.productType || item.category || order.productType || 'Garment',
            category: item.category || item.productType || order.productType || 'Garment',
            sizes: item.sizes || null,
            qty: Number(item.qty) || 0,
            sizeGrid: item.sizeGrid || null,
            specs: item.specs || order.title || '',
          }))
        : [
            {
              sku: 'AP-01',
              name: order.title || order.productType || 'Garment Order',
              productType: order.productType || 'Garment',
              category: order.productType || 'Garment',
              sizes: null,
              qty: Number(order.totalQty) || 0,
              sizeGrid: order.sizeGrid || null,
              specs: order.title || '',
            },
          ];

    const archivedRecord = {
      id: order.id,
      orderId: order.id,
      orderNumber: order.orderNumber || order.id,
      billNo: order.billNo || null,
      billNumber: order.billNumber || order.billNo || null,
      customerId: order.customerId,
      customerName: order.customerName,
      partyName: order.partyName || order.customerName,
      customerPhone: resolvedCustomerPhone,
      productType: order.productType,
      productTypes: Array.isArray(order.productTypes) && order.productTypes.length > 0
        ? order.productTypes
        : [order.productType],
      title: order.title,
      designer: order.designer || '',
      cuttingMaster: order.cuttingMaster || '',
      orderPlacedBy: order.orderPlacedBy || '',
      partyBookingDate: order.partyBookingDate || order.createdAt,
      factoryBookingDate: order.factoryBookingDate || order.createdAt,
      orderCreatedAt: order.orderCreatedAt || `${order.createdAt}T00:00:00.000Z`,
      createdAt: order.createdAt,
      dueDate: order.dueDate || '',
      dispatchedAt: now,
      dispatchYear,
      dispatchMonth,
      dispatchDateKey,
      isDispatched: true,
      totalQty: Number(order.totalQty) || 0,
      sizeGrid: order.sizeGrid || { half: {}, full: {} },
      garmentItems: Array.isArray(order.garmentItems) ? order.garmentItems : [],
      items: archivedItems,
      designImage: resolvedDesignImage,
      designImageName: resolvedDesignImageName,
      images: resolvedImages,
      documents: resolvedDocuments,
      orderSheetPhotos: order.orderSheetPhotos || null,
      ...(order.orderKind === 'event'
        ? {
            orderKind: 'event',
            teams: Array.isArray(order.teams) ? order.teams : [],
            teamCount: Number.isInteger(order.teamCount)
              ? order.teamCount
              : Array.isArray(order.teams)
              ? order.teams.length
              : 0,
          }
        : {}),
      ...(order.orderSpecs ? { orderSpecs: order.orderSpecs } : {}),
      customerNote: order.customerNote || '',
      internalNotes: order.internalNotes || '',
      dispatchedByStaffId: actor.staffId,
      stageId: finalStage.id,
      stageHistory: nextStageHistory,
    };

    tx.set(db.collection('archivedOrders').doc(orderId), archivedRecord);
    tx.delete(orderRef);
    tx.set(
      db.collection('customerOrders').doc(orderId),
      buildCustomerOrderProjection(
        {
          ...order,
          stageId: finalStage.id,
          stageHistory: nextStageHistory,
          updatedAt: now,
        },
        'dispatched',
        now
      )
    );

    writeStageApproval(tx, db, {
      actor,
      order,
      stageId: finalStage.id,
      stageName: finalStage.name,
      nextStageId: null,
      nextStageName: 'Dispatched',
      action: 'dispatched',
      timestamp: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Orders',
        actionType: 'order_dispatched',
        actionLabel: 'Order marked as Dispatched',
        crmSection: 'Order History',
        partyName: order.customerName,
        orderNumber: order.id,
        previousValue: finalStage.name,
        newValue: 'Dispatched · Archived',
        description: `Marked ${order.customerName} (${order.id}) as Dispatched and archived to Order History.`,
      },
      activity: {
        type: 'order_dispatched',
        message: `Dispatched ${order.customerName} (${order.id}) to Order History`,
        entityId: orderId,
      },
    });
  });

  if (previousOrderSnapshot) {
    const removedPaths = collectRemovedStoragePaths(
      previousOrderSnapshot,
      validatedMedia.images,
      validatedMedia.documents
    );
    await deleteStoragePathsBestEffort(removedPaths);
  }

  return { orderId, dispatchedAt: now, dispatchDateKey };
});

export const rebuildCustomerProjections = createCallable(
  'rebuildCustomerProjections',
  { maxInstances: 2, timeoutSeconds: 60 },
  async (request) => {
  const caller = requireRole(request, ['admin']);
  const payload = request.data === undefined || request.data === null ? {} : request.data;
  assertPlainObject(payload, 'request');
  rejectUnknownKeys(payload, ['orderId'], 'rebuildCustomerProjections');

  const singleOrderId =
    payload.orderId !== undefined && payload.orderId !== null && payload.orderId !== ''
      ? requireNonEmptyString(payload.orderId, 'orderId', { maxLength: 64 })
      : null;

  const db = getFirestore();
  const now = new Date().toISOString();
  const actor = await resolveStaffActor(db, db, caller);

  let rebuiltCount = 0;

  if (singleOrderId) {
    const [activeSnap, archivedSnap, existingProjSnap] = await Promise.all([
      db.collection('orders').doc(singleOrderId).get(),
      db.collection('archivedOrders').doc(singleOrderId).get(),
      db.collection('customerOrders').doc(singleOrderId).get(),
    ]);

    if (activeSnap.exists) {
      await db
        .collection('customerOrders')
        .doc(singleOrderId)
        .set(buildCustomerOrderProjection(activeSnap.data(), 'active', null));
      rebuiltCount = 1;
    } else if (archivedSnap.exists) {
      const archived = archivedSnap.data();
      await db
        .collection('customerOrders')
        .doc(singleOrderId)
        .set(buildCustomerOrderProjection(archived, 'dispatched', archived.dispatchedAt));
      rebuiltCount = 1;
    } else if (existingProjSnap.exists) {
      await existingProjSnap.ref.delete();
      rebuiltCount = 0;
    } else {
      throw new HttpsError('not-found', `Order ${singleOrderId} not found.`);
    }
  } else {
    const [ordersSnap, archivedSnap, existingProjSnap] = await Promise.all([
      db.collection('orders').get(),
      db.collection('archivedOrders').get(),
      db.collection('customerOrders').get(),
    ]);

    const ops = [];
    const liveIds = new Set();

    for (const docSnap of ordersSnap.docs) {
      liveIds.add(docSnap.id);
      ops.push({
        type: 'set',
        ref: db.collection('customerOrders').doc(docSnap.id),
        data: buildCustomerOrderProjection(docSnap.data(), 'active', null),
      });
      rebuiltCount += 1;
    }

    for (const docSnap of archivedSnap.docs) {
      if (liveIds.has(docSnap.id)) continue;
      liveIds.add(docSnap.id);
      const archived = docSnap.data();
      ops.push({
        type: 'set',
        ref: db.collection('customerOrders').doc(docSnap.id),
        data: buildCustomerOrderProjection(archived, 'dispatched', archived.dispatchedAt),
      });
      rebuiltCount += 1;
    }

    for (const projSnap of existingProjSnap.docs) {
      if (!liveIds.has(projSnap.id)) {
        ops.push({ type: 'delete', ref: projSnap.ref });
      }
    }

    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = db.batch();
      for (const op of ops.slice(i, i + CHUNK)) {
        if (op.type === 'set') batch.set(op.ref, op.data);
        else batch.delete(op.ref);
      }
      await batch.commit();
    }
  }

  // Write audit log in a small transaction
  await db.runTransaction(async (tx) => {
    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Settings',
        actionType: 'projections_rebuilt',
        actionLabel: 'Rebuilt customer order projections',
        crmSection: 'Settings',
        partyName: null,
        orderNumber: singleOrderId,
        affectedRecord: singleOrderId ? `Order ${singleOrderId}` : 'All customerOrders',
        previousValue: null,
        newValue: `${rebuiltCount} projection(s) synced`,
        description: singleOrderId
          ? `Rebuilt customerOrders projection for ${singleOrderId}.`
          : `Rebuilt ${rebuiltCount} customerOrders projection(s).`,
      },
      activity: {
        type: 'projections_rebuilt',
        message: `Rebuilt ${rebuiltCount} customer projection(s)`,
        entityId: singleOrderId,
      },
    });
  });

  return { rebuiltCount };
});
