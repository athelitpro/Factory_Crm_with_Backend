#!/usr/bin/env node

/**
 * Dry-run-first Storage orphan cleanup script.
 * Never deletes any file referenced by active `orders` or dispatched `archivedOrders`.
 *
 * Usage:
 *   node scripts/cleanup-orphaned-storage.js --project athelit-pro
 *   node scripts/cleanup-orphaned-storage.js --project athelit-pro --apply
 */

import { pathToFileURL } from 'node:url';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import {
  collectReferencedStoragePaths,
  findOrphanedStoragePaths,
} from '../functions/src/maintenance/index.js';

function parseProjectArg(argv) {
  const idx = argv.indexOf('--project');
  if (idx !== -1 && argv[idx + 1]) return argv[idx + 1];
  return process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const projectId = parseProjectArg(process.argv);

  if (getApps().length === 0) {
    const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
    initializeApp({
      ...(projectId ? { projectId } : {}),
      ...(usingEmulator ? {} : { credential: applicationDefault() }),
    });
  }

  const db = getFirestore();
  const [ordersSnap, archivedSnap] = await Promise.all([
    db.collection('orders').select('images', 'documents', 'designImageMeta').get(),
    db.collection('archivedOrders').select('images', 'documents', 'designImageMeta').get(),
  ]);

  const referencedPaths = collectReferencedStoragePaths([
    ...ordersSnap.docs.map((d) => d.data()),
    ...archivedSnap.docs.map((d) => d.data()),
  ]);

  const bucketName =
    process.env.STORAGE_BUCKET ||
    (projectId ? `${projectId}.firebasestorage.app` : undefined);
  const bucket = bucketName ? getStorage().bucket(bucketName) : getStorage().bucket();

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

  const orphanPaths = findOrphanedStoragePaths({
    storageFiles,
    referencedPaths,
    nowMs: Date.now(),
  });

  console.log(`Mode: ${apply ? 'APPLY (deleting orphaned files)' : 'DRY-RUN (no deletions)'}`);
  console.log(
    `Scanned ${storageFiles.length} file(s); ${referencedPaths.size} referenced by active/archived orders; ${orphanPaths.length} orphan(s) found.`
  );
  for (const p of orphanPaths) {
    console.log(`  orphan: ${p}`);
  }

  if (apply && orphanPaths.length > 0) {
    let deletedCount = 0;
    for (let i = 0; i < orphanPaths.length; i += 25) {
      const slice = orphanPaths.slice(i, i + 25);
      const results = await Promise.all(
        slice.map((p) =>
          bucket
            .file(p)
            .delete({ ignoreNotFound: true })
            .then(() => true)
            .catch(() => false)
        )
      );
      deletedCount += results.filter(Boolean).length;
    }
    console.log(`Deleted ${deletedCount} orphaned file(s).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
