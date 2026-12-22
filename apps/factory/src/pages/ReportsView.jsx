import React from 'react';
import { Card } from '../components/ui/Card';
import { Badge } from '../components/ui/Badge';

export function ReportsView({ orders, stages, customers, staffList }) {
  const totalOrders = orders.length;
  const lastStageId = stages[stages.length - 1]?.id;
  const activeCount = orders.filter((o) => o.stageId !== lastStageId).length;
  const dispatchedCount = orders.filter((o) => o.stageId === lastStageId).length;
  const urgentCount = orders.filter((o) => o.priority === 'Urgent' || o.priority === 'High').length;

  const maxStageOrders = Math.max(
    1,
    ...stages.map((s) => orders.filter((o) => o.stageId === s.id).length)
  );

  return (
    <div className="crm-stack">
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-card__top">Total Orders</div>
          <div className="kpi-card__value">{totalOrders}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-card__top">In Production</div>
          <div className="kpi-card__value">{activeCount}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-card__top">Dispatched</div>
          <div className="kpi-card__value">{dispatchedCount}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-card__top">High / Urgent</div>
          <div className="kpi-card__value">{urgentCount}</div>
        </div>
      </div>

      <div className="crm-two-col">
        <Card title="Orders by Manufacturing Stage">
          <div className="crm-stack" style={{ gap: 14 }}>
            {stages.map((stage, idx) => {
              const stageOrders = orders.filter((o) => o.stageId === stage.id);
              const widthPct = Math.round((stageOrders.length / maxStageOrders) * 100);
              return (
                <div key={stage.id} className="bar-row">
                  <div className="bar-row__label">
                    <span>
                      {idx + 1}. {stage.name}
                    </span>
                    <span style={{ color: 'var(--color-ink-secondary)' }}>
                      <strong>
                        {stageOrders.length} {stageOrders.length === 1 ? 'order' : 'orders'}
                      </strong>
                    </span>
                  </div>
                  <div className="bar-row__track">
                    <div className="bar-row__fill" style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="crm-stack">
          <Card title="Customer Order Summary">
            {customers.length === 0 ? (
              <div className="ui-empty" style={{ padding: '20px 12px' }}>
                <div className="ui-empty__title">No customer accounts</div>
              </div>
            ) : (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Orders</th>
                      <th>Total Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customers.map((c) => {
                      const cOrders = orders.filter((o) => o.customerId === c.id);
                      const cQty = cOrders.reduce((s, o) => s + (Number(o.totalQty) || 0), 0);
                      return (
                        <tr key={c.id}>
                          <td style={{ fontWeight: 600 }}>{c.name}</td>
                          <td>{cOrders.length}</td>
                          <td>{cQty.toLocaleString()}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Staff Workload">
            {staffList.length === 0 ? (
              <div className="ui-empty" style={{ padding: '20px 12px' }}>
                <div className="ui-empty__title">No staff accounts</div>
              </div>
            ) : (
              <div className="crm-stack" style={{ gap: 10 }}>
                {staffList.map((stf) => {
                  const count = orders.filter((o) => o.assignedStaffId === stf.id).length;
                  return (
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
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>{stf.department}</div>
                      </div>
                      <Badge tone={count > 0 ? 'blue' : 'neutral'}>{count} orders</Badge>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
