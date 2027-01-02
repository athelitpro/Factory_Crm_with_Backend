import React, { useState } from 'react';
import { Plus, Search, LayoutGrid, List } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { StageProgress } from '../components/ui/StageProgress';
import { isCuttingStage, matchesOrderSearch, safeMediaUrl } from '../services/crmRepository';

export function ProductionView({
  user,
  orders = [],
  stages = [],
  customers = [],
  staffList = [],
  cuttingTables = [],
  searchQuery = '',
  onSearchChange,
  onSelectOrder,
  onNewOrderPage,
}) {
  const [stageFilter, setStageFilter] = useState('all');
  const [viewMode, setViewMode] = useState('board'); // 'board' | 'list'

  const isAdmin = user?.role === 'admin';
  const lastStageId = stages[stages.length - 1]?.id;

  const filtered = orders.filter((o) => {
    if (stageFilter !== 'all' && o.stageId !== stageFilter) return false;
    return matchesOrderSearch(o, searchQuery, customers);
  });

  const openOrdersCount = orders.filter((o) => o.stageId !== lastStageId).length;
  const visibleStages =
    stageFilter === 'all' ? stages : stages.filter((s) => s.id === stageFilter);

  return (
    <div className="crm-stack">
      {/* Header */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Production Board</h1>
          <p className="cmd-subtitle">
            {openOrdersCount} open {openOrdersCount === 1 ? 'order' : 'orders'} · Each order sits
            under its current production stage. Click any card to manage.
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

      {/* Toolbar: Search + Stage Filter Pills + View Toggle */}
      <div className="ord-toolbar">
        <div className="ord-toolbar__left">
          <div style={{ width: 240 }}>
            <Input
              id="production-search"
              size="sm"
              icon={Search}
              placeholder="Search party name, order no., or phone..."
              value={searchQuery}
              onChange={(e) => onSearchChange?.(e.target.value)}
            />
          </div>

          <div
            className="ord-pill-tabs"
            role="tablist"
            aria-label="Stage filter"
            style={{ flexWrap: 'wrap' }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={stageFilter === 'all'}
              className={`ord-pill-tab ${stageFilter === 'all' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStageFilter('all')}
            >
              All ({orders.length})
            </button>
            {stages
              .filter((s) => orders.some((o) => o.stageId === s.id))
              .map((stage) => {
                const count = orders.filter((o) => o.stageId === stage.id).length;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    role="tab"
                    aria-selected={stageFilter === stage.id}
                    className={`ord-pill-tab ${
                      stageFilter === stage.id ? 'ord-pill-tab--active' : ''
                    }`}
                    onClick={() => setStageFilter(stage.id)}
                  >
                    {stage.name} ({count})
                  </button>
                );
              })}
          </div>
        </div>

        <div className="ord-view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={`ord-view-btn ${viewMode === 'board' ? 'ord-view-btn--active' : ''}`}
            onClick={() => setViewMode('board')}
            aria-label="Board view"
            title="Board view"
          >
            <LayoutGrid size={15} />
          </button>
          <button
            type="button"
            className={`ord-view-btn ${viewMode === 'list' ? 'ord-view-btn--active' : ''}`}
            onClick={() => setViewMode('list')}
            aria-label="List view"
            title="List view"
          >
            <List size={15} />
          </button>
        </div>
      </div>

      {viewMode === 'board' ? (
        <div className="ord-board-grid">
          {visibleStages.map((stage) => {
            const sIdx = stages.findIndex((st) => st.id === stage.id);
            const stageOrders = filtered.filter((o) => o.stageId === stage.id);

            return (
              <section key={stage.id} className="ord-col">
                <div className="ord-col__header">
                  <div>
                    <div className="ord-col__title">{stage.name}</div>
                    <div className="ord-col__sub">{stage.description}</div>
                  </div>
                  <span className="ord-col__count">{stageOrders.length}</span>
                </div>

                {stageOrders.length === 0 ? (
                  <div
                    style={{
                      padding: '16px 10px',
                      textAlign: 'center',
                      fontSize: 12,
                      color: 'var(--color-ink-muted)',
                      border: '1px dashed var(--color-border-strong)',
                      borderRadius: 12,
                    }}
                  >
                    No orders
                  </div>
                ) : (
                  stageOrders.map((order) => {
                    const custInit = (order.customerName || 'C')
                      .split(' ')
                      .map((w) => w[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase();
                    const inCutting = isCuttingStage(stage);
                    const assignedTable = order.cuttingTableId
                      ? cuttingTables.find((t) => t.id === order.cuttingTableId)
                      : null;
                    const safeThumbUrl = safeMediaUrl(order.designImage);

                    return (
                      <button
                        key={order.id}
                        type="button"
                        className="ord-card"
                        onClick={() => onSelectOrder(order)}
                      >
                        <div className="ord-card__identity">
                          <span
                            className="ord-card__thumb"
                            aria-hidden="true"
                            style={{ overflow: 'hidden' }}
                          >
                            {safeThumbUrl ? (
                              <img
                                src={safeThumbUrl}
                                alt=""
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                              />
                            ) : (
                              custInit
                            )}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="ord-card__cust">{order.customerName}</div>
                            <div className="ord-card__id">Order No. {order.id}</div>
                          </div>
                        </div>

                        <h3 className="ord-card__title">{order.title}</h3>

                        {/* Segmented Stage Bar */}
                        <div className="ord-seg-bar" aria-hidden="true">
                          {stages.map((st, i) => (
                            <span
                              key={st.id}
                              className={`ord-seg-bar__item ${
                                i <= sIdx ? 'ord-seg-bar__item--filled' : ''
                              }`}
                            />
                          ))}
                        </div>

                        <div className="ord-card__meta">
                          {inCutting
                            ? assignedTable
                              ? `${assignedTable.name} · ${order.cuttingStatus || 'Pending'}`
                              : 'Waiting for cutting table'
                            : `${order.totalQty} pcs · ${order.productType || 'T-shirt'}`}
                        </div>

                        <div className="ord-card__badges">
                          {order.orderKind === 'event' && (
                            <Badge tone="blue">
                              Event · {Number(order.teamCount) || order.teams?.length || 0}T
                            </Badge>
                          )}
                          <Badge
                            tone={
                              order.priority === 'Urgent'
                                ? 'danger'
                                : order.priority === 'High'
                                ? 'warning'
                                : 'neutral'
                            }
                          >
                            {order.priority}
                          </Badge>
                          <Badge tone="blue">Due {order.dueDate}</Badge>
                        </div>
                      </button>
                    );
                  })
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <Card noPadding>
          {filtered.length === 0 ? (
            <div className="ui-empty">
              <div className="ui-empty__title">No orders found</div>
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Party & Order No.</th>
                    <th>Product</th>
                    <th>Qty</th>
                    <th>Due Date</th>
                    <th>Production Progress</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((order) => (
                    <tr
                      key={order.id}
                      className="ui-table__row--clickable"
                      onClick={() => onSelectOrder(order)}
                    >
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--color-ink-primary)', fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span>{order.customerName}</span>
                          {order.orderKind === 'event' && (
                            <Badge tone="blue">
                              Event · {Number(order.teamCount) || order.teams?.length || 0}T
                            </Badge>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          Order No. {order.id}
                          {order.billNo ? ` · ${order.billNo}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{order.title}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          {order.productType || 'T-shirt'}
                        </div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{order.totalQty}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{order.dueDate}</td>
                      <td style={{ minWidth: 190 }}>
                        <StageProgress stages={stages} currentStageId={order.stageId} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
