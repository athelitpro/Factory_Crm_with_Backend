import React, { useState } from 'react';
import { Plus, Search, LayoutGrid, List } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { StageProgress } from '../components/ui/StageProgress';
import { matchesOrderSearch, safeMediaUrl } from '../services/crmRepository';

export function OrdersView({
  user,
  orders,
  stages,
  customers = [],
  staffList,
  searchQuery,
  onSearchChange,
  onSelectOrder,
  onNewOrderPage,
}) {
  const [filterParty, setFilterParty] = useState('all'); // 'all' | party name
  const [viewMode, setViewMode] = useState('board'); // 'board' | 'list'

  const isAdmin = user?.role === 'admin';

  const partyNames = Array.from(
    new Set(orders.map((o) => o.customerName).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const filtered = orders.filter((o) => {
    if (filterParty !== 'all' && o.customerName !== filterParty) return false;
    return matchesOrderSearch(o, searchQuery, customers);
  });

  return (
    <div className="crm-stack">
      {/* Header Row */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Orders</h1>
          <p className="cmd-subtitle">
            {filtered.length} {filtered.length === 1 ? 'order' : 'orders'} · Each order moves together through stages.
          </p>
        </div>
        {isAdmin && onNewOrderPage && (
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

      {/* Filter & View Toggle Toolbar */}
      <div className="ord-toolbar">
        <div className="ord-toolbar__left">
          <div style={{ width: 230 }}>
            <Input
              id="orders-search"
              size="sm"
              icon={Search}
              placeholder="Search party name, order no., or phone..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
            />
          </div>

          <div className="ord-pill-tabs" role="tablist" aria-label="Party filter" style={{ flexWrap: 'wrap' }}>
            <button
              type="button"
              role="tab"
              aria-selected={filterParty === 'all'}
              className={`ord-pill-tab ${filterParty === 'all' ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setFilterParty('all')}
            >
              All Parties ({orders.length})
            </button>
            {partyNames.map((party) => {
              const count = orders.filter((o) => o.customerName === party).length;
              return (
                <button
                  key={party}
                  type="button"
                  role="tab"
                  aria-selected={filterParty === party}
                  className={`ord-pill-tab ${filterParty === party ? 'ord-pill-tab--active' : ''}`}
                  onClick={() => setFilterParty(party)}
                >
                  {party} ({count})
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
            aria-label="Table view"
            title="Table view"
          >
            <List size={15} />
          </button>
        </div>
      </div>

      {viewMode === 'board' ? (
        <div className="ord-board-grid">
          {stages.map((stage, sIdx) => {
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
                    const custInit = order.customerName
                      .split(' ')
                      .map((w) => w[0])
                      .join('')
                      .slice(0, 2)
                      .toUpperCase();
                    const safeThumbUrl = safeMediaUrl(order.designImage);

                    return (
                      <button
                        key={order.id}
                        type="button"
                        className="ord-card"
                        onClick={() => onSelectOrder(order)}
                      >
                        <div className="ord-card__identity">
                          <span className="ord-card__thumb" aria-hidden="true" style={{ overflow: 'hidden' }}>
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
                          {order.totalQty} pcs · {order.productType || 'T-shirt'}
                        </div>

                        <div className="ord-card__badges">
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
                    <th>Designer / Master</th>
                    <th>Quantity</th>
                    <th>Delivery Date</th>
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
                        <div style={{ fontWeight: 700, color: 'var(--color-ink-primary)', fontSize: 14 }}>
                          {order.customerName}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          Order No. {order.id}{order.billNo ? ` · Bill: ${order.billNo}` : ''}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{order.title}</div>
                        <div style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                          {order.productType || 'T-shirt'}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: 12.5 }}>{order.designer || '—'}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                          Cut: {order.cuttingMaster || '—'}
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
