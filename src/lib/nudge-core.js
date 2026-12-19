// ============================================================
// Stuck-exchange nudge (runs daily as a Forge scheduled trigger, or once on demand from the page).
//
// Rules (each one is unit-tested):
//   - only MediMesh exchange tasks (label mesh-exchange) that are still To Do are considered
//   - "stuck" reuses lifecycle.isStuck: To Do for at least `stuckDays` (default 2), measured from the
//     moment the task last changed status category (Jira field statuscategorychangedate), else from created
//   - ONE comment per task per stuck period: the comment carries a marker with the period start, and a task
//     that already has that marker is skipped. If a task is moved and later gets stuck again, that is a new period.
//   - the comment @mentions the suggested approver (the task's assignee, or else a Teamwork Graph suggestion)
//   - it NEVER changes status, assignee or any field: it only adds a comment. Humans decide.
//   - never throws; failures are counted, not hidden. A cap limits comments per run.
// ============================================================
import { issueToRecord } from './relay-core.js';
import { isStuck, DEFAULT_STUCK_DAYS, ageHours } from './lifecycle.js';
import { searchIssues, addAdfComment, listComments, loadResourceIssues } from './jira.js';
import { resolveApprovers } from './approvers.js';
import { parseStepSummary } from './panel-core.js';
import { slugForName } from './hospitals.js';

export const NUDGE_MARKER = 'MediMesh stuck nudge';
export const MAX_NUDGES_PER_RUN = 25;

// The stuck-days threshold is a configurable default: env var MEDIMESH_STUCK_DAYS (forge variables set), else 2.
export function configuredStuckDays(envValue) {
  const n = Number(envValue);
  return Number.isFinite(n) && n > 0 && n <= 365 ? n : DEFAULT_STUCK_DAYS;
}

// The marker line is the idempotency key: it names the period the nudge is about.
export const markerLine = (periodStart) => `${NUDGE_MARKER} [since ${periodStart}]`;

// Builds the ADF comment. `approver` = { accountId, name, team|null } or null.
export function buildNudgeComment({ periodStart, days, approver }) {
  const lines = [
    { type: 'paragraph', content: [{ type: 'text', text: markerLine(periodStart) }] },
    { type: 'paragraph', content: [{ type: 'text', text: `This approval task has been To Do for ${days} day(s) (a configurable threshold, measured from Jira's own timestamps).` }] }
  ];
  if (approver) {
    lines.push({
      type: 'paragraph',
      content: [
        { type: 'text', text: 'Suggested approver: ' },
        { type: 'mention', attrs: { id: approver.accountId, text: `@${approver.name}` } },
        { type: 'text', text: approver.team ? ` (Team ${approver.team}). A suggestion only.` : '. A suggestion only.' }
      ]
    });
  } else {
    lines.push({ type: 'paragraph', content: [{ type: 'text', text: 'No suggested approver is available (no assignee and no mapped Team).' }] });
  }
  lines.push({ type: 'paragraph', content: [{ type: 'text', text: 'MediMesh changed nothing. A human at the hospital decides; this is a reminder only.' }] });
  return { type: 'doc', version: 1, content: lines };
}

const hasMarker = (comments, periodStart) => JSON.stringify(comments || []).includes(markerLine(periodStart));

// Runs one nudge pass. `project` = a key to limit the search (page/agent use), or null for every project (scheduled run).
// Returns { checked, stuck, nudged:[keys], alreadyNudged, failed }.
export async function runStuckNudge({ requestJira, requestTwg = null, now = () => new Date(), project = null, stuckDays = DEFAULT_STUCK_DAYS, log = () => {}, sleep }) {
  const out = { checked: 0, stuck: 0, nudged: [], alreadyNudged: 0, failed: 0 };
  try {
    const scope = project ? `project = ${project} AND ` : '';
    const r = await searchIssues(requestJira, `${scope}labels = "mesh-exchange" AND statusCategory = "To Do" ORDER BY key ASC`, ['summary', 'labels', 'status', 'created', 'statuscategorychangedate', 'assignee', 'project']);
    if (!r.ok) {
      out.failed++;
      log('MediMesh nudge: could not search for exchange tasks');
      return out;
    }
    out.checked = r.issues.length;
    const nowDate = now();
    const stuck = r.issues
      .map((i) => ({ issue: i, periodStart: i.fields.statuscategorychangedate || i.fields.created }))
      .filter(({ issue, periodStart }) => isStuck({ categoryKey: issue.fields.status?.statusCategory?.key, created: periodStart }, nowDate, stuckDays));
    out.stuck = stuck.length;

    // Raw open issues per project, loaded lazily, only to find which hospital a stuck task sends from (Team lookup).
    const issuesByProject = new Map();
    const projectIssues = async (projectKey) => {
      if (!issuesByProject.has(projectKey)) {
        const all = await loadResourceIssues(requestJira, projectKey);
        issuesByProject.set(projectKey, all.ok ? all.issues : []);
      }
      return issuesByProject.get(projectKey);
    };

    for (const { issue, periodStart } of stuck) {
      if (out.nudged.length >= MAX_NUDGES_PER_RUN) break;
      const existing = await listComments(requestJira, issue.key);
      if (!existing.ok) { out.failed++; continue; }
      if (hasMarker(existing.body?.comments, periodStart)) { out.alreadyNudged++; continue; }

      // Suggested approver: the assignee (set from Teamwork Graph when the task was created), else a fresh lookup
      // in the Team of the hospital that SENDS in this step (named in the task summary MediMesh wrote).
      let approver = issue.fields.assignee?.accountId ? { accountId: issue.fields.assignee.accountId, name: issue.fields.assignee.displayName || 'assignee', team: null } : null;
      const sender = parseStepSummary(issue.fields.summary)?.from;
      if (!approver && requestTwg && sender) {
        const hospital = slugForName(sender);
        const nearby = (await projectIssues(issue.key.slice(0, issue.key.lastIndexOf('-')))).filter((i) => issueToRecord(i)?.hospital === hospital);
        const people = nearby.flatMap((i) => [i.fields.reporter?.accountId, i.fields.assignee?.accountId]);
        const found = await resolveApprovers(requestTwg, [hospital], people, sleep);
        const hit = found.byHospital[hospital];
        if (hit) approver = { accountId: hit.members[0].accountId, name: hit.members[0].name, team: hit.team };
      }
      const days = Math.floor(ageHours(periodStart, nowDate) / 24);
      const written = await addAdfComment(requestJira, issue.key, buildNudgeComment({ periodStart, days, approver }));
      if (written.ok) out.nudged.push(issue.key); else out.failed++;
    }
  } catch (error) {
    out.failed++;
    log(`MediMesh nudge error: ${String(error?.message || error).slice(0, 200)}`);
  }
  // Shape only: counts, never names, ids or emails.
  log(`MediMesh nudge: checked ${out.checked}, stuck ${out.stuck}, nudged ${out.nudged.length}, already ${out.alreadyNudged}, failed ${out.failed}`);
  return out;
}
