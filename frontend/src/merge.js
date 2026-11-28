// src/merge.js
// Merge two copies of a user's data when two devices edited at the same time.
// Rule: everything from `local` (the device that is about to save) wins; items
// that exist only in `remote` are kept and appended. Nothing is silently lost;
// the one trade-off is that an item deleted on the other device can reappear
// if this device still had it.

function mergeById(local, remote, mergeItem) {
  const localItems = local ?? [];
  const remoteItems = remote ?? [];
  const remoteById = new Map(remoteItems.map(r => [r.id, r]));
  const seen = new Set();
  const out = localItems.map(l => {
    seen.add(l.id);
    const r = remoteById.get(l.id);
    return r && mergeItem ? mergeItem(l, r) : l;
  });
  for (const r of remoteItems) if (!seen.has(r.id)) out.push(r);
  return out;
}

function mergePhase(l, r) {
  return {
    ...r, ...l,
    topics: mergeById(l.topics, r.topics),
    projects: mergeById(l.projects, r.projects),
    tasks: mergeById(l.tasks, r.tasks)
  };
}

function mergeGoal(l, r) {
  return { ...r, ...l, phases: mergeById(l.phases, r.phases, mergePhase) };
}

export function mergeDocs(local, remote) {
  if (!remote || !Array.isArray(remote.goals)) return local;
  return { ...remote, ...local, goals: mergeById(local.goals, remote.goals, mergeGoal) };
}
