// ============================================================
// Proactive trigger logic: when a new MESH "need" issue is created, add ONE
// comment with MediMesh's proposal. Framework-free; `requestJira` is injected
// (api.asApp() in Forge, because no user is present when a trigger runs).
//
// Safety properties (each one is unit-tested):
//   - only issues labelled mesh-need in project MESH are handled (project in the manifest filter, label in the handler)
//   - events caused by the app itself are ignored
//   - idempotent: if a "MediMesh proposal" comment exists, nothing is added
//   - writes exactly one comment; never creates or transitions issues
//   - never throws: failures are logged briefly and swallowed
// ============================================================
import { issueToRecord, analyze } from './relay-core.js';
import { PROPOSAL_MARKER, buildProposalText } from './lifecycle.js';
import { PROJECT_KEY, normaliseKey, loadResourceIssues, getIssue, listComments, addComment, RESOURCE_FIELDS } from './jira.js';

// Same condition as the manifest's filter.expression (a test keeps them in sync).
// NOTE: Jira's created-issue event does NOT carry labels (verified on a live site), so the manifest can only
// filter by project. The "is this a need?" check therefore happens in the handler, on the issue read from Jira.
export function isMeshEvent(event) {
  return event?.issue?.fields?.project?.key === PROJECT_KEY;
}

// Returns { status, ... }. status: PROPOSED | SKIPPED | FAILED. Never throws.
export async function handleNeedCreated(event, requestJira, now = () => new Date(), log = () => {}) {
  try {
    // Defence in depth: the manifest filter should already have dropped these.
    if (event?.selfGenerated) return { status: 'SKIPPED', reason: 'self-generated event' };
    if (!isMeshEvent(event)) return { status: 'SKIPPED', reason: 'not a MESH issue' };
    const key = normaliseKey(event.issue.key);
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
    const all = await loadResourceIssues(requestJira);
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
