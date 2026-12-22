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
  onNewOrder,
  searchQuery,
}) {
  const isAdmin = user?.role === 'admin';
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
      <button
        type="button"
        className="cmd-hero-banner"
        onClick={() => (isAdmin && onNewOrder ? onNewOrder() : onNavigate('production'))}
      >
        <div className="cmd-hero-banner__left">
          <span className="cmd-hero-banner__plus" aria-hidden="true">
            {isAdmin ? <Plus size={22} /> : <Factory size={22} />}
          </span>
          <div>
            <div className="cmd-hero-banner__title">
              {isAdmin ? 'Enter a new order' : 'Open production floor board'}
            </div>
            <div className="cmd-hero-banner__desc">
              {isAdmin
                ? 'Customer, items, quantity & due date in one flow.'
                : 'Move active orders through manufacturing stages.'}
            </div>
          </div>
        </div>
        <span className="cmd-hero-banner__arrow" aria-hidden="true">
          <ArrowRight size={17} />
        </span>
      </button>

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
          <button type="button" className="ov-section-link" onClick={() => onNavigate('production')}>
            <span>Production Board</span>
            <ArrowRight size={13} />
          </button>
        </div>

        <div className="ov-flow-card">
          <div className="ov-flow-row">
            {stageCounts.map((stage, idx) => (
              <React.Fragment key={stage.id}>
                <button
                  type="button"
                  className="ov-flow-item"
                  onClick={() => onNavigate('production')}
                >
                  <div className="ov-flow-item__head">
                    <span className="flow-node__num">{idx + 1}</span>
                    <span>{stage.name}</span>
                  </div>
                  <div className="ov-flow-item__count">
                    {stage.count}
                    <span>{stage.count === 1 ? 'order' : 'orders'}</span>
                  </div>
                </button>
                {idx < stageCounts.length - 1 && (
                  <ArrowRight size={14} className="flow-arrow" aria-hidden="true" />
                )}
              </React.Fragment>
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
            <button type="button" className="ov-section-link" onClick={() => onNavigate('orders')}>
              <span>All orders</span>
              <ArrowRight size={13} />
            </button>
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
            <button type="button" className="ov-section-link" onClick={() => onNavigate('production')}>
              <span>Floor board</span>
              <ArrowRight size={13} />
            </button>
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
                      <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--color-ink-primary)' }}>
                        {order.customerName}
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

      {/* Visual Row 2: Stage Column Chart + Top Customers + Team */}
      <div className="ov-visual-3col">
        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Orders by Stage</span>
            {isAdmin && (
              <button type="button" className="ov-section-link" onClick={() => onNavigate('reports')}>
                <span>Reports</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="ov-card">
            <div className="ov-vchart">
              {stageCounts.map((s) => {
                const hPct = s.count === 0 ? 6 : Math.max(16, Math.round((s.count / maxStageCount) * 100));
                return (
                  <div key={s.id} className="ov-vbar-col" title={`${s.name}: ${s.count} orders`}>
                    <div className="ov-vbar-track">
                      <div
                        className="ov-vbar-fill"
                        style={{
                          height: `${hPct}%`,
                          backgroundColor: s.count === 0 ? '#dbeafe' : s.color,
                        }}
                      />
                    </div>
                    <span className="ov-vbar-label">{s.name.slice(0, 5)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Top Customers</span>
            {isAdmin && (
              <button type="button" className="ov-section-link" onClick={() => onNavigate('customers')}>
                <span>Customers</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="ov-card">
            {customerSummary.length === 0 ? (
              <div className="ui-empty" style={{ padding: '20px 10px' }}>
                <div className="ui-empty__title">
                  {isAdmin ? 'No customer orders yet' : 'Admin visibility only'}
                </div>
              </div>
            ) : (
              customerSummary.map((c) => (
                <div key={c.id} className="bar-row">
                  <div className="bar-row__label">
                    <span>{c.name}</span>
                    <strong>
                      {c.orderCount} {c.orderCount === 1 ? 'order' : 'orders'}
                    </strong>
                  </div>
                  <div className="bar-row__track">
                    <div
                      className="bar-row__fill"
                      style={{ width: `${Math.round((c.orderCount / maxCustOrders) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Floor Team</span>
            {isAdmin && (
              <button type="button" className="ov-section-link" onClick={() => onNavigate('staff')}>
                <span>Staff</span>
                <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="ov-card">
            {staffList.length === 0 ? (
              <div className="ui-empty" style={{ padding: '20px 10px' }}>
                <div className="ui-empty__title">
                  {isAdmin ? 'No staff members yet' : 'Admin visibility only'}
                </div>
              </div>
            ) : (
              staffList.slice(0, 4).map((stf) => {
                const count = orders.filter((o) => o.assignedStaffId === stf.id).length;
                const init = stf.name
                  .split(' ')
                  .map((p) => p[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                return (
                  <div
                    key={stf.id}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span className="ov-avatar-tile" style={{ width: 32, height: 32, borderRadius: 99, fontSize: 11 }}>
                        {init}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>{stf.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>{stf.department}</div>
                      </div>
                    </div>
                    <Badge tone={count > 0 ? 'blue' : 'neutral'}>{count} orders</Badge>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Live Activity Feed */}
      {activityLog.length > 0 && (
        <div>
          <div className="ov-section-head">
            <span className="ov-section-label">Live Activity</span>
          </div>
          <div className="ov-card" style={{ gap: 10 }}>
            {activityLog.slice(0, 5).map((item) => {
              const linkedOrder = item.entityId
                ? orders.find((o) => o.id === item.entityId)
                : null;
              const timeStr = new Date(item.timestamp).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '6px 0',
                    borderBottom: '1px solid var(--color-border)',
                  }}
                >
                  <div style={{ fontSize: 13, color: 'var(--color-ink-primary)' }}>
                    <strong>{item.actor}</strong> · {item.message}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {linkedOrder && (
                      <button
                        type="button"
                        className="ov-section-link"
                        onClick={() => onSelectOrder(linkedOrder)}
                      >
                        View {linkedOrder.customerName} ({linkedOrder.id})
                      </button>
                    )}
                    <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>{timeStr}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
