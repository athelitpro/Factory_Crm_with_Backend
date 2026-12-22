import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  RotateCcw,
  Plus,
  Pencil,
  Check,
  X,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Scissors,
  Wrench,
  Power,
  AlertCircle,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { CUTTING_TABLE_STATUSES } from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';
import { getTableStatusTone } from '../components/cutting/AssignCuttingTableModal';

export function SettingsView({
  user,
  factorySettings = {},
  garmentSizes = [],
  cuttingTables = [],
  onUpdateFactorySettings,
  onUpdateSizes,
  onResetSizes,
  onAddCuttingTable,
  onRenameCuttingTable,
  onToggleCuttingTableActive,
  onSetCuttingTableStatus,
}) {
  const isAdmin = user?.role === 'admin';

  const [factoryName, setFactoryName] = useState(factorySettings.factoryName || '');
  const [unitCode, setUnitCode] = useState(factorySettings.unitCode || '');
  const [dailyCapacity, setDailyCapacity] = useState(String(factorySettings.dailyCapacityUnits ?? 1200));
  const [leadDays, setLeadDays] = useState(String(factorySettings.defaultLeadTimeDays ?? 7));
  const [savedMsg, setSavedMsg] = useState('');
  const [factoryError, setFactoryError] = useState('');
  const [savingFactory, setSavingFactory] = useState(false);

  const [newSize, setNewSize] = useState('');
  const [sizeError, setSizeError] = useState('');
  const [savingSizes, setSavingSizes] = useState(false);
  const [editingSizeIdx, setEditingSizeIdx] = useState(null);
  const [editingSizeVal, setEditingSizeVal] = useState('');

  const [newTableName, setNewTableName] = useState('');
  const [tableError, setTableError] = useState('');
  const [savingTables, setSavingTables] = useState(false);
  const [editingTableId, setEditingTableId] = useState(null);
  const [editingTableName, setEditingTableName] = useState('');

  useEffect(() => {
    setFactoryName(factorySettings.factoryName || '');
    setUnitCode(factorySettings.unitCode || '');
    setDailyCapacity(String(factorySettings.dailyCapacityUnits ?? 1200));
    setLeadDays(String(factorySettings.defaultLeadTimeDays ?? 7));
  }, [
    factorySettings.factoryName,
    factorySettings.unitCode,
    factorySettings.dailyCapacityUnits,
    factorySettings.defaultLeadTimeDays,
  ]);

  const handleSaveFactory = async (e) => {
    e.preventDefault();
    if (savingFactory || !onUpdateFactorySettings) return;
    setFactoryError('');
    setSavedMsg('');
    setSavingFactory(true);
    try {
      await onUpdateFactorySettings({
        factoryName: factoryName.trim() || factorySettings.factoryName,
        unitCode: unitCode.trim() || factorySettings.unitCode,
        dailyCapacityUnits: parseInt(dailyCapacity, 10) || factorySettings.dailyCapacityUnits,
        defaultLeadTimeDays: parseInt(leadDays, 10) || factorySettings.defaultLeadTimeDays,
      });
      setSavedMsg('Factory settings updated.');
      setTimeout(() => setSavedMsg(''), 2500);
    } catch (err) {
      setFactoryError(extractFirebaseErrorMessage(err, 'Unable to update factory settings.'));
    } finally {
      setSavingFactory(false);
    }
  };

  const applySizesUpdate = async (nextSizes) => {
    if (savingSizes || !onUpdateSizes) return false;
    setSizeError('');
    setSavingSizes(true);
    try {
      await onUpdateSizes(nextSizes);
      return true;
    } catch (err) {
      setSizeError(extractFirebaseErrorMessage(err, 'Unable to update garment sizes.'));
      return false;
    } finally {
      setSavingSizes(false);
    }
  };

  const handleAddSize = async (e) => {
    e.preventDefault();
    const val = newSize.trim();
    if (!val) {
      setSizeError('Enter a size label (e.g. 48, XS, XL).');
      return;
    }
    if (garmentSizes.some((s) => s.toLowerCase() === val.toLowerCase())) {
      setSizeError(`Size "${val}" already exists.`);
      return;
    }
    const ok = await applySizesUpdate([...garmentSizes, val]);
    if (ok) setNewSize('');
  };

  const handleMoveSize = async (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= garmentSizes.length) return;
    const copy = [...garmentSizes];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    await applySizesUpdate(copy);
  };

  const handleSaveSizeEdit = async (idx) => {
    const val = editingSizeVal.trim();
    if (!val) return;
    if (garmentSizes.some((s, i) => i !== idx && s.toLowerCase() === val.toLowerCase())) {
      setSizeError(`Size "${val}" already exists.`);
      return;
    }
    const copy = [...garmentSizes];
    copy[idx] = val;
    const ok = await applySizesUpdate(copy);
    if (ok) {
      setEditingSizeIdx(null);
      setEditingSizeVal('');
    }
  };

  const handleDeleteSize = async (idx) => {
    if (garmentSizes.length <= 1) {
      setSizeError('At least 1 garment size is required.');
      return;
    }
    await applySizesUpdate(garmentSizes.filter((_, i) => i !== idx));
  };

  const handleResetDefaultSizes = async () => {
    if (savingSizes || !onResetSizes) return;
    setSizeError('');
    setSavingSizes(true);
    try {
      await onResetSizes();
    } catch (err) {
      setSizeError(extractFirebaseErrorMessage(err, 'Unable to reset garment sizes.'));
    } finally {
      setSavingSizes(false);
    }
  };

  const handleAddTable = async (e) => {
    e.preventDefault();
    if (savingTables) return;
    const val = newTableName.trim();
    if (!val) {
      setTableError('Enter a table name (e.g. Table 07).');
      return;
    }
    if (cuttingTables.some((t) => t.name.toLowerCase() === val.toLowerCase())) {
      setTableError(`"${val}" already exists.`);
      return;
    }
    setTableError('');
    setSavingTables(true);
    try {
      await onAddCuttingTable?.(val);
      setNewTableName('');
    } catch (err) {
      setTableError(extractFirebaseErrorMessage(err, 'Unable to add cutting table.'));
    } finally {
      setSavingTables(false);
    }
  };

  const handleSaveTableRename = async (tableId) => {
    if (savingTables) return;
    const val = editingTableName.trim();
    if (!val) return;
    if (cuttingTables.some((t) => t.id !== tableId && t.name.toLowerCase() === val.toLowerCase())) {
      setTableError(`"${val}" already exists.`);
      return;
    }
    setTableError('');
    setSavingTables(true);
    try {
      await onRenameCuttingTable?.(tableId, val);
      setEditingTableId(null);
      setEditingTableName('');
    } catch (err) {
      setTableError(extractFirebaseErrorMessage(err, 'Unable to rename cutting table.'));
    } finally {
      setSavingTables(false);
    }
  };

  return (
    <div className="crm-stack">
      <Card title="Account Profile">
        <div className="form-grid-2">
          <Input id="acc-name" label="Name" value={user?.name || ''} readOnly />
          <Input id="acc-email" label="Email" value={user?.email || ''} readOnly />
        </div>
        <div style={{ marginTop: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <Badge tone="blue">{isAdmin ? 'Admin' : 'Staff'}</Badge>
        </div>
      </Card>

      {isAdmin && (
        <>
          <Card
            title="Edit Sizes"
            actions={
              onResetSizes && (
                <Button variant="secondary" size="sm" onClick={handleResetDefaultSizes} disabled={savingSizes}>
                  <RotateCcw size={14} />
                  <span>Reset Defaults</span>
                </Button>
              )
            }
          >
            <div className="crm-stack" style={{ gap: 14 }}>
              {sizeError && <div className="ui-alert ui-alert--error">{sizeError}</div>}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {garmentSizes.map((sz, idx) => {
                  const isEditing = editingSizeIdx === idx;
                  return (
                    <div
                      key={`${sz}-${idx}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '5px 8px',
                        borderRadius: 10,
                        border: '1px solid var(--color-border-strong)',
                        backgroundColor: 'var(--color-bg-muted)',
                      }}
                    >
                      {isEditing ? (
                        <>
                          <input
                            className="ui-input ui-input--sm"
                            style={{ width: 64, height: 28, padding: '0 8px' }}
                            value={editingSizeVal}
                            onChange={(e) => setEditingSizeVal(e.target.value)}
                            aria-label="Edit size"
                            autoFocus
                          />
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingSizes}
                            onClick={() => handleSaveSizeEdit(idx)}
                            title="Save size"
                            aria-label="Save size"
                          >
                            <Check size={13} color="var(--color-blue-primary)" />
                          </button>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            onClick={() => {
                              setEditingSizeIdx(null);
                              setEditingSizeVal('');
                            }}
                            title="Cancel"
                            aria-label="Cancel size edit"
                          >
                            <X size={13} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingSizes || idx === 0}
                            onClick={() => handleMoveSize(idx, -1)}
                            title="Move left"
                            aria-label={`Move size ${sz} left`}
                            style={{ width: 22, height: 22 }}
                          >
                            <ChevronLeft size={13} />
                          </button>
                          <span
                            style={{
                              minWidth: 24,
                              textAlign: 'center',
                              fontWeight: 700,
                              fontSize: 13.5,
                              color: 'var(--color-ink-primary)',
                            }}
                          >
                            {sz}
                          </span>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingSizes || idx === garmentSizes.length - 1}
                            onClick={() => handleMoveSize(idx, 1)}
                            title="Move right"
                            aria-label={`Move size ${sz} right`}
                            style={{ width: 22, height: 22 }}
                          >
                            <ChevronRight size={13} />
                          </button>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingSizes}
                            onClick={() => {
                              setEditingSizeIdx(idx);
                              setEditingSizeVal(sz);
                            }}
                            title="Rename size"
                            aria-label={`Rename size ${sz}`}
                            style={{ width: 22, height: 22 }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingSizes}
                            onClick={() => handleDeleteSize(idx)}
                            title="Remove size"
                            aria-label={`Remove size ${sz}`}
                            style={{ width: 22, height: 22 }}
                          >
                            <Trash2 size={12} color="#b91c1c" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={handleAddSize}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  paddingTop: 12,
                  borderTop: '1px solid var(--color-border)',
                  alignItems: 'flex-end',
                }}
              >
                <div style={{ flex: '1 1 200px', maxWidth: 260 }}>
                  <Input
                    id="add-size-input"
                    size="sm"
                    label="Add Size"
                    placeholder="e.g. 48, XS, XL"
                    value={newSize}
                    onChange={(e) => setNewSize(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" style={{ height: 38 }} disabled={savingSizes}>
                  <Plus size={15} />
                  <span>Add Size</span>
                </Button>
              </form>
            </div>
          </Card>

          <Card title="Cutting Tables Management">
            <div className="crm-stack" style={{ gap: 14 }}>
              {tableError && <div className="ui-alert ui-alert--error">{tableError}</div>}

              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Table Name</th>
                      <th>Operational Status</th>
                      <th>Active State</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuttingTables.map((table) => {
                      const isEditing = editingTableId === table.id;
                      const hasOrder = Boolean(table.assignedOrderId);
                      const isMaint = table.status === CUTTING_TABLE_STATUSES.MAINTENANCE;

                      return (
                        <tr key={table.id}>
                          <td>
                            {isEditing ? (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <input
                                  className="ui-input ui-input--sm"
                                  style={{ width: 150, height: 30, padding: '0 8px' }}
                                  value={editingTableName}
                                  onChange={(e) => setEditingTableName(e.target.value)}
                                  aria-label="Rename cutting table"
                                  autoFocus
                                />
                                <button
                                  type="button"
                                  className="ui-icon-btn"
                                  disabled={savingTables}
                                  onClick={() => handleSaveTableRename(table.id)}
                                  title="Save table name"
                                >
                                  <Check size={14} color="var(--color-blue-primary)" />
                                </button>
                                <button
                                  type="button"
                                  className="ui-icon-btn"
                                  onClick={() => {
                                    setEditingTableId(null);
                                    setEditingTableName('');
                                  }}
                                  title="Cancel"
                                >
                                  <X size={14} />
                                </button>
                              </div>
                            ) : (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <Scissors size={14} color="var(--color-ink-muted)" />
                                <span style={{ fontWeight: 700, color: 'var(--color-ink-primary)' }}>
                                  {table.name}
                                </span>
                                {hasOrder && (
                                  <span style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                                    (Assigned: {table.assignedOrderId})
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            <Badge tone={getTableStatusTone(table.status, table.isActive)}>
                              {table.status}
                            </Badge>
                          </td>
                          <td>
                            <Badge tone={table.isActive ? 'success' : 'neutral'}>
                              {table.isActive ? 'Active' : 'Inactive'}
                            </Badge>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <div style={{ display: 'inline-flex', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={savingTables}
                                onClick={() => {
                                  setEditingTableId(table.id);
                                  setEditingTableName(table.name);
                                }}
                              >
                                <Pencil size={13} />
                                <span>Rename</span>
                              </Button>

                              <Button
                                variant={isMaint ? 'secondary' : 'ghost'}
                                size="sm"
                                disabled={savingTables || hasOrder}
                                title={
                                  hasOrder
                                    ? 'Complete or reassign the active order before changing maintenance status'
                                    : undefined
                                }
                                onClick={() =>
                                  onSetCuttingTableStatus?.(
                                    table.id,
                                    isMaint
                                      ? CUTTING_TABLE_STATUSES.AVAILABLE
                                      : CUTTING_TABLE_STATUSES.MAINTENANCE
                                  )
                                }
                              >
                                <Wrench size={13} />
                                <span>{isMaint ? 'Set Available' : 'Maintenance'}</span>
                              </Button>

                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={savingTables || hasOrder}
                                title={
                                  hasOrder
                                    ? 'Complete or reassign the active order before deactivating'
                                    : undefined
                                }
                                onClick={() => onToggleCuttingTableActive?.(table.id, !table.isActive)}
                              >
                                <Power size={13} />
                                <span>{table.isActive ? 'Deactivate' : 'Activate'}</span>
                              </Button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <form
                onSubmit={handleAddTable}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  paddingTop: 12,
                  borderTop: '1px solid var(--color-border)',
                  alignItems: 'flex-end',
                }}
              >
                <div style={{ flex: '1 1 200px', maxWidth: 260 }}>
                  <Input
                    id="add-table-input"
                    size="sm"
                    label="Add Cutting Table"
                    placeholder={`e.g. Table 0${cuttingTables.length + 1}`}
                    value={newTableName}
                    onChange={(e) => setNewTableName(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" style={{ height: 38 }} disabled={savingTables}>
                  <Plus size={15} />
                  <span>Add Table</span>
                </Button>
              </form>
            </div>
          </Card>

          <Card title="Factory Unit Configuration">
            <form onSubmit={handleSaveFactory} className="crm-stack" style={{ gap: 14 }}>
              {factoryError && (
                <div className="ui-alert ui-alert--error">
                  <AlertCircle size={16} />
                  <span>{factoryError}</span>
                </div>
              )}
              {savedMsg && (
                <div className="ui-alert ui-alert--success">
                  <CheckCircle2 size={16} />
                  <span>{savedMsg}</span>
                </div>
              )}
              <div className="form-grid-2">
                <Input
                  id="fac-name"
                  label="Factory Name"
                  value={factoryName}
                  onChange={(e) => setFactoryName(e.target.value)}
                />
                <Input
                  id="fac-code"
                  label="Unit Code"
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                />
              </div>
              <div className="form-grid-2">
                <Input
                  id="fac-cap"
                  type="number"
                  label="Daily Target Capacity (Units)"
                  value={dailyCapacity}
                  onChange={(e) => setDailyCapacity(e.target.value)}
                />
                <Input
                  id="fac-lead"
                  type="number"
                  label="Default Lead Time (Days)"
                  value={leadDays}
                  onChange={(e) => setLeadDays(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button type="submit" variant="primary" loading={savingFactory} disabled={savingFactory}>
                  Save Factory Settings
                </Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
