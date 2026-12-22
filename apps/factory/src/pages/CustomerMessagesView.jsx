import React, { useMemo, useState } from 'react';
import {
  MessageSquare,
  CheckCircle2,
  Clock,
  Phone,
  Search,
  AlertCircle,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { formatDateTime } from '../services/crmRepository';

export function CustomerMessagesView({
  messages = [],
  globalSearchQuery = '',
  onMarkReviewed,
  onSelectOrderById,
}) {
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'new' | 'reviewed'
  const [localSearch, setLocalSearch] = useState('');
  const [busyId, setBusyId] = useState('');
  const [actionError, setActionError] = useState('');

  const combinedSearch = (localSearch || globalSearchQuery || '').trim().toLowerCase();

  const newCount = useMemo(
    () => messages.filter((m) => m.status === 'new').length,
    [messages]
  );
  const reviewedCount = useMemo(
    () => messages.filter((m) => m.status === 'reviewed').length,
    [messages]
  );

  const filtered = useMemo(() => {
    return messages.filter((msg) => {
      if (statusFilter !== 'all' && msg.status !== statusFilter) return false;
      if (combinedSearch) {
        const hit =
          (msg.customerName || '').toLowerCase().includes(combinedSearch) ||
          (msg.orderNumber || msg.orderId || '').toLowerCase().includes(combinedSearch) ||
          (msg.senderName || '').toLowerCase().includes(combinedSearch) ||
          (msg.senderPhone || '').toLowerCase().includes(combinedSearch) ||
          (msg.message || '').toLowerCase().includes(combinedSearch);
        if (!hit) return false;
      }
      return true;
    });
  }, [messages, statusFilter, combinedSearch]);

  const handleMarkReviewed = async (messageId) => {
    if (!onMarkReviewed || busyId) return;
    setActionError('');
    setBusyId(messageId);
    try {
      await onMarkReviewed(messageId);
    } catch (err) {
      setActionError(err?.message || 'Unable to mark message as reviewed.');
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Customer Messages</h1>
          <p className="cmd-subtitle">
            Order inquiries sent directly by customers from the tracking portal.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Badge tone={newCount > 0 ? 'warning' : 'neutral'}>{newCount} new</Badge>
          <Badge tone="success">{reviewedCount} reviewed</Badge>
        </div>
      </div>

      {actionError && (
        <div className="ui-alert ui-alert--error" role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{actionError}</span>
        </div>
      )}

      <div className="ord-toolbar">
        <div className="ord-toolbar__left">
          <div style={{ width: 260 }}>
            <Input
              id="messages-search"
              size="sm"
              icon={Search}
              placeholder="Search customer, order no., or text..."
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
            />
          </div>

          <div className="ord-pill-tabs" role="tablist" aria-label="Message status filter">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`ord-pill-tab ${statusFilter === 'all' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All ({messages.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'new'}
              className={`ord-pill-tab ${statusFilter === 'new' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('new')}
            >
              New ({newCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'reviewed'}
              className={`ord-pill-tab ${statusFilter === 'reviewed' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('reviewed')}
            >
              Reviewed ({reviewedCount})
            </button>
          </div>
        </div>
      </div>

      <Card noPadding>
        {filtered.length === 0 ? (
          <div className="ui-empty">
            <MessageSquare size={26} style={{ color: 'var(--color-ink-muted)', marginBottom: 6 }} />
            <div className="ui-empty__title">No customer messages</div>
            <div className="ui-empty__desc">
              {combinedSearch || statusFilter !== 'all'
                ? 'No messages match the current search or status filter.'
                : 'Customer inquiries sent from the Customer Portal will appear here.'}
            </div>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Customer / Contact</th>
                  <th>Order</th>
                  <th>Inquiry Message</th>
                  <th>Received</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((msg) => {
                  const isNew = msg.status === 'new';
                  return (
                    <tr key={msg.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                          {msg.customerName || 'Customer'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <span>{msg.senderName}</span>
                          {msg.senderPhone && (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                              · <Phone size={11} /> {msg.senderPhone}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        {onSelectOrderById ? (
                          <button
                            type="button"
                            className="ui-badge ui-badge--blue"
                            style={{ cursor: 'pointer' }}
                            onClick={() => onSelectOrderById(msg.orderId)}
                          >
                            {msg.orderNumber || msg.orderId}
                          </button>
                        ) : (
                          <Badge tone="blue">{msg.orderNumber || msg.orderId}</Badge>
                        )}
                      </td>
                      <td style={{ maxWidth: 360 }}>
                        <div style={{ fontSize: 13.5, color: 'var(--color-ink-primary)', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                          {msg.message}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <Clock size={13} />
                          {formatDateTime(msg.createdAt)}
                        </span>
                      </td>
                      <td>
                        <Badge tone={isNew ? 'warning' : 'success'}>
                          {isNew ? 'New' : 'Reviewed'}
                        </Badge>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {isNew ? (
                          <Button
                            variant="primary"
                            size="sm"
                            loading={busyId === msg.id}
                            disabled={Boolean(busyId)}
                            onClick={() => handleMarkReviewed(msg.id)}
                          >
                            <CheckCircle2 size={14} />
                            <span>Mark as reviewed</span>
                          </Button>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                            {msg.reviewedAt ? `Reviewed ${formatDateTime(msg.reviewedAt)}` : 'Reviewed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
