#!/usr/bin/env node

/**
 * End-to-end automated emulator smoke test for AthleitPRO backend.
 *
 * Requires Firebase Emulators (auth, firestore, storage, functions) running locally:
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
 *   FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199 \
 *   node scripts/smoke-test.js
 */

import assert from 'node:assert/strict';
import {
  adminDb,
  callFn,
  callFnWithIdToken,
  clearAllEmulators,
  seedBaseline,
  signInAsAdmin,
  signInAsStaff,
  signInAsUid,
  signInWithEmulatorPhone,
  teardownClients,
} from '../tests/functions/helpers.mjs';
import { analyzeIntegritySnapshot } from './verify-integrity.js';

async function runSmoke() {
  console.log('1. Resetting emulators & seeding baseline...');
  await clearAllEmulators();
  await seedBaseline();

  console.log('2. Admin creates order with idempotency key...');
  await signInAsAdmin();
  const dueDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const idemKey = `smoke-${Date.now()}`;
  const order1 = await callFn('createOrder', {
    idempotencyKey: idemKey,
    customerMode: 'existing',
    customerId: 'cust-1',
    productTypes: ['T-shirt'],
    dueDate,
    sizeGrid: { half: { 40: 25 }, full: {} },
  });
  const orderRetry = await callFn('createOrder', {
    idempotencyKey: idemKey,
    customerMode: 'existing',
    customerId: 'cust-1',
    productTypes: ['T-shirt'],
    dueDate,
    sizeGrid: { half: { 40: 25 }, full: {} },
  });
  assert.equal(orderRetry.orderId, order1.orderId);

  console.log('3. Staff moves order through Cutting queue -> Table -> Complete -> Dispatch...');
  await signInAsStaff();
  await callFn('moveOrderStage', { orderId: order1.orderId, targetStageId: 'stg-cutting' });
  await callFn('assignCuttingTable', { orderId: order1.orderId, tableId: 'tbl-01' });
  await callFn('startCutting', { orderId: order1.orderId });
  await callFn('pauseCutting', { orderId: order1.orderId });
  await callFn('resumeCutting', { orderId: order1.orderId });
  await callFn('completeCutting', { orderId: order1.orderId });
  await signInAsAdmin();
  await callFn('moveOrderStage', { orderId: order1.orderId, targetStageId: 'stg-despatch', overrideReason: 'Smoke test fast-forward' });
  await callFn('markOrderDispatched', { orderId: order1.orderId });

  console.log('4. Customer verifies Phone Auth claim + sends message -> Admin reviews...');
  const custPhoneAuth = await signInWithEmulatorPhone('+919820411290');
  const claimed = await callFnWithIdToken('claimCustomerAccess', {}, custPhoneAuth.idToken);
  assert.equal(claimed.customerId, 'cust-1');

  const claimedUser = await signInAsUid(custPhoneAuth.uid);
  const refreshedCustToken = await claimedUser.getIdToken(true);
  const msg = await callFnWithIdToken(
    'sendCustomerMessage',
    { orderId: order1.orderId, message: 'Smoke test inquiry — please share LR number.' },
    refreshedCustToken
  );
  assert.ok(msg.messageId);

  await signInAsAdmin();
  await callFn('markMessageReviewed', { messageId: msg.messageId });

  console.log('5. Verifying cross-collection integrity invariants...');
  const [ordersSnap, archivedSnap, projSnap, tablesSnap, stagesSnap, countersSnap] =
    await Promise.all([
      adminDb.collection('orders').get(),
      adminDb.collection('archivedOrders').get(),
      adminDb.collection('customerOrders').get(),
      adminDb.collection('cuttingTables').get(),
      adminDb.collection('workflowStages').get(),
      adminDb.collection('factorySettings').doc('counters').get(),
    ]);

  const report = analyzeIntegritySnapshot({
    orders: ordersSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    archivedOrders: archivedSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    customerOrders: projSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    cuttingTables: tablesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    stages: stagesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    counters: countersSnap.data(),
  });
  assert.equal(report.ok, true, JSON.stringify(report.issues));

  console.log('Smoke test PASSED:', { orderId: order1.orderId, messageId: msg.messageId });
}

runSmoke()
  .catch((err) => {
    console.error('Smoke test FAILED:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await teardownClients();
  });
