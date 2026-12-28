#!/usr/bin/env node

/**
 * Recalculates `dailyBookingUsage/{YYYY-MM-DD}` from active `orders` and
 * dispatched `archivedOrders` (both count toward the booked capacity of their
 * `factoryBookingDate`, matching `createOrder` and `markOrderDispatched`).
 *
 * Defaults to DRY-RUN mode (no writes). Pass `--apply` to write updates.
 *
 * Usage:
 *   node scripts/recalculate-daily-usage.js --project athelit-pro
 *   node scripts/recalculate-daily-usage.js --project athelit-pro --apply
 */

import { pathToFileURL } from 'node:url';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Pure calculator for daily booking usage across active and archived orders.
 * Returns { totalsByDate, diffs, skippedOrders }.
 */
export function computeDailyUsageFromOrders({
  orders = [],
  archivedOrders = [],
  existingUsageDocs = [],
}) {
  const totalsByDate = new Map();
  const skippedOrders = [];

  for (const order of [...orders, ...archivedOrders]) {
    const dateKey = String(order?.factoryBookingDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      skippedOrders.push(order?.id || '(unknown)');
      continue;
    }
    const qty = Math.max(0, Number(order?.totalQty) || 0);
    totalsByDate.set(dateKey, (totalsByDate.get(dateKey) || 0) + qty);
  }

  const existingByDate = new Map();
  for (const doc of existingUsageDocs) {
    const dateKey = String(doc?.date || doc?.id || '').trim();
    if (dateKey) {
      existingByDate.set(dateKey, Number(doc?.totalPieces) || 0);
    }
  }

  const allDates = new Set([...totalsByDate.keys(), ...existingByDate.keys()]);
  const diffs = [];

  for (const dateKey of Array.from(allDates).sort()) {
    const computed = totalsByDate.get(dateKey) || 0;
    const existing = existingByDate.has(dateKey) ? existingByDate.get(dateKey) : null;
    if (existing !== computed) {
      diffs.push({ date: dateKey, existing, computed });
    }
  }

  return {
    totalsByDate: Object.fromEntries(
      Array.from(totalsByDate.entries()).sort(([a], [b]) => a.localeCompare(b))
    ),
    diffs,
    skippedOrders,
  };
}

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
  const [ordersSnap, archivedSnap, usageSnap] = await Promise.all([
    db.collection('orders').get(),
    db.collection('archivedOrders').get(),
    db.collection('dailyBookingUsage').get(),
  ]);

  const orders = ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const archivedOrders = archivedSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const existingUsageDocs = usageSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const result = computeDailyUsageFromOrders({
    orders,
    archivedOrders,
    existingUsageDocs,
  });

  console.log(`Mode: ${apply ? 'APPLY (writing to Firestore)' : 'DRY-RUN (no writes)'}`);
  console.log(
    `Scanned ${orders.length} active orders, ${archivedOrders.length} archived orders, ${existingUsageDocs.length} usage docs.`
  );
  if (result.skippedOrders.length > 0) {
    console.log(`Skipped ${result.skippedOrders.length} orders without valid factoryBookingDate.`);
  }
  console.log(`Found ${result.diffs.length} date(s) with usage differences:`);
  for (const d of result.diffs) {
    console.log(`  ${d.date}: existing=${d.existing ?? 'none'} -> computed=${d.computed}`);
  }

  if (apply && result.diffs.length > 0) {
    const now = new Date().toISOString();
    const CHUNK = 400;
    for (let i = 0; i < result.diffs.length; i += CHUNK) {
      const batch = db.batch();
      for (const d of result.diffs.slice(i, i + CHUNK)) {
        batch.set(
          db.collection('dailyBookingUsage').doc(d.date),
          { date: d.date, totalPieces: d.computed, updatedAt: now },
          { merge: true }
        );
      }
      await batch.commit();
    }
    console.log(`Updated ${result.diffs.length} dailyBookingUsage document(s).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
