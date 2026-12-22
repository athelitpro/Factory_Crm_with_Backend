import React, { useState } from 'react';
import {
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  RotateCcw,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Badge } from '../components/ui/Badge';
import { extractFirebaseErrorMessage } from '../../../../shared/firebase';

export function WorkflowStagesView({
  stages = [],
  orders = [],
  onAddStage,
  onRenameStage,
  onDeleteStage,
  onMoveStageOrder,
  onResetStages,
}) {
  const [newStageName, setNewStageName] = useState('');
  const [newStageDesc, setNewStageDesc] = useState('');
  const [stageError, setStageError] = useState('');
  const [busy, setBusy] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');

  const handleAddStage = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (!newStageName.trim()) {
      setStageError('Enter a stage name.');
      return;
    }
    setStageError('');
    setBusy(true);
    try {
      await onAddStage(newStageName.trim(), newStageDesc.trim() || 'Custom production stage');
      setNewStageName('');
      setNewStageDesc('');
    } catch (err) {
      setStageError(extractFirebaseErrorMessage(err, 'Unable to add stage.'));
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (stage) => {
    setEditingId(stage.id);
    setEditName(stage.name);
    setEditDesc(stage.description || '');
    setStageError('');
  };

  const saveEdit = async (id) => {
    if (busy) return;
    if (!editName.trim()) {
      setStageError('Stage name cannot be empty.');
      return;
    }
    setStageError('');
    setBusy(true);
    try {
      await onRenameStage(id, editName.trim(), editDesc.trim());
      setEditingId(null);
    } catch (err) {
      setStageError(extractFirebaseErrorMessage(err, 'Unable to update stage.'));
    } finally {
      setBusy(false);
    }
  };

  const handleMove = async (stageId, direction) => {
    if (busy) return;
    setStageError('');
    setBusy(true);
    try {
      await onMoveStageOrder(stageId, direction);
    } catch (err) {
      setStageError(extractFirebaseErrorMessage(err, 'Unable to reorder stages.'));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (stageId) => {
    if (busy) return;
    if (stages.length <= 2) {
      setStageError('At least 2 production stages are required.');
      return;
    }
    setStageError('');
    setBusy(true);
    try {
      await onDeleteStage(stageId);
    } catch (err) {
      setStageError(extractFirebaseErrorMessage(err, 'Unable to delete stage.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (busy) return;
    setStageError('');
    setBusy(true);
    try {
      await onResetStages();
    } catch (err) {
      setStageError(extractFirebaseErrorMessage(err, 'Unable to reset workflow stages.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="crm-stack">
      <Card
        title="Production Workflow Stages"
        actions={
          <Button variant="secondary" size="sm" onClick={handleReset} disabled={busy}>
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </Button>
        }
      >
        <div className="crm-stack" style={{ gap: 16 }}>
          {stageError && <div className="ui-alert ui-alert--error">{stageError}</div>}

          <div className="stage-config-list">
            {stages.map((stage, idx) => {
              const ordersInStage = orders.filter((o) => o.stageId === stage.id).length;
              const isEditing = editingId === stage.id;

              return (
                <div key={stage.id} className="stage-config-row">
                  <div className="stage-config-row__left">
                    <span className="stage-column__index">{idx + 1}</span>
                    {isEditing ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, flex: 1 }}>
                        <input
                          className="ui-input ui-input--sm"
                          style={{ maxWidth: 200 }}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="Stage name"
                        />
                        <input
                          className="ui-input ui-input--sm"
                          style={{ flex: 1, minWidth: 180 }}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Stage description"
                          aria-label="Stage description"
                        />
                      </div>
                    ) : (
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span>{stage.name}</span>
                          {ordersInStage > 0 && (
                            <Badge tone="blue">{ordersInStage} active</Badge>
                          )}
                        </div>
                        {stage.description && (
                          <div style={{ fontSize: 12.5, color: 'var(--color-ink-muted)' }}>
                            {stage.description}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="stage-config-row__actions">
                    {isEditing ? (
                      <>
                        <Button variant="primary" size="sm" onClick={() => saveEdit(stage.id)} disabled={busy}>
                          <Check size={14} />
                          <span>Save</span>
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setEditingId(null)} disabled={busy}>
                          <X size={14} />
                        </Button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="ui-icon-btn"
                          disabled={busy || idx === 0}
                          onClick={() => handleMove(stage.id, 'up')}
                          aria-label={`Move ${stage.name} up`}
                          title="Move up"
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          className="ui-icon-btn"
                          disabled={busy || idx === stages.length - 1}
                          onClick={() => handleMove(stage.id, 'down')}
                          aria-label={`Move ${stage.name} down`}
                          title="Move down"
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button
                          type="button"
                          className="ui-icon-btn"
                          disabled={busy}
                          onClick={() => startEdit(stage)}
                          aria-label={`Rename ${stage.name}`}
                          title="Rename stage"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="ui-icon-btn"
                          disabled={busy}
                          onClick={() => handleDelete(stage.id)}
                          aria-label={`Remove ${stage.name}`}
                          title="Remove stage"
                        >
                          <Trash2 size={15} color="#b91c1c" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleAddStage}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              paddingTop: 12,
              borderTop: '1px solid var(--color-border)',
              alignItems: 'flex-end',
            }}
          >
            <div style={{ flex: '1 1 200px' }}>
              <Input
                id="add-stage-name"
                size="sm"
                label="New Stage Name"
                placeholder="e.g. Quality Audit"
                value={newStageName}
                onChange={(e) => setNewStageName(e.target.value)}
              />
            </div>
            <div style={{ flex: '2 1 260px' }}>
              <Input
                id="add-stage-desc"
                size="sm"
                label="Description (optional)"
                placeholder="Stage details"
                value={newStageDesc}
                onChange={(e) => setNewStageDesc(e.target.value)}
              />
            </div>
            <Button type="submit" variant="primary" size="sm" style={{ height: 38 }} disabled={busy}>
              <Plus size={15} />
              <span>Add Stage</span>
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}
