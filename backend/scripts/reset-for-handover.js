#!/usr/bin/env node

/**
 * Dry-run-first handover cleanup script for AthleitPRO (`athelit-pro`).
 *
 * Keeps only the specified admin accounts (preserving their existing passwords),
 * resets cutting tables to Available, resets order/bill counters to 0, and deletes
 * all test orders, customers, non-kept staff/auth users, logs, and Storage files.
 *
 * Usage:
 *   node scripts/reset-for-handover.js --project athelit-pro
 *   node scripts/reset-for-handover.js --project athelit-pro --apply
 *   node scripts/reset-for-handover.js --project athelit-pro --orders-only
 *   node scripts/reset-for-handover.js --project athelit-pro --orders-only --apply
 */

import { pathToFileURL } from 'node:url';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

const DEFAULT_KEEP_EMAILS = [
  'bhavyapradeep72@gmail.com',
  'athelitproadmin@gmail.com',
];

const ORDER_COLLECTIONS_TO_WIPE = [
  'orders',
  'archivedOrders',
  'customerOrders',
  'customerMessages',
  'dailyBookingUsage',
  'auditLogs',
  'activityLogs',
  'rateLimits',
  'idempotencyKeys',
  'mail',
];

const COLLECTIONS_TO_WIPE = [
  ...ORDER_COLLECTIONS_TO_WIPE.slice(0, 3),
  'customers',
  ...ORDER_COLLECTIONS_TO_WIPE.slice(3),
];

function parseArg(argv, flag) {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : undefined;
}

async function listAllAuthUsers(auth) {
  const users = [];
  let pageToken;
  do {
    const res = await auth.listUsers(1000, pageToken);
    users.push(...res.users);
    pageToken = res.pageToken;
  } while (pageToken);
  return users;
}

async function deleteCollectionInBatches(db, collectionName) {
  let deleted = 0;
  while (true) {
    const snap = await db.collection(collectionName).limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    for (const docSnap of snap.docs) {
      batch.delete(docSnap.ref);
    }
    await batch.commit();
    deleted += snap.size;
  }
  return deleted;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const ordersOnly = process.argv.includes('--orders-only');
  const collectionsToWipe = ordersOnly ? ORDER_COLLECTIONS_TO_WIPE : COLLECTIONS_TO_WIPE;
  const projectId =
    parseArg(process.argv, '--project') ||
    process.env.GCLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT_ID;
  const keepArg = parseArg(process.argv, '--keep-emails');
  const keepEmails = (keepArg ? keepArg.split(',') : DEFAULT_KEEP_EMAILS)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (!ordersOnly && keepEmails.length === 0) {
    throw new Error('At least one admin email must be kept.');
  }

  if (getApps().length === 0) {
    const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
    initializeApp({
      ...(projectId ? { projectId } : {}),
      ...(usingEmulator ? {} : { credential: applicationDefault() }),
    });
  }

  const auth = getAuth();
  const db = getFirestore();
  const bucketName =
    process.env.STORAGE_BUCKET ||
    (projectId ? `${projectId}.firebasestorage.app` : undefined);
  const bucket = bucketName ? getStorage().bucket(bucketName) : getStorage().bucket();

  let authByEmail = new Map();
  let authUsersToDelete = [];
  let staffToKeep = [];
  let staffToDelete = [];

  if (!ordersOnly) {
    // 1. Inspect Auth users and verify all kept admins exist
    const allAuthUsers = await listAllAuthUsers(auth);
    authByEmail = new Map(
      allAuthUsers
        .filter((u) => u.email)
        .map((u) => [u.email.trim().toLowerCase(), u])
    );

    for (const email of keepEmails) {
      if (!authByEmail.has(email)) {
        const existingStaffEmails = allAuthUsers
          .filter((u) => u.email && !u.customClaims?.customerId)
          .map((u) => `${u.email} (role=${u.customClaims?.role || 'none'})`);
        throw new Error(
          `Aborting: kept admin "${email}" was not found in Firebase Auth.\n` +
            `Existing non-customer Auth accounts: ${existingStaffEmails.join(', ') || '(none)'}`
        );
      }
    }

    const keepEmailSet = new Set(keepEmails);
    const keepUids = new Set(keepEmails.map((e) => authByEmail.get(e).uid));
    authUsersToDelete = allAuthUsers.filter((u) => !keepUids.has(u.uid));

    // 2. Inspect staff docs
    const staffSnap = await db.collection('staff').get();
    const staffDocs = staffSnap.docs.map((d) => ({ id: d.id, ref: d.ref, ...d.data() }));
    staffToKeep = staffDocs.filter(
      (s) =>
        keepUids.has(s.uid) ||
        (s.email && keepEmailSet.has(String(s.email).trim().toLowerCase()))
    );
    staffToDelete = staffDocs.filter((s) => !staffToKeep.includes(s));

    for (const email of keepEmails) {
      const u = authByEmail.get(email);
      const matched = staffToKeep.find(
        (s) => s.uid === u.uid || String(s.email || '').trim().toLowerCase() === email
      );
      if (!matched) {
        throw new Error(`Aborting: no Firestore staff document found for kept admin "${email}".`);
      }
    }
  }

  // 3. Count docs in collections to wipe
  const collectionCounts = {};
  for (const col of collectionsToWipe) {
    const agg = await db.collection(col).count().get();
    collectionCounts[col] = agg.data().count;
  }

  // 4. Inspect cuttingTables & Storage files
  const tablesSnap = await db.collection('cuttingTables').get();
  const storageFiles = [];
  let pageToken;
  do {
    const [files, nextQuery] = await bucket.getFiles({
      prefix: 'orders/',
      maxResults: 500,
      autoPaginate: false,
      ...(pageToken ? { pageToken } : {}),
    });
    storageFiles.push(...files);
    pageToken = nextQuery?.pageToken;
  } while (pageToken);

  console.log(`Mode: ${apply ? 'APPLY (DELETING TEST DATA)' : 'DRY-RUN (no changes made)'}`);
  console.log(`Scope: ${ordersOnly ? 'ORDERS ONLY (keeping all staff, admin, and customer accounts)' : 'FULL HANDOVER RESET'}`);
  console.log(`Project: ${projectId || '(default)'}`);
  if (!ordersOnly) {
    console.log(`Keeping ${keepEmails.length} admin account(s): ${keepEmails.join(', ')}`);
    console.log(`Auth users to delete: ${authUsersToDelete.length}`);
    console.log(`Staff docs to delete: ${staffToDelete.length}`);
  }
  console.log(`Cutting tables to reset to Available: ${tablesSnap.size}`);
  console.log(`Storage files under orders/ to delete: ${storageFiles.length}`);
  console.log('Firestore collections to wipe:');
  for (const [col, count] of Object.entries(collectionCounts)) {
    console.log(`  - ${col}: ${count} doc(s)`);
  }

  if (!apply) {
    console.log('\nDry-run complete. Re-run with --apply to execute this cleanup.');
    return;
  }

  const now = new Date().toISOString();

  if (!ordersOnly) {
    // Ensure both kept admins have valid admin claims & active staff docs
    for (const email of keepEmails) {
      const u = authByEmail.get(email);
      const staffDoc = staffToKeep.find(
        (s) => s.uid === u.uid || String(s.email || '').trim().toLowerCase() === email
      );
      await auth.setCustomUserClaims(u.uid, {
        role: 'admin',
        staffId: staffDoc.id,
      });
      await staffDoc.ref.update({
        uid: u.uid,
        authRole: 'admin',
        disabled: false,
        status: 'Active',
        updatedAt: now,
      });
    }

    // Delete non-kept staff docs & Auth users
    for (let i = 0; i < staffToDelete.length; i += 400) {
      const batch = db.batch();
      for (const s of staffToDelete.slice(i, i + 400)) {
        batch.delete(s.ref);
      }
      await batch.commit();
    }
    for (let i = 0; i < authUsersToDelete.length; i += 100) {
      const uids = authUsersToDelete.slice(i, i + 100).map((u) => u.uid);
      await auth.deleteUsers(uids);
    }
  }

  // Wipe test collections
  for (const col of collectionsToWipe) {
    if (collectionCounts[col] > 0) {
      await deleteCollectionInBatches(db, col);
    }
  }

  // Reset cutting tables to Available
  if (!tablesSnap.empty) {
    const batch = db.batch();
    for (const tDoc of tablesSnap.docs) {
      batch.update(tDoc.ref, {
        status: 'Available',
        assignedOrderId: null,
        assignedAt: null,
        startedAt: null,
      });
    }
    await batch.commit();
  }

  // Reset order/bill counters to 0 (next order will be ORD-1 / AP-1)
  await db.collection('factorySettings').doc('counters').set(
    {
      lastOrderNumber: 0,
      lastBillNumber: 0,
      updatedAt: now,
    },
    { merge: true }
  );

  // Delete Storage files under orders/
  for (let i = 0; i < storageFiles.length; i += 25) {
    const slice = storageFiles.slice(i, i + 25);
    await Promise.all(slice.map((f) => f.delete({ ignoreNotFound: true })));
  }

  console.log('\nHandover cleanup complete.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
