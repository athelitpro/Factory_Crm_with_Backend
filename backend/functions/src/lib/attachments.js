import { getApp } from 'firebase-admin/app';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError } from 'firebase-functions/v2/https';
import { MEDIA_LIMITS } from './constants.js';
import {
  assertPlainObject,
  optionalString,
  requireNonEmptyString,
  rejectUnknownKeys,
} from './validators.js';

export function getStorageBucketName() {
  const app = getApp();
  return (
    app.options?.storageBucket ||
    process.env.FIREBASE_STORAGE_BUCKET ||
    process.env.STORAGE_BUCKET ||
    `${app.options?.projectId || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'demo-no-project'}.appspot.com`
  );
}

function getStorageBucket() {
  return getStorage().bucket(getStorageBucketName());
}

const ALLOWED_STORAGE_HOSTS = new Set([
  'firebasestorage.googleapis.com',
  'storage.googleapis.com',
]);

function isEmulatorRuntime() {
  return Boolean(
    process.env.FUNCTIONS_EMULATOR === 'true' ||
      process.env.FIREBASE_STORAGE_EMULATOR_HOST
  );
}

function isAllowedStorageHostname(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (ALLOWED_STORAGE_HOSTS.has(host) || host.endsWith('.firebasestorage.app')) {
    return true;
  }
  if (isEmulatorRuntime() && (host === '127.0.0.1' || host === 'localhost')) {
    return true;
  }
  return false;
}

/**
 * Validates that an attachment URL uses a safe Firebase Storage HTTPS URL
 * (or localhost HTTP in the Storage Emulator), rejecting `data:`, `javascript:`,
 * `blob:`, arbitrary external domains, or mismatched object paths.
 */
export function validateSafeStorageUrl(rawUrl, storagePath, fieldLabel = 'url') {
  if (typeof rawUrl !== 'string') {
    throw new HttpsError('invalid-argument', `${fieldLabel} must be a URL string.`);
  }
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();

  if (
    lower.startsWith('data:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('file:')
  ) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} uses a forbidden URL scheme. Upload files to Cloud Storage.`
    );
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HttpsError('invalid-argument', `${fieldLabel} must be a valid Firebase Storage URL.`);
  }

  const isLocalEmulatorHost =
    isEmulatorRuntime() &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');

  if (parsed.protocol !== 'https:' && !(isLocalEmulatorHost && parsed.protocol === 'http:')) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} must use HTTPS.`
    );
  }

  if (!isAllowedStorageHostname(parsed.hostname)) {
    throw new HttpsError(
      'invalid-argument',
      `${fieldLabel} must point to the configured Firebase Storage host.`
    );
  }

  if (storagePath) {
    let decodedPath = '';
    try {
      decodedPath = decodeURIComponent(parsed.pathname);
    } catch {
      throw new HttpsError('invalid-argument', `${fieldLabel} contains invalid URL encoding.`);
    }
    if (!decodedPath.includes(storagePath)) {
      throw new HttpsError(
        'invalid-argument',
        `${fieldLabel} does not match storagePath "${storagePath}".`
      );
    }
  }

  return trimmed;
}

function assertOrderStoragePath(storagePath, orderId, folder) {
  if (typeof storagePath !== 'string') {
    throw new HttpsError('invalid-argument', 'storagePath must be a string.');
  }
  const normalized = storagePath.trim();
  const expectedPrefix = `orders/${orderId}/${folder}/`;
  if (
    !normalized.startsWith(expectedPrefix) ||
    normalized.includes('..') ||
    normalized.includes('\\')
  ) {
    throw new HttpsError(
      'invalid-argument',
      `storagePath must reside inside ${expectedPrefix}.`
    );
  }
  const filePart = normalized.slice(expectedPrefix.length);
  if (!filePart || filePart.includes('/')) {
    throw new HttpsError(
      'invalid-argument',
      `storagePath must point directly to a file inside ${expectedPrefix}.`
    );
  }
  return normalized;
}

async function verifyStorageObject(bucket, storagePath, { allowedMimeTypes, maxBytes, label }) {
  const file = bucket.file(storagePath);
  let metadata;
  try {
    const [meta] = await file.getMetadata();
    metadata = meta;
  } catch (err) {
    if (err?.code === 404 || err?.status === 404) {
      throw new HttpsError(
        'failed-precondition',
        `${label} storage object not found at "${storagePath}". Upload to Storage before saving.`
      );
    }
    throw new HttpsError(
      'failed-precondition',
      `Unable to verify ${label} storage object at "${storagePath}": ${err?.message || 'Storage error'}.`
    );
  }

  const size = Number(metadata?.size || 0);
  const contentType = String(metadata?.contentType || '').toLowerCase();

  if (!Number.isFinite(size) || size <= 0 || size > maxBytes) {
    throw new HttpsError(
      'invalid-argument',
      `${label} "${storagePath}" exceeds the maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`
    );
  }

  if (!allowedMimeTypes.includes(contentType)) {
    throw new HttpsError(
      'invalid-argument',
      `${label} "${storagePath}" has unsupported MIME type "${contentType}". Allowed: ${allowedMimeTypes.join(', ')}.`
    );
  }

  return { size, contentType };
}

export async function validateSingleImageEntry(bucketOrNull, rawItem, orderId, fieldLabel) {
  const bucket = bucketOrNull || getStorageBucket();
  const item = assertPlainObject(rawItem, fieldLabel);
  rejectUnknownKeys(
    item,
    ['imageId', 'label', 'mimeType', 'storagePath', 'url', 'uploadedAt'],
    fieldLabel
  );
  const imageId = requireNonEmptyString(item.imageId, `${fieldLabel}.imageId`, { maxLength: 120 });
  const label = optionalString(item.label, `${fieldLabel}.label`, { defaultValue: imageId, maxLength: 240 });
  const storagePath = assertOrderStoragePath(item.storagePath, orderId, 'images');
  const rawUrl = requireNonEmptyString(item.url, `${fieldLabel}.url`, { maxLength: 2048 });
  const url = validateSafeStorageUrl(rawUrl, storagePath, `${fieldLabel}.url`);

  const realMeta = await verifyStorageObject(bucket, storagePath, {
    allowedMimeTypes: MEDIA_LIMITS.IMAGE_MIME_TYPES,
    maxBytes: MEDIA_LIMITS.IMAGE_MAX_BYTES,
    label: 'Image',
  });

  return {
    imageId,
    label,
    mimeType: realMeta.contentType,
    storagePath,
    url,
    uploadedAt: optionalString(item.uploadedAt, `${fieldLabel}.uploadedAt`, {
      defaultValue: new Date().toISOString(),
      maxLength: 64,
    }),
  };
}

export async function validateOrderAttachments(orderId, { images, documents, orderSheetPhotos } = {}) {
  const bucket = getStorageBucket();
  const validatedImages = [];
  const validatedDocuments = [];
  let validatedSheetPhotos;

  if (images !== undefined) {
    if (!Array.isArray(images)) {
      throw new HttpsError('invalid-argument', 'images must be an array.');
    }
    if (images.length > 40) {
      throw new HttpsError('invalid-argument', 'At most 40 images are allowed per order.');
    }
    for (let i = 0; i < images.length; i += 1) {
      validatedImages.push(await validateSingleImageEntry(bucket, images[i], orderId, `images[${i}]`));
    }
  }

  if (orderSheetPhotos !== undefined) {
    const rawSheet = assertPlainObject(orderSheetPhotos, 'orderSheetPhotos');
    rejectUnknownKeys(rawSheet, ['upper', 'lower'], 'orderSheetPhotos');
    validatedSheetPhotos = {
      upper:
        rawSheet.upper === null || rawSheet.upper === undefined
          ? null
          : await validateSingleImageEntry(bucket, rawSheet.upper, orderId, 'orderSheetPhotos.upper'),
      lower:
        rawSheet.lower === null || rawSheet.lower === undefined
          ? null
          : await validateSingleImageEntry(bucket, rawSheet.lower, orderId, 'orderSheetPhotos.lower'),
    };
  }

  if (documents !== undefined) {
    if (!Array.isArray(documents)) {
      throw new HttpsError('invalid-argument', 'documents must be an array.');
    }
    if (documents.length > 20) {
      throw new HttpsError('invalid-argument', 'At most 20 PDF documents are allowed per order.');
    }
    for (let i = 0; i < documents.length; i += 1) {
      const item = assertPlainObject(documents[i], `documents[${i}]`);
      rejectUnknownKeys(
        item,
        ['documentId', 'fileName', 'fileSize', 'mimeType', 'storagePath', 'url', 'uploadedAt'],
        `documents[${i}]`
      );
      const documentId = requireNonEmptyString(item.documentId, `documents[${i}].documentId`, { maxLength: 120 });
      const fileName = requireNonEmptyString(item.fileName, `documents[${i}].fileName`, { maxLength: 240 });
      const storagePath = assertOrderStoragePath(item.storagePath, orderId, 'documents');
      const rawUrl = requireNonEmptyString(item.url, `documents[${i}].url`, { maxLength: 2048 });
      const url = validateSafeStorageUrl(rawUrl, storagePath, `documents[${i}].url`);

      const realMeta = await verifyStorageObject(bucket, storagePath, {
        allowedMimeTypes: MEDIA_LIMITS.PDF_MIME_TYPES,
        maxBytes: MEDIA_LIMITS.PDF_MAX_BYTES,
        label: 'PDF document',
      });

      validatedDocuments.push({
        documentId,
        fileName,
        fileSize: realMeta.size,
        mimeType: realMeta.contentType,
        storagePath,
        url,
        uploadedAt: optionalString(item.uploadedAt, `documents[${i}].uploadedAt`, {
          defaultValue: new Date().toISOString(),
          maxLength: 64,
        }),
      });
    }
  }

  return {
    images: images !== undefined ? validatedImages : undefined,
    documents: documents !== undefined ? validatedDocuments : undefined,
    orderSheetPhotos: orderSheetPhotos !== undefined ? validatedSheetPhotos : undefined,
  };
}

export function collectRemovedStoragePaths(
  previousOrder,
  nextImages,
  nextDocuments,
  nextOrderSheetPhotos,
  nextTeams
) {
  const removed = [];
  const nextImageSet = new Set(
    (Array.isArray(nextImages) ? nextImages : previousOrder.images || [])
      .map((img) => img?.storagePath)
      .filter(Boolean)
  );
  const nextSheetPaths = new Set(
    ['upper', 'lower']
      .map((slot) =>
        nextOrderSheetPhotos !== undefined
          ? nextOrderSheetPhotos?.[slot]?.storagePath
          : previousOrder.orderSheetPhotos?.[slot]?.storagePath
      )
      .filter(Boolean)
  );
  const nextTeamPhotoPaths = new Set(
    (Array.isArray(nextTeams) ? nextTeams : previousOrder.teams || [])
      .map((t) => t?.photo?.storagePath)
      .filter(Boolean)
  );

  if (Array.isArray(nextImages)) {
    for (const oldImg of previousOrder.images || []) {
      if (
        oldImg?.storagePath &&
        !nextImageSet.has(oldImg.storagePath) &&
        !nextSheetPaths.has(oldImg.storagePath) &&
        !nextTeamPhotoPaths.has(oldImg.storagePath)
      ) {
        removed.push(oldImg.storagePath);
      }
    }
  }
  if (Array.isArray(nextTeams) && Array.isArray(previousOrder.teams)) {
    for (const oldTeam of previousOrder.teams) {
      const oldPath = oldTeam?.photo?.storagePath;
      if (
        oldPath &&
        !nextTeamPhotoPaths.has(oldPath) &&
        !nextImageSet.has(oldPath) &&
        !nextSheetPaths.has(oldPath)
      ) {
        removed.push(oldPath);
      }
    }
  }
  if (nextOrderSheetPhotos !== undefined && previousOrder.orderSheetPhotos) {
    for (const slot of ['upper', 'lower']) {
      const oldPath = previousOrder.orderSheetPhotos?.[slot]?.storagePath;
      if (
        oldPath &&
        !nextSheetPaths.has(oldPath) &&
        !nextImageSet.has(oldPath) &&
        !nextTeamPhotoPaths.has(oldPath)
      ) {
        removed.push(oldPath);
      }
    }
  }
  if (Array.isArray(nextDocuments)) {
    const keep = new Set(nextDocuments.map((doc) => doc.storagePath).filter(Boolean));
    for (const oldDoc of previousOrder.documents || []) {
      if (oldDoc?.storagePath && !keep.has(oldDoc.storagePath)) {
        removed.push(oldDoc.storagePath);
      }
    }
  }
  return removed;
}

export async function deleteStoragePathsBestEffort(storagePaths = []) {
  if (!Array.isArray(storagePaths) || storagePaths.length === 0) return;
  const bucket = getStorageBucket();
  await Promise.all(
    storagePaths
      .filter((p) => typeof p === 'string' && p.startsWith('orders/'))
      .map((p) => bucket.file(p).delete({ ignoreNotFound: true }).catch(() => null))
  );
}
