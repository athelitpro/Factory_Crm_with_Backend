export function isCuttingStage(stage) {
  if (!stage) return false;
  return (
    stage.id === 'stg-cutting' ||
    String(stage.name || '').trim().toLowerCase() === 'cutting'
  );
}

export async function loadOrderedStages(txOrDb, db) {
  const q = db.collection('workflowStages').orderBy('orderIndex', 'asc');
  const snap = typeof txOrDb.get === 'function' ? await txOrDb.get(q) : await q.get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export function appendStageCompletion(stageHistory, stage, completedAt, actor = null) {
  const prev = Array.isArray(stageHistory) ? stageHistory : [];
  if (!stage) return prev;
  const entry = {
    stageId: stage.id,
    stageName: stage.name,
    status: 'Completed',
    completedAt,
  };
  if (actor?.staffId) {
    entry.approvedByStaffId = actor.staffId;
    entry.approvedByName = actor.name || '';
    entry.approvedByDepartment = actor.department || '';
  }
  return [...prev, entry];
}

/**
 * When an order is moved backward / redone to `targetStageOrderIndex`, trims
 * completed entries for that target stage and any stages after it so the visual
 * timeline accurately shows reopened stages as pending/in-progress again.
 * Immutable permanent history remains intact in `stageApprovals` and `auditLogs`.
 */
export function truncateStageHistoryOnReverse(stageHistory, orderedStages, targetStageOrderIndex) {
  if (!Array.isArray(stageHistory)) return [];
  const indexById = new Map();
  for (let i = 0; i < (orderedStages || []).length; i += 1) {
    const s = orderedStages[i];
    indexById.set(s.id, Number.isInteger(s.orderIndex) ? s.orderIndex : i);
  }
  return stageHistory.filter((entry) => {
    const idx = indexById.get(entry?.stageId);
    if (idx === undefined) return true;
    return idx < targetStageOrderIndex;
  });
}
