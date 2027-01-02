import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  Calendar,
  AlertTriangle,
  Package,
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

function shiftIsoDate(isoDate, deltaDays) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return getTodayISO();
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function formatDisplayDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return 'No Date';
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function formatLongDate(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return 'No Due Date';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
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

  if (Array.isArray(order.items) && order.items.length > 0) {
    let matched = false;
    order.items.forEach((item) => {
      const key = normalizeGarmentKey(item.category || item.productType || item.name);
      const qty = Number(item.qty ?? item.totalQty) || 0;
      if (key && qty > 0) {
        counts[key] += qty;
        matched = true;
      }
    });
    if (matched) return counts;
  }

  const fallbackKey = normalizeGarmentKey(order.productType);
  if (fallbackKey) {
    counts[fallbackKey] = Number(order.totalQty) || 0;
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

export function OrdersView({
  user,
  orders,
  stages,
  customers = [],
  searchQuery,
  onSearchChange,
  onSelectOrder,
  onNewOrderPage,
}) {
  const todayIso = getTodayISO();
  const tomorrowIso = addDaysFromTodayISO(1);

  const [dateMode, setDateMode] = useState('date'); // 'date' | 'overdue' | 'all'
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [filterParty, setFilterParty] = useState('all');

  const isAdmin = user?.role === 'admin';

  const partyNames = useMemo(
    () =>
      Array.from(new Set(orders.map((o) => o.customerName).filter(Boolean))).sort((a, b) =>
        a.localeCompare(b)
      ),
    [orders]
  );

  const overdueCount = useMemo(
    () => orders.filter((o) => o.dueDate && o.dueDate < todayIso).length,
    [orders, todayIso]
  );

  const baseFiltered = useMemo(() => {
    return orders.filter((o) => {
      if (filterParty !== 'all' && o.customerName !== filterParty) return false;
      if (!searchQuery?.trim()) return true;
      const q = searchQuery.trim().toLowerCase();
      if ((o.designer || '').toLowerCase().includes(q)) return true;
      return matchesOrderSearch(o, searchQuery, customers);
    });
  }, [orders, filterParty, searchQuery, customers]);

  const isTodaySelected = dateMode === 'date' && selectedDate === todayIso;

  const filteredOrders = useMemo(() => {
    const list = baseFiltered.filter((o) => {
      if (dateMode === 'overdue') return Boolean(o.dueDate && o.dueDate < todayIso);
      if (isTodaySelected) {
        return o.dueDate === todayIso || Boolean(o.dueDate && o.dueDate < todayIso);
      }
      if (dateMode === 'date') return o.dueDate === selectedDate;
      return true;
    });

    return [...list].sort((a, b) => {
      const da = a.dueDate || '9999-12-31';
      const db = b.dueDate || '9999-12-31';
      if (da !== db) return da.localeCompare(db);
      return String(a.id || '').localeCompare(String(b.id || ''));
    });
  }, [baseFiltered, dateMode, isTodaySelected, selectedDate, todayIso]);

  const dayGroups = useMemo(() => {
    if (isTodaySelected) {
      const overdueOrders = filteredOrders.filter(
        (o) => Boolean(o.dueDate && o.dueDate < todayIso)
      );
      const dueTodayOrders = filteredOrders.filter((o) => o.dueDate === todayIso);
      if (overdueOrders.length > 0) {
        return [
          {
            dateKey: 'today-overdue',
            label: 'Overdue Orders',
            isOverdueGroup: true,
            orders: overdueOrders,
          },
          {
            dateKey: todayIso,
            label: `Due Today — ${formatLongDate(todayIso)}`,
            isOverdueGroup: false,
            orders: dueTodayOrders,
          },
        ];
      }
    }

    if (dateMode !== 'all') {
      return [
        {
          dateKey: dateMode === 'overdue' ? 'overdue' : selectedDate,
          label:
            dateMode === 'overdue'
              ? 'Overdue Orders'
              : formatLongDate(selectedDate),
          isOverdueGroup: dateMode === 'overdue',
          orders: filteredOrders,
        },
      ];
    }

    const groups = new Map();
    filteredOrders.forEach((o) => {
      const key = o.dueDate || 'no-date';
      if (!groups.has(key)) {
        groups.set(key, {
          dateKey: key,
          label: o.dueDate ? formatLongDate(o.dueDate) : 'No Due Date',
          isOverdueGroup: Boolean(o.dueDate && o.dueDate < todayIso),
          orders: [],
        });
      }
      groups.get(key).orders.push(o);
    });
    return Array.from(groups.values());
  }, [dateMode, isTodaySelected, selectedDate, todayIso, filteredOrders]);

  const hasSplitTodayCards =
    isTodaySelected && dayGroups.length > 1;

  const overallTotals = useMemo(() => {
    return filteredOrders.reduce(
      (acc, o) => {
        const g = getGarmentCounts(o);
        acc.qty += Number(o.totalQty) || 0;
        acc.tshirts += g.tshirts;
        acc.tracks += g.tracks;
        acc.shorts += g.shorts;
        acc.jackets += g.jackets;
        return acc;
      },
      { qty: 0, tshirts: 0, tracks: 0, shorts: 0, jackets: 0 }
    );
  }, [filteredOrders]);

  const renderDispatchTable = (group) => {
    const totals = group.orders.reduce(
      (acc, o) => {
        const g = getGarmentCounts(o);
        acc.qty += Number(o.totalQty) || 0;
        acc.tshirts += g.tshirts;
        acc.tracks += g.tracks;
        acc.shorts += g.shorts;
        acc.jackets += g.jackets;
        return acc;
      },
      { qty: 0, tshirts: 0, tracks: 0, shorts: 0, jackets: 0 }
    );

    const showCardHeader = dateMode === 'all' || hasSplitTodayCards;

    return (
      <Card
        key={group.dateKey}
        noPadding
        title={showCardHeader ? group.label : undefined}
        actions={
          showCardHeader ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Badge tone={group.isOverdueGroup ? 'danger' : 'neutral'}>
                {group.orders.length} {group.isOverdueGroup ? 'overdue' : group.orders.length === 1 ? 'order' : 'orders'}
              </Badge>
              <Badge tone="blue">{totals.qty} pcs</Badge>
            </div>
          ) : undefined
        }
      >
        {group.orders.length === 0 ? (
          <div className="ui-empty" style={{ padding: '28px 20px' }}>
            <div className="ui-empty__title">No orders due today</div>
            <p style={{ fontSize: 13, color: 'var(--color-ink-muted)', marginTop: 4 }}>
              All active today-screen attention is on the overdue orders above.
            </p>
          </div>
        ) : (
        <div className="ui-table-wrap">
          <table className="ui-table ord-dispatch-table">
            <thead>
              <tr>
                <th className="ord-col-sticky-id">Order No</th>
                <th className="ord-col-sticky-party">Party Name</th>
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
              {group.orders.map((order) => {
                const g = getGarmentCounts(order);
                const stageName =
                  stages.find((s) => s.id === order.stageId)?.name ||
                  order.stageId ||
                  'Order Paper';
                const stageStatus = String(order.stageStatus || 'pending').toLowerCase();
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
                      {order.billNo && (
                        <div className="ord-dispatch-sub">{order.billNo}</div>
                      )}
                    </td>
                    <td className="ord-col-sticky-party">
                      <div className="ord-dispatch-party" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{order.customerName}</span>
                        {order.orderKind === 'event' && (
                          <Badge tone="blue">
                            Event · {Number(order.teamCount) || order.teams?.length || 0}T
                          </Badge>
                        )}
                      </div>
                      {order.title && (
                        <div className="ord-dispatch-sub">{order.title}</div>
                      )}
                    </td>
                    <td className="ord-num-col ord-dispatch-qty">
                      {order.totalQty || 0}
                    </td>
                    <td className="ord-num-col">{g.tshirts || '—'}</td>
                    <td className="ord-num-col">{g.tracks || '—'}</td>
                    <td className="ord-num-col">{g.shorts || '—'}</td>
                    <td className="ord-num-col">{g.jackets || '—'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {isOverdue ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Badge tone="danger">Overdue</Badge>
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
            <tfoot>
              <tr className="ord-dispatch-total-row">
                <td className="ord-col-sticky-id">TOTAL</td>
                <td className="ord-col-sticky-party">
                  {group.orders.length}{' '}
                  {group.orders.length === 1 ? 'order' : 'orders'}
                </td>
                <td className="ord-num-col">{totals.qty}</td>
                <td className="ord-num-col">{totals.tshirts || '—'}</td>
                <td className="ord-num-col">{totals.tracks || '—'}</td>
                <td className="ord-num-col">{totals.shorts || '—'}</td>
                <td className="ord-num-col">{totals.jackets || '—'}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          </table>
        </div>
        )}
      </Card>
    );
  };

  return (
    <div className="crm-stack">
      {/* Header Row */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Orders — Dispatch Schedule</h1>
          <p className="cmd-subtitle">
            {isTodaySelected
              ? overdueCount > 0
                ? `Orders due for completion & dispatch on ${formatLongDate(selectedDate)}, plus ${overdueCount} overdue open ${overdueCount === 1 ? 'order' : 'orders'}.`
                : `Orders due for completion & dispatch on ${formatLongDate(selectedDate)}.`
              : dateMode === 'date'
              ? `Orders due for completion & dispatch on ${formatLongDate(selectedDate)}.`
              : dateMode === 'overdue'
              ? 'Open orders past their scheduled delivery date.'
              : 'All open orders grouped by scheduled delivery date.'}
          </p>
        </div>
        {onNewOrderPage && (
          <Button
            variant="dark"
            size="md"
            style={{ borderRadius: '9999px' }}
            onClick={onNewOrderPage}
          >
            <Plus size={16} />
            <span>New order</span>
          </Button>
        )}
      </div>

      {/* Date Picker & Filter Toolbar */}
      <div className="ord-toolbar ord-dispatch-toolbar">
        <div className="ord-toolbar__left">
          <div className="ord-pill-tabs" role="tablist" aria-label="Schedule filter">
            <button
              type="button"
              role="tab"
              aria-selected={dateMode === 'date' && selectedDate === todayIso}
              className={`ord-pill-tab ${
                dateMode === 'date' && selectedDate === todayIso
                  ? 'ord-pill-tab--active'
                  : ''
              }`}
              onClick={() => {
                setDateMode('date');
                setSelectedDate(todayIso);
              }}
            >
              Today
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dateMode === 'date' && selectedDate === tomorrowIso}
              className={`ord-pill-tab ${
                dateMode === 'date' && selectedDate === tomorrowIso
                  ? 'ord-pill-tab--active'
                  : ''
              }`}
              onClick={() => {
                setDateMode('date');
                setSelectedDate(tomorrowIso);
              }}
            >
              Tomorrow
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dateMode === 'overdue'}
              className={`ord-pill-tab ${
                dateMode === 'overdue' ? 'ord-pill-tab--active' : ''
              }`}
              onClick={() => setDateMode('overdue')}
            >
              Overdue ({overdueCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={dateMode === 'all'}
              className={`ord-pill-tab ${
                dateMode === 'all' ? 'ord-pill-tab--active' : ''
              }`}
              onClick={() => setDateMode('all')}
            >
              All Dates ({baseFiltered.length})
            </button>
          </div>

          <div className="ord-date-nav">
            <button
              type="button"
              className="ui-icon-btn"
              aria-label="Previous day"
              title="Previous day"
              onClick={() => {
                setDateMode('date');
                setSelectedDate((prev) => shiftIsoDate(prev, -1));
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <label className="ord-date-picker-wrap">
              <Calendar size={14} className="ord-date-picker-icon" aria-hidden="true" />
              <input
                type="date"
                className="ord-date-picker-input"
                aria-label="Select dispatch date"
                value={selectedDate}
                onChange={(e) => {
                  if (e.target.value) {
                    setDateMode('date');
                    setSelectedDate(e.target.value);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="ui-icon-btn"
              aria-label="Next day"
              title="Next day"
              onClick={() => {
                setDateMode('date');
                setSelectedDate((prev) => shiftIsoDate(prev, 1));
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="ord-summary-strip">
        <div className="ord-summary-chip">
          <Package size={15} />
          <span>
            <strong>{filteredOrders.length}</strong>{' '}
            {filteredOrders.length === 1 ? 'Order' : 'Orders'}
          </span>
        </div>
        <div className="ord-summary-chip">
          <span>
            Total Qty: <strong>{overallTotals.qty} pcs</strong>
          </span>
        </div>
        {overallTotals.tshirts > 0 && (
          <div className="ord-summary-chip">
            T-Shirts: <strong>{overallTotals.tshirts}</strong>
          </div>
        )}
        {overallTotals.tracks > 0 && (
          <div className="ord-summary-chip">
            Tracks: <strong>{overallTotals.tracks}</strong>
          </div>
        )}
        {overallTotals.shorts > 0 && (
          <div className="ord-summary-chip">
            Shorts: <strong>{overallTotals.shorts}</strong>
          </div>
        )}
        {overallTotals.jackets > 0 && (
          <div className="ord-summary-chip">
            Jackets: <strong>{overallTotals.jackets}</strong>
          </div>
        )}
        {overdueCount > 0 && dateMode !== 'overdue' && (
          <button
            type="button"
            className="ord-summary-chip ord-summary-chip--warn"
            onClick={() => setDateMode('overdue')}
          >
            <AlertTriangle size={14} />
            <span>{overdueCount} Overdue</span>
          </button>
        )}
      </div>

      {/* Dispatch Table(s) */}
      {filteredOrders.length === 0 ? (
        <Card>
          <div className="ui-empty">
            <div className="ui-empty__title">
              {dateMode === 'date'
                ? `No orders due on ${formatDisplayDate(selectedDate)}`
                : 'No matching orders found'}
            </div>
            <p style={{ fontSize: 13, color: 'var(--color-ink-muted)', marginTop: 6 }}>
              Select another date or switch to &ldquo;All Dates&rdquo; to view all scheduled orders.
            </p>
          </div>
        </Card>
      ) : (
        <div className="crm-stack" style={{ gap: 16 }}>
          {dayGroups.map((group) => renderDispatchTable(group))}
        </div>
      )}
    </div>
  );
}
