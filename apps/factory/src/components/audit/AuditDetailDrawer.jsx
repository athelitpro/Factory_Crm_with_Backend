import React from 'react';
import {
  Clock,
  ArrowRight,
  Layers,
  UserCheck,
  ClipboardList,
} from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Badge } from '../ui/Badge';
import { formatDateTime } from '../../services/crmRepository';

export function getAuditCategoryTone(category) {
  switch (category) {
    case 'Orders':
      return 'blue';
    case 'Production':
      return 'success';
    case 'Cutting Tables':
      return 'warning';
    case 'Customers':
      return 'neutral';
    case 'Staff':
      return 'dark';
    case 'Workflow':
      return 'blue';
    case 'Settings':
      return 'neutral';
    default:
      return 'neutral';
  }
}

export function AuditDetailDrawer({ activity, onClose }) {
  if (!activity) return null;

  const initials = (activity.actorName || 'S')
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Modal
      open={Boolean(activity)}
      onClose={onClose}
      title={activity.partyName ? `${activity.partyName} — Audit Detail` : 'Activity Audit Detail'}
      size="lg"
      variant="drawer"
    >
      <div className="crm-stack" style={{ gap: 18 }}>
        {/* Staff Actor Header */}
        <div className="od-hero">
          <div className="od-hero__left">
            <div className="od-thumb" aria-hidden="true">
              {initials}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                <Badge tone={getAuditCategoryTone(activity.category)}>{activity.category}</Badge>
                <Badge tone="neutral">{activity.crmSection}</Badge>
              </div>
              <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: 'var(--color-ink-primary)' }}>
                {activity.actorName}
              </h2>
              <div style={{ fontSize: 13, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                {activity.actorRole} · {formatDateTime(activity.timestamp)}
              </div>
            </div>
          </div>
        </div>

        {/* Summary Grid */}
        <div className="od-specs-card">
          <div>
            <div className="od-spec__label">Action Performed</div>
            <div className="od-spec__value">{activity.actionLabel}</div>
            <div className="od-spec__sub">Type: {activity.actionType}</div>
          </div>
          <div>
            <div className="od-spec__label">
              {activity.partyName ? 'Party Name' : 'Affected Record'}
            </div>
            <div className="od-spec__value">
              {activity.partyName || activity.affectedRecord}
            </div>
            {activity.orderNumber && (
              <div className="od-spec__sub">Order No. {activity.orderNumber}</div>
            )}
          </div>
          <div>
            <div className="od-spec__label">Staff Member</div>
            <div className="od-spec__value">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <UserCheck size={13} /> {activity.actorName}
              </span>
            </div>
            <div className="od-spec__sub">{activity.actorRole}</div>
          </div>
          <div>
            <div className="od-spec__label">Timestamp</div>
            <div className="od-spec__value">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Clock size={13} /> {formatDateTime(activity.timestamp)}
              </span>
            </div>
            <div className="od-spec__sub">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Layers size={11} /> {activity.crmSection}
              </span>
            </div>
          </div>
        </div>

        {/* Previous vs New Value Diff */}
        {(activity.previousValue || activity.newValue) && (
          <div className="crm-stack" style={{ gap: 8 }}>
            <div className="ui-field__label">Value Change Comparison</div>
            <div className="au-diff-grid">
              <div className="au-diff-box au-diff-box--prev">
                <div className="au-diff-box__label">Previous Value</div>
                <div className="au-diff-box__val">{activity.previousValue || '—'}</div>
              </div>
              <div className="au-diff-arrow" aria-hidden="true">
                <ArrowRight size={16} />
              </div>
              <div className="au-diff-box au-diff-box--new">
                <div className="au-diff-box__label">New Value</div>
                <div className="au-diff-box__val">{activity.newValue || '—'}</div>
              </div>
            </div>
          </div>
        )}

        {/* Description */}
        <div className="crm-stack" style={{ gap: 6 }}>
          <div className="ui-field__label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ClipboardList size={14} />
            <span>Activity Description</span>
          </div>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--color-border)',
              background: 'var(--color-bg-muted)',
              fontSize: 13.5,
              color: 'var(--color-ink-primary)',
              lineHeight: 1.5,
            }}
          >
            {activity.description}
          </div>
        </div>
      </div>
    </Modal>
  );
}
