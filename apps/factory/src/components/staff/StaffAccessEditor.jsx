import React from 'react';
import { Eye, GitBranch, ShieldCheck } from 'lucide-react';
import {
  ROLE_PRESETS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
} from '../../../../../shared/constants';
import { Button } from '../ui/Button';

const MODULE_VIEW_PERM_MAP = {
  orders: 'orders.view',
  events: 'orders.view',
  'new-order': 'orders.create',
  production: 'production.view',
  'order-history': 'dispatch.view',
  reports: 'reports.view',
};

const ACTION_REQUIRED_VIEW_MAP = {
  'orders.create': { perm: 'orders.view', mod: 'new-order' },
  'orders.edit': { perm: 'orders.view', mod: 'orders' },
  'orders.media_upload': { perm: 'orders.view', mod: 'orders' },
  'orders.edit_booking': { perm: 'orders.view', mod: 'orders' },
  'production.stage_status': { perm: 'production.view', mod: 'production' },
  'production.advance': { perm: 'production.view', mod: 'production' },
  'production.reverse': { perm: 'production.view', mod: 'production' },
  'production.reverse_any': { perm: 'production.view', mod: 'production', extraPerms: ['production.reverse'] },
  'production.skip_stages': { perm: 'production.view', mod: 'production' },
  'production.override': { perm: 'production.view', mod: 'production' },
  'cutting.assign': { perm: 'cutting.view', mod: 'collection-line' },
  'cutting.start': { perm: 'cutting.view', mod: 'cutting-tables' },
  'cutting.pause': { perm: 'cutting.view', mod: 'cutting-tables' },
  'cutting.resume': { perm: 'cutting.view', mod: 'cutting-tables' },
  'cutting.complete': { perm: 'cutting.view', mod: 'cutting-tables' },
  'dispatch.complete': { perm: 'dispatch.view', mod: 'order-history' },
};

const VIEW_PERM_TO_MODULE_MAP = {
  'orders.view': ['orders'],
  'orders.create': ['new-order'],
  'production.view': ['production'],
  'cutting.view': ['collection-line', 'cutting-tables'],
  'dispatch.view': ['order-history'],
  'reports.view': ['reports'],
};

const PERMISSION_GROUPS = ['Orders', 'Production', 'Cutting', 'Dispatch', 'Reports'];

export function StaffAccessEditor({
  stages = [],
  modules = [],
  permissions = [],
  approvalScopeMode = 'assigned_stages',
  approvedStageIds = [],
  activePresetId = '',
  showPresets = true,
  onApplyPreset,
  onChangeModules,
  onChangePermissions,
  onChangeApprovalScopeMode,
  onChangeApprovedStageIds,
  onApplyDepartmentDefaults,
  departmentLabel = '',
}) {
  const addUnique = (list, items) => {
    const next = [...list];
    for (const it of items) {
      if (!next.includes(it)) next.push(it);
    }
    return next;
  };

  const toggleInList = (list, onChange, id) => {
    if (list.includes(id)) {
      onChange(list.filter((item) => item !== id));
    } else {
      onChange([...list, id]);
    }
  };

  // Keep Visible CRM Screens cleanly paired with their required *.view permissions
  const handleToggleModule = (modId) => {
    const isTurningOn = !modules.includes(modId);
    const nextModules = isTurningOn
      ? [...modules, modId]
      : modules.filter((m) => m !== modId);
    onChangeModules(nextModules);

    if (modId === 'collection-line' || modId === 'cutting-tables') {
      const anyCuttingOn =
        nextModules.includes('collection-line') || nextModules.includes('cutting-tables');
      if (anyCuttingOn && !permissions.includes('cutting.view')) {
        onChangePermissions([...permissions, 'cutting.view']);
      } else if (!anyCuttingOn && permissions.includes('cutting.view')) {
        onChangePermissions(
          permissions.filter((p) => !p.startsWith('cutting.'))
        );
      }
      return;
    }

    const pairedPerm = MODULE_VIEW_PERM_MAP[modId];
    if (!pairedPerm) return;
    if (isTurningOn && !permissions.includes(pairedPerm)) {
      onChangePermissions([...permissions, pairedPerm]);
    } else if (!isTurningOn && permissions.includes(pairedPerm)) {
      if (modId === 'events') {
        // Turning off Events must not revoke Orders viewing/editing permissions
        return;
      }
      if (pairedPerm === 'orders.view') {
        if (nextModules.includes('events')) {
          return;
        }
        onChangePermissions(
          permissions.filter(
            (p) => !['orders.view', 'orders.edit', 'orders.media_upload', 'orders.edit_booking'].includes(p)
          )
        );
      } else if (pairedPerm === 'production.view') {
        onChangePermissions(
          permissions.filter((p) => !p.startsWith('production.'))
        );
      } else if (pairedPerm === 'dispatch.view') {
        onChangePermissions(
          permissions.filter((p) => !p.startsWith('dispatch.'))
        );
      } else {
        onChangePermissions(permissions.filter((p) => p !== pairedPerm));
      }
    }
  };

  // Keep Action Permissions cleanly paired with the screen & view permission needed to use them
  const handleTogglePermission = (permId) => {
    const isTurningOn = !permissions.includes(permId);
    if (isTurningOn) {
      let nextPerms = addUnique(permissions, [permId]);
      let nextMods = [...modules];
      const req = ACTION_REQUIRED_VIEW_MAP[permId];
      if (req) {
        nextPerms = addUnique(nextPerms, [req.perm, ...(req.extraPerms || [])]);
        nextMods = addUnique(nextMods, [req.mod]);
      }
      if (VIEW_PERM_TO_MODULE_MAP[permId]) {
        nextMods = addUnique(nextMods, VIEW_PERM_TO_MODULE_MAP[permId]);
      }
      onChangePermissions(nextPerms);
      if (nextMods.length !== modules.length) {
        onChangeModules(nextMods);
      }
      return;
    }

    let nextPerms = permissions.filter((p) => p !== permId);
    if (permId === 'production.reverse') {
      nextPerms = nextPerms.filter((p) => p !== 'production.reverse_any');
    }
    let nextMods = [...modules];
    const linkedMods = VIEW_PERM_TO_MODULE_MAP[permId];
    if (linkedMods) {
      nextMods = nextMods.filter((m) => !linkedMods.includes(m));
      if (permId === 'orders.view') {
        nextMods = nextMods.filter((m) => m !== 'events');
        nextPerms = nextPerms.filter(
          (p) => !['orders.edit', 'orders.media_upload', 'orders.edit_booking'].includes(p)
        );
      } else if (permId === 'production.view') {
        nextPerms = nextPerms.filter((p) => !p.startsWith('production.'));
      } else if (permId === 'cutting.view') {
        nextPerms = nextPerms.filter((p) => !p.startsWith('cutting.'));
      } else if (permId === 'dispatch.view') {
        nextPerms = nextPerms.filter((p) => !p.startsWith('dispatch.'));
      }
    }
    onChangePermissions(nextPerms);
    if (nextMods.length !== modules.length) {
      onChangeModules(nextMods);
    }
  };

  return (
    <div className="crm-stack" style={{ gap: 14 }}>
      {showPresets && onApplyPreset && (
        <div className="stf-panel-section">
          <div className="stf-panel-section__head">
            <div>
              <h3 className="stf-panel-section__title">Quick Role Presets</h3>
              <p className="stf-panel-section__sub">
                Pick a preset to auto-fill screens, stages, and permissions, then fine-tune anything below.
              </p>
            </div>
            {onApplyDepartmentDefaults && departmentLabel && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onApplyDepartmentDefaults}
              >
                Use {departmentLabel} Defaults
              </Button>
            )}
          </div>
          <div className="stf-preset-row">
            {ROLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`stf-preset-btn ${
                  activePresetId === preset.id ? 'stf-preset-btn--active' : ''
                }`}
                onClick={() => onApplyPreset(preset)}
                title={preset.description}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 1. Approved Production Stages */}
      <div className="stf-panel-section">
        <div className="stf-panel-section__head">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <span className="st-card__icon" aria-hidden="true" style={{ width: 34, height: 34 }}>
              <GitBranch size={16} />
            </span>
            <div>
              <h3 className="stf-panel-section__title">
                Approved Production Stages
              </h3>
              <p className="stf-panel-section__sub">
                Control which workflow stages this role can approve, update status on, or move forward/backward.
              </p>
            </div>
          </div>

          <div className="ord-pill-tabs" role="group" aria-label="Stage approval scope">
            <button
              type="button"
              className={`ord-pill-tab ${
                approvalScopeMode === 'assigned_stages' ? 'ord-pill-tab--active' : ''
              }`}
              onClick={() => onChangeApprovalScopeMode('assigned_stages')}
            >
              Selected Stages Only
            </button>
            <button
              type="button"
              className={`ord-pill-tab ${
                approvalScopeMode === 'all' ? 'ord-pill-tab--active' : ''
              }`}
              onClick={() => onChangeApprovalScopeMode('all')}
            >
              All Stages
            </button>
          </div>
        </div>

        {approvalScopeMode === 'all' ? (
          <div className="od-readonly-stage" style={{ background: 'var(--color-blue-tint)', borderColor: 'var(--color-blue-border)' }}>
            <span>
              Allowed to act on <strong>every workflow stage</strong> (including any stages added in the future).
            </span>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12.5, color: 'var(--color-ink-secondary)', fontWeight: 600 }}>
                {approvedStageIds.length} of {stages.length} stages selected
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeApprovedStageIds(stages.map((s) => s.id))}
                >
                  Select All
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onChangeApprovedStageIds([])}
                >
                  Clear
                </Button>
              </div>
            </div>
            <div className="stf-check-grid">
              {stages.map((stg, idx) => {
                const checked = approvedStageIds.includes(stg.id);
                return (
                  <label
                    key={stg.id}
                    className={`stf-check-item ${checked ? 'stf-check-item--active' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleInList(approvedStageIds, onChangeApprovedStageIds, stg.id)}
                    />
                    <span>
                      <span style={{ color: 'var(--color-ink-muted)', marginRight: 5 }}>
                        {idx + 1}.
                      </span>
                      {stg.name}
                    </span>
                  </label>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* 2. Visible CRM Screens (Modules) */}
      <div className="stf-panel-section">
        <div className="stf-panel-section__head">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <span className="st-card__icon" aria-hidden="true" style={{ width: 34, height: 34 }}>
              <Eye size={16} />
            </span>
            <div>
              <h3 className="stf-panel-section__title">Visible CRM Screens</h3>
              <p className="stf-panel-section__sub">
                Choose which sidebar sections appear for this user ({modules.length}/{STAFF_MODULES.length} visible).
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChangeModules(STAFF_MODULES.map((m) => m.id))}
            >
              All
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChangeModules(['overview', 'orders', 'production']);
                onChangePermissions(
                  addUnique(
                    permissions.filter((p) => !['orders.create', 'cutting.view', 'dispatch.view', 'reports.view'].includes(p) && !p.startsWith('cutting.') && !p.startsWith('dispatch.')),
                    ['orders.view', 'production.view']
                  )
                );
              }}
            >
              View Core
            </Button>
          </div>
        </div>
        <div className="stf-check-grid">
          {STAFF_MODULES.map((mod) => {
            const checked = modules.includes(mod.id);
            return (
              <label
                key={mod.id}
                className={`stf-check-item ${checked ? 'stf-check-item--active' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => handleToggleModule(mod.id)}
                />
                <span>{mod.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* 3. Action Permissions */}
      <div className="stf-panel-section">
        <div className="stf-panel-section__head">
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <span className="st-card__icon" aria-hidden="true" style={{ width: 34, height: 34 }}>
              <ShieldCheck size={16} />
            </span>
            <div>
              <h3 className="stf-panel-section__title">Action Permissions</h3>
              <p className="stf-panel-section__sub">
                Exact actions enforced on the server ({permissions.length}/{STAFF_PERMISSIONS.length} enabled).
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onChangePermissions(STAFF_PERMISSIONS.map((p) => p.id))}
            >
              All
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChangePermissions(['orders.view', 'production.view', 'dispatch.view', 'reports.view']);
                onChangeModules(['overview', 'orders', 'production', 'order-history', 'reports']);
              }}
            >
              View Only
            </Button>
          </div>
        </div>

        {PERMISSION_GROUPS.map((group) => {
          const groupPerms = STAFF_PERMISSIONS.filter((p) => p.group === group);
          return (
            <div key={group} className="stf-perm-group">
              <div className="stf-perm-group__title">{group}</div>
              <div className="stf-check-grid">
                {groupPerms.map((perm) => {
                  const checked = permissions.includes(perm.id);
                  return (
                    <label
                      key={perm.id}
                      className={`stf-check-item ${checked ? 'stf-check-item--active' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleTogglePermission(perm.id)}
                      />
                      <span>{perm.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
