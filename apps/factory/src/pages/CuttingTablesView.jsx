import React, { useState } from 'react';
import {
  Scissors,
  Play,
  Pause,
  CheckCircle2,
  ArrowLeftRight,
  Wrench,
  Layers,
  ArrowRight,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import {
  AssignCuttingTableModal,
  getTableStatusTone,
} from '../components/cutting/AssignCuttingTableModal';
import {
  CUTTING_TABLE_STATUSES,
  CUTTING_PROGRESS_STATUSES,
} from '../../../../shared/constants';
import {
  getCuttingStageId,
  hasClientPermission,
  canClientApproveStage,
  matchesOrderSearch,
  formatDateTime,
} from '../services/crmRepository';

function getCuttingProgressTone(status) {
  switch (status) {
    case CUTTING_PROGRESS_STATUSES.IN_PROGRESS:
      return 'blue';
    case CUTTING_PROGRESS_STATUSES.PAUSED:
      return 'warning';
    case CUTTING_PROGRESS_STATUSES.COMPLETED:
      return 'success';
    default:
      return 'neutral';
  }
}

export function CuttingTablesView({
  cuttingTables = [],
  orders = [],
  stages = [],
  customers = [],
  userRole = 'staff',
  permissions = [],
  approvalScopeMode = 'assigned_stages',
  approvedStageIds = [],
  searchQuery = '',
  onSelectOrder,
  onStartCutting,
  onPauseCutting,
  onResumeCutting,
  onCompleteCutting,
  onReassignTable,
  onNavigate,
  canNavigateTo,
}) {
  const [statusFilter, setStatusFilter] = useState('All');
  const [reassignOrder, setReassignOrder] = useState(null);
  const [busyOrderId, setBusyOrderId] = useState('');

  const cuttingStageId = getCuttingStageId(stages);
  const canApproveCutting = canClientApproveStage(
    userRole,
    approvalScopeMode,
    approvedStageIds,
    cuttingStageId
  );
  const canStart = hasClientPermission(userRole, permissions, 'cutting.start') && canApproveCutting;
  const canPause = hasClientPermission(userRole, permissions, 'cutting.pause') && canApproveCutting;
  const canResume = hasClientPermission(userRole, permissions, 'cutting.resume') && canApproveCutting;
  const canComplete = hasClientPermission(userRole, permissions, 'cutting.complete') && canApproveCutting;
  const canAssign = hasClientPermission(userRole, permissions, 'cutting.assign') && canApproveCutting;
  const canOpenCollectionLine = canNavigateTo ? canNavigateTo('collection-line') : Boolean(onNavigate);

  const runTableAction = async (orderId, fn, ...args) => {
    if (!fn || busyOrderId) return;
    setBusyOrderId(orderId);
    try {
      await fn(orderId, ...args);
    } finally {
      setBusyOrderId('');
    }
  };

  const activeTables = cuttingTables.filter((t) => t.isActive);
  const collectionLineCount = orders.filter(
    (o) => o.stageId === cuttingStageId && !o.cuttingTableId
  ).length;

  const totalCount = activeTables.length;
  const availableCount = activeTables.filter(
    (t) => t.status === CUTTING_TABLE_STATUSES.AVAILABLE
  ).length;
  const occupiedCount = activeTables.filter(
    (t) => t.status === CUTTING_TABLE_STATUSES.OCCUPIED
  ).length;
  const pausedCount = activeTables.filter(
    (t) => t.status === CUTTING_TABLE_STATUSES.PAUSED
  ).length;
  const maintenanceCount = activeTables.filter(
    (t) => t.status === CUTTING_TABLE_STATUSES.MAINTENANCE
  ).length;

  const filteredTables = activeTables.filter((table) => {
    if (statusFilter !== 'All' && table.status !== statusFilter) return false;
    if (searchQuery && searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const order = table.assignedOrderId
        ? orders.find((o) => o.id === table.assignedOrderId)
        : null;
      const tableMatch = table.name.toLowerCase().includes(q);
      const orderMatch = order ? matchesOrderSearch(order, searchQuery, customers) : false;
      return tableMatch || orderMatch;
    }
    return true;
  });

  const filterTabs = [
    { key: 'All', label: `All (${totalCount})` },
    { key: CUTTING_TABLE_STATUSES.AVAILABLE, label: `Available (${availableCount})` },
    { key: CUTTING_TABLE_STATUSES.OCCUPIED, label: `Occupied (${occupiedCount})` },
    { key: CUTTING_TABLE_STATUSES.PAUSED, label: `Paused (${pausedCount})` },
    { key: CUTTING_TABLE_STATUSES.MAINTENANCE, label: `Maintenance (${maintenanceCount})` },
  ];

  return (
    <div className="crm-stack">
      {/* Header */}
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Cutting Tables</h1>
          <p className="cmd-subtitle">
            Live table allocation and cutting progress across the factory floor.
          </p>
        </div>
        {onNavigate && canOpenCollectionLine && (
          <Button
            variant={collectionLineCount > 0 ? 'primary' : 'secondary'}
            size="md"
            onClick={() => onNavigate('collection-line')}
          >
            <Layers size={15} />
            <span>Collection Line ({collectionLineCount})</span>
            <ArrowRight size={14} />
          </Button>
        )}
      </div>

      {/* Quick Operational Overview */}
      <div className="kpi-grid-5">
        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Total Tables</span>
            <span className="kpi-card__icon">
              <Scissors size={14} />
            </span>
          </div>
          <div className="kpi-card__value">{totalCount}</div>
          <div className="kpi-card__sub">Active floor tables</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Available</span>
          </div>
          <div className="kpi-card__value" style={{ color: 'var(--color-success-ink)' }}>
            {availableCount}
          </div>
          <div className="kpi-card__sub">Ready for assignment</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Occupied</span>
          </div>
          <div className="kpi-card__value" style={{ color: 'var(--color-blue-primary)' }}>
            {occupiedCount}
          </div>
          <div className="kpi-card__sub">Processing orders</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Paused</span>
          </div>
          <div className="kpi-card__value" style={{ color: 'var(--color-warning-ink)' }}>
            {pausedCount}
          </div>
          <div className="kpi-card__sub">Order remains assigned</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-card__top">
            <span>Maintenance</span>
          </div>
          <div className="kpi-card__value" style={{ color: 'var(--color-danger-ink)' }}>
            {maintenanceCount}
          </div>
          <div className="kpi-card__sub">Unavailable</div>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="ord-toolbar">
        <div className="ord-pill-tabs" role="tablist" aria-label="Table status filter" style={{ flexWrap: 'wrap' }}>
          {filterTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.key}
              className={`ord-pill-tab ${statusFilter === tab.key ? 'ord-pill-tab--active' : ''}`}
              onClick={() => setStatusFilter(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Cutting Table Cards Grid */}
      {filteredTables.length === 0 ? (
        <div className="ov-card">
          <div className="ui-empty">
            <div className="ui-empty__title">No matching cutting tables</div>
            <div className="ui-empty__desc">
              Adjust your status filter or search query to view tables.
            </div>
          </div>
        </div>
      ) : (
        <div className="ct-grid">
          {filteredTables.map((table) => {
            const assignedOrder = table.assignedOrderId
              ? orders.find((o) => o.id === table.assignedOrderId)
              : null;
            const cuttingStatus =
              assignedOrder?.cuttingStatus || CUTTING_PROGRESS_STATUSES.PENDING;
            const isAvailable =
              table.status === CUTTING_TABLE_STATUSES.AVAILABLE && !assignedOrder;
            const isMaintenance = table.status === CUTTING_TABLE_STATUSES.MAINTENANCE;
            const isPaused =
              table.status === CUTTING_TABLE_STATUSES.PAUSED ||
              cuttingStatus === CUTTING_PROGRESS_STATUSES.PAUSED;
            const isInProgress = cuttingStatus === CUTTING_PROGRESS_STATUSES.IN_PROGRESS;

            return (
              <div
                key={table.id}
                className={`ct-card ct-card--${table.status.toLowerCase()}`}
              >
                {/* Card Header: Table Number + Table Status */}
                <div className="ct-card__header">
                  <div className="ct-card__title-wrap">
                    <span className="ct-card__icon" aria-hidden="true">
                      <Scissors size={15} />
                    </span>
                    <h2 className="ct-card__name">{table.name}</h2>
                  </div>
                  <Badge tone={getTableStatusTone(table.status, table.isActive)}>
                    {table.status}
                  </Badge>
                </div>

                {/* Card Body */}
                {assignedOrder ? (
                  <div className="ct-card__body">
                    <button
                      type="button"
                      className="ct-order-link"
                      onClick={() => onSelectOrder?.(assignedOrder)}
                    >
                      <div className="ct-party-name">{assignedOrder.customerName}</div>
                      <div className="ct-order-no">Order No. {assignedOrder.id}</div>
                    </button>

                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--color-ink-primary)' }}>
                      {assignedOrder.title} · {assignedOrder.totalQty} pcs
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <Badge tone={getCuttingProgressTone(cuttingStatus)}>
                        {cuttingStatus}
                      </Badge>
                      <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                        {(table.startedAt || assignedOrder.cuttingStartedAt)
                          ? `Started ${formatDateTime(table.startedAt || assignedOrder.cuttingStartedAt)}`
                          : `Assigned ${formatDateTime(table.assignedAt || assignedOrder.cuttingAssignedAt)}`}
                      </span>
                    </div>

                    {/* Progress Controls */}
                    <div className="ct-card__actions">
                      {!isInProgress && !isPaused && canStart && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyOrderId === assignedOrder.id}
                          onClick={() => runTableAction(assignedOrder.id, onStartCutting)}
                        >
                          <Play size={13} />
                          <span>Start Cutting</span>
                        </Button>
                      )}

                      {isInProgress && !isPaused && canPause && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyOrderId === assignedOrder.id}
                          onClick={() => runTableAction(assignedOrder.id, onPauseCutting)}
                        >
                          <Pause size={13} />
                          <span>Pause Cutting</span>
                        </Button>
                      )}

                      {isPaused && canResume && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyOrderId === assignedOrder.id}
                          onClick={() => runTableAction(assignedOrder.id, onResumeCutting)}
                        >
                          <Play size={13} />
                          <span>Resume Cutting</span>
                        </Button>
                      )}

                      {(isInProgress || isPaused) && canComplete && (
                        <Button
                          variant="dark"
                          size="sm"
                          disabled={busyOrderId === assignedOrder.id}
                          onClick={() => runTableAction(assignedOrder.id, onCompleteCutting)}
                        >
                          <CheckCircle2 size={13} />
                          <span>Complete Cutting</span>
                        </Button>
                      )}

                      {canAssign && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyOrderId === assignedOrder.id}
                          onClick={() => setReassignOrder(assignedOrder)}
                        >
                          <ArrowLeftRight size={13} />
                          <span>Reassign Table</span>
                        </Button>
                      )}
                    </div>
                  </div>
                ) : isMaintenance ? (
                  <div className="ct-card__empty">
                    <Wrench size={20} color="var(--color-danger-ink)" />
                    <div className="ct-card__empty-title">Under Maintenance</div>
                    <div className="ct-card__empty-desc">
                      Table is temporarily unavailable for order assignment.
                    </div>
                  </div>
                ) : (
                  <div className="ct-card__empty">
                    <div className="ct-card__empty-title">Available</div>
                    <div className="ct-card__empty-desc">
                      {collectionLineCount > 0
                        ? `${collectionLineCount} ${collectionLineCount === 1 ? 'order' : 'orders'} waiting in Collection Line.`
                        : 'No active order assigned.'}
                    </div>
                    {isAvailable && collectionLineCount > 0 && onNavigate && canOpenCollectionLine && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => onNavigate('collection-line')}
                      >
                        <span>Assign from Collection Line</span>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <AssignCuttingTableModal
        open={Boolean(reassignOrder) && canAssign}
        order={reassignOrder}
        cuttingTables={cuttingTables}
        orders={orders}
        isReassign={true}
        onClose={() => {
          if (!busyOrderId) setReassignOrder(null);
        }}
        onConfirm={async (orderId, newTableId) => {
          await runTableAction(orderId, onReassignTable, newTableId);
          setReassignOrder(null);
        }}
      />
    </div>
  );
}
