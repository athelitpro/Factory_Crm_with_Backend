import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Calendar,
  Users,
  Package,
  AlertTriangle,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import {
  addDaysFromTodayISO,
  getTodayISO,
  matchesOrderSearch,
} from '../services/crmRepository';

function formatDisplayDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return 'No Date';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function normalizeGarmentKey(rawType = '') {
  const s = String(rawType).trim().toLowerCase();
  if (s.includes('t-shirt') || s.includes('tshirt')) return 'tshirts';
  if (s.includes('track')) return 'tracks';
  if (s.includes('short')) return 'shorts';
  if (s.includes('jacket')) return 'jackets';
  return null;
}

function getGarmentCounts(order) {
  const counts = { tshirts: 0, tracks: 0, shorts: 0, jackets: 0 };
  if (Array.isArray(order.garmentItems) && order.garmentItems.length > 0) {
    order.garmentItems.forEach((g) => {
      const key = normalizeGarmentKey(g.productType);
      const qty = Number(g.qty) || 0;
      if (key && qty > 0) counts[key] += qty;
    });
    return counts;
  }
  return counts;
}

function getStageStatusTone(status) {
  if (status === 'completed') return 'success';
  if (status === 'in_progress') return 'blue';
  return 'neutral';
}

function getStageStatusLabel(status) {
  if (status === 'completed') return 'Completed';
  if (status === 'in_progress') return 'In Progress';
  return 'Pending';
}

export function EventsView({
  orders = [],
  stages = [],
  customers = [],
  searchQuery = '',
  onSearchChange,
  onSelectOrder,
  onNewEventPage,
}) {
  const todayIso = getTodayISO();
  const weekCutoff = addDaysFromTodayISO(7);
  const [localSearch, setLocalSearch] = useState('');
  const [filterParty, setFilterParty] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'overdue' | 'due-week'

  const eventOrders = useMemo(
    () => orders.filter((o) => o.orderKind === 'event'),
    [orders]
  );

  const partyNames = useMemo(
    () =>
      Array.from(new Set(eventOrders.map((o) => o.customerName).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [eventOrders]
  );

  const combinedSearch = (localSearch || searchQuery || '').trim();

  const filteredEvents = useMemo(() => {
    const list = eventOrders.filter((o) => {
      if (filterParty !== 'all' && o.customerName !== filterParty) return false;
      if (statusFilter === 'overdue' && !(o.dueDate && o.dueDate < todayIso)) return false;
      if (statusFilter === 'due-week' && !(o.dueDate && o.dueDate >= todayIso && o.dueDate <= weekCutoff)) {
        return false;
      }
      if (!combinedSearch) return true;
      const q = combinedSearch.toLowerCase();
      const teamHit = Array.isArray(o.teams) && o.teams.some((t) => String(t?.name || '').toLowerCase().includes(q));
      if (teamHit) return true;
      return matchesOrderSearch(o, combinedSearch, customers);
    });
    return [...list].sort((a, b) => {
      const da = a.dueDate || '9999-12-31';
      const db = b.dueDate || '9999-12-31';
      if (da !== db) return da.localeCompare(db);
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }, [eventOrders, filterParty, statusFilter, todayIso, weekCutoff, combinedSearch, customers]);

  const metrics = useMemo(() => {
    return eventOrders.reduce(
      (acc, o) => {
        const teamCount = Number(o.teamCount) || (Array.isArray(o.teams) ? o.teams.length : 0);
        acc.events += 1;
        acc.teams += teamCount;
        acc.pieces += Number(o.totalQty) || 0;
        if (o.dueDate && o.dueDate <= weekCutoff) acc.dueWeek += 1;
        if (o.dueDate && o.dueDate < todayIso) acc.overdue += 1;
        return acc;
      },
      { events: 0, teams: 0, pieces: 0, dueWeek: 0, overdue: 0 }
    );
  }, [eventOrders, todayIso, weekCutoff]);

  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Events — Multi-Team Orders</h1>
          <p className="cmd-subtitle">
            Book multiple teams under one Order No, Bill No, and Party. Moves through production as one single order.
          </p>
        </div>
        {onNewEventPage && (
          <Button
            variant="dark"
            size="md"
            style={{ borderRadius: '9999px' }}
            onClick={onNewEventPage}
          >
            <Plus size={16} />
            <span>New Event Order</span>
          </Button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Active Events</span>
            <span className="kpi-card__icon">
              <Trophy size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.events}</div>
          <div className="kpi-card__sub">1 Event = 1 Order</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Total Teams</span>
            <span className="kpi-card__icon">
              <Users size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.teams}</div>
          <div className="kpi-card__sub">Across active events</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Total Pieces</span>
            <span className="kpi-card__icon">
              <Package size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.pieces.toLocaleString()}</div>
          <div className="kpi-card__sub">Combined garment qty</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Due This Week</span>
            <span className="kpi-card__icon">
              <Calendar size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.dueWeek}</div>
          <div className="kpi-card__sub">
            {metrics.overdue > 0 ? `${metrics.overdue} overdue` : 'On schedule'}
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="ord-toolbar">
        <div className="ord-toolbar__left">
          <div style={{ width: 250 }}>
            <Input
              id="events-search"
              size="sm"
              icon={Search}
              placeholder="Search party, team, order no..."
              value={localSearch}
              onChange={(e) => {
                setLocalSearch(e.target.value);
                onSearchChange?.(e.target.value);
              }}
            />
          </div>

          <div className="ord-pill-tabs" role="tablist" aria-label="Event status filter">
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'all'}
              className={`ord-pill-tab ${statusFilter === 'all' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('all')}
            >
              All ({eventOrders.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'due-week'}
              className={`ord-pill-tab ${statusFilter === 'due-week' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('due-week')}
            >
              Due This Week ({metrics.dueWeek})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'overdue'}
              className={`ord-pill-tab ${statusFilter === 'overdue' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter('overdue')}
            >
              Overdue ({metrics.overdue})
            </button>
          </div>
        </div>

        {partyNames.length > 0 && (
          <select
            aria-label="Filter by party"
            className="ui-input ui-input--sm ui-select"
            style={{ width: 190 }}
            value={filterParty}
            onChange={(e) => setFilterParty(e.target.value)}
          >
            <option value="all">All Parties</option>
            {partyNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Events Table */}
      <Card noPadding>
        {filteredEvents.length === 0 ? (
          <div className="ui-empty" style={{ padding: '48px 24px' }}>
            <Sparkles size={28} style={{ color: 'var(--color-blue-primary)', marginBottom: 10 }} />
            <div className="ui-empty__title">
              {eventOrders.length === 0
                ? 'No multi-team Event Orders yet'
                : 'No Event Orders match your filter'}
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--color-ink-muted)', marginTop: 6, maxWidth: 460 }}>
              {eventOrders.length === 0
                ? 'Create an Event Order for tournaments or clubs ordering for 6–14+ teams under a single Order Number and dynamic Athelitpro Order Sheet.'
                : 'Try clearing the search query or switching filters.'}
            </p>
            {eventOrders.length === 0 && onNewEventPage && (
              <div style={{ marginTop: 14 }}>
                <Button variant="primary" size="md" onClick={onNewEventPage}>
                  <Plus size={16} />
                  <span>Create First Event Order</span>
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table ord-dispatch-table">
              <thead>
                <tr>
                  <th className="ord-col-sticky-id">Order No</th>
                  <th className="ord-col-sticky-party">Party &amp; Event Title</th>
                  <th>Teams</th>
                  <th className="ord-num-col">Qty</th>
                  <th className="ord-num-col">T-Shirts</th>
                  <th className="ord-num-col">Tracks</th>
                  <th className="ord-num-col">Shorts</th>
                  <th className="ord-num-col">Jackets</th>
                  <th>Due Date</th>
                  <th>Designer</th>
                  <th>Stage &amp; Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredEvents.map((order) => {
                  const g = getGarmentCounts(order);
                  const teamCount =
                    Number(order.teamCount) || (Array.isArray(order.teams) ? order.teams.length : 0);
                  const stageName =
                    stages.find((s) => s.id === order.stageId)?.name ||
                    order.stageId ||
                    'Order Paper';
                  const stageStatus = String(
                    order.currentStageStatus || order.stageStatus || 'pending'
                  ).toLowerCase();
                  const isOverdue = Boolean(order.dueDate && order.dueDate < todayIso);
                  const isUrgent = order.priority === 'Urgent' || isOverdue;

                  return (
                    <tr
                      key={order.id}
                      className={`ui-table__row--clickable ${
                        isUrgent ? 'ord-dispatch-row--urgent' : ''
                      }`}
                      onClick={() => onSelectOrder(order)}
                    >
                      <td className="ord-col-sticky-id">
                        <div className="ord-dispatch-id">{order.id}</div>
                        {order.billNo && <div className="ord-dispatch-sub">{order.billNo}</div>}
                      </td>
                      <td className="ord-col-sticky-party">
                        <div className="ord-dispatch-party">{order.customerName}</div>
                        <div className="ord-dispatch-sub">{order.title}</div>
                      </td>
                      <td>
                        <Badge tone="blue">
                          <Users size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                          {teamCount} {teamCount === 1 ? 'Team' : 'Teams'}
                        </Badge>
                      </td>
                      <td className="ord-num-col ord-dispatch-qty">
                        {(Number(order.totalQty) || 0).toLocaleString()}
                      </td>
                      <td className="ord-num-col">{g.tshirts || '—'}</td>
                      <td className="ord-num-col">{g.tracks || '—'}</td>
                      <td className="ord-num-col">{g.shorts || '—'}</td>
                      <td className="ord-num-col">{g.jackets || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {isOverdue ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <Badge tone="danger">
                              <AlertTriangle size={11} style={{ marginRight: 3 }} />
                              Overdue
                            </Badge>
                            <span className="ord-dispatch-date--overdue">
                              {formatDisplayDate(order.dueDate)}
                            </span>
                          </div>
                        ) : (
                          <span>{formatDisplayDate(order.dueDate)}</span>
                        )}
                      </td>
                      <td>{order.designer || '—'}</td>
                      <td>
                        <div className="ord-dispatch-stage">
                          <span className="ord-dispatch-stage__name">{stageName}</span>
                          <Badge tone={getStageStatusTone(stageStatus)}>
                            {getStageStatusLabel(stageStatus)}
                          </Badge>
                        </div>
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
