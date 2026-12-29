import { HttpsError } from 'firebase-functions/v2/https';

const DEFAULT_START_ORDER_NUM = 2400;
const DEFAULT_START_BILL_NUM = 1080;

async function orderIdExists(tx, db, orderId) {
  const [activeSnap, archivedSnap] = await Promise.all([
    tx.get(db.collection('orders').doc(orderId)),
    tx.get(db.collection('archivedOrders').doc(orderId)),
  ]);
  return activeSnap.exists || archivedSnap.exists;
}

export async function billNoExists(tx, db, billNo) {
  const [activeSnap, archivedBillNoSnap, archivedBillNumberSnap] = await Promise.all([
    tx.get(db.collection('orders').where('billNo', '==', billNo).limit(1)),
    tx.get(db.collection('archivedOrders').where('billNo', '==', billNo).limit(1)),
    tx.get(db.collection('archivedOrders').where('billNumber', '==', billNo).limit(1)),
  ]);
  return !activeSnap.empty || !archivedBillNoSnap.empty || !archivedBillNumberSnap.empty;
}

async function readCounterSeed(txOrDb, db) {
  const ref = db.collection('factorySettings').doc('counters');
  const snap = typeof txOrDb.get === 'function' ? await txOrDb.get(ref) : await ref.get();
  if (!snap.exists) {
    return {
      ref,
      exists: false,
      lastOrderNumber: DEFAULT_START_ORDER_NUM,
      lastBillNumber: DEFAULT_START_BILL_NUM,
    };
  }
  const data = snap.data();
  return {
    ref,
    exists: true,
    lastOrderNumber: Number.isInteger(data.lastOrderNumber)
      ? data.lastOrderNumber
      : DEFAULT_START_ORDER_NUM,
    lastBillNumber: Number.isInteger(data.lastBillNumber)
      ? data.lastBillNumber
      : DEFAULT_START_BILL_NUM,
  };
}

/**
 * Peeks next available ORD-xxxx and AP-xxxx without incrementing counters.
 */
export async function peekNextOrderAndBillNumbers(db) {
  const counter = await readCounterSeed(db, db);
  let nextOrd = counter.lastOrderNumber + 1;
  while (true) {
    const candidate = `ORD-${nextOrd}`;
    const [a, b] = await Promise.all([
      db.collection('orders').doc(candidate).get(),
      db.collection('archivedOrders').doc(candidate).get(),
    ]);
    if (!a.exists && !b.exists) break;
    nextOrd += 1;
  }

  let nextBill = counter.lastBillNumber + 1;
  while (true) {
    const candidate = `AP-${nextBill}`;
    const [a, b, c] = await Promise.all([
      db.collection('orders').where('billNo', '==', candidate).limit(1).get(),
      db.collection('archivedOrders').where('billNo', '==', candidate).limit(1).get(),
      db.collection('archivedOrders').where('billNumber', '==', candidate).limit(1).get(),
    ]);
    if (a.empty && b.empty && c.empty) break;
    nextBill += 1;
  }

  return {
    nextOrderNumber: `ORD-${nextOrd}`,
    nextBillNumber: `AP-${nextBill}`,
  };
}

/**
 * Allocates or validates unique orderId & billNo inside a Firestore transaction.
 * Callers must pass counterSnap read during the transaction read phase before any writes!
 */
export async function allocateOrderAndBillNumbers(
  tx,
  db,
  { requestedOrderNumber = null, requestedBillNo = null, allowEmptyBillNo = false, now }
) {
  const counter = await readCounterSeed(tx, db);
  let nextOrderNumCursor = counter.lastOrderNumber;
  let nextBillNumCursor = counter.lastBillNumber;
  let countersChanged = !counter.exists;

  let finalOrderId;
  if (requestedOrderNumber) {
    const clean = requestedOrderNumber.trim().toUpperCase();
    if (!/^[A-Z0-9-]+$/.test(clean) || clean.length > 32) {
      throw new HttpsError(
        'invalid-argument',
        'Order number may only contain uppercase letters, numbers, and hyphens.'
      );
    }
    if (await orderIdExists(tx, db, clean)) {
      throw new HttpsError(
        'already-exists',
        `Order number ${clean} already exists. Please choose a unique order number.`
      );
    }
    finalOrderId = clean;
    const match = /^ORD-(\d+)$/.exec(clean);
    if (match) {
      const numeric = Number.parseInt(match[1], 10);
      if (numeric > nextOrderNumCursor && numeric - nextOrderNumCursor <= 1000) {
        nextOrderNumCursor = numeric;
        countersChanged = true;
      }
    }
  } else {
    nextOrderNumCursor += 1;
    while (await orderIdExists(tx, db, `ORD-${nextOrderNumCursor}`)) {
      nextOrderNumCursor += 1;
    }
    finalOrderId = `ORD-${nextOrderNumCursor}`;
    countersChanged = true;
  }

  let finalBillNo;
  if (requestedBillNo) {
    const cleanBill = requestedBillNo.trim().toUpperCase();
    if (!/^[A-Z0-9-]+$/.test(cleanBill) || cleanBill.length > 32) {
      throw new HttpsError(
        'invalid-argument',
        'Bill number may only contain uppercase letters, numbers, and hyphens.'
      );
    }
    if (await billNoExists(tx, db, cleanBill)) {
      throw new HttpsError(
        'already-exists',
        `Bill number ${cleanBill} already exists. Please choose a unique bill number.`
      );
    }
    finalBillNo = cleanBill;
    const match = /^AP-(\d+)$/.exec(cleanBill);
    if (match) {
      const numeric = Number.parseInt(match[1], 10);
      if (numeric > nextBillNumCursor && numeric - nextBillNumCursor <= 1000) {
        nextBillNumCursor = numeric;
        countersChanged = true;
      }
    }
  } else if (allowEmptyBillNo) {
    finalBillNo = '';
  } else {
    nextBillNumCursor += 1;
    while (await billNoExists(tx, db, `AP-${nextBillNumCursor}`)) {
      nextBillNumCursor += 1;
    }
    finalBillNo = `AP-${nextBillNumCursor}`;
    countersChanged = true;
  }

  return {
    orderId: finalOrderId,
    billNo: finalBillNo,
    persistCounters() {
      if (countersChanged) {
        tx.set(
          counter.ref,
          {
            lastOrderNumber: nextOrderNumCursor,
            lastBillNumber: nextBillNumCursor,
            updatedAt: now,
          },
          { merge: true }
        );
      }
    },
  };
}
