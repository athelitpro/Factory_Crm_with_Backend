import React from 'react';
import { Eye, GitBranch, ShieldCheck } from 'lucide-react';
import {
  ROLE_PRESETS,
  STAFF_MODULES,
  STAFF_PERMISSIONS,
} from '../../../../../shared/constants';
import { Button } from '../ui/Button';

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
  const toggleInList = (list, onChange, id) => {
    if (list.includes(id)) {
      onChange(list.filter((item) => item !== id));
    } else {
      onChange([...list, id]);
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
              onClick={() => onChangeModules(['overview', 'orders', 'production'])}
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
                  onChange={() => toggleInList(modules, onChangeModules, mod.id)}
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
              onClick={() =>
                onChangePermissions(['orders.view', 'production.view', 'dispatch.view', 'reports.view'])
              }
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
                        onChange={() => toggleInList(permissions, onChangePermissions, perm.id)}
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
