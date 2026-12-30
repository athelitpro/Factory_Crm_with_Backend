import React, { useState } from 'react';
import { Scissors, Clock, ArrowRight, Layers, Package } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { ProductTypeIcon } from '../components/ui/ProductTypeIcon';
import { AssignCuttingTableModal } from '../components/cutting/AssignCuttingTableModal';
import { CUTTING_TABLE_STATUSES } from '../../../../shared/constants';
import {
  getCuttingStageId,
  hasClientPermission,
  canClientApproveStage,
  matchesOrderSearch,
  formatDateTime,
} from '../services/crmRepository';

export function CollectionLineView({
  orders = [],
  stages = [],
  customers = [],
  cuttingTables = [],
  userRole = 'staff',
  permissions = [],
  approvalScopeMode = 'assigned_stages',
  approvedStageIds = [],
  searchQuery = '',
  onSelectOrder,
  onAssignTable,
  onNavigate,
  canNavigateTo,
}) {
  const [assignOrder, setAssignOrder] = useState(null);
  const [assigning, setAssigning] = useState(false);
  const cuttingStageId = getCuttingStageId(stages);
  const canApproveCutting = canClientApproveStage(
    userRole,
    approvalScopeMode,
    approvedStageIds,
    cuttingStageId
  );
  const canAssignTable =
    hasClientPermission(userRole, permissions, 'cutting.assign') && canApproveCutting;
  const canOpenCuttingTables = canNavigateTo ? canNavigateTo('cutting-tables') : Boolean(onNavigate);
  const unassignedCuttingOrders = orders.filter(
    (o) =>
      o.stageId === cuttingStageId &&
      !o.cuttingTableId &&
      matchesOrderSearch(o, searchQuery, customers)
  );

  const availableTablesCount = cuttingTables.filter(
    (t) => t.isActive && t.status === CUTTING_TABLE_STATUSES.AVAILABLE && !t.assignedOrderId
  ).length;

  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Collection Line</h1>
          <p className="cmd-subtitle">
            Orders in the Cutting stage waiting for cutting table assignment.
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Badge tone={availableTablesCount > 0 ? 'success' : 'warning'}>
            {availableTablesCount} {availableTablesCount === 1 ? 'table' : 'tables'} available
          </Badge>
          {onNavigate && canOpenCuttingTables && (
            <Button variant="secondary" size="md" onClick={() => onNavigate('cutting-tables')}>
              <Scissors size={15} />
              <span>Cutting Tables</span>
              <ArrowRight size={14} />
            </Button>
          )}
        </div>
      </div>

      {unassignedCuttingOrders.length === 0 ? (
        <Card>
          <div className="ui-empty">
            <Layers size={28} style={{ color: 'var(--color-ink-muted)', marginBottom: 8 }} />
            <div className="ui-empty__title">Collection Line is clear</div>
            <div className="ui-empty__desc">
              {searchQuery
                ? 'No unassigned Cutting-stage orders match your search.'
                : 'All orders in the Cutting stage are currently assigned to cutting tables.'}
            </div>
            {onNavigate && canOpenCuttingTables && (
              <div style={{ marginTop: 14 }}>
                <Button variant="primary" size="sm" onClick={() => onNavigate('cutting-tables')}>
                  View Cutting Tables
                </Button>
              </div>
            )}
          </div>
        </Card>
      ) : (
        <Card noPadding>
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Party / Order No.</th>
                  <th>Product</th>
                  <th>Quantity</th>
                  <th>Added to Collection Line</th>
                  <th>Cutting Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {unassignedCuttingOrders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => onSelectOrder?.(order)}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--color-ink-primary)' }}>
                          {order.customerName}
                        </div>
                        <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                          Order No. {order.id}
                          {order.billNo ? ` · ${order.billNo}` : ''}
                        </div>
                      </button>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                        <ProductTypeIcon type={order.productType || 'T-shirt'} size={14} />
                        <span>{order.title}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--color-ink-muted)', marginTop: 2 }}>
                        {order.productType || 'Garment'} · Due {order.dueDate}
                      </div>
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700 }}>
                        <Package size={13} color="var(--color-ink-muted)" />
                        {order.totalQty} pcs
                      </span>
                    </td>
                    <td>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                        <Clock size={13} color="var(--color-ink-muted)" />
                        {formatDateTime(order.cuttingQueuedAt || order.updatedAt || order.createdAt)}
                      </span>
                    </td>
                    <td>
                      <Badge tone="neutral">{order.cuttingStatus || 'Pending'}</Badge>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {canAssignTable ? (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={assigning}
                          onClick={() => setAssignOrder(order)}
                        >
                          <Scissors size={14} />
                          <span>Assign Cutting Table</span>
                        </Button>
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <AssignCuttingTableModal
        open={Boolean(assignOrder) && canAssignTable}
        order={assignOrder}
        cuttingTables={cuttingTables}
        orders={orders}
        isReassign={false}
        onClose={() => {
          if (!assigning) setAssignOrder(null);
        }}
        onConfirm={async (orderId, tableId) => {
          if (assigning || !onAssignTable) return;
          setAssigning(true);
          try {
            await onAssignTable(orderId, tableId);
            setAssignOrder(null);
          } finally {
            setAssigning(false);
          }
        }}
      />
    </div>
  );
}
