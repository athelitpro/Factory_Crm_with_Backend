import '../lib/init.js';
import crypto from 'node:crypto';
import { getFirestore } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { requireRole, resolveStaffActor } from '../lib/auth.js';
import { writeAuditAndActivity } from '../lib/audit.js';
import { createCallable } from '../lib/callable.js';
import { enforceRateLimit } from '../lib/rateLimit.js';
import {
  assertPlainObject,
  rejectUnknownKeys,
  requireNonEmptyString,
} from '../lib/validators.js';

export const sendCustomerMessage = createCallable('sendCustomerMessage', { maxInstances: 3 }, async (request) => {
  const caller = requireRole(request, ['customer']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['orderId', 'message'], 'sendCustomerMessage');

  const orderId = requireNonEmptyString(data.orderId, 'orderId', { maxLength: 64 });
  const message = requireNonEmptyString(data.message, 'message', { maxLength: 2000 });

  if (!caller.customerId) {
    throw new HttpsError('permission-denied', 'Customer account claim is missing.');
  }

  const db = getFirestore();
  const messageId = `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  let messageMeta = null;

  await db.runTransaction(async (tx) => {
    const [custSnap, orderProjSnap, rate] = await Promise.all([
      tx.get(db.collection('customers').doc(caller.customerId)),
      tx.get(db.collection('customerOrders').doc(orderId)),
      enforceRateLimit(tx, db, {
        bucketKey: `msg_${caller.customerId}`,
        maxRequests: 5,
        windowMs: 60_000,
        nowMs,
        errorMessage:
          'You are sending messages too quickly. Please wait a minute before sending another inquiry.',
      }),
    ]);

    if (!custSnap.exists || custSnap.data().portalEnabled !== true) {
      throw new HttpsError(
        'permission-denied',
        'Customer portal access is currently disabled for your account.'
      );
    }

    if (!orderProjSnap.exists) {
      throw new HttpsError('not-found', `Order ${orderId} was not found.`);
    }

    const orderProj = orderProjSnap.data();
    if (orderProj.customerId !== caller.customerId) {
      throw new HttpsError(
        'permission-denied',
        'You can only send inquiries for your own orders.'
      );
    }

    rate.persist();

    const customer = custSnap.data();
    const customerName = customer.name || orderProj.customerName || '';
    const orderNumber = orderProj.orderNumber || orderId;
    const senderName = customer.contactPerson || customer.name || 'Customer';

    messageMeta = { customerName, orderNumber, senderName };

    tx.set(db.collection('customerMessages').doc(messageId), {
      id: messageId,
      customerId: caller.customerId,
      customerName,
      orderId,
      orderNumber,
      senderUid: caller.uid,
      senderName,
      senderPhone: customer.phone || '',
      message,
      createdAt: now,
      status: 'new',
      reviewedByStaffId: null,
      reviewedAt: null,
    });
  });

  // Optional Trigger Email alert notification if both MAIL_COLLECTION and ADMIN_ALERT_EMAIL are configured
  const mailCollection = process.env.MAIL_COLLECTION;
  const adminAlertEmail = process.env.ADMIN_ALERT_EMAIL;
  if (mailCollection && adminAlertEmail && messageMeta) {
    await db
      .collection(mailCollection)
      .add({
        to: [adminAlertEmail],
        message: {
          subject: `New Customer Inquiry — ${messageMeta.orderNumber} (${messageMeta.customerName})`,
          text:
            `A customer inquiry was submitted via the AthleitPRO Customer Portal.\n\n` +
            `Customer: ${messageMeta.customerName} (${messageMeta.senderName})\n` +
            `Order: ${messageMeta.orderNumber}\n` +
            `Submitted At: ${now}\n` +
            `Review this message inside the Factory CRM Messages inbox.`,
        },
        createdAt: now,
      })
      .catch(() => null);
  }

  return { messageId };
});

export const markMessageReviewed = createCallable('markMessageReviewed', { maxInstances: 2 }, async (request) => {
  const caller = requireRole(request, ['admin']);
  const data = assertPlainObject(request.data, 'request');
  rejectUnknownKeys(data, ['messageId'], 'markMessageReviewed');

  const messageId = requireNonEmptyString(data.messageId, 'messageId', { maxLength: 100 });
  const db = getFirestore();
  const now = new Date().toISOString();

  await db.runTransaction(async (tx) => {
    const actor = await resolveStaffActor(tx, db, caller);
    const msgRef = db.collection('customerMessages').doc(messageId);
    const msgSnap = await tx.get(msgRef);
    if (!msgSnap.exists) {
      throw new HttpsError('not-found', `Customer message ${messageId} not found.`);
    }

    const msg = msgSnap.data();
    tx.update(msgRef, {
      status: 'reviewed',
      reviewedByStaffId: actor.staffId,
      reviewedAt: now,
    });

    writeAuditAndActivity(tx, db, {
      actor,
      timestamp: now,
      audit: {
        category: 'Customers',
        actionType: 'customer_message_reviewed',
        actionLabel: 'Reviewed customer inquiry',
        crmSection: 'Customers',
        partyName: msg.customerName || null,
        orderNumber: msg.orderNumber || msg.orderId || null,
        affectedRecord: `${msg.customerName || 'Customer'} (${msg.orderNumber || msg.orderId})`,
        previousValue: msg.status || 'new',
        newValue: 'reviewed',
        description: `Marked customer inquiry ${messageId} for ${msg.orderNumber || msg.orderId} as reviewed.`,
      },
      activity: {
        type: 'customer_message_reviewed',
        message: `Reviewed inquiry from ${msg.customerName || 'Customer'} (${msg.orderNumber || msg.orderId})`,
        entityId: msg.orderId || messageId,
      },
    });
  });

  return { messageId, status: 'reviewed' };
});
