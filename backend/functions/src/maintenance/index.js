import '../lib/init.js';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import { getStorageBucketName } from '../lib/attachments.js';

const DEFAULT_ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

export function collectReferencedStoragePaths(orderDocs = []) {
  const referenced = new Set();
  for (const order of orderDocs) {
    if (!order || typeof order !== 'object') continue;
    for (const img of order.images || []) {
      if (typeof img?.storagePath === 'string' && img.storagePath.startsWith('orders/')) {
        referenced.add(img.storagePath);
      }
    }
    if (
      typeof order.designImageMeta?.storagePath === 'string' &&
      order.designImageMeta.storagePath.startsWith('orders/')
    ) {
      referenced.add(order.designImageMeta.storagePath);
    }
    for (const doc of order.documents || []) {
      if (typeof doc?.storagePath === 'string' && doc.storagePath.startsWith('orders/')) {
        referenced.add(doc.storagePath);
      }
    }
    for (const slot of ['upper', 'lower']) {
      const sheetPath = order.orderSheetPhotos?.[slot]?.storagePath;
      if (typeof sheetPath === 'string' && sheetPath.startsWith('orders/')) {
        referenced.add(sheetPath);
      }
    }
    for (const team of order.teams || []) {
      const teamPath = team?.photo?.storagePath;
      if (typeof teamPath === 'string' && teamPath.startsWith('orders/')) {
        referenced.add(teamPath);
      }
    }
  }
  return referenced;
}

/**
 * Pure selector identifying orphaned Storage files under `orders/`
 * whose age exceeds `graceMs` and which are not referenced by any active or archived order.
 */
export function findOrphanedStoragePaths({
  storageFiles = [],
  referencedPaths = new Set(),
  nowMs = Date.now(),
  graceMs = DEFAULT_ORPHAN_GRACE_MS,
}) {
  const orphans = [];
  for (const file of storageFiles) {
    const name = typeof file?.name === 'string' ? file.name : '';
    if (!name.startsWith('orders/') || name.endsWith('/')) continue;
    if (referencedPaths.has(name)) continue;

    const timeCreatedMs = file?.timeCreated ? Date.parse(file.timeCreated) : NaN;
    if (!Number.isFinite(timeCreatedMs) || nowMs - timeCreatedMs < graceMs) {
      continue;
    }
    orphans.push(name);
  }
  return orphans;
}

export const cleanupOrphanedStorageFiles = onSchedule(
  {
    schedule: 'every day 02:30',
    timeZone: 'Asia/Kolkata',
    region: 'asia-south1',
    timeoutSeconds: 300,
    memory: '256MiB',
    maxInstances: 1,
  },
  async () => {
    const db = getFirestore();
    const dryRun = process.env.STORAGE_CLEANUP_APPLY !== 'true';
    const [ordersSnap, archivedSnap] = await Promise.all([
      db.collection('orders').select('images', 'documents', 'designImageMeta').get(),
      db.collection('archivedOrders').select('images', 'documents', 'designImageMeta').get(),
    ]);

    const referencedPaths = collectReferencedStoragePaths([
      ...ordersSnap.docs.map((d) => d.data()),
      ...archivedSnap.docs.map((d) => d.data()),
    ]);

    const bucket = getStorage().bucket(getStorageBucketName());
    const storageFiles = [];
    let pageToken;
    do {
      const [files, nextQuery] = await bucket.getFiles({
        prefix: 'orders/',
        maxResults: 500,
        autoPaginate: false,
        ...(pageToken ? { pageToken } : {}),
      });
      for (const f of files) {
        storageFiles.push({
          name: f.name,
          timeCreated: f.metadata?.timeCreated || f.metadata?.updated || null,
        });
      }
      pageToken = nextQuery?.pageToken;
    } while (pageToken);

    const nowMs = Date.now();
    const orphanPaths = findOrphanedStoragePaths({
      storageFiles,
      referencedPaths,
      nowMs,
    });

    let deletedCount = 0;
    if (!dryRun) {
      for (let i = 0; i < orphanPaths.length; i += 25) {
        const slice = orphanPaths.slice(i, i + 25);
        const results = await Promise.all(
          slice.map((path) =>
            bucket
              .file(path)
              .delete({ ignoreNotFound: true })
              .then(() => true)
              .catch(() => false)
          )
        );
        deletedCount += results.filter(Boolean).length;
      }
    }

    logger.info('cleanupOrphanedStorageFiles_completed', {
      dryRun,
      scannedCount: storageFiles.length,
      referencedCount: referencedPaths.size,
      orphanCandidates: orphanPaths.length,
      deletedCount,
    });
  }
);
