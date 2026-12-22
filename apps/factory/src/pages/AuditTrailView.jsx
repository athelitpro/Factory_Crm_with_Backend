import React, { useState, useMemo } from 'react';
import {
  Activity,
  Users,
  Clock,
  Search,
  X,
  ArrowRight,
  ClipboardList,
  Factory,
  Scissors,
  GitBranch,
  Settings,
  UserCheck,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { AUDIT_CATEGORIES } from '../../../../shared/constants';
import { AuditDetailDrawer, getAuditCategoryTone } from '../components/audit/AuditDetailDrawer';
import { formatDateTime } from '../services/crmRepository';

function CategoryIcon({ category }) {
  switch (category) {
    case 'Orders':
      return <ClipboardList size={14} />;
    case 'Production':
      return <Factory size={14} />;
    case 'Cutting Tables':
      return <Scissors size={14} />;
    case 'Customers':
      return <Users size={14} />;
    case 'Staff':
      return <UserCheck size={14} />;
    case 'Workflow':
      return <GitBranch size={14} />;
    case 'Settings':
      return <Settings size={14} />;
    default:
      return <Activity size={14} />;
  }
}

export function AuditTrailView({
  auditLogs = [],
  staffList = [],
  currentUser,
  globalSearchQuery = '',
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}) {
  const [localSearch, setLocalSearch] = useState('');
  const [filterStaffId, setFilterStaffId] = useState('all');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterActionType, setFilterActionType] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedActivity, setSelectedActivity] = useState(null);

  const combinedSearch = (localSearch || globalSearchQuery || '').trim().toLowerCase();

  const actionTypes = useMemo(() => {
    const map = new Map();
    auditLogs.forEach((a) => {
      if (a.actionType && !map.has(a.actionType)) {
        map.set(a.actionType, a.actionLabel || a.actionType);
      }
    });
    return Array.from(map.entries()).map(([type, label]) => ({ type, label }));
  }, [auditLogs]);

  const filteredLogs = useMemo(() => {
    return auditLogs
      .filter((a) => {
        if (filterStaffId !== 'all' && a.actorStaffId !== filterStaffId) return false;
        if (filterCategory !== 'all' && a.category !== filterCategory) return false;
        if (filterActionType !== 'all' && a.actionType !== filterActionType) return false;
        if (dateFrom || dateTo) {
          const dKey = String(a.timestamp || '').slice(0, 10);
          if (dateFrom && dKey < dateFrom) return false;
          if (dateTo && dKey > dateTo) return false;
        }
        if (combinedSearch) {
          const hit =
            (a.actorName || '').toLowerCase().includes(combinedSearch) ||
            (a.partyName || '').toLowerCase().includes(combinedSearch) ||
            (a.orderNumber || '').toLowerCase().includes(combinedSearch) ||
            (a.actionLabel || '').toLowerCase().includes(combinedSearch) ||
            (a.affectedRecord || '').toLowerCase().includes(combinedSearch) ||
            (a.description || '').toLowerCase().includes(combinedSearch);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [
    auditLogs,
    filterStaffId,
    filterCategory,
    filterActionType,
    dateFrom,
    dateTo,
    combinedSearch,
  ]);

  const recent24hCount = useMemo(() => {
    const latestTs = auditLogs[0]?.timestamp
      ? new Date(auditLogs[0].timestamp).getTime()
      : Date.now();
    const cutoff = latestTs - 24 * 60 * 60 * 1000;
    return auditLogs.filter((a) => new Date(a.timestamp).getTime() >= cutoff).length;
  }, [auditLogs]);

  const activeCategoryCount = useMemo(
    () => new Set(auditLogs.map((a) => a.category)).size,
    [auditLogs]
  );

  const hasFilters =
    Boolean(localSearch) ||
    filterStaffId !== 'all' ||
    filterCategory !== 'all' ||
    filterActionType !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo);

  const clearFilters = () => {
    setLocalSearch('');
    setFilterStaffId('all');
    setFilterCategory('all');
    setFilterActionType('all');
    setDateFrom('');
    setDateTo('');
  };

  return (
    <div className="crm-stack">
      {/* Header */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Audit Trail</h1>
          <p className="cmd-subtitle">
            Activity monitoring across factory staff and admin actions.
          </p>
        </div>
        {currentUser && (
          <Badge tone="blue">
            Signed in: {currentUser.name} ({currentUser.title || currentUser.role})
          </Badge>
        )}
      </div>

      {/* KPI Overview */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Total Activities</span>
            <span className="kpi-card__icon">
              <Activity size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{auditLogs.length}</div>
          <div className="kpi-card__sub">Across all CRM sections</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Staff Accounts</span>
            <span className="kpi-card__icon">
              <Users size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{staffList.length}</div>
          <div className="kpi-card__sub">Active factory identities</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Recent Activities</span>
            <span className="kpi-card__icon">
              <Clock size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{recent24hCount}</div>
          <div className="kpi-card__sub">Latest 24-hour window</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Categories Logged</span>
            <span className="kpi-card__icon">
              <ClipboardList size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{activeCategoryCount}</div>
          <div className="kpi-card__sub">Operational modules</div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="ah-filter-bar">
        <div style={{ flex: '1 1 220px', minWidth: 200 }}>
          <Input
            id="audit-search"
            size="sm"
            icon={Search}
            placeholder="Search staff, party name, order no..."
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by staff member"
          className="ui-input ui-input--sm ui-select"
          style={{ width: 165 }}
          value={filterStaffId}
          onChange={(e) => setFilterStaffId(e.target.value)}
        >
          <option value="all">All Staff ({staffList.length})</option>
          {staffList.map((stf) => (
            <option key={stf.id} value={stf.id}>
              {stf.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by CRM category"
          className="ui-input ui-input--sm ui-select"
          style={{ width: 155 }}
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
        >
          <option value="all">All Categories</option>
          {AUDIT_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by action type"
          className="ui-input ui-input--sm ui-select"
          style={{ width: 175 }}
          value={filterActionType}
          onChange={(e) => setFilterActionType(e.target.value)}
        >
          <option value="all">All Action Types</option>
          {actionTypes.map((at) => (
            <option key={at.type} value={at.type}>
              {at.label}
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="From date"
          className="ui-input ui-input--sm"
          style={{ width: 145 }}
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
        />

        <input
          type="date"
          aria-label="To date"
          className="ui-input ui-input--sm"
          style={{ width: 145 }}
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
        />

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X size={14} />
            <span>Clear</span>
          </Button>
        )}
      </div>

      {/* Activity List */}
      <Card
        title={`Activity Log (${filteredLogs.length})`}
        actions={
          <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            Click any activity to inspect changes
          </span>
        }
      >
        {filteredLogs.length === 0 ? (
          <div className="ui-empty">
            <Activity size={26} style={{ color: 'var(--color-ink-muted)', marginBottom: 8 }} />
            <div className="ui-empty__title">No matching activities</div>
            <div className="ui-empty__desc">
              Adjust your staff, category, action type, or date range filters.
            </div>
          </div>
        ) : (
          <div className="crm-stack" style={{ gap: 8 }}>
            {filteredLogs.map((item) => {
              const initials = (item.actorName || 'S')
                .split(' ')
                .map((w) => w[0])
                .join('')
                .slice(0, 2)
                .toUpperCase();

              return (
                <button
                  key={item.auditId}
                  type="button"
                  className="au-row"
                  onClick={() => setSelectedActivity(item)}
                >
                  <div className="au-row__left">
                    <span className="au-avatar" aria-hidden="true">
                      {initials}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="au-row__actor">
                        <strong>{item.actorName}</strong>
                        <span className="au-row__role">· {item.actorRole}</span>
                      </div>
                      <div className="au-row__action">{item.actionLabel}</div>
                      <div className="au-row__target">
                        {item.partyName ? (
                          <>
                            <strong>{item.partyName}</strong>
                            {item.orderNumber && <span> · Order No. {item.orderNumber}</span>}
                          </>
                        ) : (
                          <span>{item.affectedRecord}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="au-row__right">
                    {(item.previousValue || item.newValue) && (
                      <div className="au-diff-pill">
                        <span className="au-diff-pill__prev">{item.previousValue || '—'}</span>
                        <ArrowRight size={12} />
                        <span className="au-diff-pill__new">{item.newValue || '—'}</span>
                      </div>
                    )}
                    <div className="au-row__meta">
                      <Badge tone={getAuditCategoryTone(item.category)}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CategoryIcon category={item.category} />
                          <span>{item.category}</span>
                        </span>
                      </Badge>
                      <span className="au-row__time">{formatDateTime(item.timestamp)}</span>
                    </div>
                  </div>
                </button>
              );
            })}
            {hasMore && onLoadMore && (
              <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 10 }}>
                <Button
                  variant="secondary"
                  size="sm"
                  loading={loadingMore}
                  disabled={loadingMore}
                  onClick={onLoadMore}
                >
                  {loadingMore ? 'Loading older logs...' : 'Load more'}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>

      <AuditDetailDrawer
        activity={selectedActivity}
        onClose={() => setSelectedActivity(null)}
      />
    </div>
  );
}
