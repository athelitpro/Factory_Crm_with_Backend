import React, { useState, useMemo, useEffect } from 'react';
import {
  Archive,
  Search,
  ChevronLeft,
  ChevronRight,
  Calendar,
  Package,
  Clock,
  Users,
  CheckCircle2,
  X,
  Download,
  FileSpreadsheet,
  AlertCircle,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { ArchivedOrderDetailDrawer } from '../components/history/ArchivedOrderDetailDrawer';
import { ARCHIVE_START_YEAR } from '../../../../shared/constants';
import {
  IST_TIMEZONE,
  crmRepository,
  getTodayISO,
  matchesOrderSearch,
} from '../services/crmRepository';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function getDispatchParts(orderOrDate) {
  const order =
    orderOrDate && typeof orderOrDate === 'object'
      ? orderOrDate
      : { dispatchedAt: orderOrDate };
  const d = new Date(order.dispatchedAt);
  if (Number.isNaN(d.getTime())) {
    return {
      year: 2026,
      month: 0,
      dateKey: '2026-01-01',
      dateLabel: 'Unknown Date',
      timeLabel: '—',
      timestamp: 0,
    };
  }
  const istDateKey = getTodayISO(d);
  const dateKey =
    typeof order.dispatchDateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(order.dispatchDateKey)
      ? order.dispatchDateKey
      : istDateKey;
  const year =
    typeof order.dispatchYear === 'number' && Number.isInteger(order.dispatchYear)
      ? order.dispatchYear
      : Number(dateKey.slice(0, 4));
  const month =
    typeof order.dispatchMonth === 'number' && Number.isInteger(order.dispatchMonth)
      ? order.dispatchMonth
      : Number(dateKey.slice(5, 7)) - 1;
  const dateLabel = d.toLocaleDateString('en-IN', {
    timeZone: IST_TIMEZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timeLabel = d.toLocaleTimeString('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
  });
  return { year, month, dateKey, dateLabel, timeLabel, timestamp: d.getTime() };
}

function summarizeProducts(order) {
  if (Array.isArray(order.items) && order.items.length > 0) {
    return order.items.map((i) => i.name).join(', ');
  }
  return order.title || order.productType || 'Garment Order';
}

export function OrderHistoryView({
  archivedOrders = [],
  customers = [],
  garmentSizes,
  globalSearchQuery = '',
  loading = false,
  error = '',
  onScopeChange,
}) {
  // Only orders that have actually been marked as Dispatched appear in Order History
  const dispatchedRecords = useMemo(() => {
    return archivedOrders
      .filter((o) => Boolean(o.dispatchedAt))
      .map((o) => ({
        ...o,
        _dispatch: getDispatchParts(o),
      }))
      .sort((a, b) => b._dispatch.timestamp - a._dispatch.timestamp);
  }, [archivedOrders]);

  const todayIso = getTodayISO();
  const currentYear = Math.max(ARCHIVE_START_YEAR, Number(todayIso.slice(0, 4)));
  const currentMonthIndex = Math.max(0, Math.min(11, Number(todayIso.slice(5, 7)) - 1));
  const availableYears = useMemo(() => {
    const years = new Set();
    const minYear = Math.min(
      ARCHIVE_START_YEAR,
      ...dispatchedRecords.map((o) => o._dispatch.year)
    );
    const maxYear = Math.max(
      currentYear,
      ...dispatchedRecords.map((o) => o._dispatch.year)
    );
    for (let y = minYear; y <= maxYear; y += 1) {
      years.add(y);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [dispatchedRecords, currentYear]);

  const productCategories = useMemo(() => {
    const cats = new Set();
    dispatchedRecords.forEach((o) => {
      if (o.productType) cats.add(o.productType);
      (o.items || []).forEach((i) => {
        if (i.category) cats.add(i.category);
      });
    });
    return Array.from(cats).sort();
  }, [dispatchedRecords]);

  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [selectedMonth, setSelectedMonth] = useState(null); // 0..11 or null
  const [selectedDateKey, setSelectedDateKey] = useState(null); // YYYY-MM-DD or null
  const [selectedArchivedOrder, setSelectedArchivedOrder] = useState(null);

  // Search & Filters
  const [localSearch, setLocalSearch] = useState('');
  const [filterMonth, setFilterMonth] = useState('all'); // 'all' | '0'..'11'
  const [filterDate, setFilterDate] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');

  useEffect(() => {
    if (!onScopeChange) return;
    if (filterDate && /^\d{4}-\d{2}-\d{2}$/.test(filterDate)) {
      onScopeChange({
        year: Number(filterDate.slice(0, 4)),
        month: null,
        dateKey: filterDate,
      });
      return;
    }
    if (filterMonth !== 'all') {
      onScopeChange({
        year: selectedYear,
        month: Number(filterMonth),
        dateKey: null,
      });
      return;
    }
    onScopeChange({
      year: selectedYear,
      month: selectedMonth,
      dateKey: selectedDateKey,
    });
  }, [selectedYear, selectedMonth, selectedDateKey, filterMonth, filterDate, onScopeChange]);

  const combinedSearch = (localSearch || globalSearchQuery || '').trim();
  const hasActiveFilters =
    Boolean(combinedSearch) ||
    filterMonth !== 'all' ||
    Boolean(filterDate) ||
    filterCategory !== 'all';

  // Filtered records for Search / Repeat Customer History mode
  const filteredResults = useMemo(() => {
    if (!hasActiveFilters) return [];
    return dispatchedRecords.filter((o) => {
      if (o._dispatch.year !== selectedYear && !combinedSearch && !filterDate) return false;
      if (filterMonth !== 'all' && o._dispatch.month !== Number(filterMonth)) return false;
      if (filterDate && o._dispatch.dateKey !== filterDate) return false;
      if (filterCategory !== 'all') {
        const matchesCat =
          o.productType === filterCategory ||
          (o.items || []).some((i) => i.category === filterCategory);
        if (!matchesCat) return false;
      }
      if (combinedSearch) {
        const phoneMatch =
          (o.customerPhone || '').toLowerCase().includes(combinedSearch.toLowerCase()) ||
          (combinedSearch.replace(/\D/g, '').length >= 3 &&
            (o.customerPhone || '').replace(/\D/g, '').includes(combinedSearch.replace(/\D/g, '')));
        if (!phoneMatch && !matchesOrderSearch(o, combinedSearch, customers)) {
          return false;
        }
      }
      return true;
    });
  }, [
    hasActiveFilters,
    dispatchedRecords,
    selectedYear,
    filterMonth,
    filterDate,
    filterCategory,
    combinedSearch,
    customers,
  ]);

  // Group search results by dispatch date (newest first)
  const groupedSearchResults = useMemo(() => {
    const groups = new Map();
    filteredResults.forEach((o) => {
      const key = o._dispatch.dateKey;
      if (!groups.has(key)) {
        groups.set(key, {
          dateKey: key,
          dateLabel: o._dispatch.dateLabel,
          orders: [],
        });
      }
      groups.get(key).orders.push(o);
    });
    return Array.from(groups.values());
  }, [filteredResults]);

  // Year-scoped records for Annual / Monthly / Daily browsing
  const yearOrders = useMemo(
    () => dispatchedRecords.filter((o) => o._dispatch.year === selectedYear),
    [dispatchedRecords, selectedYear]
  );

  const yearUniqueDays = useMemo(
    () => new Set(yearOrders.map((o) => o._dispatch.dateKey)).size,
    [yearOrders]
  );

  const yearUniqueParties = useMemo(
    () => new Set(yearOrders.map((o) => o.customerId || o.customerName)).size,
    [yearOrders]
  );

  const yearTotalUnits = useMemo(
    () => yearOrders.reduce((sum, o) => sum + (Number(o.totalQty) || 0), 0),
    [yearOrders]
  );

  // Month summaries (chronological January -> December, dynamic per selectedYear)
  const monthSummaries = useMemo(() => {
    return MONTH_NAMES.map((name, idx) => {
      const mOrders = yearOrders.filter((o) => o._dispatch.month === idx);
      const uniqueParties = new Set(mOrders.map((o) => o.customerId || o.customerName)).size;
      const dispatchDays = new Set(mOrders.map((o) => o._dispatch.dateKey)).size;
      return {
        monthIndex: idx,
        name,
        orderCount: mOrders.length,
        uniqueParties,
        dispatchDays,
      };
    });
  }, [yearOrders]);

  const minYear = availableYears[availableYears.length - 1] ?? ARCHIVE_START_YEAR;
  const maxYear = currentYear;

  const handleChangeYear = (nextYear) => {
    const clamped = Math.max(minYear, Math.min(maxYear, nextYear));
    setSelectedYear(clamped);
    setSelectedMonth(null);
    setSelectedDateKey(null);
  };

  // Day-wise groups for selectedMonth
  const monthDayGroups = useMemo(() => {
    if (selectedMonth === null) return [];
    const mOrders = yearOrders.filter((o) => o._dispatch.month === selectedMonth);
    const groups = new Map();
    mOrders.forEach((o) => {
      const key = o._dispatch.dateKey;
      if (!groups.has(key)) {
        groups.set(key, {
          dateKey: key,
          dateLabel: o._dispatch.dateLabel,
          orders: [],
        });
      }
      groups.get(key).orders.push(o);
    });
    return Array.from(groups.values());
  }, [yearOrders, selectedMonth]);

  // Orders for selectedDateKey
  const dayOrders = useMemo(() => {
    if (!selectedDateKey) return [];
    return yearOrders.filter((o) => o._dispatch.dateKey === selectedDateKey);
  }, [yearOrders, selectedDateKey]);

  // Active export dataset matches the user's current view (Search/Filter, Daily, Monthly, or Annual)
  const exportableOrders = useMemo(() => {
    if (hasActiveFilters) return filteredResults;
    if (selectedDateKey) return dayOrders;
    if (selectedMonth !== null) {
      return yearOrders.filter((o) => o._dispatch.month === selectedMonth);
    }
    return yearOrders;
  }, [hasActiveFilters, filteredResults, selectedDateKey, dayOrders, selectedMonth, yearOrders]);

  const exportContextLabel = useMemo(() => {
    if (hasActiveFilters) return 'Filtered Order History';
    if (selectedDateKey) return `Order History — ${selectedDateKey}`;
    if (selectedMonth !== null) return `Order History — ${MONTH_NAMES[selectedMonth]} ${selectedYear}`;
    return `Order History — ${selectedYear}`;
  }, [hasActiveFilters, selectedDateKey, selectedMonth, selectedYear]);

  const handleExportCSV = () => {
    const slug = exportContextLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    crmRepository.exportArchivedOrdersCSV(exportableOrders, `athelitpro-${slug}.csv`);
  };

  const handleExportPDF = () => {
    crmRepository.exportArchivedOrdersPDF(exportableOrders, `Athelitpro — ${exportContextLabel}`);
  };

  const clearFilters = () => {
    setLocalSearch('');
    setFilterMonth('all');
    setFilterDate('');
    setFilterCategory('all');
  };

  const renderOrderRow = (order) => (
    <button
      key={order.id}
      type="button"
      className="ah-order-row"
      onClick={() => setSelectedArchivedOrder(order)}
    >
      <div className="ah-order-row__main">
        <div>
          <div className="ah-order-row__party" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span>{order.customerName}</span>
            {order.orderKind === 'event' && (
              <Badge tone="blue">
                Event · {Number(order.teamCount) || order.teams?.length || 0}T
              </Badge>
            )}
          </div>
          <div className="ah-order-row__id">
            Order No. {order.id}
            {order.billNo ? ` · ${order.billNo}` : ''}
          </div>
        </div>
        <div className="ah-order-row__products">{summarizeProducts(order)}</div>
      </div>

      <div className="ah-order-row__meta">
        <span className="ah-order-row__qty">
          <Package size={13} />
          {order.totalQty} pcs
        </span>
        <span className="ah-order-row__time">
          <Clock size={13} />
          {order._dispatch.timeLabel}
        </span>
        <Badge tone="success">Dispatched</Badge>
      </div>
    </button>
  );

  return (
    <div className="crm-stack">
      {/* Header */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Order History</h1>
          <p className="cmd-subtitle">
            Annual, monthly, and day-wise archive of dispatched orders.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportableOrders.length === 0}
            onClick={handleExportCSV}
          >
            <FileSpreadsheet size={14} />
            <span>Export CSV</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={exportableOrders.length === 0}
            onClick={handleExportPDF}
          >
            <Download size={14} />
            <span>Export PDF</span>
          </Button>
          <label htmlFor="archive-year-select" className="ui-field__label" style={{ margin: 0 }}>
            Year
          </label>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Button
              variant="secondary"
              size="sm"
              disabled={selectedYear <= minYear}
              onClick={() => handleChangeYear(selectedYear - 1)}
              aria-label="Previous year"
              title="Previous year"
              style={{ padding: '0 8px' }}
            >
              <ChevronLeft size={14} />
            </Button>
            <select
              id="archive-year-select"
              className="ui-input ui-input--sm ui-select"
              style={{ width: 92 }}
              value={selectedYear}
              onChange={(e) => handleChangeYear(Number(e.target.value))}
            >
              {availableYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              size="sm"
              disabled={selectedYear >= maxYear}
              onClick={() => handleChangeYear(selectedYear + 1)}
              aria-label="Next year"
              title="Next year"
              style={{ padding: '0 8px' }}
            >
              <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="ah-filter-bar">
        <div style={{ flex: '1 1 240px', minWidth: 220 }}>
          <Input
            id="history-search"
            size="sm"
            icon={Search}
            placeholder="Search party name, order no., or mobile..."
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
          />
        </div>

        <select
          aria-label="Filter by month"
          className="ui-input ui-input--sm ui-select"
          style={{ width: 145 }}
          value={filterMonth}
          onChange={(e) => setFilterMonth(e.target.value)}
        >
          <option value="all">All Months</option>
          {monthSummaries.map((m) => (
            <option key={m.monthIndex} value={m.monthIndex}>
              {m.name}
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="Filter by dispatch date"
          className="ui-input ui-input--sm"
          style={{ width: 155 }}
          value={filterDate}
          onChange={(e) => setFilterDate(e.target.value)}
        />

        <select
          aria-label="Filter by product category"
          className="ui-input ui-input--sm ui-select"
          style={{ width: 150 }}
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
        >
          <option value="all">All Categories</option>
          {productCategories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        {hasActiveFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X size={14} />
            <span>Clear</span>
          </Button>
        )}
      </div>

      {error && (
        <div className="ui-alert ui-alert--error" role="alert">
          <AlertCircle size={16} style={{ flexShrink: 0 }} />
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
          Loading {selectedYear} archived orders...
        </div>
      )}

      {/* Search / Filter Results View (Repeat Customer History grouped by dispatch date) */}
      {hasActiveFilters ? (
        <div className="crm-stack" style={{ gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span className="ov-section-label">
              {filteredResults.length} Dispatched{' '}
              {filteredResults.length === 1 ? 'Order' : 'Orders'} Found · Grouped by Dispatch Date
            </span>
          </div>

          {groupedSearchResults.length === 0 ? (
            <Card>
              <div className="ui-empty">
                <Archive size={26} style={{ color: 'var(--color-ink-muted)', marginBottom: 8 }} />
                <div className="ui-empty__title">No matching archived orders</div>
                <div className="ui-empty__desc">
                  Try searching by another party name, order number, mobile number, or clear filters.
                </div>
              </div>
            </Card>
          ) : (
            groupedSearchResults.map((group) => (
              <Card
                key={group.dateKey}
                title={group.dateLabel}
                actions={
                  <Badge tone="blue">
                    {group.orders.length} {group.orders.length === 1 ? 'order' : 'orders'}
                  </Badge>
                }
              >
                <div className="crm-stack" style={{ gap: 8 }}>
                  {group.orders.map(renderOrderRow)}
                </div>
              </Card>
            ))
          )}
        </div>
      ) : selectedDateKey ? (
        /* LEVEL 3: DAILY ORDER LIST */
        <div className="crm-stack" style={{ gap: 14 }}>
          <div className="ah-breadcrumb">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedDateKey(null)}
            >
              <ChevronLeft size={15} />
              <span>Back to {MONTH_NAMES[selectedMonth ?? 0]} {selectedYear}</span>
            </Button>
            <span className="ah-breadcrumb__trail">
              {selectedYear} / {MONTH_NAMES[selectedMonth ?? 0]} /{' '}
              <strong>{dayOrders[0]?._dispatch.dateLabel || selectedDateKey}</strong>
            </span>
          </div>

          <Card
            title={`Dispatched on ${dayOrders[0]?._dispatch.dateLabel || selectedDateKey}`}
            actions={
              <Badge tone="blue">
                {dayOrders.length} {dayOrders.length === 1 ? 'order' : 'orders'}
              </Badge>
            }
          >
            {dayOrders.length === 0 ? (
              <div className="ui-empty">
                <div className="ui-empty__title">No orders dispatched on this date</div>
              </div>
            ) : (
              <div className="crm-stack" style={{ gap: 8 }}>
                {dayOrders.map(renderOrderRow)}
              </div>
            )}
          </Card>
        </div>
      ) : selectedMonth !== null ? (
        /* LEVEL 2: MONTHLY DAY-WISE ARCHIVE */
        <div className="crm-stack" style={{ gap: 14 }}>
          <div className="ah-breadcrumb">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSelectedMonth(null);
                setSelectedDateKey(null);
              }}
            >
              <ChevronLeft size={15} />
              <span>Back to {selectedYear} Annual Archive</span>
            </Button>
            <span className="ah-breadcrumb__trail">
              {selectedYear} / <strong>{MONTH_NAMES[selectedMonth]}</strong>
            </span>
          </div>

          {monthDayGroups.length === 0 ? (
            <Card>
              <div className="ui-empty">
                <Calendar size={26} style={{ color: 'var(--color-ink-muted)', marginBottom: 8 }} />
                <div className="ui-empty__title">
                  No dispatched orders in {MONTH_NAMES[selectedMonth]} {selectedYear}
                </div>
                <div className="ui-empty__desc">
                  Only dates with actual dispatched orders appear in the archive.
                </div>
              </div>
            </Card>
          ) : (
            <div className="crm-stack" style={{ gap: 10 }}>
              {monthDayGroups.map((group) => {
                const uniqueParties = Array.from(
                  new Set(group.orders.map((o) => o.customerName))
                );
                return (
                  <button
                    key={group.dateKey}
                    type="button"
                    className="ah-day-card"
                    onClick={() => setSelectedDateKey(group.dateKey)}
                  >
                    <div className="ah-day-card__top">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span className="ah-day-card__icon">
                          <Calendar size={15} />
                        </span>
                        <div>
                          <div className="ah-day-card__date">{group.dateLabel}</div>
                          <div className="ah-day-card__parties">
                            {uniqueParties.join(' · ')}
                          </div>
                        </div>
                      </div>
                      <Badge tone="blue">
                        {group.orders.length}{' '}
                        {group.orders.length === 1 ? 'order' : 'orders'}
                      </Badge>
                    </div>

                    <div className="ah-day-card__summary">
                      {group.orders.map((o) => (
                        <div key={o.id} className="ah-day-chip">
                          <strong>{o.customerName}</strong>
                          <span>· Order No. {o.id}</span>
                          <span>· {summarizeProducts(o)}</span>
                          <span>· {o._dispatch.timeLabel}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* LEVEL 1: ANNUAL ARCHIVE OVERVIEW */
        <div className="crm-stack" style={{ gap: 16 }}>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-card__top">
                <span>Dispatched ({selectedYear})</span>
                <span className="kpi-card__icon">
                  <CheckCircle2 size={14} />
                </span>
              </div>
              <div className="kpi-card__value">{yearOrders.length}</div>
              <div className="kpi-card__sub">Completed &amp; dispatched</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card__top">
                <span>Dispatch Days</span>
                <span className="kpi-card__icon">
                  <Calendar size={14} />
                </span>
              </div>
              <div className="kpi-card__value">{yearUniqueDays}</div>
              <div className="kpi-card__sub">Days with dispatches</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card__top">
                <span>Unique Parties</span>
                <span className="kpi-card__icon">
                  <Users size={14} />
                </span>
              </div>
              <div className="kpi-card__value">{yearUniqueParties}</div>
              <div className="kpi-card__sub">Repeat &amp; one-time</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-card__top">
                <span>Total Units</span>
                <span className="kpi-card__icon">
                  <Package size={14} />
                </span>
              </div>
              <div className="kpi-card__value">{yearTotalUnits.toLocaleString()}</div>
              <div className="kpi-card__sub">Pieces dispatched</div>
            </div>
          </div>

          <div>
            <div className="ov-section-head">
              <span className="ov-section-label">{selectedYear} Monthly Archive</span>
            </div>
            <div className="ah-month-grid">
              {monthSummaries.map((m) => (
                <button
                  key={m.name}
                  type="button"
                  className={`ah-month-card ${
                    m.orderCount > 0 ? 'ah-month-card--active' : ''
                  }`}
                  onClick={() => setSelectedMonth(m.monthIndex)}
                >
                  <div className="ah-month-card__top">
                    <span className="ah-month-card__name">{m.name}</span>
                    <Badge tone={m.orderCount > 0 ? 'blue' : 'neutral'}>
                      {m.orderCount} {m.orderCount === 1 ? 'order' : 'orders'}
                    </Badge>
                  </div>
                  <div className="ah-month-card__sub">
                    {m.orderCount > 0
                      ? `${m.dispatchDays} ${m.dispatchDays === 1 ? 'day' : 'days'} · ${m.uniqueParties} ${m.uniqueParties === 1 ? 'party' : 'parties'}`
                      : 'No dispatches'}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <ArchivedOrderDetailDrawer
        order={selectedArchivedOrder}
        customers={customers}
        garmentSizes={garmentSizes}
        onClose={() => setSelectedArchivedOrder(null)}
      />
    </div>
  );
}
