import React, { useState } from 'react';
import { Plus, AlertCircle, CheckCircle2, Shield, KeyRound } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import {
  AUTH_ROLES,
  DEFAULT_STAFF_MODULES,
  DEFAULT_STAFF_PERMISSIONS,
  STAFF_DEPARTMENTS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
  STAFF_SHIFTS,
  STAFF_STATUSES,
} from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';

export function StaffView({
  staffList = [],
  currentUser = null,
  orders = [],
  stages = [],
  searchQuery,
  onAddStaff,
  onUpdateStaff,
  onResendPasswordReset,
  onSelectOrder,
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [authRole, setAuthRole] = useState('staff');
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState(STAFF_DEPARTMENTS[3] || 'Sewing & Finishing');
  const [shift, setShift] = useState(STAFF_SHIFTS[0]);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [setupBanner, setSetupBanner] = useState('');
  const [updatingStaffId, setUpdatingStaffId] = useState('');

  // Edit Staff & Permissions modal state
  const [editMember, setEditMember] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editAuthRole, setEditAuthRole] = useState('staff');
  const [editDepartment, setEditDepartment] = useState(STAFF_DEPARTMENTS[0]);
  const [editShift, setEditShift] = useState(STAFF_SHIFTS[0]);
  const [editStatus, setEditStatus] = useState('Active');
  const [editDisabled, setEditDisabled] = useState(false);
  const [editModules, setEditModules] = useState(DEFAULT_STAFF_MODULES);
  const [editPermissions, setEditPermissions] = useState(DEFAULT_STAFF_PERMISSIONS);
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');

  const openEditModal = (member) => {
    setEditMember(member);
    setEditName(member.name || '');
    setEditRole(member.role || '');
    setEditAuthRole(member.authRole || 'staff');
    setEditDepartment(member.department || STAFF_DEPARTMENTS[0]);
    setEditShift(member.shift || STAFF_SHIFTS[0]);
    setEditStatus(member.status || 'Active');
    setEditDisabled(Boolean(member.disabled));
    setEditModules(
      Array.isArray(member.modules) ? member.modules : [...DEFAULT_STAFF_MODULES]
    );
    setEditPermissions(
      Array.isArray(member.permissions) ? member.permissions : [...DEFAULT_STAFF_PERMISSIONS]
    );
    setEditError('');
  };

  const toggleItem = (list, setList, id) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSaveEdit = async (e) => {
    e?.preventDefault();
    if (!editMember || editSaving) return;
    if (!editName.trim() || !editRole.trim()) {
      setEditError('Full Name and Role Title are required.');
      return;
    }
    setEditError('');
    setEditSaving(true);
    try {
      const patch = {
        name: editName.trim(),
        role: editRole.trim(),
        authRole: editAuthRole,
        department: editDepartment,
        shift: editShift,
        status: editStatus,
        disabled: editDisabled,
        ...(editAuthRole === 'staff'
          ? { modules: editModules, permissions: editPermissions }
          : {}),
      };
      await onUpdateStaff(editMember.id, patch);
      setSetupBanner(`Updated ${editName.trim()} (${editAuthRole}).`);
      setEditMember(null);
    } catch (err) {
      setEditError(extractFirebaseErrorMessage(err, 'Unable to update staff account.'));
    } finally {
      setEditSaving(false);
    }
  };

  const handleResetPassword = async (member) => {
    if (!onResendPasswordReset) return;
    try {
      const res = await onResendPasswordReset(member.id);
      setSetupBanner(
        res?.sent
          ? `Password reset email queued for ${member.email}.`
          : `Logged password reset request for ${member.email}. Ask them to click "Forgot password?" on the login page.`
      );
    } catch {
      // Global action banner displays error from App.jsx
    }
  };

  const filtered = staffList.filter((s) => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      (s.name || '').toLowerCase().includes(q) ||
      (s.department || '').toLowerCase().includes(q) ||
      (s.role || '').toLowerCase().includes(q) ||
      (s.email || '').toLowerCase().includes(q)
    );
  });

  const handleCreate = async (e) => {
    e?.preventDefault();
    if (saving) return;

    if (!name.trim() || !email.trim() || !role.trim()) {
      setFormError('Full Name, Work Email, and Role Title are required.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      const cleanEmail = email.trim();
      const result = await onAddStaff({
        name: name.trim(),
        email: cleanEmail,
        authRole,
        role: role.trim(),
        department,
        shift,
      });

      setSetupBanner(
        result?.passwordSetupEmailSent
          ? `Created account for ${name.trim()} (${cleanEmail}) and sent a password setup email.`
          : `Created account for ${name.trim()} (${cleanEmail}). Ask them to use "Forgot password?" on the login page to set their password.`
      );
      setName('');
      setEmail('');
      setAuthRole('staff');
      setRole('');
      setCreateOpen(false);
    } catch (err) {
      setFormError(extractFirebaseErrorMessage(err, 'Unable to create staff account.'));
    } finally {
      setSaving(false);
    }
  };

  const handleCycleStatus = async (member) => {
    if (!onUpdateStaff || updatingStaffId) return;
    const next =
      member.status === 'Active'
        ? 'On Leave'
        : member.status === 'On Leave'
        ? 'Off Shift'
        : 'Active';
    setUpdatingStaffId(member.id);
    try {
      await onUpdateStaff(member.id, { status: next });
    } catch {
      // Global action banner displays error from App.jsx
    } finally {
      setUpdatingStaffId('');
    }
  };

  return (
    <div className="crm-stack">
      <div className="crm-toolbar">
        <span className="ov-section-label">{filtered.length} Team Members</span>
        <Button
          variant="primary"
          onClick={() => {
            setFormError('');
            setCreateOpen(true);
          }}
        >
          <Plus size={16} />
          <span>Add Staff Member</span>
        </Button>
      </div>

      {setupBanner && (
        <div className="ui-alert ui-alert--success">
          <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
          <span>{setupBanner}</span>
        </div>
      )}

      <Card noPadding>
        {filtered.length === 0 ? (
          <div className="ui-empty">
            <div className="ui-empty__title">No staff members found</div>
            <div className="ui-empty__desc">No team members match your current search.</div>
          </div>
        ) : (
          <div className="ui-table-wrap">
            <table className="ui-table">
              <thead>
                <tr>
                  <th>Staff Member</th>
                  <th>Role &amp; Department</th>
                  <th>Shift</th>
                  <th>Assigned Orders</th>
                  <th>Status</th>
                  <th>Access &amp; Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((member) => {
                  const assigned = orders.filter((o) => o.assignedStaffId === member.id);
                  const permCount =
                    member.authRole === 'admin'
                      ? STAFF_PERMISSIONS.length
                      : Array.isArray(member.permissions)
                      ? member.permissions.length
                      : DEFAULT_STAFF_PERMISSIONS.length;
                  return (
                    <tr key={member.id} style={member.disabled ? { opacity: 0.65 } : undefined}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{member.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>{member.email}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span>{member.role}</span>
                          {member.authRole === 'admin' ? (
                            <Badge tone="blue">Admin</Badge>
                          ) : (
                            <Badge tone="neutral">{permCount}/{STAFF_PERMISSIONS.length} perms</Badge>
                          )}
                          {member.disabled && <Badge tone="danger">Disabled</Badge>}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>{member.department}</div>
                      </td>
                      <td>{member.shift}</td>
                      <td>
                        {assigned.length === 0 ? (
                          <span style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>No active orders</span>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {assigned.map((ord) => {
                              const stg = stages.find((s) => s.id === ord.stageId);
                              return (
                                <button
                                  key={ord.id}
                                  type="button"
                                  onClick={() => onSelectOrder(ord)}
                                  className="ui-badge ui-badge--blue"
                                  style={{ cursor: 'pointer' }}
                                  title={`${ord.title} (${stg?.name || ''})`}
                                >
                                  {ord.customerName} · Order No. {ord.id} · {stg?.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          disabled={updatingStaffId === member.id}
                          onClick={() => handleCycleStatus(member)}
                          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                          title="Click to cycle staff status"
                        >
                          <Badge
                            tone={
                              member.status === 'Active'
                                ? 'success'
                                : member.status === 'On Leave'
                                ? 'warning'
                                : 'neutral'
                            }
                          >
                            {member.status}
                          </Badge>
                        </button>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => openEditModal(member)}
                          >
                            <Shield size={13} />
                            <span>Edit &amp; Perms</span>
                          </Button>
                          {onResendPasswordReset && !member.disabled && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleResetPassword(member)}
                              title="Trigger password reset"
                            >
                              <KeyRound size={13} />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={createOpen}
        onClose={saving ? undefined : () => setCreateOpen(false)}
        title="Add Factory Staff Member"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleCreate} loading={saving} disabled={saving}>
              Add Staff
            </Button>
          </>
        }
      >
        <form onSubmit={handleCreate} className="crm-stack" style={{ gap: 14 }}>
          {formError && (
            <div className="ui-alert ui-alert--error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{formError}</span>
            </div>
          )}
          <Input
            id="staff-name"
            label="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Deepak Joshi"
          />
          <Input
            id="staff-email"
            type="email"
            label="Work Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="deepak@athelitpro.com"
          />
          <div className="form-grid-2">
            <Input
              id="staff-role"
              label="Role Title"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g. Flatlock Line Supervisor"
            />
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="staff-auth-role">
                Access Level
              </label>
              <select
                id="staff-auth-role"
                className="ui-input ui-select"
                value={authRole}
                onChange={(e) => setAuthRole(e.target.value)}
              >
                {AUTH_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r === 'admin' ? 'Admin (Full CRM Access)' : 'Staff (Factory Floor)'}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-grid-2">
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="staff-dept">
                Department
              </label>
              <select
                id="staff-dept"
                className="ui-input ui-select"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                {STAFF_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="staff-shift">
                Shift
              </label>
              <select
                id="staff-shift"
                className="ui-input ui-select"
                value={shift}
                onChange={(e) => setShift(e.target.value)}
              >
                {STAFF_SHIFTS.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
            A Firebase Auth login account will be created and a password-setup link emailed to the staff member.
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editMember)}
        onClose={editSaving ? undefined : () => setEditMember(null)}
        title={editMember ? `Edit & Permissions: ${editMember.name}` : 'Edit Staff'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditMember(null)} disabled={editSaving}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleSaveEdit} loading={editSaving} disabled={editSaving}>
              Save Changes
            </Button>
          </>
        }
      >
        <form onSubmit={handleSaveEdit} className="crm-stack" style={{ gap: 14 }}>
          {editError && (
            <div className="ui-alert ui-alert--error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span>{editError}</span>
            </div>
          )}
          <div className="form-grid-2">
            <Input
              id="edit-staff-name"
              label="Full Name"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />
            <Input
              id="edit-staff-role"
              label="Role Title"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value)}
            />
          </div>
          <div className="form-grid-2">
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="edit-staff-auth-role">
                Account Type
              </label>
              <select
                id="edit-staff-auth-role"
                className="ui-input ui-select"
                value={editAuthRole}
                disabled={currentUser?.staffId && editMember?.id === currentUser.staffId}
                onChange={(e) => setEditAuthRole(e.target.value)}
              >
                {AUTH_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r === 'admin' ? 'Admin (Full CRM Control)' : 'Staff (Configurable Floor Access)'}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="edit-staff-status">
                Shift Status
              </label>
              <select
                id="edit-staff-status"
                className="ui-input ui-select"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value)}
              >
                {STAFF_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="form-grid-2">
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="edit-staff-dept">
                Department
              </label>
              <select
                id="edit-staff-dept"
                className="ui-input ui-select"
                value={editDepartment}
                onChange={(e) => setEditDepartment(e.target.value)}
              >
                {STAFF_DEPARTMENTS.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <div className="ui-field">
              <label className="ui-field__label" htmlFor="edit-staff-shift">
                Shift
              </label>
              <select
                id="edit-staff-shift"
                className="ui-input ui-select"
                value={editShift}
                onChange={(e) => setEditShift(e.target.value)}
              >
                {STAFF_SHIFTS.map((sh) => (
                  <option key={sh} value={sh}>
                    {sh}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 500 }}>
            <input
              type="checkbox"
              checked={editDisabled}
              disabled={currentUser?.staffId && editMember?.id === currentUser.staffId}
              onChange={(e) => setEditDisabled(e.target.checked)}
            />
            <span>Deactivate account (immediately revokes login and operational access)</span>
          </label>

          {editAuthRole === 'staff' && (
            <>
              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Visible CRM Modules</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                  {STAFF_MODULES.map((m) => (
                    <label key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={editModules.includes(m.id)}
                        onChange={() => toggleItem(editModules, setEditModules, m.id)}
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Action Permissions</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
                  {STAFF_PERMISSIONS.map((p) => (
                    <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                      <input
                        type="checkbox"
                        checked={editPermissions.includes(p.id)}
                        onChange={() => toggleItem(editPermissions, setEditPermissions, p.id)}
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </>
          )}
        </form>
      </Modal>
    </div>
  );
}
