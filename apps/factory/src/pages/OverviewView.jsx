import React from 'react';
import {
  Plus,
  ArrowRight,
  AlertTriangle,
  Factory,
  ClipboardList,
  Package,
  Clock,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import { Badge } from '../components/ui/Badge';
import { getTimeGreeting, addDaysFromTodayISO, matchesOrderSearch } from '../services/crmRepository';

const STAGE_BLUES = [
  '#0b162c',
  '#13294b',
  '#084298',
  '#094bb0',
  '#0b5ed7',
  '#1b6ef3',
  '#3b82f6',
  '#60a5fa',
  '#0284c7',
];

function RingProgress({ percent, color = '#0b5ed7' }) {
  const r = 17;
  const circ = 2 * Math.PI * r;
  const offset = circ - (percent / 100) * circ;
  return (
    <div className="ov-ring-wrap">
      <svg width="42" height="42" viewBox="0 0 42 42" aria-hidden="true">
        <circle cx="21" cy="21" r={r} fill="none" stroke="#e8f1fd" strokeWidth="4" />
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="ov-ring-pct">{percent}%</span>
    </div>
  );
}

export function OverviewView({
  user,
  orders,
  stages,
  customers = [],
  staffList = [],
  factorySettings,
  activityLog = [],
  onSelectOrder,
  onNavigate,
  canNavigateTo,
  onNewOrder,
  searchQuery,
}) {
  const isAdmin = user?.role === 'admin';
  const canOpenProduction = canNavigateTo ? canNavigateTo('production') : true;
  const canOpenOrders = canNavigateTo ? canNavigateTo('orders') : true;
  const firstName = (user?.name || 'Team').split(' ')[0];
  const lastStageId = stages[stages.length - 1]?.id;
  const firstStageId = stages[0]?.id;
  const packagingStage = stages.find((s) => s.name.toLowerCase().includes('pack'));

  const filteredOrders = orders.filter((o) => matchesOrderSearch(o, searchQuery, customers));

  const activeOrders = filteredOrders.filter((o) => o.stageId !== lastStageId);
  const dispatchedOrders = filteredOrders.filter((o) => o.stageId === lastStageId);
  const attentionOrders = filteredOrders.filter((o) => o.attentionFlag);
  const urgentOrders = filteredOrders.filter((o) => o.priority === 'Urgent' || o.priority === 'High');
  const queuedOrders = filteredOrders.filter((o) => o.stageId === firstStageId);
  const packagingOrders = packagingStage
    ? filteredOrders.filter((o) => o.stageId === packagingStage.id)
    : [];
  const weekCutoff = addDaysFromTodayISO(7);
  const dueSoonOrders = activeOrders.filter((o) => o.dueDate <= weekCutoff);

  const stageCounts = stages.map((s, idx) => ({
    ...s,
    count: filteredOrders.filter((o) => o.stageId === s.id).length,
    color: STAGE_BLUES[idx % STAGE_BLUES.length],
  }));

  const maxStageCount = Math.max(1, ...stageCounts.map((s) => s.count));
  const totalCountForBar = Math.max(1, filteredOrders.length);

  const customerSummary = customers
    .map((c) => ({
      ...c,
      orderCount: filteredOrders.filter((o) => o.customerId === c.id).length,
    }))
    .filter((c) => c.orderCount > 0)
    .sort((a, b) => b.orderCount - a.orderCount)
    .slice(0, 4);

  const maxCustOrders = Math.max(1, ...customerSummary.map((c) => c.orderCount));

  return (
    <div className="crm-stack">
      {/* Greeting Header */}
      <div className="cmd-header">
        <div>
          <div className="cmd-eyebrow">{getTimeGreeting()}, {firstName}</div>
          <h1 className="cmd-title">What needs you today?</h1>
        </div>
        <div className="cmd-status-meta">
          <span className="cmd-status-dot" aria-hidden="true" />
          <span>
            {activeOrders.length} active · {factorySettings?.unitCode || 'AP-MUM-01'}
          </span>
        </div>
      </div>

      {/* Dark Navy/Black Hero Action Banner */}
      {(onNewOrder || canOpenProduction) && (
      <button
        type="button"
        className="cmd-hero-banner"
        onClick={() => (onNewOrder ? onNewOrder() : onNavigate('production'))}
      >
        <div className="cmd-hero-banner__left">
          <span className="cmd-hero-banner__plus" aria-hidden="true">
            {onNewOrder ? <Plus size={22} /> : <Factory size={22} />}
          </span>
          <div>
            <div className="cmd-hero-banner__title">
              {onNewOrder ? 'Enter a new order' : 'Open production floor board'}
            </div>
            <div className="cmd-hero-banner__desc">
              {onNewOrder
                ? 'Customer, items, quantity & due date in one flow.'
                : 'Move active orders through manufacturing stages.'}
            </div>
          </div>
        </div>
        <span className="cmd-hero-banner__arrow" aria-hidden="true">
          <ArrowRight size={17} />
        </span>
      </button>
      )}

      {/* 6-Card Compact KPI Strip */}
      <div className="kpi-grid-6">
        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Open orders</span>
            <span className="kpi-card__icon">
              <ClipboardList size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{activeOrders.length}</div>
          <div className="kpi-card__sub">{stages.length} stages</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>New / Queued</span>
            <span className="kpi-card__icon">
              <Layers size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{queuedOrders.length}</div>
          <div className="kpi-card__sub">{stages[0]?.name || 'Order Placed'}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>In packaging</span>
            <span className="kpi-card__icon">
              <Package size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{packagingOrders.length}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>High / Urgent</span>
            <span className="kpi-card__icon">
              <AlertTriangle size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{urgentOrders.length}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Due this week</span>
            <span className="kpi-card__icon">
              <Clock size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{dueSoonOrders.length}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Dispatched</span>
            <span className="kpi-card__icon">
              <CheckCircle2 size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{dispatchedOrders.length}</div>
        </div>
      </div>

      {/* Unified Production Flow Card with Segmented Bar */}
      <div>
        <div className="ov-section-head">
          <span className="ov-section-label">Production Flow</span>
          {canOpenProduction && (
            <button type="button" className="ov-section-link" onClick={() => onNavigate('production')}>
              <span>Production Board</span>
              <ArrowRight size={13} />
            </button>
          )}
        </div>

        <div className="ov-flow-card ov-flow-card--expanded">
          <div className="ov-flow-grid">
            {stageCounts.map((stage, idx) => (
              <button
                key={stage.id}
                type="button"
                className={`ov-flow-stage-card ${
                  stage.count > 0 ? 'ov-flow-stage-card--active' : ''
                }`}
                style={!canOpenProduction ? { cursor: 'default' } : undefined}
                onClick={() => {
                  if (canOpenProduction) onNavigate('production');
                }}
              >
                <div className="ov-flow-stage-card__top">
                  <span className="flow-node__num">{idx + 1}</span>
                  <span className="ov-flow-stage-card__name">{stage.name}</span>
                  {idx < stageCounts.length - 1 && (
                    <ArrowRight size={13} className="ov-flow-stage-card__arrow" aria-hidden="true" />
                  )}
                </div>
                <div className="ov-flow-stage-card__count">
                  <strong>{stage.count}</strong>
                  <span>{stage.count === 1 ? 'order' : 'orders'}</span>
                </div>
              </button>
            ))}
          </div>

          <div className="ov-segmented-bar" aria-label="Order distribution across stages">
            {stageCounts
              .filter((s) => s.count > 0)
              .map((s) => (
                <div
                  key={s.id}
                  title={`${s.name}: ${s.count}`}
                  style={{
                    width: `${(s.count / totalCountForBar) * 100}%`,
                    backgroundColor: s.color,
                  }}
                />
              ))}
          </div>
        </div>
      </div>

      {/* Visual Row 1: Attention Decisions + Circular Order Progress Rings */}
      <div className="ov-visual-2col">
        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Attention · {attentionOrders.length}</span>
            {canOpenOrders && (
              <button type="button" className="ov-section-link" onClick={() => onNavigate('orders')}>
                <span>All orders</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="ov-card">
            {attentionOrders.length === 0 ? (
              <div className="ui-empty" style={{ padding: '24px 12px' }}>
                <div className="ui-empty__title">All clear</div>
              </div>
            ) : (
              attentionOrders.map((order) => {
                const init = order.customerName
                  .split(' ')
                  .map((w) => w[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <button
                    key={order.id}
                    type="button"
                    className="ov-list-row"
                    onClick={() => onSelectOrder(order)}
                  >
                    <div className="ov-list-row__left">
                      <span className="ov-avatar-tile">{init}</span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--color-ink-primary)' }}>
                          {order.customerName}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          Order No. {order.id} · {order.title}
                        </div>
                      </div>
                    </div>
                    <Badge tone={order.priority === 'Urgent' ? 'danger' : 'warning'}>
                      {order.priority}
                    </Badge>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Active Floor Progress</span>
            {canOpenProduction && (
              <button type="button" className="ov-section-link" onClick={() => onNavigate('production')}>
                <span>Floor board</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="ov-card">
            {activeOrders.length === 0 ? (
              <div className="ui-empty" style={{ padding: '24px 12px' }}>
                <div className="ui-empty__title">No active orders on the floor</div>
              </div>
            ) : (
              activeOrders.slice(0, 4).map((order, i) => {
              const idx = Math.max(
                0,
                stages.findIndex((s) => s.id === order.stageId)
              );
              const pct = Math.round(((idx + 1) / Math.max(1, stages.length)) * 100);
              const stg = stages[idx];
              const ringColor = i % 2 === 0 ? '#0b5ed7' : '#0b162c';
              return (
                <button
                  key={order.id}
                  type="button"
                  className="ov-list-row"
                  onClick={() => onSelectOrder(order)}
                >
                  <div className="ov-list-row__left">
                    <RingProgress percent={pct} color={ringColor} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--color-ink-primary)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span>{order.customerName}</span>
                        {order.orderKind === 'event' && (
                          <Badge tone="blue">
                            Event · {Number(order.teamCount) || order.teams?.length || 0}T
                          </Badge>
                        )}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                        Order No. {order.id} · {order.title} · {stg?.name}
                      </div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                      Qty {order.totalQty}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                      Due {order.dueDate}
                    </div>
                  </div>
                </button>
              );
            })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
