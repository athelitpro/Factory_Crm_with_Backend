import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Layers,
  Package,
  Scissors,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import {
  addDaysFromTodayISO,
  getCuttingStageId,
  getTodayISO,
  IST_TIMEZONE,
} from '../services/crmRepository';
import './ReportsView.css';

const PRODUCT_PALETTE = {
  'T-shirt': '#0b5ed7',
  Tracks: '#047857',
  Shorts: '#d97706',
  Jacket: '#6366f1',
  Other: '#64748b',
};

function toISODateKey(val) {
  if (!val) return '';
  if (typeof val === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? '' : getTodayISO(d);
  }
  if (typeof val === 'object' && typeof val.seconds === 'number') {
    return getTodayISO(new Date(val.seconds * 1000));
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return getTodayISO(val);
  }
  return '';
}

function formatShortDay(isoDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate || '')) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  });
}

function normalizeProductCategory(raw = '') {
  const s = String(raw).trim().toLowerCase();
  if (s.includes('t-shirt') || s.includes('tshirt')) return 'T-shirt';
  if (s.includes('track')) return 'Tracks';
  if (s.includes('short')) return 'Shorts';
  if (s.includes('jacket')) return 'Jacket';
  return 'Other';
}

function getOrderProductBreakdown(order) {
  const counts = { 'T-shirt': 0, Tracks: 0, Shorts: 0, Jacket: 0, Other: 0 };

  if (Array.isArray(order.garmentItems) && order.garmentItems.length > 0) {
    order.garmentItems.forEach((g) => {
      const cat = normalizeProductCategory(g.productType);
      const qty = Number(g.qty) || 0;
      if (qty > 0) counts[cat] += qty;
    });
    return counts;
  }

  if (Array.isArray(order.items) && order.items.length > 0) {
    let matched = false;
    order.items.forEach((item) => {
      const cat = normalizeProductCategory(item.category || item.productType || item.name);
      const qty = Number(item.qty ?? item.totalQty) || 0;
      if (qty > 0) {
        counts[cat] += qty;
        matched = true;
      }
    });
    if (matched) return counts;
  }

  const fallbackCat = normalizeProductCategory(order.productType);
  counts[fallbackCat] = Number(order.totalQty) || 0;
  return counts;
}

function isOrderDispatched(order, lastStageId) {
  return (
    Boolean(order.dispatchedAt) ||
    Boolean(order.archivedAt) ||
    (lastStageId && order.stageId === lastStageId)
  );
}

function DonutChart({ segments, centerValue, centerLabel, activeKey, onSelect }) {
  const size = 156;
  const stroke = 22;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = segments.reduce((sum, s) => sum + s.value, 0);

  let cumulative = 0;

  return (
    <div className="rep-donut-wrap">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="rep-donut-svg"
        role="img"
        aria-label={centerLabel}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#eef4fc"
          strokeWidth={stroke}
        />
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((seg) => {
              const frac = seg.value / total;
              const dash = frac * circumference;
              const gap = circumference - dash;
              const rotation = (cumulative / total) * 360 - 90;
              cumulative += seg.value;
              const isSelected = activeKey === seg.key;
              return (
                <circle
                  key={seg.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={isSelected ? stroke + 4 : stroke}
                  strokeDasharray={`${dash} ${gap}`}
                  transform={`rotate(${rotation} ${size / 2} ${size / 2})`}
                  style={{ cursor: onSelect ? 'pointer' : 'default', transition: 'stroke-width 0.15s ease' }}
                  onClick={() => onSelect?.(seg.key)}
                />
              );
            })}
        <text
          x="50%"
          y="48%"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="22"
          fontWeight="700"
          fill="#0b162c"
        >
          {centerValue}
        </text>
        <text
          x="50%"
          y="63%"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize="11"
          fontWeight="600"
          fill="#64748b"
        >
          {centerLabel}
        </text>
      </svg>

      <div className="rep-donut-legend">
        {segments.map((seg) => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          return (
            <button
              key={seg.key}
              type="button"
              className={`rep-donut-item ${activeKey === seg.key ? 'rep-donut-item--active' : ''}`}
              onClick={() => onSelect?.(seg.key)}
            >
              <span className="rep-donut-item__left">
                <span className="rep-legend__dot" style={{ background: seg.color }} />
                <span>{seg.label}</span>
              </span>
              <span className="rep-donut-item__right">
                <strong>{seg.value.toLocaleString()}</strong> ({pct}%)
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TrendBarChart({ data }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);

  const width = 560;
  const height = 210;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 32;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(2, ...data.map((d) => Math.max(d.intake, d.dispatched)));
  const groupW = chartW / Math.max(1, data.length);
  const barW = Math.min(13, Math.max(5, groupW * 0.32));

  const yTicks = [0, Math.ceil(maxVal / 2), maxVal];
  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="rep-chart-box">
      {hovered && (
        <div
          className="rep-tooltip"
          style={{
            left: `${((padLeft + hoveredIdx * groupW + groupW / 2) / width) * 100}%`,
            top: '28px',
          }}
        >
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{hovered.label}</div>
          <div>New Orders: <strong>{hovered.intake}</strong></div>
          <div>Dispatched: <strong>{hovered.dispatched}</strong></div>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="img"
        aria-label="14-day order intake vs dispatch trend"
      >
        {yTicks.map((tick) => {
          const y = padTop + chartH - (tick / maxVal) * chartH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray={tick === 0 ? undefined : '3 3'}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {data.map((d, idx) => {
          const cx = padLeft + idx * groupW + groupW / 2;
          const intakeH = (d.intake / maxVal) * chartH;
          const dispH = (d.dispatched / maxVal) * chartH;
          const showLabel = idx % 2 === 0 || idx === data.length - 1;
          const isHov = hoveredIdx === idx;

          return (
            <g
              key={d.date}
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              style={{ cursor: 'pointer' }}
            >
              {isHov && (
                <rect
                  x={padLeft + idx * groupW + 2}
                  y={padTop}
                  width={Math.max(4, groupW - 4)}
                  height={chartH}
                  rx="4"
                  fill="#f0f6ff"
                />
              )}
              <rect
                x={cx - barW - 1.5}
                y={padTop + chartH - intakeH}
                width={barW}
                height={Math.max(intakeH, d.intake > 0 ? 3 : 0)}
                rx="3"
                fill="#0b5ed7"
              />
              <rect
                x={cx + 1.5}
                y={padTop + chartH - dispH}
                width={barW}
                height={Math.max(dispH, d.dispatched > 0 ? 3 : 0)}
                rx="3"
                fill="#047857"
              />
              {showLabel && (
                <text
                  x={cx}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                >
                  {d.shortLabel}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ReportsView({
  orders = [],
  archivedOrders = [],
  stages = [],
  customers = [],
  staffList = [],
  cuttingTables = [],
  factorySettings = {},
  onSelectOrder,
  onNavigate,
}) {
  const [timeRange, setTimeRange] = useState('all'); // 'active' | '7d' | '30d' | 'all'
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [productFilter, setProductFilter] = useState('all');
  const [stageMetric, setStageMetric] = useState('orders'); // 'orders' | 'units'
  const [drilldown, setDrilldown] = useState(null); // { type, key, label }

  const todayIso = getTodayISO();
  const weekAgoIso = addDaysFromTodayISO(-6);
  const monthAgoIso = addDaysFromTodayISO(-29);
  const threeDaysIso = addDaysFromTodayISO(3);
  const sevenDaysIso = addDaysFromTodayISO(7);

  const lastStageId = stages[stages.length - 1]?.id;
  const cuttingStageId = getCuttingStageId(stages);

  // Merge live orders and archived orders without duplicates
  const allCombinedOrders = useMemo(() => {
    const map = new Map();
    archivedOrders.forEach((o) => {
      if (o?.id) map.set(o.id, o);
    });
    orders.forEach((o) => {
      if (o?.id) map.set(o.id, o);
    });
    return Array.from(map.values());
  }, [orders, archivedOrders]);

  // Apply top-level filters
  const filteredOrders = useMemo(() => {
    return allCombinedOrders.filter((o) => {
      const dispatched = isOrderDispatched(o, lastStageId);
      if (timeRange === 'active' && dispatched) return false;

      if (timeRange === '7d' || timeRange === '30d') {
        const cutoff = timeRange === '7d' ? weekAgoIso : monthAgoIso;
        const orderDate =
          toISODateKey(o.orderDate) ||
          toISODateKey(o.createdAt) ||
          toISODateKey(o.dispatchedAt);
        if (orderDate && orderDate < cutoff) return false;
      }

      if (priorityFilter !== 'all') {
        const p = o.priority || 'Normal';
        if (p !== priorityFilter) return false;
      }

      if (productFilter !== 'all') {
        const breakdown = getOrderProductBreakdown(o);
        if ((breakdown[productFilter] || 0) === 0) return false;
      }

      return true;
    });
  }, [allCombinedOrders, lastStageId, timeRange, weekAgoIso, monthAgoIso, priorityFilter, productFilter]);

  // Core KPIs
  const metrics = useMemo(() => {
    let totalUnits = 0;
    let activeOrdersCount = 0;
    let activeUnits = 0;
    let dispatchedCount = 0;
    let dispatchedUnits = 0;
    let urgentCount = 0;
    let attentionCount = 0;
    let overdueCount = 0;
    let onTrackActiveCount = 0;

    filteredOrders.forEach((o) => {
      const qty = Number(o.totalQty) || 0;
      totalUnits += qty;
      const dispatched = isOrderDispatched(o, lastStageId);
      if (dispatched) {
        dispatchedCount += 1;
        dispatchedUnits += qty;
      } else {
        activeOrdersCount += 1;
        activeUnits += qty;
        if (o.dueDate && o.dueDate < todayIso) {
          overdueCount += 1;
        } else {
          onTrackActiveCount += 1;
        }
      }
      if (o.priority === 'Urgent' || o.priority === 'High') urgentCount += 1;
      if (o.attentionFlag) attentionCount += 1;
    });

    const totalOrders = filteredOrders.length;
    const onTimeRate =
      activeOrdersCount > 0
        ? Math.round((onTrackActiveCount / activeOrdersCount) * 100)
        : 100;
    const avgOrderSize = totalOrders > 0 ? Math.round(totalUnits / totalOrders) : 0;
    const dailyCap = Number(factorySettings?.dailyCapacityUnits) || 1200;
    const wipDaysOfWork = activeUnits > 0 ? (activeUnits / dailyCap).toFixed(1) : '0.0';

    return {
      totalOrders,
      totalUnits,
      activeOrdersCount,
      activeUnits,
      dispatchedCount,
      dispatchedUnits,
      urgentCount,
      attentionCount,
      overdueCount,
      onTimeRate,
      avgOrderSize,
      dailyCap,
      wipDaysOfWork,
    };
  }, [filteredOrders, lastStageId, todayIso, factorySettings]);

  // Stage Pipeline Data (stacked by stageStatus)
  const stagePipeline = useMemo(() => {
    const rows = stages.map((stage, idx) => {
      const stageOrders = filteredOrders.filter((o) => o.stageId === stage.id);
      const units = stageOrders.reduce((sum, o) => sum + (Number(o.totalQty) || 0), 0);
      let completed = 0;
      let inProgress = 0;
      let pending = 0;

      stageOrders.forEach((o) => {
        const val = stageMetric === 'units' ? Number(o.totalQty) || 0 : 1;
        const st = String(o.stageStatus || 'pending').toLowerCase();
        if (st === 'completed') completed += val;
        else if (st === 'in_progress') inProgress += val;
        else pending += val;
      });

      const totalVal = stageMetric === 'units' ? units : stageOrders.length;
      return {
        ...stage,
        index: idx + 1,
        orderCount: stageOrders.length,
        units,
        totalVal,
        completed,
        inProgress,
        pending,
      };
    });

    const maxVal = Math.max(1, ...rows.map((r) => r.totalVal));
    return { rows, maxVal };
  }, [stages, filteredOrders, stageMetric]);

  // Product Mix Donut
  const productMix = useMemo(() => {
    const totals = { 'T-shirt': 0, Tracks: 0, Shorts: 0, Jacket: 0, Other: 0 };
    filteredOrders.forEach((o) => {
      const b = getOrderProductBreakdown(o);
      Object.keys(totals).forEach((k) => {
        totals[k] += b[k] || 0;
      });
    });

    return Object.entries(totals)
      .filter(([, val]) => val > 0 || productFilter === 'all')
      .map(([key, value]) => ({
        key,
        label: key,
        value,
        color: PRODUCT_PALETTE[key],
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredOrders, productFilter]);

  // Priority Breakdown Donut
  const priorityMix = useMemo(() => {
    const counts = { Urgent: 0, High: 0, Normal: 0 };
    filteredOrders.forEach((o) => {
      const p = o.priority || 'Normal';
      if (counts[p] !== undefined) counts[p] += 1;
      else counts.Normal += 1;
    });
    return [
      { key: 'Urgent', label: 'Urgent', value: counts.Urgent, color: '#b91c1c' },
      { key: 'High', label: 'High Priority', value: counts.High, color: '#d97706' },
      { key: 'Normal', label: 'Normal', value: counts.Normal, color: '#0b5ed7' },
    ];
  }, [filteredOrders]);

  // 14-day Intake vs Dispatch Trend
  const trendData = useMemo(() => {
    const days = [];
    for (let i = -13; i <= 0; i += 1) {
      const date = addDaysFromTodayISO(i);
      days.push({
        date,
        shortLabel: formatShortDay(date),
        label: formatShortDay(date),
        intake: 0,
        dispatched: 0,
      });
    }
    const byDate = new Map(days.map((d) => [d.date, d]));

    filteredOrders.forEach((o) => {
      const createdKey = toISODateKey(o.orderDate) || toISODateKey(o.createdAt);
      if (createdKey && byDate.has(createdKey)) {
        byDate.get(createdKey).intake += 1;
      }
      const dispKey = o.dispatchDateKey || toISODateKey(o.dispatchedAt);
      if (dispKey && byDate.has(dispKey)) {
        byDate.get(dispKey).dispatched += 1;
      }
    });

    return days;
  }, [filteredOrders]);

  // Due-Date Horizon (Active Orders only)
  const dueHorizon = useMemo(() => {
    const active = filteredOrders.filter((o) => !isOrderDispatched(o, lastStageId));
    const buckets = [
      { key: 'overdue', label: 'Overdue', color: '#b91c1c', orders: [], units: 0 },
      { key: 'today', label: 'Due Today', color: '#d97706', orders: [], units: 0 },
      { key: '3days', label: 'Next 3 Days', color: '#0b5ed7', orders: [], units: 0 },
      { key: '7days', label: '4–7 Days', color: '#0284c7', orders: [], units: 0 },
      { key: 'later', label: '7+ Days', color: '#047857', orders: [], units: 0 },
      { key: 'none', label: 'No Due Date', color: '#64748b', orders: [], units: 0 },
    ];

    const map = Object.fromEntries(buckets.map((b) => [b.key, b]));

    active.forEach((o) => {
      const qty = Number(o.totalQty) || 0;
      let target = map.none;
      if (o.dueDate) {
        if (o.dueDate < todayIso) target = map.overdue;
        else if (o.dueDate === todayIso) target = map.today;
        else if (o.dueDate <= threeDaysIso) target = map['3days'];
        else if (o.dueDate <= sevenDaysIso) target = map['7days'];
        else target = map.later;
      }
      target.orders.push(o);
      target.units += qty;
    });

    const maxCount = Math.max(1, ...buckets.map((b) => b.orders.length));
    return { buckets, maxCount };
  }, [filteredOrders, lastStageId, todayIso, threeDaysIso, sevenDaysIso]);

  // Top Customers Leaderboard
  const customerLeaderboard = useMemo(() => {
    const totalUnitsAll = Math.max(
      1,
      filteredOrders.reduce((s, o) => s + (Number(o.totalQty) || 0), 0)
    );
    const byCust = new Map();

    filteredOrders.forEach((o) => {
      const cid = o.customerId || o.customerName || 'unknown';
      const cName =
        o.customerName ||
        customers.find((c) => c.id === o.customerId)?.name ||
        o.partyName ||
        'Walk-in / Unknown';
      const existing = byCust.get(cid) || {
        id: cid,
        name: cName,
        orders: 0,
        active: 0,
        dispatched: 0,
        units: 0,
      };
      existing.orders += 1;
      existing.units += Number(o.totalQty) || 0;
      if (isOrderDispatched(o, lastStageId)) existing.dispatched += 1;
      else existing.active += 1;
      byCust.set(cid, existing);
    });

    return Array.from(byCust.values())
      .map((c) => ({ ...c, sharePct: Math.round((c.units / totalUnitsAll) * 100) }))
      .sort((a, b) => b.units - a.units)
      .slice(0, 8);
  }, [filteredOrders, customers, lastStageId]);

  // Staff & Cutting Floor Summary
  const staffWorkload = useMemo(() => {
    const active = filteredOrders.filter((o) => !isOrderDispatched(o, lastStageId));
    return staffList
      .map((stf) => {
        const assigned = active.filter((o) => o.assignedStaffId === stf.id);
        const units = assigned.reduce((s, o) => s + (Number(o.totalQty) || 0), 0);
        return {
          ...stf,
          orderCount: assigned.length,
          units,
        };
      })
      .sort((a, b) => b.orderCount - a.orderCount || b.units - a.units);
  }, [filteredOrders, staffList, lastStageId]);

  const cuttingSummary = useMemo(() => {
    const activeTables = cuttingTables.filter((t) => t.isActive !== false);
    const available = activeTables.filter((t) => t.status === 'Available').length;
    const occupied = activeTables.filter((t) => t.status === 'Occupied').length;
    const paused = activeTables.filter((t) => t.status === 'Paused').length;
    const maintenance = activeTables.filter((t) => t.status === 'Maintenance').length;
    const unassignedQueue = filteredOrders.filter(
      (o) => o.stageId === cuttingStageId && !o.cuttingTableId
    ).length;

    return {
      total: activeTables.length,
      available,
      occupied,
      paused,
      maintenance,
      unassignedQueue,
    };
  }, [cuttingTables, filteredOrders, cuttingStageId]);

  // Smart Operational Insights
  const smartInsights = useMemo(() => {
    const list = [];

    // 1. Bottleneck stage (excluding final dispatch stage)
    const activeStages = stagePipeline.rows.filter((s) => s.id !== lastStageId);
    const bottleneck = activeStages.reduce(
      (best, cur) => (cur.orderCount > (best?.orderCount || 0) ? cur : best),
      null
    );
    if (bottleneck && bottleneck.orderCount > 0) {
      list.push({
        id: 'bottleneck',
        tone: 'info',
        icon: Layers,
        title: `Bottleneck: ${bottleneck.name}`,
        desc: `${bottleneck.orderCount} orders (${bottleneck.units.toLocaleString()} pcs) currently queued here.`,
        onClick: () =>
          setDrilldown({
            type: 'stage',
            key: bottleneck.id,
            label: `Stage: ${bottleneck.name}`,
          }),
      });
    }

    // 2. Overdue risk
    if (metrics.overdueCount > 0) {
      list.push({
        id: 'overdue',
        tone: 'danger',
        icon: AlertTriangle,
        title: `${metrics.overdueCount} Overdue ${metrics.overdueCount === 1 ? 'Order' : 'Orders'}`,
        desc: `Past due date. Click to inspect and prioritize dispatch.`,
        onClick: () =>
          setDrilldown({
            type: 'horizon',
            key: 'overdue',
            label: 'Schedule: Overdue Orders',
          }),
      });
    } else if (metrics.activeOrdersCount > 0) {
      list.push({
        id: 'ontrack',
        tone: 'success',
        icon: CheckCircle2,
        title: '100% Active Orders On Schedule',
        desc: 'Zero overdue orders across the active production floor.',
        onClick: () => onNavigate?.('orders'),
      });
    }

    // 3. Cutting Queue backlog
    if (cuttingSummary.unassignedQueue > 0) {
      list.push({
        id: 'cutting',
        tone: 'warning',
        icon: Scissors,
        title: `${cuttingSummary.unassignedQueue} Unassigned in Cutting`,
        desc: `${cuttingSummary.available} cutting ${cuttingSummary.available === 1 ? 'table' : 'tables'} available for assignment.`,
        onClick: () => onNavigate?.('collection-line'),
      });
    }

    // 4. Top Customer concentration
    if (customerLeaderboard.length > 0 && customerLeaderboard[0].sharePct >= 30) {
      const top = customerLeaderboard[0];
      list.push({
        id: 'top-cust',
        tone: 'info',
        icon: Users,
        title: `Top Buyer: ${top.name}`,
        desc: `Accounts for ${top.sharePct}% of volume (${top.units.toLocaleString()} pcs across ${top.orders} orders).`,
        onClick: () =>
          setDrilldown({
            type: 'customer',
            key: top.id,
            label: `Customer: ${top.name}`,
          }),
      });
    }

    return list.slice(0, 4);
  }, [stagePipeline.rows, lastStageId, metrics, cuttingSummary, customerLeaderboard, onNavigate]);

  // Drilldown Matching Orders
  const drilldownOrders = useMemo(() => {
    if (!drilldown) return [];
    if (drilldown.type === 'stage') {
      return filteredOrders.filter((o) => o.stageId === drilldown.key);
    }
    if (drilldown.type === 'horizon') {
      return dueHorizon.buckets.find((b) => b.key === drilldown.key)?.orders || [];
    }
    if (drilldown.type === 'product') {
      return filteredOrders.filter((o) => (getOrderProductBreakdown(o)[drilldown.key] || 0) > 0);
    }
    if (drilldown.type === 'priority') {
      return filteredOrders.filter((o) => (o.priority || 'Normal') === drilldown.key);
    }
    if (drilldown.type === 'customer') {
      return filteredOrders.filter(
        (o) => (o.customerId || o.customerName || 'unknown') === drilldown.key
      );
    }
    return [];
  }, [drilldown, filteredOrders, dueHorizon]);

  const handleExportCSV = () => {
    const escapeCell = (val) => {
      const str = String(val ?? '');
      return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
    };

    const headers = [
      'Order ID',
      'Bill Number',
      'Customer',
      'Title',
      'Product Type',
      'Total Qty',
      'Priority',
      'Stage',
      'Stage Status',
      'Order Date',
      'Due Date',
      'Dispatched',
    ];

    const rows = filteredOrders.map((o) => {
      const stageName = stages.find((s) => s.id === o.stageId)?.name || o.stageId || '';
      return [
        o.id,
        o.billNo || '',
        o.customerName || o.partyName || '',
        o.title || '',
        o.productType || '',
        o.totalQty || 0,
        o.priority || 'Normal',
        stageName,
        o.stageStatus || 'pending',
        toISODateKey(o.orderDate) || toISODateKey(o.createdAt),
        o.dueDate || '',
        isOrderDispatched(o, lastStageId) ? 'Yes' : 'No',
      ]
        .map(escapeCell)
        .join(',');
    });

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `athelitpro-report-${todayIso}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const toggleDrilldown = (type, key, label) => {
    if (drilldown && drilldown.type === type && drilldown.key === key) {
      setDrilldown(null);
    } else {
      setDrilldown({ type, key, label });
    }
  };

  return (
    <div className="crm-stack">
      {/* Header */}
      <div className="rep-header">
        <div>
          <div className="rep-eyebrow">
            {factorySettings?.unitCode || 'AP-MUM-01'} · Production Intelligence
          </div>
          <h1 className="rep-title">Factory Reports & Analytics</h1>
          <p className="rep-subtitle">
            Real-time pipeline bottlenecks, garment mix, schedule health, and floor capacity.
          </p>
        </div>
        <div className="rep-header__actions">
          <Button variant="secondary" onClick={handleExportCSV} disabled={filteredOrders.length === 0}>
            <Download size={15} />
            <span>Export CSV ({filteredOrders.length})</span>
          </Button>
        </div>
      </div>

      {/* Interactive Filter Toolbar */}
      <div className="rep-filter-bar">
        <div className="rep-filter-group">
          <span className="rep-filter-label">Scope:</span>
          <div className="rep-seg" role="group" aria-label="Time scope filter">
            {[
              { id: 'all', label: 'All Orders' },
              { id: 'active', label: 'Active WIP' },
              { id: '30d', label: 'Last 30 Days' },
              { id: '7d', label: 'Last 7 Days' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`rep-seg__btn ${timeRange === opt.id ? 'rep-seg__btn--active' : ''}`}
                onClick={() => setTimeRange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="rep-filter-group">
          <span className="rep-filter-label">Priority:</span>
          <select
            className="rep-select"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by priority"
          >
            <option value="all">All Priorities</option>
            <option value="Urgent">Urgent</option>
            <option value="High">High</option>
            <option value="Normal">Normal</option>
          </select>

          <span className="rep-filter-label" style={{ marginLeft: 6 }}>Garment:</span>
          <select
            className="rep-select"
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            aria-label="Filter by garment type"
          >
            <option value="all">All Garments</option>
            <option value="T-shirt">T-shirt</option>
            <option value="Tracks">Tracks</option>
            <option value="Shorts">Shorts</option>
            <option value="Jacket">Jacket</option>
          </select>
        </div>
      </div>

      {/* 6-Card Executive KPI Strip */}
      <div className="kpi-grid-6">
        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Total Orders</span>
            <span className="kpi-card__icon">
              <BarChart3 size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.totalOrders}</div>
          <div className="kpi-card__sub">{metrics.totalUnits.toLocaleString()} total pcs</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Active WIP</span>
            <span className="kpi-card__icon">
              <Activity size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.activeOrdersCount}</div>
          <div className="kpi-card__sub">{metrics.activeUnits.toLocaleString()} pcs on floor</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>On-Schedule</span>
            <span className="kpi-card__icon">
              <Clock size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.onTimeRate}%</div>
          <div className="kpi-card__sub">
            {metrics.overdueCount > 0 ? `${metrics.overdueCount} overdue` : '0 overdue'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>High / Urgent</span>
            <span className="kpi-card__icon">
              <AlertTriangle size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.urgentCount}</div>
          <div className="kpi-card__sub">{metrics.attentionCount} flagged</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Dispatched</span>
            <span className="kpi-card__icon">
              <CheckCircle2 size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.dispatchedCount}</div>
          <div className="kpi-card__sub">{metrics.dispatchedUnits.toLocaleString()} pcs shipped</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>WIP Load</span>
            <span className="kpi-card__icon">
              <TrendingUp size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{metrics.wipDaysOfWork}d</div>
          <div className="kpi-card__sub">
            Avg {metrics.avgOrderSize} pcs/order
          </div>
        </div>
      </div>

      {/* Smart Operational Insights */}
      {smartInsights.length > 0 && (
        <div className="rep-insights-grid">
          {smartInsights.map((ins) => {
            const Icon = ins.icon;
            return (
              <button
                key={ins.id}
                type="button"
                className={`rep-insight rep-insight--${ins.tone}`}
                onClick={ins.onClick}
              >
                <span className="rep-insight__icon">
                  <Icon size={17} />
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="rep-insight__title">{ins.title}</div>
                  <div className="rep-insight__desc">{ins.desc}</div>
                </div>
                <ArrowUpRight size={15} style={{ flexShrink: 0, opacity: 0.6 }} />
              </button>
            );
          })}
        </div>
      )}

      {/* Drilldown Panel (appears when any chart/insight is clicked) */}
      {drilldown && (
        <Card
          title={drilldown.label}
          subtitle={`${drilldownOrders.length} matching ${drilldownOrders.length === 1 ? 'order' : 'orders'} — click any row to inspect`}
          actions={
            <Button variant="ghost" onClick={() => setDrilldown(null)}>
              <X size={14} />
              <span>Clear</span>
            </Button>
          }
        >
          {drilldownOrders.length === 0 ? (
            <div className="ui-empty" style={{ padding: '16px 12px' }}>
              <div className="ui-empty__title">No orders match this selection</div>
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Order ID</th>
                    <th>Customer</th>
                    <th>Product</th>
                    <th>Qty</th>
                    <th>Stage</th>
                    <th>Priority</th>
                    <th>Due Date</th>
                  </tr>
                </thead>
                <tbody>
                  {drilldownOrders.slice(0, 25).map((o) => {
                    const stgName = stages.find((s) => s.id === o.stageId)?.name || o.stageId;
                    const isOverdue =
                      o.dueDate && o.dueDate < todayIso && !isOrderDispatched(o, lastStageId);
                    return (
                      <tr
                        key={o.id}
                        className="rep-drilldown-row"
                        onClick={() => onSelectOrder?.(o)}
                      >
                        <td style={{ fontWeight: 600 }}>
                          {o.id}
                          {o.billNo ? (
                            <span style={{ color: 'var(--color-ink-muted)', fontWeight: 400, marginLeft: 6 }}>
                              ({o.billNo})
                            </span>
                          ) : null}
                        </td>
                        <td>{o.customerName || o.partyName || '—'}</td>
                        <td>{o.title || o.productType || '—'}</td>
                        <td style={{ fontWeight: 600 }}>{(Number(o.totalQty) || 0).toLocaleString()}</td>
                        <td>
                          <Badge tone="blue">{stgName}</Badge>
                        </td>
                        <td>
                          <Badge
                            tone={
                              o.priority === 'Urgent'
                                ? 'danger'
                                : o.priority === 'High'
                                  ? 'warning'
                                  : 'neutral'
                            }
                          >
                            {o.priority || 'Normal'}
                          </Badge>
                        </td>
                        <td style={{ color: isOverdue ? 'var(--color-danger-ink)' : undefined, fontWeight: isOverdue ? 600 : 400 }}>
                          {o.dueDate || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Row 1: Stage Pipeline + Garment/Priority Donuts */}
      <div className="rep-grid-2">
        <Card
          title="Manufacturing Pipeline & Bottlenecks"
          subtitle="Click any stage to inspect orders in that stage"
          actions={
            <div className="rep-seg" role="group" aria-label="Pipeline metric">
              <button
                type="button"
                className={`rep-seg__btn ${stageMetric === 'orders' ? 'rep-seg__btn--active' : ''}`}
                onClick={() => setStageMetric('orders')}
              >
                Orders
              </button>
              <button
                type="button"
                className={`rep-seg__btn ${stageMetric === 'units' ? 'rep-seg__btn--active' : ''}`}
                onClick={() => setStageMetric('units')}
              >
                Units (pcs)
              </button>
            </div>
          }
        >
          <div className="rep-legend" style={{ marginBottom: 12 }}>
            <span className="rep-legend__item">
              <span className="rep-legend__dot" style={{ background: '#047857' }} />
              Completed
            </span>
            <span className="rep-legend__item">
              <span className="rep-legend__dot" style={{ background: '#0b5ed7' }} />
              In Progress
            </span>
            <span className="rep-legend__item">
              <span className="rep-legend__dot" style={{ background: '#94a3b8' }} />
              Pending
            </span>
          </div>

          <div className="rep-stage-list">
            {stagePipeline.rows.map((s) => {
              const compPct = (s.completed / stagePipeline.maxVal) * 100;
              const progPct = (s.inProgress / stagePipeline.maxVal) * 100;
              const pendPct = (s.pending / stagePipeline.maxVal) * 100;
              const isSelected = drilldown?.type === 'stage' && drilldown?.key === s.id;

              return (
                <button
                  key={s.id}
                  type="button"
                  className={`rep-stage-row ${isSelected ? 'rep-stage-row--active' : ''}`}
                  onClick={() => toggleDrilldown('stage', s.id, `Stage: ${s.name}`)}
                >
                  <div className="rep-stage-row__head">
                    <span className="rep-stage-row__name">
                      <span className="rep-stage-row__idx">{s.index}</span>
                      <span>{s.name}</span>
                    </span>
                    <span className="rep-stage-row__meta">
                      <strong>{s.orderCount}</strong> {s.orderCount === 1 ? 'order' : 'orders'} ·{' '}
                      {s.units.toLocaleString()} pcs
                    </span>
                  </div>
                  <div className="rep-stage-track">
                    <div className="rep-stage-seg--completed" style={{ width: `${compPct}%` }} />
                    <div className="rep-stage-seg--progress" style={{ width: `${progPct}%` }} />
                    <div className="rep-stage-seg--pending" style={{ width: `${pendPct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="crm-stack">
          <Card
            title="Garment Volume Mix"
            subtitle="Distribution by garment category (pcs) — click to filter"
          >
            <DonutChart
              segments={productMix}
              centerValue={metrics.totalUnits.toLocaleString()}
              centerLabel="Total Pcs"
              activeKey={drilldown?.type === 'product' ? drilldown.key : null}
              onSelect={(key) => toggleDrilldown('product', key, `Garment: ${key}`)}
            />
          </Card>

          <Card
            title="Priority Breakdown"
            subtitle="Order urgency split — click to inspect"
          >
            <DonutChart
              segments={priorityMix}
              centerValue={metrics.totalOrders}
              centerLabel="Orders"
              activeKey={drilldown?.type === 'priority' ? drilldown.key : null}
              onSelect={(key) => toggleDrilldown('priority', key, `Priority: ${key}`)}
            />
          </Card>
        </div>
      </div>

      {/* Row 2: 14-Day Trend + Due Date Horizon */}
      <div className="rep-grid-2">
        <Card
          title="14-Day Order Intake vs Dispatch"
          subtitle="Daily new orders vs dispatched orders (IST)"
          actions={
            <div className="rep-legend">
              <span className="rep-legend__item">
                <span className="rep-legend__dot" style={{ background: '#0b5ed7' }} />
                New Orders
              </span>
              <span className="rep-legend__item">
                <span className="rep-legend__dot" style={{ background: '#047857' }} />
                Dispatched
              </span>
            </div>
          }
        >
          <TrendBarChart data={trendData} />
        </Card>

        <Card
          title="Delivery Horizon & Schedule Pressure"
          subtitle="Active orders grouped by due date — click a bucket to inspect"
        >
          <div className="rep-horizon-grid">
            {dueHorizon.buckets.map((b) => {
              const pct = Math.round((b.orders.length / dueHorizon.maxCount) * 100);
              const isSelected = drilldown?.type === 'horizon' && drilldown?.key === b.key;
              return (
                <button
                  key={b.key}
                  type="button"
                  className={`rep-horizon-card ${isSelected ? 'rep-horizon-card--active' : ''}`}
                  onClick={() => toggleDrilldown('horizon', b.key, `Schedule: ${b.label}`)}
                >
                  <div>
                    <div className="rep-horizon-card__label">{b.label}</div>
                    <div className="rep-horizon-card__val" style={{ color: b.orders.length > 0 && b.key === 'overdue' ? '#b91c1c' : undefined }}>
                      {b.orders.length}
                    </div>
                    <div className="rep-horizon-card__sub">{b.units.toLocaleString()} pcs</div>
                  </div>
                  <div className="rep-horizon-card__bar">
                    <div
                      className="rep-horizon-card__fill"
                      style={{ width: `${pct}%`, background: b.color }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Row 3: Top Customers + Staff & Cutting Floor */}
      <div className="rep-grid-2">
        <Card
          title="Top Customers by Volume"
          subtitle="Click a customer row to view their orders"
        >
          {customerLeaderboard.length === 0 ? (
            <div className="ui-empty" style={{ padding: '20px 12px' }}>
              <div className="ui-empty__title">No customer order data</div>
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Active</th>
                    <th>Shipped</th>
                    <th>Total Pcs</th>
                    <th>Volume Share</th>
                  </tr>
                </thead>
                <tbody>
                  {customerLeaderboard.map((c) => (
                    <tr
                      key={c.id}
                      className="rep-drilldown-row"
                      onClick={() => toggleDrilldown('customer', c.id, `Customer: ${c.name}`)}
                    >
                      <td style={{ fontWeight: 600 }}>{c.name}</td>
                      <td>{c.active}</td>
                      <td>{c.dispatched}</td>
                      <td style={{ fontWeight: 600 }}>{c.units.toLocaleString()}</td>
                      <td>
                        <div className="rep-share-bar">
                          <div className="rep-share-bar__track">
                            <div
                              className="rep-share-bar__fill"
                              style={{ width: `${c.sharePct}%` }}
                            />
                          </div>
                          <span style={{ fontSize: 12, color: 'var(--color-ink-muted)', minWidth: 32 }}>
                            {c.sharePct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card
          title="Cutting Floor & Staff Workload"
          subtitle="Active cutting table capacity & staff order assignments"
        >
          <div className="rep-cutting-pills">
            <div className="rep-cutting-pill">
              <div className="rep-cutting-pill__num" style={{ color: '#047857' }}>
                {cuttingSummary.available}
              </div>
              <div className="rep-cutting-pill__lbl">Tables Free</div>
            </div>
            <div className="rep-cutting-pill">
              <div className="rep-cutting-pill__num" style={{ color: '#0b5ed7' }}>
                {cuttingSummary.occupied}
              </div>
              <div className="rep-cutting-pill__lbl">Occupied</div>
            </div>
            <div className="rep-cutting-pill">
              <div className="rep-cutting-pill__num" style={{ color: '#d97706' }}>
                {cuttingSummary.unassignedQueue}
              </div>
              <div className="rep-cutting-pill__lbl">Cutting Queue</div>
            </div>
            <div className="rep-cutting-pill">
              <div className="rep-cutting-pill__num" style={{ color: '#64748b' }}>
                {cuttingSummary.paused + cuttingSummary.maintenance}
              </div>
              <div className="rep-cutting-pill__lbl">Paused / Maint.</div>
            </div>
          </div>

          {staffWorkload.length === 0 ? (
            <div className="ui-empty" style={{ padding: '16px 12px' }}>
              <div className="ui-empty__title">No staff accounts</div>
            </div>
          ) : (
            <div className="crm-stack" style={{ gap: 8 }}>
              {staffWorkload.slice(0, 6).map((stf) => (
                <div
                  key={stf.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>{stf.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                      {stf.department || 'Production'} · {stf.status || 'Active'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                      {stf.units.toLocaleString()} pcs
                    </span>
                    <Badge tone={stf.orderCount > 0 ? 'blue' : 'neutral'}>
                      {stf.orderCount} {stf.orderCount === 1 ? 'order' : 'orders'}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
