import React from 'react';

export function StageProgress({ stages, currentStageId, compact = false }) {
  const total = stages.length || 1;
  const idx = Math.max(
    0,
    stages.findIndex((s) => s.id === currentStageId)
  );
  const currentStage = stages[idx];
  const percent = Math.round(((idx + 1) / total) * 100);

  return (
    <div className="ui-progress">
      <div className="ui-progress__meta">
        <span>{compact ? currentStage?.name : `${currentStage?.name || 'Unknown'} (${idx + 1}/${total})`}</span>
        <span style={{ color: 'var(--color-blue-primary)', fontWeight: 600 }}>{percent}%</span>
      </div>
      <div className="ui-progress__track" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <div className="ui-progress__fill" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
