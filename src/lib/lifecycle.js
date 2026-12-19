// ============================================================
// MediMesh lifecycle rules (pure functions, no Jira, no Forge, no clock).
//   - which status change is allowed for an exchange task
//   - how long a task has really been waiting (from Jira's own "created" time)
//   - the text of the proactive proposal comment
// ============================================================

const HOUR = 3600000;

// Statuses are compared by Jira status CATEGORY, so renamed workflows still work:
//   new = To Do, indeterminate = In Progress, done = Done.
export const STEP = {
  'in progress': { from: 'new', to: 'indeterminate', label: 'In Progress' },
  done: { from: 'indeterminate', to: 'done', label: 'Done' }
};

// Normalises free text such as "in-progress" or "DONE" to a STEP key, or null.
export function normaliseTarget(value) {
  const t = String(value ?? '').trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');
  return STEP[t] ? t : null;
}

// Decides what to do for a task currently in `categoryKey` that should move to `target`.
// Returns { action: 'transition' | 'noop' | 'reject', reason }.
export function planTransition(categoryKey, target) {
  const step = STEP[target];
  if (categoryKey === step.to) return { action: 'noop', reason: `The task is already ${step.label}.` };
  if (categoryKey !== step.from) {
    const need = step.from === 'new' ? 'To Do' : 'In Progress';
    return { action: 'reject', reason: `Only a task that is ${need} can be moved to ${step.label} (order: To Do, In Progress, Done).` };
  }
  return { action: 'transition' };
}

// Picks the workflow transition that leads to the wanted status: exact status name first,
// then the first transition whose destination is in the wanted status category.
export function pickTransition(transitions, target) {
  const step = STEP[target];
  const list = transitions || [];
  return (
    list.find((t) => String(t.to?.name || '').toLowerCase() === target) ||
    list.find((t) => t.to?.statusCategory?.key === step.to) ||
    null
  );
}

// Hours a task has existed, from Jira's real created timestamp. null if the timestamp is unusable.
export function ageHours(createdIso, nowDate) {
  const created = Date.parse(createdIso);
  if (Number.isNaN(created)) return null;
  return Math.max(0, (nowDate.getTime() - created) / HOUR);
}

// Default threshold for the "stuck" view. It is a configurable default, not a measurement.
export const DEFAULT_STUCK_DAYS = 2;

// A task is "stuck" when it is still To Do (status category "new") and older than the threshold.
export function isStuck(task, nowDate, stuckDays = DEFAULT_STUCK_DAYS) {
  if (task.categoryKey !== 'new') return false;
  const h = ageHours(task.created, nowDate);
  return h !== null && h >= stuckDays * 24;
}

// ---------- Proactive proposal comment ----------
// The first line is also the idempotency marker: if any comment already contains it, we never add another.
export const PROPOSAL_MARKER = 'MediMesh proposal';

const stepLine = (s) => `${s.order}. ${s.item} x${s.quantity}: ${s.fromName} to ${s.toName} (offer ${s.offerKey})`;

const optionLines = (title, o) => [`${title} (${o.hops === 1 ? 'direct' : `relay, ${o.hops} transfers`}): ${o.why}`, ...o.steps.map(stepLine)];

// Builds the comment text for one need from analyze() output. `sample` = the need is SAMPLE DATA.
export function buildProposalText(needKey, plan, rejected, impact, sample) {
  const lines = [`${PROPOSAL_MARKER}${sample ? ' (SAMPLE DATA)' : ''} for ${needKey}${plan?.need ? `: ${plan.need}` : ''}`];
  if (plan?.recommended) {
    lines.push(...optionLines('Recommended option', plan.recommended));
    plan.alternatives.slice(0, 3).forEach((a, i) => lines.push(...optionLines(`Alternative ${i + 1}`, a)));
  } else {
    lines.push('No eligible direct match or relay chain was found for this need.');
  }
  const why = rejected.filter((r) => r.needKey === needKey).slice(0, 5);
  lines.push(why.length ? `Excluded: ${why.map((r) => r.why).join(' ')}` : 'Excluded: no same-item offers were rejected.');
  if (impact) lines.push(`Impact: ${impact.matchedNeeds} of ${impact.openNeeds} open needs have an eligible match; ${impact.excludedUnsafe} offer(s) excluded as unsafe (recalled, expired or uncertified).`);
  lines.push('A human must approve; nothing was created.');
  return lines.join('\n');
}
