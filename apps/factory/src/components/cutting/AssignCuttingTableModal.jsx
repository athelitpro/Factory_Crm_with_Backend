import React, { useState, useEffect } from 'react';
import { Check, AlertTriangle, Wrench, PauseCircle, Lock } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { CUTTING_TABLE_STATUSES } from '../../../../../shared/constants';

export function getTableStatusTone(status, isActive = true) {
  if (!isActive) return 'neutral';
  switch (status) {
    case CUTTING_TABLE_STATUSES.AVAILABLE:
      return 'success';
    case CUTTING_TABLE_STATUSES.OCCUPIED:
      return 'blue';
    case CUTTING_TABLE_STATUSES.PAUSED:
      return 'warning';
    case CUTTING_TABLE_STATUSES.MAINTENANCE:
      return 'danger';
    default:
      return 'neutral';
  }
}

export function AssignCuttingTableModal({
  open,
  order,
  cuttingTables = [],
  orders = [],
  isReassign = false,
  onClose,
  onConfirm,
}) {
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [confirmingReassign, setConfirmingReassign] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedTableId(null);
      setConfirmingReassign(false);
    }
  }, [open, order?.id]);

  if (!order) return null;

  const currentTable = cuttingTables.find((t) => t.id === order.cuttingTableId);
  const selectedTable = cuttingTables.find((t) => t.id === selectedTableId);
  const availableTables = cuttingTables.filter(
    (t) => t.isActive && t.status === CUTTING_TABLE_STATUSES.AVAILABLE && !t.assignedOrderId
  );

  const handlePrimaryAction = () => {
    if (!selectedTableId) return;
    if (isReassign && !confirmingReassign) {
      setConfirmingReassign(true);
      return;
    }
    onConfirm(order.id, selectedTableId);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isReassign ? 'Reassign Cutting Table' : 'Assign Cutting Table'}
      size="md"
      footer={
        <>
          {confirmingReassign ? (
            <>
              <Button variant="secondary" onClick={() => setConfirmingReassign(false)}>
                Back
              </Button>
              <Button variant="primary" onClick={handlePrimaryAction}>
                Confirm Reassignment
              </Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!selectedTableId}
                onClick={handlePrimaryAction}
              >
                {isReassign ? 'Continue to Confirm' : 'Assign to Table'}
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="crm-stack" style={{ gap: 14 }}>
        {/* Order Summary — Party Name Primary */}
        <div
          style={{
            padding: '12px 14px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-bg-muted)',
            border: '1px solid var(--color-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-ink-primary)' }}>
              {order.customerName}
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)', marginTop: 2 }}>
              Order No. {order.id}
              {order.billNo ? ` · Bill ${order.billNo}` : ''} · {order.title}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <Badge tone="blue">{order.totalQty} pcs</Badge>
            {currentTable && (
              <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)', marginTop: 4 }}>
                Current: <strong>{currentTable.name}</strong>
              </div>
            )}
          </div>
        </div>

        {confirmingReassign && selectedTable ? (
          <div className="ui-alert ui-alert--info" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
              <AlertTriangle size={16} />
              <span>Confirm Table Reassignment</span>
            </div>
            <div style={{ fontSize: 13 }}>
              Move <strong>{order.customerName}</strong> (Order No. {order.id}) from{' '}
              <strong>{currentTable?.name || 'current table'}</strong> to{' '}
              <strong>{selectedTable.name}</strong>?
            </div>
            <div style={{ fontSize: 12, color: 'var(--color-ink-secondary)' }}>
              {currentTable?.name || 'The previous table'} will immediately become Available.
            </div>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="ui-field__label">
                Select an Available Table ({availableTables.length} available)
              </span>
              <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                1 order per table
              </span>
            </div>

            {availableTables.length === 0 && (
              <div className="ui-alert ui-alert--error">
                All cutting tables are currently occupied, paused, or under maintenance. Complete or
                release a table before assigning a new order.
              </div>
            )}

            <div className="ct-select-grid">
              {cuttingTables.map((table) => {
                const isAvailable =
                  table.isActive &&
                  table.status === CUTTING_TABLE_STATUSES.AVAILABLE &&
                  !table.assignedOrderId;
                const isSelected = selectedTableId === table.id;
                const occupyingOrder = table.assignedOrderId
                  ? orders.find((o) => o.id === table.assignedOrderId)
                  : null;

                return (
                  <button
                    key={table.id}
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => setSelectedTableId(table.id)}
                    className={`ct-select-card ${isSelected ? 'ct-select-card--selected' : ''} ${
                      !isAvailable ? 'ct-select-card--disabled' : ''
                    }`}
                  >
                    <div className="ct-select-card__top">
                      <span className="ct-select-card__name">{table.name}</span>
                      <Badge tone={getTableStatusTone(table.status, table.isActive)}>
                        {!table.isActive ? 'Inactive' : table.status}
                      </Badge>
                    </div>

                    <div className="ct-select-card__body">
                      {isAvailable ? (
                        <span style={{ color: 'var(--color-success-ink)', fontSize: 12, fontWeight: 500 }}>
                          {isSelected ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Check size={13} /> Selected
                            </span>
                          ) : (
                            'Ready for assignment'
                          )}
                        </span>
                      ) : !table.isActive ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                          <Lock size={12} /> Table deactivated
                        </span>
                      ) : table.status === CUTTING_TABLE_STATUSES.MAINTENANCE ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                          <Wrench size={12} /> Under maintenance
                        </span>
                      ) : occupyingOrder ? (
                        <div style={{ fontSize: 12, textAlign: 'left' }}>
                          <div style={{ fontWeight: 600, color: 'var(--color-ink-primary)' }}>
                            {occupyingOrder.customerName}
                          </div>
                          <div style={{ color: 'var(--color-ink-muted)' }}>
                            Order No. {occupyingOrder.id}
                            {table.status === CUTTING_TABLE_STATUSES.PAUSED && (
                              <span style={{ marginLeft: 6, display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                                <PauseCircle size={11} /> Paused
                              </span>
                            )}
                          </div>
                        </div>
                      ) : (
                        <span style={{ fontSize: 12 }}>Unavailable</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
