import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  RotateCcw,
  Plus,
  Pencil,
  Check,
  X,
  Trash2,
  Scissors,
  AlertCircle,
  ChevronDown,
  User,
  Ruler,
  ShieldCheck,
  Building2,
  GripVertical,
  Layers,
  CheckSquare,
} from 'lucide-react';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';
import { getTableStatusTone } from '../components/cutting/AssignCuttingTableModal';
import {
  formatApprovalActionLabel,
  formatDateTime,
  getApprovalActionTone,
} from '../services/crmRepository';
import { AuditTrailView } from './AuditTrailView';

function SettingsAccordionCard({
  id,
  icon: Icon,
  title,
  summary,
  badge,
  isOpen,
  onToggle,
  actions,
  children,
}) {
  return (
    <section className={`st-card ${isOpen ? 'st-card--open' : ''}`}>
      <div className="st-card__header">
        <button
          type="button"
          className="st-card__trigger"
          aria-expanded={isOpen}
          aria-controls={`settings-panel-${id}`}
          onClick={onToggle}
        >
          <span className="st-card__icon" aria-hidden="true">
            <Icon size={18} />
          </span>
          <span className="st-card__titles">
            <span className="st-card__title">
              {title}
              {badge && <span className="st-card__badge">{badge}</span>}
            </span>
            <span className="st-card__summary">{summary}</span>
          </span>
          <ChevronDown
            size={18}
            className={`st-card__chevron ${isOpen ? 'st-card__chevron--open' : ''}`}
            aria-hidden="true"
          />
        </button>
        {isOpen && actions && <div className="st-card__actions">{actions}</div>}
      </div>

      {isOpen && (
        <div id={`settings-panel-${id}`} className="st-card__body">
          {children}
        </div>
      )}
    </section>
  );
}

export function SettingsView({
  user,
  factorySettings = {},
  garmentSizes = [],
  staffDepartments = [],
  cuttingTables = [],
  auditLogs = [],
  myApprovals = [],
  staffList = [],
  globalSearchQuery = '',
  hasMoreAuditLogs = false,
  loadingMoreAudit = false,
  onLoadMoreAuditLogs,
  onSelectOrderById,
  onUpdateAccountProfile,
  onUpdateFactorySettings,
  onUpdateSizes,
  onResetSizes,
  onUpdateDepartments,
  onResetDepartments,
  onAddCuttingTable,
  onRenameCuttingTable,
}) {
  const isAdmin = user?.role === 'admin';
  const [openSection, setOpenSection] = useState(null); // null | 'account' | 'departments' | 'sizes' | 'tables' | 'audit' | 'factory'

  const toggleSection = (key) => {
    setOpenSection((prev) => (prev === key ? null : key));
  };

  // Account Profile state (for both Admin and Staff)
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [profileCurrentPassword, setProfileCurrentPassword] = useState('');
  const [profilePassword, setProfilePassword] = useState('');
  const [profileConfirmPassword, setProfileConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  const sensitiveProfileChange =
    profileEmail.trim().toLowerCase() !== String(user?.email || '').trim().toLowerCase() ||
    Boolean(profilePassword);

  useEffect(() => {
    setProfileName(user?.name || '');
    setProfileEmail(user?.email || '');
  }, [user?.name, user?.email]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!onUpdateAccountProfile || savingProfile) return;
    const cleanName = profileName.trim();
    const cleanEmail = profileEmail.trim();
    if (!cleanName || !cleanEmail) {
      setProfileError('Name and email are both required.');
      return;
    }
    if (profilePassword && profilePassword.length < 6) {
      setProfileError('New password must be at least 6 characters.');
      return;
    }
    if (profilePassword !== profileConfirmPassword) {
      setProfileError('Passwords do not match.');
      return;
    }
    if (sensitiveProfileChange && !profileCurrentPassword) {
      setProfileError('Enter your current password to change your email or password.');
      return;
    }
    setProfileError('');
    setProfileSavedMsg('');
    setSavingProfile(true);
    try {
      await onUpdateAccountProfile({
        name: cleanName,
        email: cleanEmail,
        ...(profilePassword ? { password: profilePassword } : {}),
        ...(sensitiveProfileChange ? { currentPassword: profileCurrentPassword } : {}),
      });
      setProfileCurrentPassword('');
      setProfilePassword('');
      setProfileConfirmPassword('');
      setProfileSavedMsg('Account profile updated.');
      setTimeout(() => setProfileSavedMsg(''), 2500);
    } catch (err) {
      setProfileError(extractFirebaseErrorMessage(err, 'Unable to update account profile.'));
    } finally {
      setSavingProfile(false);
    }
  };

  // Factory settings state
  const [factoryName, setFactoryName] = useState(factorySettings.factoryName || '');
  const [unitCode, setUnitCode] = useState(factorySettings.unitCode || '');
  const [dailyCapacity, setDailyCapacity] = useState(String(factorySettings.dailyCapacityUnits ?? 1200));
  const [leadDays, setLeadDays] = useState(String(factorySettings.defaultLeadTimeDays ?? 7));
  const [savedMsg, setSavedMsg] = useState('');
  const [factoryError, setFactoryError] = useState('');
  const [savingFactory, setSavingFactory] = useState(false);

  // Sizes state (with drag & drop)
  const [newSize, setNewSize] = useState('');
  const [sizeError, setSizeError] = useState('');
  const [savingSizes, setSavingSizes] = useState(false);
  const [editingSizeIdx, setEditingSizeIdx] = useState(null);
  const [editingSizeVal, setEditingSizeVal] = useState('');
  const [dragSizeIdx, setDragSizeIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);

  // Cutting tables state
  const [newTableName, setNewTableName] = useState('');
  const [tableError, setTableError] = useState('');
  const [savingTables, setSavingTables] = useState(false);
  const [editingTableId, setEditingTableId] = useState(null);
  const [editingTableName, setEditingTableName] = useState('');

  // Departments state
  const [newDept, setNewDept] = useState('');
  const [deptError, setDeptError] = useState('');
  const [savingDepts, setSavingDepts] = useState(false);
  const [editingDeptIdx, setEditingDeptIdx] = useState(null);
  const [editingDeptVal, setEditingDeptVal] = useState('');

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

  const handleDropSize = async (targetIdx) => {
    if (dragSizeIdx === null || dragSizeIdx === targetIdx || savingSizes) {
      setDragSizeIdx(null);
      setDragOverIdx(null);
      return;
    }
    const copy = [...garmentSizes];
    const [moved] = copy.splice(dragSizeIdx, 1);
    copy.splice(targetIdx, 0, moved);
    setDragSizeIdx(null);
    setDragOverIdx(null);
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
      setSizeError('At least one size must remain.');
      return;
    }
    await applySizesUpdate(garmentSizes.filter((_, i) => i !== idx));
  };

  const handleResetDefaultSizes = async () => {
    if (!onResetSizes || savingSizes) return;
    setSizeError('');
    setSavingSizes(true);
    try {
      await onResetSizes();
    } catch (err) {
      setSizeError(extractFirebaseErrorMessage(err, 'Unable to reset default sizes.'));
    } finally {
      setSavingSizes(false);
    }
  };

  const applyDepartmentsUpdate = async (nextDepts) => {
    if (savingDepts || !onUpdateDepartments) return false;
    setDeptError('');
    setSavingDepts(true);
    try {
      await onUpdateDepartments(nextDepts);
      return true;
    } catch (err) {
      setDeptError(extractFirebaseErrorMessage(err, 'Unable to update departments.'));
      return false;
    } finally {
      setSavingDepts(false);
    }
  };

  const handleAddDept = async (e) => {
    e.preventDefault();
    const val = newDept.trim();
    if (!val) {
      setDeptError('Enter a department name (e.g. Embroidery).');
      return;
    }
    if (staffDepartments.some((d) => d.toLowerCase() === val.toLowerCase())) {
      setDeptError(`Department "${val}" already exists.`);
      return;
    }
    const ok = await applyDepartmentsUpdate([...staffDepartments, val]);
    if (ok) setNewDept('');
  };

  const handleSaveDeptEdit = async (idx) => {
    const val = editingDeptVal.trim();
    if (!val) return;
    if (staffDepartments.some((d, i) => i !== idx && d.toLowerCase() === val.toLowerCase())) {
      setDeptError(`Department "${val}" already exists.`);
      return;
    }
    const copy = [...staffDepartments];
    copy[idx] = val;
    const ok = await applyDepartmentsUpdate(copy);
    if (ok) {
      setEditingDeptIdx(null);
      setEditingDeptVal('');
    }
  };

  const handleDeleteDept = async (idx) => {
    if (staffDepartments.length <= 1) {
      setDeptError('At least one department must remain.');
      return;
    }
    await applyDepartmentsUpdate(staffDepartments.filter((_, i) => i !== idx));
  };

  const handleResetDefaultDepts = async () => {
    if (!onResetDepartments || savingDepts) return;
    setDeptError('');
    setSavingDepts(true);
    try {
      await onResetDepartments();
    } catch (err) {
      setDeptError(extractFirebaseErrorMessage(err, 'Unable to reset default departments.'));
    } finally {
      setSavingDepts(false);
    }
  };

  const handleAddTable = async (e) => {
    e.preventDefault();
    if (!onAddCuttingTable || savingTables) return;
    const clean = newTableName.trim();
    if (!clean) {
      setTableError('Enter a cutting table name (e.g. Table 07).');
      return;
    }
    setTableError('');
    setSavingTables(true);
    try {
      await onAddCuttingTable(clean);
      setNewTableName('');
    } catch (err) {
      setTableError(extractFirebaseErrorMessage(err, 'Unable to add cutting table.'));
    } finally {
      setSavingTables(false);
    }
  };

  const handleSaveTableRename = async (tableId) => {
    if (!onRenameCuttingTable || savingTables) return;
    const clean = editingTableName.trim();
    if (!clean) {
      setTableError('Table name cannot be empty.');
      return;
    }
    setTableError('');
    setSavingTables(true);
    try {
      await onRenameCuttingTable(tableId, clean);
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
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Settings</h1>
          <p className="cmd-subtitle">
            Click any section below to view or update its configuration.
          </p>
        </div>
      </div>

      <SettingsAccordionCard
        id="account"
        icon={User}
        title="Account Profile"
        summary={`${user?.name || 'User'} · ${user?.email || 'No email'}`}
        badge={<Badge tone="blue">{isAdmin ? 'Admin' : 'Staff'}</Badge>}
        isOpen={openSection === 'account'}
        onToggle={() => toggleSection('account')}
      >
        <form onSubmit={handleSaveProfile} className="crm-stack" style={{ gap: 14 }}>
          {profileError && (
            <div className="ui-alert ui-alert--error">
              <AlertCircle size={16} />
              <span>{profileError}</span>
            </div>
          )}

          <div className="form-grid-2">
            <Input
              id="acc-name"
              label="Account Name"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
            />
            <Input
              id="acc-email"
              label="Email Address"
              type="email"
              value={profileEmail}
              onChange={(e) => setProfileEmail(e.target.value)}
            />
            <Input
              id="acc-password"
              label="New Password"
              type="password"
              placeholder="Leave blank to keep current"
              value={profilePassword}
              onChange={(e) => setProfilePassword(e.target.value)}
              autoComplete="new-password"
            />
            <Input
              id="acc-confirm-password"
              label="Confirm New Password"
              type="password"
              placeholder="Re-enter new password"
              value={profileConfirmPassword}
              onChange={(e) => setProfileConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
            {sensitiveProfileChange && (
              <Input
                id="acc-current-password"
                label="Current Password (Required for Email / Password change)"
                type="password"
                placeholder="Enter current password"
                value={profileCurrentPassword}
                onChange={(e) => setProfileCurrentPassword(e.target.value)}
                autoComplete="current-password"
              />
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button type="submit" variant="primary" size="sm" disabled={savingProfile}>
              {savingProfile ? 'Saving...' : 'Save Profile'}
            </Button>
            {profileSavedMsg && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  color: '#065f46',
                }}
              >
                <CheckCircle2 size={15} />
                {profileSavedMsg}
              </span>
            )}
          </div>
        </form>
      </SettingsAccordionCard>

      <SettingsAccordionCard
        id="my-approvals"
        icon={CheckSquare}
        title="My Approvals"
        summary={
          myApprovals.length === 0
            ? 'No stage approvals recorded yet'
            : `${myApprovals.length} recent ${myApprovals.length === 1 ? 'approval' : 'approvals'} recorded under your account`
        }
        badge={myApprovals.length > 0 ? String(myApprovals.length) : undefined}
        isOpen={openSection === 'my-approvals'}
        onToggle={() => toggleSection('my-approvals')}
      >
        {myApprovals.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--color-ink-muted)', padding: '12px 0' }}>
            Whenever you approve, move, or complete a production stage, it will appear here automatically.
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Stage Change</th>
                  <th>Action</th>
                  <th>Time (IST)</th>
                </tr>
              </thead>
              <tbody>
                {myApprovals.map((apr) => (
                  <tr key={apr.id}>
                    <td>
                      <button
                        type="button"
                        onClick={() => onSelectOrderById?.(apr.orderId)}
                        style={{
                          appearance: 'none',
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                          font: 'inherit',
                        }}
                      >
                        <div style={{ fontWeight: 700, color: 'var(--color-blue-primary)' }}>
                          {apr.orderId}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                          {apr.customerName}
                        </div>
                      </button>
                    </td>
                    <td>
                      <span style={{ fontWeight: 600 }}>{apr.stageName}</span>
                      {apr.nextStageName && (
                        <span style={{ color: 'var(--color-ink-muted)' }}>
                          {' '}
                          → {apr.nextStageName}
                        </span>
                      )}
                    </td>
                    <td>
                      <Badge tone={getApprovalActionTone(apr.action)}>
                        {formatApprovalActionLabel(apr.action)}
                      </Badge>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                      {formatDateTime(apr.timestamp)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SettingsAccordionCard>

      {isAdmin && (
        <>
          <SettingsAccordionCard
            id="departments"
            icon={Layers}
            title="Staff Departments"
            summary={`${staffDepartments.length} departments configured (${staffDepartments.slice(0, 3).join(', ')}${staffDepartments.length > 3 ? '…' : ''})`}
            isOpen={openSection === 'departments'}
            onToggle={() => toggleSection('departments')}
            actions={
              onResetDepartments && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleResetDefaultDepts}
                  disabled={savingDepts}
                >
                  <RotateCcw size={14} />
                  <span>Reset Defaults</span>
                </Button>
              )
            }
          >
            <div className="crm-stack" style={{ gap: 14 }}>
              {deptError && <div className="ui-alert ui-alert--error">{deptError}</div>}

              <div className="st-size-grid">
                {staffDepartments.map((dept, idx) => {
                  const isEditing = editingDeptIdx === idx;
                  return (
                    <div key={`${dept}-${idx}`} className="st-size-chip">
                      {isEditing ? (
                        <>
                          <input
                            className="ui-input ui-input--sm"
                            style={{ width: 150, height: 28, padding: '0 8px' }}
                            value={editingDeptVal}
                            onChange={(e) => setEditingDeptVal(e.target.value)}
                            aria-label="Edit department"
                            autoFocus
                          />
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingDepts}
                            onClick={() => handleSaveDeptEdit(idx)}
                            title="Save department"
                            aria-label="Save department"
                          >
                            <Check size={13} color="var(--color-blue-primary)" />
                          </button>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            onClick={() => {
                              setEditingDeptIdx(null);
                              setEditingDeptVal('');
                            }}
                            title="Cancel"
                            aria-label="Cancel department edit"
                          >
                            <X size={13} />
                          </button>
                        </>
                      ) : (
                        <>
                          <span className="st-size-chip__label">{dept}</span>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingDepts}
                            onClick={() => {
                              setEditingDeptIdx(idx);
                              setEditingDeptVal(dept);
                            }}
                            title="Rename department"
                            aria-label={`Rename department ${dept}`}
                            style={{ width: 22, height: 22 }}
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            className="ui-icon-btn"
                            disabled={savingDepts}
                            onClick={() => handleDeleteDept(idx)}
                            title="Remove department"
                            aria-label={`Remove department ${dept}`}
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
                onSubmit={handleAddDept}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 10,
                  paddingTop: 12,
                  borderTop: '1px solid var(--color-border)',
                  alignItems: 'flex-end',
                }}
              >
                <div style={{ flex: '1 1 220px', maxWidth: 280 }}>
                  <Input
                    id="add-dept-input"
                    size="sm"
                    label="Add Department"
                    placeholder="e.g. Embroidery, Quality Control"
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" style={{ height: 38 }} disabled={savingDepts}>
                  <Plus size={15} />
                  <span>Add Department</span>
                </Button>
              </form>
            </div>
          </SettingsAccordionCard>
          <SettingsAccordionCard
            id="sizes"
            icon={Ruler}
            title="Edit Sizes"
            summary={`${garmentSizes.length} sizes configured (${garmentSizes.slice(0, 6).join(', ')}${garmentSizes.length > 6 ? '…' : ''})`}
            isOpen={openSection === 'sizes'}
            onToggle={() => toggleSection('sizes')}
            actions={
              onResetSizes && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleResetDefaultSizes}
                  disabled={savingSizes}
                >
                  <RotateCcw size={14} />
                  <span>Reset Defaults</span>
                </Button>
              )
            }
          >
            <div className="crm-stack" style={{ gap: 14 }}>
              {sizeError && <div className="ui-alert ui-alert--error">{sizeError}</div>}

              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                Drag and drop size chips to reorder them. Changes save automatically.
              </p>

              <div className="st-size-grid">
                {garmentSizes.map((sz, idx) => {
                  const isEditing = editingSizeIdx === idx;
                  const isDragging = dragSizeIdx === idx;
                  const isDragOver = dragOverIdx === idx && dragSizeIdx !== idx;

                  return (
                    <div
                      key={`${sz}-${idx}`}
                      draggable={!isEditing && !savingSizes}
                      onDragStart={() => setDragSizeIdx(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverIdx !== idx) setDragOverIdx(idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleDropSize(idx);
                      }}
                      onDragEnd={() => {
                        setDragSizeIdx(null);
                        setDragOverIdx(null);
                      }}
                      className={`st-size-chip ${isDragging ? 'st-size-chip--dragging' : ''} ${
                        isDragOver ? 'st-size-chip--over' : ''
                      }`}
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
                          <span className="st-size-chip__grip" title="Drag to reorder" aria-hidden="true">
                            <GripVertical size={13} />
                          </span>
                          <span className="st-size-chip__label">{sz}</span>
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
          </SettingsAccordionCard>

          <SettingsAccordionCard
            id="tables"
            icon={Scissors}
            title="Cutting Tables Management"
            summary={`${cuttingTables.length} cutting tables configured`}
            isOpen={openSection === 'tables'}
            onToggle={() => toggleSection('tables')}
          >
            <div className="crm-stack" style={{ gap: 14 }}>
              {tableError && <div className="ui-alert ui-alert--error">{tableError}</div>}

              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Table Name</th>
                      <th>Operational Status</th>
                      <th style={{ textAlign: 'right' }}>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cuttingTables.map((table) => {
                      const isEditing = editingTableId === table.id;
                      const hasOrder = Boolean(table.assignedOrderId);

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
                          <td style={{ textAlign: 'right' }}>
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
          </SettingsAccordionCard>

          <SettingsAccordionCard
            id="audit"
            icon={ShieldCheck}
            title="Audit Trail"
            summary="System, staff & order activity logs (paginated on demand)"
            isOpen={openSection === 'audit'}
            onToggle={() => toggleSection('audit')}
          >
            <AuditTrailView
              auditLogs={auditLogs}
              staffList={staffList}
              currentUser={user}
              globalSearchQuery={globalSearchQuery}
              hasMore={hasMoreAuditLogs}
              loadingMore={loadingMoreAudit}
              onLoadMore={onLoadMoreAuditLogs}
            />
          </SettingsAccordionCard>

          <SettingsAccordionCard
            id="factory"
            icon={Building2}
            title="Factory Unit Configuration"
            summary={`${factorySettings.factoryName || 'AthleitPRO'} · Daily Limit: ${factorySettings.dailyCapacityUnits ?? 850} pcs/day`}
            isOpen={openSection === 'factory'}
            onToggle={() => toggleSection('factory')}
          >
            <form onSubmit={handleSaveFactory} className="crm-stack" style={{ gap: 14 }}>
              {factoryError && (
                <div className="ui-alert ui-alert--error">
                  <AlertCircle size={16} />
                  <span>{factoryError}</span>
                </div>
              )}

              <div className="form-grid-2">
                <Input
                  id="set-name"
                  label="Factory / Brand Name"
                  value={factoryName}
                  onChange={(e) => setFactoryName(e.target.value)}
                />
                <Input
                  id="set-code"
                  label="Unit Code"
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value)}
                />
                <Input
                  id="set-cap"
                  label="Daily Order Piece Limit (pcs/day)"
                  type="number"
                  min={1}
                  hint="Maximum total garment pieces allowed per day. Orders above this limit are blocked."
                  value={dailyCapacity}
                  onChange={(e) => setDailyCapacity(e.target.value)}
                />
                <Input
                  id="set-lead"
                  label="Default Lead Time (days)"
                  type="number"
                  value={leadDays}
                  onChange={(e) => setLeadDays(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <Button type="submit" variant="primary" size="sm" disabled={savingFactory}>
                  {savingFactory ? 'Saving...' : 'Save Factory Settings'}
                </Button>
                {savedMsg && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: 13,
                      fontWeight: 600,
                      color: '#065f46',
                    }}
                  >
                    <CheckCircle2 size={15} />
                    {savedMsg}
                  </span>
                )}
              </div>
            </form>
          </SettingsAccordionCard>
        </>
      )}
    </div>
  );
}
