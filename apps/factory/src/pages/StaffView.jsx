import React, { useMemo, useState, useEffect } from 'react';
import {
  Plus,
  AlertCircle,
  CheckCircle2,
  Shield,
  KeyRound,
  ChevronRight,
  ArrowLeft,
  Scissors,
  Receipt,
  ClipboardList,
  Palette,
  Factory,
  Briefcase,
  Calculator,
  UserCog,
  Users,
  Settings2,
  Activity,
  CheckSquare,
  SlidersHorizontal,
  User,
  Eye,
  EyeOff,
  Copy,
  X,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Input } from '../components/ui/Input';
import { Modal } from '../components/ui/Modal';
import { StaffAccessEditor } from '../components/staff/StaffAccessEditor';
import {
  AUTH_ROLES,
  DEFAULT_DEPARTMENT_TEMPLATES,
  DEFAULT_STAFF_MODULES,
  DEFAULT_STAFF_PERMISSIONS,
  STAFF_DEPARTMENTS,
  STAFF_PERMISSIONS,
  STAFF_SHIFTS,
  STAFF_STATUSES,
} from '../../../../shared/constants';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';
import {
  formatApprovalActionLabel,
  formatDateTime,
  getApprovalActionTone,
} from '../services/crmRepository';
import './StaffView.css';

function normalizeDeptKey(name = '') {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+(departement|department)$/i, '');
}

function getDepartmentIcon(deptName = '') {
  const key = normalizeDeptKey(deptName);
  if (key.includes('cutting')) return Scissors;
  if (key.includes('billing')) return Receipt;
  if (key.includes('order')) return ClipboardList;
  if (key.includes('design')) return Palette;
  if (key.includes('production')) return Factory;
  if (key.includes('manag')) return Briefcase;
  if (key.includes('account')) return Calculator;
  if (key.includes('hr')) return UserCog;
  return Users;
}

function resolveDeptTemplate(departmentTemplates, deptName, stages) {
  const validIds = new Set(stages.map((s) => s.id));
  const pick = (obj) => {
    if (!obj || typeof obj !== 'object') return null;
    const matchKey = Object.keys(obj).find(
      (k) => normalizeDeptKey(k) === normalizeDeptKey(deptName)
    );
    return matchKey ? obj[matchKey] : null;
  };
  const raw = pick(departmentTemplates) || pick(DEFAULT_DEPARTMENT_TEMPLATES);
  if (!raw) {
    return {
      presetId: '',
      modules: [...DEFAULT_STAFF_MODULES],
      permissions: [...DEFAULT_STAFF_PERMISSIONS],
      approvalScopeMode: 'assigned_stages',
      approvedStageIds: [],
    };
  }
  return {
    presetId: raw.presetId || '',
    modules: Array.isArray(raw.modules) ? [...raw.modules] : [...DEFAULT_STAFF_MODULES],
    permissions: Array.isArray(raw.permissions)
      ? [...raw.permissions]
      : [...DEFAULT_STAFF_PERMISSIONS],
    approvalScopeMode: raw.approvalScopeMode === 'all' ? 'all' : 'assigned_stages',
    approvedStageIds: Array.isArray(raw.approvedStageIds)
      ? raw.approvedStageIds.filter((id) => validIds.size === 0 || validIds.has(id))
      : [],
  };
}

function getInitials(name = 'S') {
  return String(name || 'S')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function getMemberStageLabels(member, stages) {
  if (member.authRole === 'admin' || member.approvalScopeMode === 'all') {
    return ['All Stages'];
  }
  const ids = Array.isArray(member.approvedStageIds) ? member.approvedStageIds : [];
  if (ids.length === 0) return [];
  return ids.map((id) => stages.find((s) => s.id === id)?.name || id);
}

function getMemberScopeMode(member) {
  if (member.authRole === 'admin') return 'all';
  if (member.approvalScopeMode === 'all' || member.approvalScopeMode === 'assigned_stages') {
    return member.approvalScopeMode;
  }
  return Array.isArray(member.approvedStageIds) ? 'assigned_stages' : 'all';
}

function getStatusBadgeTone(status) {
  if (status === 'Active') return 'success';
  if (status === 'On Leave') return 'warning';
  return 'neutral';
}

export function StaffView({
  staffList = [],
  staffDepartments = STAFF_DEPARTMENTS,
  departmentTemplates = {},
  stageApprovals = [],
  auditLogs = [],
  currentUser = null,
  orders = [],
  stages = [],
  searchQuery = '',
  onAddStaff,
  onUpdateStaff,
  onUpdateDepartmentTemplate,
  onResendPasswordReset,
  onSelectOrder,
  onSelectOrderById,
}) {
  const deptOptions = staffDepartments.length > 0 ? staffDepartments : STAFF_DEPARTMENTS;

  // Navigation: overview | department | member
  const [topTab, setTopTab] = useState('departments'); // 'departments' | 'all-staff' | 'approvals'
  const [selectedDepartment, setSelectedDepartment] = useState(null);
  const [selectedStaffId, setSelectedStaffId] = useState(null);
  const [memberTab, setMemberTab] = useState('overview'); // 'overview' | 'approvals' | 'activity' | 'access'

  // Global feedback banners
  const [banner, setBanner] = useState('');
  const [bannerSetupLink, setBannerSetupLink] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [updatingStaffId, setUpdatingStaffId] = useState('');
  const [resettingStaffId, setResettingStaffId] = useState('');

  // Approvals feed filters
  const [aprDeptFilter, setAprDeptFilter] = useState('all');
  const [aprStageFilter, setAprStageFilter] = useState('all');
  const [aprDateFilter, setAprDateFilter] = useState('');

  // Add Staff Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [cName, setCName] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [cShowPassword, setCShowPassword] = useState(false);
  const [cRoleTitle, setCRoleTitle] = useState('');
  const [cAuthRole, setCAuthRole] = useState('staff');
  const [cDept, setCDept] = useState(deptOptions[0] || 'Designing');
  const [cShift, setCShift] = useState(STAFF_SHIFTS[1]);
  const [cShowCustomize, setCShowCustomize] = useState(false);
  const [cPresetId, setCPresetId] = useState('');
  const [cModules, setCModules] = useState([...DEFAULT_STAFF_MODULES]);
  const [cPermissions, setCPermissions] = useState([...DEFAULT_STAFF_PERMISSIONS]);
  const [cScopeMode, setCScopeMode] = useState('assigned_stages');
  const [cStageIds, setCStageIds] = useState([]);
  const [savingCreate, setSavingCreate] = useState(false);
  const [createError, setCreateError] = useState('');

  // Department Default Template Modal state
  const [templateModalDept, setTemplateModalDept] = useState(null);
  const [tplModules, setTplModules] = useState([]);
  const [tplPermissions, setTplPermissions] = useState([]);
  const [tplScopeMode, setTplScopeMode] = useState('assigned_stages');
  const [tplStageIds, setTplStageIds] = useState([]);
  const [tplPresetId, setTplPresetId] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateError, setTemplateError] = useState('');

  // Member Profile Edit State (Access & Info tab)
  const [eName, setEName] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [eRoleTitle, setERoleTitle] = useState('');
  const [eDept, setEDept] = useState('');
  const [eShift, setEShift] = useState('');
  const [eAuthRole, setEAuthRole] = useState('staff');
  const [eStatus, setEStatus] = useState('Active');
  const [eDisabled, setEDisabled] = useState(false);
  const [ePassword, setEPassword] = useState('');
  const [eShowPassword, setEShowPassword] = useState(false);
  const [ePresetId, setEPresetId] = useState('');
  const [eModules, setEModules] = useState([]);
  const [ePermissions, setEPermissions] = useState([]);
  const [eScopeMode, setEScopeMode] = useState('assigned_stages');
  const [eStageIds, setEStageIds] = useState([]);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  const selectedMember = useMemo(
    () => staffList.find((m) => m.id === selectedStaffId) || null,
    [staffList, selectedStaffId]
  );

  // Sync edit form whenever a different member is opened
  useEffect(() => {
    if (!selectedMember) return;
    setEName(selectedMember.name || '');
    setEEmail(selectedMember.email || '');
    setERoleTitle(selectedMember.role || '');
    setEDept(selectedMember.department || deptOptions[0] || '');
    setEShift(selectedMember.shift || STAFF_SHIFTS[1]);
    setEAuthRole(selectedMember.authRole || 'staff');
    setEStatus(selectedMember.status || 'Active');
    setEDisabled(Boolean(selectedMember.disabled));
    setEPassword('');
    setEShowPassword(false);
    setEPresetId('');
    setEModules(
      Array.isArray(selectedMember.modules) ? [...selectedMember.modules] : [...DEFAULT_STAFF_MODULES]
    );
    setEPermissions(
      Array.isArray(selectedMember.permissions)
        ? [...selectedMember.permissions]
        : [...DEFAULT_STAFF_PERMISSIONS]
    );
    setEScopeMode(getMemberScopeMode(selectedMember));
    setEStageIds(
      Array.isArray(selectedMember.approvedStageIds) ? [...selectedMember.approvedStageIds] : []
    );
    setEditError('');
  }, [selectedMember?.id, selectedMember?.updatedAt]);

  // Helper: apply department defaults into the Add Staff modal
  const hydrateCreateFromDepartment = (dept) => {
    const tpl = resolveDeptTemplate(departmentTemplates, dept, stages);
    setCPresetId(tpl.presetId || '');
    setCModules(tpl.modules);
    setCPermissions(tpl.permissions);
    setCScopeMode(tpl.approvalScopeMode);
    setCStageIds(tpl.approvedStageIds);
  };

  const openCreateModal = (defaultDept) => {
    const dept = defaultDept || selectedDepartment || deptOptions[0] || 'Designing';
    setCName('');
    setCEmail('');
    setCPassword('');
    setCShowPassword(false);
    setCRoleTitle('');
    setCAuthRole('staff');
    setCDept(dept);
    setCShift(STAFF_SHIFTS[1]);
    setCShowCustomize(false);
    hydrateCreateFromDepartment(dept);
    setCreateError('');
    setCreateOpen(true);
  };

  const openDepartmentDefaults = (dept) => {
    const tpl = resolveDeptTemplate(departmentTemplates, dept, stages);
    setTemplateModalDept(dept);
    setTplPresetId(tpl.presetId || '');
    setTplModules(tpl.modules);
    setTplPermissions(tpl.permissions);
    setTplScopeMode(tpl.approvalScopeMode);
    setTplStageIds(tpl.approvedStageIds);
    setTemplateError('');
  };

  const handleSaveDepartmentDefaults = async (e) => {
    e?.preventDefault();
    if (!templateModalDept || !onUpdateDepartmentTemplate || savingTemplate) return;
    setSavingTemplate(true);
    setTemplateError('');
    try {
      await onUpdateDepartmentTemplate({
        department: templateModalDept,
        modules: tplModules,
        permissions: tplPermissions,
        approvalScopeMode: tplScopeMode,
        approvedStageIds: tplScopeMode === 'all' ? [] : tplStageIds,
      });
      setBanner(`Saved default permissions & approved stages for ${templateModalDept} Department.`);
      setTemplateModalDept(null);
    } catch (err) {
      setTemplateError(extractFirebaseErrorMessage(err, 'Unable to update department defaults.'));
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleCreate = async (e) => {
    e?.preventDefault();
    if (savingCreate) return;
    if (!cName.trim() || !cEmail.trim()) {
      setCreateError('Full Name and Work Email are required.');
      return;
    }
    if (cPassword && cPassword.length < 6) {
      setCreateError('Initial Password must be at least 6 characters (or leave blank for a setup link).');
      return;
    }
    setCreateError('');
    setSavingCreate(true);
    try {
      const payload = {
        name: cName.trim(),
        email: cEmail.trim(),
        ...(cPassword ? { password: cPassword } : {}),
        authRole: cAuthRole,
        role: cRoleTitle.trim(),
        department: cDept,
        shift: cShift,
        ...(cAuthRole === 'staff'
          ? {
              modules: cModules,
              permissions: cPermissions,
              approvalScopeMode: cScopeMode,
              approvedStageIds: cScopeMode === 'all' ? [] : cStageIds,
            }
          : {}),
      };
      const result = await onAddStaff(payload);
      setBannerSetupLink(result?.setupLink || '');
      setCopiedLink(false);
      const loginTabHint =
        cAuthRole === 'staff'
          ? ' Sign in using the "Staff Login" tab.'
          : ' Sign in using the "Admin Login" tab.';
      setBanner(
        result?.passwordSetByAdmin
          ? `Created ${cAuthRole} account for ${cName.trim()} (${cEmail.trim()}) with the password you set.${loginTabHint}`
          : result?.setupLink
          ? `Created ${cAuthRole} account for ${cName.trim()} (${cEmail.trim()}). No email sender is active yet — copy the one-time password setup link below or use "Forgot password?" on the login page.${loginTabHint}`
          : `Created ${cAuthRole} account for ${cName.trim()} (${cEmail.trim()}). Ask them to click "Forgot password?" on the login page to set their password.${loginTabHint}`
      );
      setCPassword('');
      setCreateOpen(false);
    } catch (err) {
      setCreateError(extractFirebaseErrorMessage(err, 'Unable to create staff account.'));
    } finally {
      setSavingCreate(false);
    }
  };

  const handleSaveMember = async (e) => {
    e?.preventDefault();
    if (!selectedMember || savingEdit) return;
    if (!eName.trim() || !eEmail.trim()) {
      setEditError('Full Name and Work Email are required.');
      return;
    }
    if (ePassword && ePassword.length < 6) {
      setEditError('New Password must be at least 6 characters.');
      return;
    }
    setEditError('');
    setSavingEdit(true);
    try {
      const patch = {
        name: eName.trim(),
        email: eEmail.trim(),
        role: eRoleTitle.trim(),
        department: eDept,
        shift: eShift,
        authRole: eAuthRole,
        status: eStatus,
        disabled: eDisabled,
        ...(ePassword ? { password: ePassword } : {}),
        ...(eAuthRole === 'staff'
          ? {
              modules: eModules,
              permissions: ePermissions,
              approvalScopeMode: eScopeMode,
              approvedStageIds: eScopeMode === 'all' ? [] : eStageIds,
            }
          : {}),
      };
      await onUpdateStaff(selectedMember.id, patch);
      setBannerSetupLink('');
      setBanner(
        ePassword
          ? `Saved profile, access controls, and updated password for ${eName.trim()}.`
          : `Saved profile & access controls for ${eName.trim()}.`
      );
      setEPassword('');
    } catch (err) {
      setEditError(extractFirebaseErrorMessage(err, 'Unable to update staff account.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCycleStatus = async (member, e) => {
    e?.stopPropagation();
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
      // Handled globally by App.jsx
    } finally {
      setUpdatingStaffId('');
    }
  };

  const handleResetPassword = async (member, e) => {
    e?.stopPropagation();
    if (!onResendPasswordReset || resettingStaffId) return;
    setResettingStaffId(member.id);
    try {
      const res = await onResendPasswordReset(member.id);
      setBannerSetupLink(res?.setupLink || '');
      setCopiedLink(false);
      setBanner(
        res?.setupLink
          ? `Generated a one-time password setup link for ${member.email}. Copy and share it below (or they can use "Forgot password?" on the login page).`
          : res?.sent
          ? `Password reset email queued for ${member.email}.`
          : `Logged password reset request for ${member.email}. Ask them to click "Forgot password?" on the login page.`
      );
    } catch {
      // Handled globally by App.jsx
    } finally {
      setResettingStaffId('');
    }
  };

  // Counts & Grouping
  const approvalsByStaffId = useMemo(() => {
    const map = {};
    for (const apr of stageApprovals) {
      const sid = apr.actorStaffId;
      if (!sid) continue;
      if (!map[sid]) map[sid] = [];
      map[sid].push(apr);
    }
    return map;
  }, [stageApprovals]);

  const membersByDept = useMemo(() => {
    const grouped = {};
    for (const dept of deptOptions) grouped[dept] = [];
    for (const member of staffList) {
      const mKey = normalizeDeptKey(member.department);
      const matchedDept = deptOptions.find((d) => normalizeDeptKey(d) === mKey);
      if (matchedDept) {
        grouped[matchedDept].push(member);
      } else {
        const fallback = member.department || 'Unassigned';
        if (!grouped[fallback]) grouped[fallback] = [];
        grouped[fallback].push(member);
      }
    }
    return grouped;
  }, [staffList, deptOptions]);

  const filteredStaff = useMemo(() => {
    if (!searchQuery.trim()) return staffList;
    const q = searchQuery.toLowerCase();
    return staffList.filter(
      (s) =>
        (s.name || '').toLowerCase().includes(q) ||
        (s.department || '').toLowerCase().includes(q) ||
        (s.role || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q)
    );
  }, [staffList, searchQuery]);

  const filteredApprovals = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return stageApprovals.filter((apr) => {
      if (
        aprDeptFilter !== 'all' &&
        normalizeDeptKey(apr.actorDepartment) !== normalizeDeptKey(aprDeptFilter)
      ) {
        return false;
      }
      if (aprStageFilter !== 'all' && apr.stageId !== aprStageFilter) return false;
      if (aprDateFilter && apr.dateKey !== aprDateFilter) return false;
      if (q) {
        const hay = `${apr.orderId} ${apr.customerName} ${apr.actorName} ${apr.stageName} ${apr.nextStageName || ''} ${apr.actorDepartment}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stageApprovals, aprDeptFilter, aprStageFilter, aprDateFilter, searchQuery]);

  const totalActiveStaff = staffList.filter((m) => !m.disabled && m.status === 'Active').length;

  const openMemberProfile = (member, tab = 'overview') => {
    setBanner('');
    setBannerSetupLink('');
    setSelectedStaffId(member.id);
    setMemberTab(tab);
  };

  const handleCopySetupLink = async () => {
    if (!bannerSetupLink) return;
    try {
      await navigator.clipboard.writeText(bannerSetupLink);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      window.prompt('Copy this one-time password setup link:', bannerSetupLink);
    }
  };

  const renderBanner = () => {
    if (!banner) return null;
    return (
      <div
        className="ui-alert ui-alert--success"
        style={{ display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'stretch' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span>{banner}</span>
          </span>
          <button
            type="button"
            className="ui-icon-btn"
            onClick={() => {
              setBanner('');
              setBannerSetupLink('');
            }}
            aria-label="Dismiss notice"
          >
            <X size={14} />
          </button>
        </div>
        {bannerSetupLink && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              readOnly
              className="ui-input ui-input--sm"
              style={{ flex: 1, minWidth: 220, fontSize: 12 }}
              value={bannerSetupLink}
              aria-label="One-time password setup link"
              onFocus={(e) => e.target.select()}
            />
            <Button type="button" size="sm" variant="secondary" onClick={handleCopySetupLink}>
              <Copy size={13} />
              <span>{copiedLink ? 'Copied!' : 'Copy Setup Link'}</span>
            </Button>
          </div>
        )}
      </div>
    );
  };

  // =========================================================================
  // LEVEL 3: STAFF MEMBER PROFILE
  // =========================================================================
  if (selectedMember) {
    const memberApprovals = (approvalsByStaffId[selectedMember.id] || []).filter((apr) => {
      if (aprStageFilter !== 'all' && apr.stageId !== aprStageFilter) return false;
      if (aprDateFilter && apr.dateKey !== aprDateFilter) return false;
      return true;
    });
    const memberActivity = auditLogs.filter((l) => l.actorStaffId === selectedMember.id);
    const assignedOrders = orders.filter((o) => o.assignedStaffId === selectedMember.id);
    const stageLabels = getMemberStageLabels(selectedMember, stages);
    const isSelf = Boolean(currentUser?.staffId && selectedMember.id === currentUser.staffId);
    const totalMemberApprovals = (approvalsByStaffId[selectedMember.id] || []).length;

    return (
      <div className="crm-stack">
        <div className="stf-breadcrumb">
          <button
            type="button"
            className="stf-breadcrumb__link"
            onClick={() => {
              setSelectedStaffId(null);
              setSelectedDepartment(null);
            }}
          >
            Staff
          </button>
          <ChevronRight size={14} />
          <button
            type="button"
            className="stf-breadcrumb__link"
            onClick={() => {
              setSelectedDepartment(selectedMember.department || null);
              setSelectedStaffId(null);
            }}
          >
            {selectedMember.department || 'Team'}
          </button>
          <ChevronRight size={14} />
          <span style={{ color: 'var(--color-ink-primary)', fontWeight: 600 }}>
            {selectedMember.name}
          </span>
        </div>

        {renderBanner()}

        {/* Member Header Banner */}
        <div className="stf-banner">
          <div className="stf-banner__left">
            <div className="stf-avatar">{getInitials(selectedMember.name)}</div>
            <div style={{ minWidth: 0 }}>
              <h1 className="stf-banner__title">
                <span>{selectedMember.name}</span>
                {selectedMember.authRole === 'admin' ? (
                  <Badge tone="blue">Admin</Badge>
                ) : (
                  <Badge tone="neutral">Staff</Badge>
                )}
                {selectedMember.disabled && <Badge tone="danger">Disabled</Badge>}
              </h1>
              <p className="stf-banner__sub">
                <span>{selectedMember.role || 'Team Member'}</span>
                <span>·</span>
                <span>{selectedMember.department || '—'} Department</span>
                <span>·</span>
                <span>{selectedMember.email}</span>
              </p>
            </div>
          </div>

          <div className="stf-banner__actions">
            <button
              type="button"
              disabled={updatingStaffId === selectedMember.id}
              onClick={(e) => handleCycleStatus(selectedMember, e)}
              style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
              title="Click to cycle staff status"
            >
              <Badge tone={getStatusBadgeTone(selectedMember.status)}>
                {selectedMember.status}
              </Badge>
            </button>
            {onResendPasswordReset && !selectedMember.disabled && (
              <Button
                variant="secondary"
                size="sm"
                disabled={resettingStaffId === selectedMember.id}
                onClick={(e) => handleResetPassword(selectedMember, e)}
              >
                <KeyRound size={14} />
                <span>Reset Password</span>
              </Button>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedStaffId(null)}
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </Button>
          </div>
        </div>

        {/* Profile Tabs */}
        <div className="ord-pill-tabs" role="tablist" aria-label="Staff profile sections">
          <button
            type="button"
            role="tab"
            aria-selected={memberTab === 'overview'}
            className={`ord-pill-tab ${memberTab === 'overview' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setMemberTab('overview')}
          >
            <User size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={memberTab === 'approvals'}
            className={`ord-pill-tab ${memberTab === 'approvals' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setMemberTab('approvals')}
          >
            <CheckSquare size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
            Approvals ({totalMemberApprovals})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={memberTab === 'activity'}
            className={`ord-pill-tab ${memberTab === 'activity' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setMemberTab('activity')}
          >
            <Activity size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
            Activity ({memberActivity.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={memberTab === 'access'}
            className={`ord-pill-tab ${memberTab === 'access' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setMemberTab('access')}
          >
            <SlidersHorizontal size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
            Access &amp; Controls
          </button>
        </div>

        {memberTab === 'overview' && (
          <div className="crm-stack" style={{ gap: 14 }}>
            <div className="stf-kpis">
              <div className="stf-kpi">
                <span className="stf-kpi__label">Total Approvals</span>
                <span className="stf-kpi__value">{totalMemberApprovals}</span>
                <span className="stf-kpi__sub">Stages completed &amp; moved</span>
              </div>
              <div className="stf-kpi">
                <span className="stf-kpi__label">Assigned Orders</span>
                <span className="stf-kpi__value">{assignedOrders.length}</span>
                <span className="stf-kpi__sub">Currently active</span>
              </div>
              <div className="stf-kpi">
                <span className="stf-kpi__label">Approved Stages</span>
                <span className="stf-kpi__value">
                  {selectedMember.authRole === 'admin' || getMemberScopeMode(selectedMember) === 'all'
                    ? 'All'
                    : stageLabels.length}
                </span>
                <span className="stf-kpi__sub">Authorized workflow stages</span>
              </div>
              <div className="stf-kpi">
                <span className="stf-kpi__label">CRM Actions</span>
                <span className="stf-kpi__value">{memberActivity.length}</span>
                <span className="stf-kpi__sub">Recorded audit events</span>
              </div>
            </div>

            <div className="stf-panel-section">
              <h3 className="stf-panel-section__title">Staff Information</h3>
              <div className="stf-info-grid">
                <div>
                  <div className="stf-info-item__label">Full Name</div>
                  <div className="stf-info-item__val">{selectedMember.name}</div>
                </div>
                <div>
                  <div className="stf-info-item__label">Work Email</div>
                  <div className="stf-info-item__val">{selectedMember.email}</div>
                </div>
                <div>
                  <div className="stf-info-item__label">Department</div>
                  <div className="stf-info-item__val">{selectedMember.department || '—'}</div>
                </div>
                <div>
                  <div className="stf-info-item__label">Job Title</div>
                  <div className="stf-info-item__val">{selectedMember.role || '—'}</div>
                </div>
                <div>
                  <div className="stf-info-item__label">Shift</div>
                  <div className="stf-info-item__val">{selectedMember.shift || '—'}</div>
                </div>
                <div>
                  <div className="stf-info-item__label">Account Updated</div>
                  <div className="stf-info-item__val">{formatDateTime(selectedMember.updatedAt)}</div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 12 }}>
                <div className="stf-info-item__label" style={{ marginBottom: 8 }}>
                  Authorized Stages to Approve
                </div>
                <div className="stf-chip-list">
                  {stageLabels.length === 0 ? (
                    <Badge tone="neutral">View-only (No approval stages)</Badge>
                  ) : (
                    stageLabels.map((lbl) => (
                      <Badge key={lbl} tone="blue">
                        {lbl}
                      </Badge>
                    ))
                  )}
                </div>
              </div>
            </div>

            <Card noPadding>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
                <h3 className="stf-panel-section__title">Assigned Active Orders ({assignedOrders.length})</h3>
              </div>
              {assignedOrders.length === 0 ? (
                <div className="stf-empty-inline">No active orders currently assigned to {selectedMember.name}.</div>
              ) : (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Order No.</th>
                        <th>Party</th>
                        <th>Current Stage</th>
                        <th>Due Date</th>
                        <th>Qty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignedOrders.map((ord) => {
                        const stg = stages.find((s) => s.id === ord.stageId);
                        return (
                          <tr
                            key={ord.id}
                            style={{ cursor: 'pointer' }}
                            onClick={() => onSelectOrder?.(ord)}
                          >
                            <td style={{ fontWeight: 700, color: 'var(--color-blue-primary)' }}>
                              {ord.id}
                            </td>
                            <td>{ord.customerName}</td>
                            <td>
                              <Badge tone="blue">{stg?.name || ord.stageId}</Badge>
                            </td>
                            <td>{ord.dueDate || '—'}</td>
                            <td>{ord.totalQty || 0} pcs</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        )}

        {memberTab === 'approvals' && (
          <div className="crm-stack" style={{ gap: 14 }}>
            <div className="stf-filter-bar">
              <select
                className="ui-input ui-input--sm ui-select"
                style={{ width: 200 }}
                value={aprStageFilter}
                onChange={(e) => setAprStageFilter(e.target.value)}
                aria-label="Filter by stage"
              >
                <option value="all">All Stages</option>
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                className="ui-input ui-input--sm"
                style={{ width: 170 }}
                value={aprDateFilter}
                onChange={(e) => setAprDateFilter(e.target.value)}
                aria-label="Filter by date"
              />
              {(aprStageFilter !== 'all' || aprDateFilter) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setAprStageFilter('all');
                    setAprDateFilter('');
                  }}
                >
                  Clear Filters
                </Button>
              )}
            </div>

            <Card noPadding>
              {memberApprovals.length === 0 ? (
                <div className="stf-empty-inline">
                  No stage approvals recorded for {selectedMember.name} matching your filters.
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
                      {memberApprovals.map((apr) => (
                        <tr key={apr.id}>
                          <td>
                            <button
                              type="button"
                              className="stf-row-link"
                              onClick={() => onSelectOrderById?.(apr.orderId)}
                            >
                              <div className="stf-row-link__name" style={{ fontWeight: 700 }}>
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
            </Card>
          </div>
        )}

        {memberTab === 'activity' && (
          <Card noPadding>
            {memberActivity.length === 0 ? (
              <div className="stf-empty-inline">
                No audit activity recorded for {selectedMember.name} yet.
              </div>
            ) : (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Action</th>
                      <th>Category</th>
                      <th>Record</th>
                      <th>Details</th>
                      <th>Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {memberActivity.map((log) => (
                      <tr key={log.auditId}>
                        <td style={{ fontWeight: 600 }}>{log.actionLabel || log.actionType}</td>
                        <td>
                          <Badge tone="neutral">{log.category}</Badge>
                        </td>
                        <td>{log.affectedRecord || log.orderNumber || '—'}</td>
                        <td style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)' }}>
                          {log.description}
                        </td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                          {formatDateTime(log.timestamp)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        )}

        {memberTab === 'access' && (
          <form onSubmit={handleSaveMember} className="crm-stack" style={{ gap: 14 }}>
            {editError && (
              <div className="ui-alert ui-alert--error" role="alert">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{editError}</span>
              </div>
            )}

            <div className="stf-panel-section">
              <h3 className="stf-panel-section__title">Account Details &amp; Status</h3>
              <div className="form-grid-2">
                <Input
                  id="sp-name"
                  label="Full Name"
                  value={eName}
                  onChange={(ev) => setEName(ev.target.value)}
                />
                <Input
                  id="sp-email"
                  type="email"
                  label="Work Email"
                  value={eEmail}
                  onChange={(ev) => setEEmail(ev.target.value)}
                />
                <Input
                  id="sp-role"
                  label="Job Title"
                  placeholder="e.g. Designer, Cutting Master"
                  value={eRoleTitle}
                  onChange={(ev) => setERoleTitle(ev.target.value)}
                />
                <div className="ui-field">
                  <label className="ui-field__label" htmlFor="sp-dept">
                    Department
                  </label>
                  <select
                    id="sp-dept"
                    className="ui-input ui-select"
                    value={eDept}
                    onChange={(ev) => setEDept(ev.target.value)}
                  >
                    {(deptOptions.includes(eDept) || !eDept
                      ? deptOptions
                      : [eDept, ...deptOptions]
                    ).map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ui-field">
                  <label className="ui-field__label" htmlFor="sp-shift">
                    Shift
                  </label>
                  <select
                    id="sp-shift"
                    className="ui-input ui-select"
                    value={eShift}
                    onChange={(ev) => setEShift(ev.target.value)}
                  >
                    {(!eShift || STAFF_SHIFTS.includes(eShift)
                      ? STAFF_SHIFTS
                      : [eShift, ...STAFF_SHIFTS]
                    ).map((sh) => (
                      <option key={sh} value={sh}>
                        {sh}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ui-field">
                  <label className="ui-field__label" htmlFor="sp-status">
                    Work Status
                  </label>
                  <select
                    id="sp-status"
                    className="ui-input ui-select"
                    value={eStatus}
                    onChange={(ev) => setEStatus(ev.target.value)}
                  >
                    {STAFF_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="ui-field">
                  <label className="ui-field__label" htmlFor="sp-auth-role">
                    Account Type
                  </label>
                  <select
                    id="sp-auth-role"
                    className="ui-input ui-select"
                    value={eAuthRole}
                    disabled={isSelf}
                    onChange={(ev) => setEAuthRole(ev.target.value)}
                  >
                    {AUTH_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r === 'admin' ? 'Admin (Full CRM Control)' : 'Staff (Configurable Access)'}
                      </option>
                    ))}
                  </select>
                </div>
                {!isSelf && (
                  <Input
                    id="sp-new-password"
                    type={eShowPassword ? 'text' : 'password'}
                    label="Set New Password (Optional)"
                    placeholder="Min 6 chars — leave blank to keep current"
                    value={ePassword}
                    onChange={(ev) => setEPassword(ev.target.value)}
                    autoComplete="new-password"
                    trailing={
                      <button
                        type="button"
                        className="ui-icon-btn"
                        onClick={() => setEShowPassword((p) => !p)}
                        aria-label={eShowPassword ? 'Hide password' : 'Show password'}
                      >
                        {eShowPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    }
                  />
                )}
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 500,
                  marginTop: 4,
                  color: eDisabled ? '#b91c1c' : 'var(--color-ink-primary)',
                }}
              >
                <input
                  type="checkbox"
                  checked={eDisabled}
                  disabled={isSelf}
                  onChange={(ev) => setEDisabled(ev.target.checked)}
                />
                <span>
                  Deactivate account (immediately revokes login and blocks all CRM access)
                </span>
              </label>
            </div>

            {eAuthRole === 'staff' && (
              <StaffAccessEditor
                stages={stages}
                modules={eModules}
                permissions={ePermissions}
                approvalScopeMode={eScopeMode}
                approvedStageIds={eStageIds}
                activePresetId={ePresetId}
                departmentLabel={eDept}
                onApplyPreset={(preset) => {
                  setEPresetId(preset.id);
                  setEModules([...preset.modules]);
                  setEPermissions([...preset.permissions]);
                  setEScopeMode(preset.approvalScopeMode);
                  setEStageIds([...preset.approvedStageIds]);
                  if (!eRoleTitle.trim()) setERoleTitle(preset.jobTitle || '');
                }}
                onApplyDepartmentDefaults={() => {
                  const tpl = resolveDeptTemplate(departmentTemplates, eDept, stages);
                  setEPresetId(tpl.presetId || '');
                  setEModules(tpl.modules);
                  setEPermissions(tpl.permissions);
                  setEScopeMode(tpl.approvalScopeMode);
                  setEStageIds(tpl.approvedStageIds);
                }}
                onChangeModules={setEModules}
                onChangePermissions={setEPermissions}
                onChangeApprovalScopeMode={setEScopeMode}
                onChangeApprovedStageIds={setEStageIds}
              />
            )}

            <div className="stf-save-bar">
              <span style={{ fontSize: 13, color: 'var(--color-ink-secondary)', fontWeight: 500 }}>
                Changes sync live to {selectedMember.name}&rsquo;s session immediately.
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  type="submit"
                  variant="primary"
                  loading={savingEdit}
                  disabled={savingEdit}
                >
                  Save Changes
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    );
  }

  // =========================================================================
  // LEVEL 2: DEPARTMENT DETAIL VIEW
  // =========================================================================
  const deptModalNode = (
    <Modal
      open={Boolean(templateModalDept)}
      onClose={savingTemplate ? undefined : () => setTemplateModalDept(null)}
      title={templateModalDept ? `Default Access — ${templateModalDept} Department` : 'Department Defaults'}
      size="lg"
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => setTemplateModalDept(null)}
            disabled={savingTemplate}
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSaveDepartmentDefaults}
            loading={savingTemplate}
            disabled={savingTemplate}
          >
            Save Defaults
          </Button>
        </>
      }
    >
      <div className="crm-stack" style={{ gap: 14 }}>
        {templateError && (
          <div className="ui-alert ui-alert--error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{templateError}</span>
          </div>
        )}
        <p style={{ margin: 0, fontSize: 13, color: 'var(--color-ink-secondary)' }}>
          These defaults automatically pre-fill whenever you add a new staff member to{' '}
          <strong>{templateModalDept}</strong>. Existing accounts keep their custom settings.
        </p>
        <StaffAccessEditor
          stages={stages}
          modules={tplModules}
          permissions={tplPermissions}
          approvalScopeMode={tplScopeMode}
          approvedStageIds={tplStageIds}
          activePresetId={tplPresetId}
          onApplyPreset={(preset) => {
            setTplPresetId(preset.id);
            setTplModules([...preset.modules]);
            setTplPermissions([...preset.permissions]);
            setTplScopeMode(preset.approvalScopeMode);
            setTplStageIds([...preset.approvedStageIds]);
          }}
          onChangeModules={setTplModules}
          onChangePermissions={setTplPermissions}
          onChangeApprovalScopeMode={setTplScopeMode}
          onChangeApprovedStageIds={setTplStageIds}
        />
      </div>
    </Modal>
  );

  const createModalNode = (
    <Modal
      open={createOpen}
      onClose={savingCreate ? undefined : () => setCreateOpen(false)}
      title="Add Factory Staff Member"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={savingCreate}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleCreate} loading={savingCreate} disabled={savingCreate}>
            Create Staff Account
          </Button>
        </>
      }
    >
      <form onSubmit={handleCreate} className="crm-stack" style={{ gap: 14 }}>
        {createError && (
          <div className="ui-alert ui-alert--error" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0 }} />
            <span>{createError}</span>
          </div>
        )}
        <div className="form-grid-2">
          <Input
            id="staff-name"
            label="Full Name"
            value={cName}
            onChange={(e) => setCName(e.target.value)}
            placeholder="e.g. Deepak Joshi"
          />
          <Input
            id="staff-email"
            type="email"
            label="Work Email"
            value={cEmail}
            onChange={(e) => setCEmail(e.target.value)}
            placeholder="deepak@athelitpro.com"
          />
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="staff-dept">
              Department
            </label>
            <select
              id="staff-dept"
              className="ui-input ui-select"
              value={cDept}
              onChange={(e) => {
                const nextDept = e.target.value;
                setCDept(nextDept);
                if (cAuthRole === 'staff') {
                  hydrateCreateFromDepartment(nextDept);
                }
              }}
            >
              {deptOptions.map((dept) => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </div>
          <Input
            id="staff-role-title"
            label="Job Title"
            value={cRoleTitle}
            onChange={(e) => setCRoleTitle(e.target.value)}
            placeholder="e.g. Designer, Order Taker"
          />
          <div className="ui-field">
            <label className="ui-field__label" htmlFor="staff-auth-role">
              Access Level
            </label>
            <select
              id="staff-auth-role"
              className="ui-input ui-select"
              value={cAuthRole}
              onChange={(e) => setCAuthRole(e.target.value)}
            >
              {AUTH_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r === 'admin' ? 'Admin (Full CRM Access)' : 'Staff (Department & Custom Access)'}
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
              value={cShift}
              onChange={(e) => setCShift(e.target.value)}
            >
              {STAFF_SHIFTS.map((sh) => (
                <option key={sh} value={sh}>
                  {sh}
                </option>
              ))}
            </select>
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <Input
              id="staff-initial-password"
              type={cShowPassword ? 'text' : 'password'}
              label="Initial Password (Optional)"
              placeholder="Set a password (min 6 chars) to log in immediately, or leave blank for a setup link"
              value={cPassword}
              onChange={(e) => setCPassword(e.target.value)}
              autoComplete="new-password"
              trailing={
                <button
                  type="button"
                  className="ui-icon-btn"
                  onClick={() => setCShowPassword((p) => !p)}
                  aria-label={cShowPassword ? 'Hide password' : 'Show password'}
                >
                  {cShowPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              }
            />
          </div>
        </div>

        {cAuthRole === 'staff' && (
          <div className="crm-stack" style={{ gap: 10 }}>
            <div
              className="od-readonly-stage"
              style={{
                justifyContent: 'space-between',
                background: 'var(--color-blue-tint)',
                borderColor: 'var(--color-blue-border)',
              }}
            >
              <span>
                Pre-filled with <strong>{cDept}</strong> defaults:{' '}
                {cModules.length} screens · {cPermissions.length} permissions ·{' '}
                {cScopeMode === 'all' ? 'All stages' : `${cStageIds.length} approved stages`}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setCShowCustomize((prev) => !prev)}
              >
                {cShowCustomize ? 'Hide Controls' : 'Customize Access'}
              </Button>
            </div>

            {cShowCustomize && (
              <StaffAccessEditor
                stages={stages}
                modules={cModules}
                permissions={cPermissions}
                approvalScopeMode={cScopeMode}
                approvedStageIds={cStageIds}
                activePresetId={cPresetId}
                departmentLabel={cDept}
                onApplyPreset={(preset) => {
                  setCPresetId(preset.id);
                  setCModules([...preset.modules]);
                  setCPermissions([...preset.permissions]);
                  setCScopeMode(preset.approvalScopeMode);
                  setCStageIds([...preset.approvedStageIds]);
                  if (!cRoleTitle.trim()) setCRoleTitle(preset.jobTitle || '');
                }}
                onApplyDepartmentDefaults={() => hydrateCreateFromDepartment(cDept)}
                onChangeModules={setCModules}
                onChangePermissions={setCPermissions}
                onChangeApprovalScopeMode={setCScopeMode}
                onChangeApprovedStageIds={setCStageIds}
              />
            )}
          </div>
        )}

        <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
          {cAuthRole === 'staff'
            ? 'Staff accounts sign in using the "Staff Login" tab with their work email and password.'
            : 'Admin accounts sign in using the "Admin Login" tab with their work email and password.'}
        </div>
      </form>
    </Modal>
  );

  if (selectedDepartment) {
    const DeptIcon = getDepartmentIcon(selectedDepartment);
    const deptMembers = (membersByDept[selectedDepartment] || []).filter((m) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        (m.name || '').toLowerCase().includes(q) ||
        (m.email || '').toLowerCase().includes(q) ||
        (m.role || '').toLowerCase().includes(q)
      );
    });
    const deptTemplate = resolveDeptTemplate(departmentTemplates, selectedDepartment, stages);
    const deptStageLabels =
      deptTemplate.approvalScopeMode === 'all'
        ? ['All Stages']
        : deptTemplate.approvedStageIds.map(
            (id) => stages.find((s) => s.id === id)?.name || id
          );
    const deptApprovals = stageApprovals.filter(
      (apr) => normalizeDeptKey(apr.actorDepartment) === normalizeDeptKey(selectedDepartment)
    );
    const activeCount = deptMembers.filter((m) => !m.disabled && m.status === 'Active').length;

    return (
      <div className="crm-stack">
        <div className="stf-breadcrumb">
          <button
            type="button"
            className="stf-breadcrumb__link"
            onClick={() => setSelectedDepartment(null)}
          >
            Staff
          </button>
          <ChevronRight size={14} />
          <span style={{ color: 'var(--color-ink-primary)', fontWeight: 600 }}>
            {selectedDepartment}
          </span>
        </div>

        {renderBanner()}

        <div className="stf-banner">
          <div className="stf-banner__left">
            <div className="stf-dept-card__icon" style={{ width: 50, height: 50, borderRadius: 14 }}>
              <DeptIcon size={22} />
            </div>
            <div>
              <h1 className="stf-banner__title">{selectedDepartment} Department</h1>
              <p className="stf-banner__sub">
                <span>{activeCount} active of {deptMembers.length} staff</span>
                <span>·</span>
                <span>{deptApprovals.length} approvals recorded</span>
              </p>
              <div className="stf-chip-list" style={{ marginTop: 8 }}>
                {deptStageLabels.length === 0 ? (
                  <Badge tone="neutral">Default: View-only</Badge>
                ) : (
                  deptStageLabels.map((lbl) => (
                    <Badge key={lbl} tone="blue">
                      {lbl}
                    </Badge>
                  ))
                )}
              </div>
            </div>
          </div>

          <div className="stf-banner__actions">
            {onUpdateDepartmentTemplate && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openDepartmentDefaults(selectedDepartment)}
              >
                <Settings2 size={14} />
                <span>Department Defaults</span>
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={() => openCreateModal(selectedDepartment)}
            >
              <Plus size={15} />
              <span>Add to {selectedDepartment}</span>
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSelectedDepartment(null)}
            >
              <ArrowLeft size={14} />
              <span>All Departments</span>
            </Button>
          </div>
        </div>

        {deptMembers.length === 0 ? (
          <Card>
            <div className="ui-empty">
              <div className="ui-empty__title">No staff in {selectedDepartment} yet</div>
              <div className="ui-empty__desc">
                Add your first team member to assign them their screens, stage approvals, and permissions.
              </div>
              <Button
                variant="primary"
                size="sm"
                style={{ marginTop: 12 }}
                onClick={() => openCreateModal(selectedDepartment)}
              >
                <Plus size={14} />
                <span>Add Staff Member</span>
              </Button>
            </div>
          </Card>
        ) : (
          <div className="stf-member-grid">
            {deptMembers.map((member) => {
              const memberApprovalsCount = (approvalsByStaffId[member.id] || []).length;
              const assignedCount = orders.filter((o) => o.assignedStaffId === member.id).length;
              const stageLabels = getMemberStageLabels(member, stages);
              return (
                <div
                  key={member.id}
                  className="stf-member-card"
                  style={member.disabled ? { opacity: 0.65 } : undefined}
                >
                  <div className="stf-member-card__head">
                    <div className="stf-avatar stf-avatar--sm">{getInitials(member.name)}</div>
                    <div className="stf-member-card__info">
                      <div className="stf-member-card__name">{member.name}</div>
                      <div className="stf-member-card__email">
                        {member.role || member.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={updatingStaffId === member.id}
                      onClick={(e) => handleCycleStatus(member, e)}
                      style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                    >
                      <Badge tone={getStatusBadgeTone(member.status)}>{member.status}</Badge>
                    </button>
                  </div>

                  <div className="stf-member-card__stats">
                    <div>
                      <div className="stf-member-card__stat-label">Approvals</div>
                      <div className="stf-member-card__stat-val">{memberApprovalsCount}</div>
                    </div>
                    <div>
                      <div className="stf-member-card__stat-label">Assigned Orders</div>
                      <div className="stf-member-card__stat-val">{assignedCount}</div>
                    </div>
                  </div>

                  <div className="stf-chip-list">
                    {member.authRole === 'admin' && <Badge tone="blue">Admin</Badge>}
                    {member.disabled && <Badge tone="danger">Disabled</Badge>}
                    {stageLabels.length === 0 ? (
                      <Badge tone="neutral">View-only</Badge>
                    ) : (
                      stageLabels.slice(0, 4).map((lbl) => (
                        <Badge key={lbl} tone="blue">
                          {lbl}
                        </Badge>
                      ))
                    )}
                    {stageLabels.length > 4 && (
                      <Badge tone="neutral">+{stageLabels.length - 4}</Badge>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
                    <Button
                      size="sm"
                      variant="primary"
                      style={{ flex: 1 }}
                      onClick={() => openMemberProfile(member, 'overview')}
                    >
                      View Profile
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openMemberProfile(member, 'access')}
                    >
                      <Shield size={13} />
                      <span>Access</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recent Department Approvals */}
        <Card noPadding>
          <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--color-border)' }}>
            <h3 className="stf-panel-section__title">
              Recent Approvals in {selectedDepartment} ({deptApprovals.length})
            </h3>
          </div>
          {deptApprovals.length === 0 ? (
            <div className="stf-empty-inline">
              No stage approvals recorded by {selectedDepartment} members yet.
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>Order</th>
                    <th>Stage Change</th>
                    <th>Action</th>
                    <th>Time (IST)</th>
                  </tr>
                </thead>
                <tbody>
                  {deptApprovals.slice(0, 25).map((apr) => (
                    <tr key={apr.id}>
                      <td style={{ fontWeight: 600 }}>{apr.actorName}</td>
                      <td>
                        <button
                          type="button"
                          className="stf-row-link"
                          onClick={() => onSelectOrderById?.(apr.orderId)}
                        >
                          <div className="stf-row-link__name" style={{ fontWeight: 700 }}>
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
        </Card>

        {deptModalNode}
        {createModalNode}
      </div>
    );
  }

  // =========================================================================
  // LEVEL 1: STAFF OVERVIEW (DEPARTMENTS / ALL STAFF / APPROVALS)
  // =========================================================================
  return (
    <div className="crm-stack">
      <div className="cmd-header">
        <div>
          <h1 className="cmd-title">Staff &amp; Departments</h1>
          <p className="cmd-subtitle">
            Manage team members by department, stage approvals, activity logs, and permissions.
          </p>
        </div>
        <Button variant="primary" onClick={() => openCreateModal()}>
          <Plus size={16} />
          <span>Add Staff Member</span>
        </Button>
      </div>

      {renderBanner()}

      {/* KPI Strip */}
      <div className="stf-kpis">
        <div className="stf-kpi">
          <span className="stf-kpi__label">Total Staff</span>
          <span className="stf-kpi__value">{staffList.length}</span>
          <span className="stf-kpi__sub">Across {deptOptions.length} departments</span>
        </div>
        <div className="stf-kpi">
          <span className="stf-kpi__label">Active Now</span>
          <span className="stf-kpi__value">{totalActiveStaff}</span>
          <span className="stf-kpi__sub">Enabled &amp; on duty</span>
        </div>
        <div className="stf-kpi">
          <span className="stf-kpi__label">Departments</span>
          <span className="stf-kpi__value">{deptOptions.length}</span>
          <span className="stf-kpi__sub">Click any card to manage</span>
        </div>
        <div className="stf-kpi">
          <span className="stf-kpi__label">Stage Approvals</span>
          <span className="stf-kpi__value">{stageApprovals.length}</span>
          <span className="stf-kpi__sub">Tracked live</span>
        </div>
      </div>

      {/* View Switcher */}
      <div className="crm-toolbar">
        <div className="ord-pill-tabs" role="tablist" aria-label="Staff views">
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'departments'}
            className={`ord-pill-tab ${topTab === 'departments' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setTopTab('departments')}
          >
            Departments ({deptOptions.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'all-staff'}
            className={`ord-pill-tab ${topTab === 'all-staff' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setTopTab('all-staff')}
          >
            All Staff ({filteredStaff.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={topTab === 'approvals'}
            className={`ord-pill-tab ${topTab === 'approvals' ? 'ord-pill-tab--active' : ''}`}
            onClick={() => setTopTab('approvals')}
          >
            Approvals ({stageApprovals.length})
          </button>
        </div>
      </div>

      {topTab === 'departments' && (
        <div className="stf-dept-grid">
          {Object.keys(membersByDept)
            .filter((dept) => {
              if (!searchQuery.trim()) return true;
              const q = searchQuery.toLowerCase();
              return (
                dept.toLowerCase().includes(q) ||
                (membersByDept[dept] || []).some((m) => (m.name || '').toLowerCase().includes(q))
              );
            })
            .map((dept) => {
              const Icon = getDepartmentIcon(dept);
              const members = membersByDept[dept] || [];
              const active = members.filter((m) => !m.disabled && m.status === 'Active').length;
              const tpl = resolveDeptTemplate(departmentTemplates, dept, stages);
              const stageLabels =
                tpl.approvalScopeMode === 'all'
                  ? ['All Stages']
                  : tpl.approvedStageIds.map(
                      (id) => stages.find((s) => s.id === id)?.name || id
                    );
              const aprCount = stageApprovals.filter(
                (apr) => normalizeDeptKey(apr.actorDepartment) === normalizeDeptKey(dept)
              ).length;

              return (
                <button
                  key={dept}
                  type="button"
                  className="stf-dept-card"
                  onClick={() => {
                    setBanner('');
                    setSelectedDepartment(dept);
                  }}
                >
                  <div className="stf-dept-card__top">
                    <div className="stf-dept-card__icon">
                      <Icon size={19} />
                    </div>
                    <Badge tone={members.length > 0 ? 'blue' : 'neutral'}>
                      {active}/{members.length} active
                    </Badge>
                  </div>

                  <div>
                    <h2 className="stf-dept-card__name">{dept}</h2>
                    <p className="stf-dept-card__meta">
                      {aprCount} {aprCount === 1 ? 'approval' : 'approvals'} logged
                    </p>
                  </div>

                  <div className="stf-dept-card__stages">
                    {stageLabels.length === 0 ? (
                      <Badge tone="neutral">View-only default</Badge>
                    ) : (
                      stageLabels.slice(0, 3).map((lbl) => (
                        <Badge key={lbl} tone="neutral">
                          {lbl}
                        </Badge>
                      ))
                    )}
                    {stageLabels.length > 3 && (
                      <Badge tone="neutral">+{stageLabels.length - 3}</Badge>
                    )}
                  </div>

                  <div className="stf-dept-card__foot">
                    <span>Open Department</span>
                    <ChevronRight size={15} />
                  </div>
                </button>
              );
            })}
        </div>
      )}

      {topTab === 'all-staff' && (
        <Card noPadding>
          {filteredStaff.length === 0 ? (
            <div className="ui-empty">
              <div className="ui-empty__title">No staff members found</div>
              <div className="ui-empty__desc">
                Add a staff member or try a different search term.
              </div>
            </div>
          ) : (
            <div className="ui-table-wrap">
              <table className="ui-table">
                <thead>
                  <tr>
                    <th>Staff Member</th>
                    <th>Department</th>
                    <th>Approved Stages</th>
                    <th>Permissions</th>
                    <th>Approvals</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStaff.map((member) => {
                    const stageLabels = getMemberStageLabels(member, stages);
                    const permCount =
                      member.authRole === 'admin'
                        ? STAFF_PERMISSIONS.length
                        : Array.isArray(member.permissions)
                        ? member.permissions.length
                        : DEFAULT_STAFF_PERMISSIONS.length;
                    const aprCount = (approvalsByStaffId[member.id] || []).length;
                    return (
                      <tr key={member.id} style={member.disabled ? { opacity: 0.65 } : undefined}>
                        <td>
                          <button
                            type="button"
                            className="stf-row-link"
                            onClick={() => openMemberProfile(member, 'overview')}
                          >
                            <div className="stf-row-link__name" style={{ fontWeight: 600 }}>
                              {member.name}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--color-ink-muted)' }}>
                              {member.email}
                            </div>
                          </button>
                        </td>
                        <td>
                          <div style={{ fontWeight: 500 }}>{member.department || '—'}</div>
                          {member.role && (
                            <div style={{ fontSize: 11.5, color: 'var(--color-ink-muted)' }}>
                              {member.role}
                            </div>
                          )}
                        </td>
                        <td>
                          <div className="stf-chip-list">
                            {stageLabels.length === 0 ? (
                              <Badge tone="neutral">None</Badge>
                            ) : (
                              stageLabels.slice(0, 3).map((lbl) => (
                                <Badge key={lbl} tone="blue">
                                  {lbl}
                                </Badge>
                              ))
                            )}
                            {stageLabels.length > 3 && (
                              <Badge tone="neutral">+{stageLabels.length - 3}</Badge>
                            )}
                          </div>
                        </td>
                        <td>
                          {member.authRole === 'admin' ? (
                            <Badge tone="blue">Admin</Badge>
                          ) : (
                            <Badge tone="neutral">
                              {permCount}/{STAFF_PERMISSIONS.length}
                            </Badge>
                          )}
                          {member.disabled && (
                            <Badge tone="danger" style={{ marginLeft: 5 }}>
                              Disabled
                            </Badge>
                          )}
                        </td>
                        <td style={{ fontWeight: 600 }}>{aprCount}</td>
                        <td>
                          <button
                            type="button"
                            disabled={updatingStaffId === member.id}
                            onClick={(e) => handleCycleStatus(member, e)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                          >
                            <Badge tone={getStatusBadgeTone(member.status)}>{member.status}</Badge>
                          </button>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => openMemberProfile(member, 'access')}
                            >
                              <Shield size={13} />
                              <span>Manage</span>
                            </Button>
                            {onResendPasswordReset && !member.disabled && (
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={resettingStaffId === member.id}
                                onClick={(e) => handleResetPassword(member, e)}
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
      )}

      {topTab === 'approvals' && (
        <div className="crm-stack" style={{ gap: 14 }}>
          <div className="stf-filter-bar">
            <select
              className="ui-input ui-input--sm ui-select"
              style={{ width: 180 }}
              value={aprDeptFilter}
              onChange={(e) => setAprDeptFilter(e.target.value)}
              aria-label="Filter by department"
            >
              <option value="all">All Departments</option>
              {deptOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              className="ui-input ui-input--sm ui-select"
              style={{ width: 190 }}
              value={aprStageFilter}
              onChange={(e) => setAprStageFilter(e.target.value)}
              aria-label="Filter by stage"
            >
              <option value="all">All Stages</option>
              {stages.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              className="ui-input ui-input--sm"
              style={{ width: 170 }}
              value={aprDateFilter}
              onChange={(e) => setAprDateFilter(e.target.value)}
              aria-label="Filter by date"
            />
            {(aprDeptFilter !== 'all' || aprStageFilter !== 'all' || aprDateFilter) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAprDeptFilter('all');
                  setAprStageFilter('all');
                  setAprDateFilter('');
                }}
              >
                Clear
              </Button>
            )}
          </div>

          <Card noPadding>
            {filteredApprovals.length === 0 ? (
              <div className="stf-empty-inline">
                No stage approvals recorded matching your filters.
              </div>
            ) : (
              <div className="ui-table-wrap">
                <table className="ui-table">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Department</th>
                      <th>Order</th>
                      <th>Stage Change</th>
                      <th>Action</th>
                      <th>Time (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredApprovals.map((apr) => (
                      <tr key={apr.id}>
                        <td style={{ fontWeight: 600 }}>{apr.actorName}</td>
                        <td>
                          <Badge tone="neutral">{apr.actorDepartment || '—'}</Badge>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="stf-row-link"
                            onClick={() => onSelectOrderById?.(apr.orderId)}
                          >
                            <div className="stf-row-link__name" style={{ fontWeight: 700 }}>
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
          </Card>
        </div>
      )}

      {deptModalNode}
      {createModalNode}
    </div>
  );
}
