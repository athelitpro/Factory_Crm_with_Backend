import crypto from 'node:crypto';
import { getIstDateParts } from './dates.js';

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

/**
 * Queues an append-only auditLogs entry and optional activityLogs entry
 * inside the active Firestore transaction `tx`.
 */
export function writeAuditAndActivity(tx, db, { actor, timestamp, audit, activity = null }) {
  const ts = timestamp || new Date().toISOString();
  const { dateKey } = getIstDateParts(ts);

  const auditId = makeId('aud');
  const partyName = audit.partyName ?? null;
  const orderNumber = audit.orderNumber ?? null;
  const affectedRecord =
    audit.affectedRecord ||
    (partyName
      ? `${partyName}${orderNumber ? ` (Order No. ${orderNumber})` : ''}`
      : audit.crmSection);

  const auditDoc = {
    auditId,
    actorStaffId: actor.staffId,
    actorName: actor.name,
    actorRole: actor.roleTitle,
    category: audit.category,
    actionType: audit.actionType,
    actionLabel: audit.actionLabel,
    crmSection: audit.crmSection,
    partyName,
    orderNumber,
    affectedRecord,
    previousValue: audit.previousValue ?? null,
    newValue: audit.newValue ?? null,
    description: audit.description,
    timestamp: ts,
    dateKey,
  };

  tx.set(db.collection('auditLogs').doc(auditId), auditDoc);

  if (activity) {
    const activityId = makeId('act');
    const activityDoc = {
      id: activityId,
      type: activity.type,
      actor: actor.name,
      actorStaffId: actor.staffId,
      message: activity.message,
      entityId: activity.entityId ?? null,
      timestamp: ts,
    };
    tx.set(db.collection('activityLogs').doc(activityId), activityDoc);
  }
}
