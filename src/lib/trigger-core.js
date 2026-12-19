// ============================================================
// Proactive trigger logic: when a new MESH "need" issue is created, add ONE
// comment with MediMesh's proposal. Framework-free; `requestJira` is injected
// (api.asApp() in Forge, because no user is present when a trigger runs).
//
// Safety properties (each one is unit-tested):
//   - only issues labelled mesh-need are handled (the label is checked in the handler). The project is the one the new
//     issue was created in, so the trigger works for whichever project holds MediMesh data (default MESH).
//   - events caused by the app itself are ignored
//   - idempotent: if a "MediMesh proposal" comment exists, nothing is added
//   - writes exactly one comment; never creates or transitions issues
//   - never throws: failures are logged briefly and swallowed
// ============================================================
import { issueToRecord, analyze } from './relay-core.js';
import { PROPOSAL_MARKER, buildProposalText } from './lifecycle.js';
import { PROJECT_KEY_PATTERN, normaliseKey, loadResourceIssues, getIssue, listComments, addComment, RESOURCE_FIELDS } from './jira.js';

// NOTE: Jira's created-issue event does NOT carry labels (verified on a live site), so the manifest cannot filter by
// label, and since the data project is configurable it does not filter by project either. The "is this a need?"
// check happens in the handler, on the issue read from Jira. Returns the event's project key, or null.
export function eventProject(event) {
  const key = event?.issue?.fields?.project?.key;
  return typeof key === 'string' && PROJECT_KEY_PATTERN.test(key) ? key : null;
}
export const isMeshEvent = (event) => eventProject(event) !== null;

// Returns { status, ... }. status: PROPOSED | SKIPPED | FAILED. Never throws.
export async function handleNeedCreated(event, requestJira, now = () => new Date(), log = () => {}) {
  try {
    // Defence in depth: the manifest filter should already have dropped these.
    if (event?.selfGenerated) return { status: 'SKIPPED', reason: 'self-generated event' };
    if (!isMeshEvent(event)) return { status: 'SKIPPED', reason: 'no project in event' };
    const project = eventProject(event);
    const key = normaliseKey(event.issue.key, project);
    if (!key) return { status: 'SKIPPED', reason: 'invalid key' };

    // Read the issue first: only needs are handled (offers and our own approval tasks stop here).
    const own = await getIssue(requestJira, key, RESOURCE_FIELDS);
    if (!own.ok) return { status: 'FAILED', reason: 'could not read the issue' };
    const need = issueToRecord(own.body);
    if (!need || need.type !== 'need') return { status: 'SKIPPED', reason: 'not a MESH need' };

    // Idempotency: look for our own marker comment before doing anything else.
    const existing = await listComments(requestJira, key);
    if (!existing.ok) return { status: 'FAILED', reason: 'could not read comments' };
    if (JSON.stringify(existing.body?.comments || []).includes(PROPOSAL_MARKER)) return { status: 'SKIPPED', reason: 'proposal already present' };

    // Load the network, and add the new need from the direct read in case Jira's search index lags.
    const all = await loadResourceIssues(requestJira, project);
    if (!all.ok) return { status: 'FAILED', reason: 'could not read Jira data' };
    const records = all.issues.map(issueToRecord).filter(Boolean);
    if (!records.some((r) => r.key === key)) records.push(need);

    const today = now().toISOString().slice(0, 10);
    const result = analyze(records, { today, needKeys: [key] });
    const text = buildProposalText(key, result.plans[0], result.rejected, result.impact, need.sample);
    const written = await addComment(requestJira, key, text);
    return written.ok ? { status: 'PROPOSED', key } : { status: 'FAILED', reason: 'could not add comment' };
  } catch (error) {
    log(`MediMesh trigger error: ${String(error?.message || error).slice(0, 200)}`);
    return { status: 'FAILED', reason: 'unexpected error' };
  }
}
