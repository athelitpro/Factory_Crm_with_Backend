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
