// ============================================================
// Which Jira project holds the MediMesh data?
//
// Default: MESH (so everything built before keeps working). Anyone can pick any project they can
// browse. The choice is saved as ONE small "MediMesh settings" issue (label mesh-config) in the chosen
// project. The active project is the project of the most recently updated settings issue the user can see.
//
// Why this odd place? Verified on a live Forge site with the scopes the app already holds
// (read:jira-work, write:jira-work):
//   - Forge storage needs the extra `storage:app` scope;
//   - reading a user property needs `read:jira-user`, writing a project property needs a project/admin scope
//     (both fail with "Authentication Required").
// Creating and editing an issue only needs write:jira-work, so no scope is added.
// The settings issue is ignored by every MediMesh query (it is neither an offer, a need nor an exchange task).
//
// The page, the Rovo agent and the skill all call resolveProject, so they all use the same project.
// Background code has its own rule: the trigger uses the project of the issue in the event, the daily
// nudge searches every project by label.
//
// Everything here is defensive: it never throws, and nothing found means "use the default".
// ============================================================
import { PROJECT_KEY, PROJECT_KEY_PATTERN, send, searchIssues, createIssue, toAdf } from './jira.js';

export const DEFAULT_PROJECT = PROJECT_KEY;
export const CONFIG_LABEL = 'mesh-config';
export const CONFIG_SUMMARY = 'MediMesh settings (active project marker, please do not delete)';
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

// Lists projects the signed-in user can browse (up to 200). Returns { ok, projects:[{ key, name }] }.
export async function listBrowsableProjects(requestJira) {
  const projects = [];
  for (let page = 0; page < 4; page++) {
    const r = await send(requestJira, `/rest/api/3/project/search?action=browse&orderBy=name&maxResults=50&startAt=${page * 50}`, { method: 'GET', headers: { Accept: 'application/json' } });
    if (!r.ok) return page === 0 ? { ok: false, projects: [], message: r.message } : { ok: true, projects };
    const values = r.body?.values || [];
    projects.push(...values.filter((p) => p?.key && PROJECT_KEY_PATTERN.test(p.key)).map((p) => ({ key: p.key, name: String(p.name || p.key) })));
    if (r.body?.isLast !== false || values.length === 0) break;
  }
  return { ok: true, projects };
}

// The project of the most recently updated settings issue, or the default.
// Returns { key, source } where source is 'saved' or 'default'.
export async function resolveProject(requestJira) {
  const r = await send(requestJira, '/rest/api/3/search/jql', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ jql: `labels = "${CONFIG_LABEL}" ORDER BY updated DESC`, fields: ['summary'], maxResults: 1 }) });
  const issueKey = r.ok ? r.body?.issues?.[0]?.key : null;
  const project = typeof issueKey === 'string' ? issueKey.slice(0, issueKey.lastIndexOf('-')) : '';
  return PROJECT_KEY_PATTERN.test(project) ? { key: project, source: 'saved' } : { key: DEFAULT_PROJECT, source: 'default' };
}

// Saves the choice for a project the user can browse (a typo or a hidden project is refused).
// Edits the project's existing settings issue (which makes it the newest), or creates one.
export async function saveProject(requestJira, key, now = () => new Date()) {
  const wanted = String(key ?? '').trim().toUpperCase();
  if (!PROJECT_KEY_PATTERN.test(wanted)) return { ok: false, message: 'That is not a valid Jira project key.' };
  const list = await listBrowsableProjects(requestJira);
  if (!list.ok) return { ok: false, message: 'Could not read your projects. Nothing was changed.' };
  if (!list.projects.some((p) => p.key === wanted)) return { ok: false, message: `You cannot browse a project with key ${wanted}. Nothing was changed.` };

  const description = `PLEASE DO NOT DELETE. MediMesh uses this issue to remember which project holds your hospital offers and needs. Last chosen: ${now().toISOString()}.\nIt is only a marker: it is never an offer, a need or an exchange task, and MediMesh never counts or matches it. If it is deleted, MediMesh falls back to project ${DEFAULT_PROJECT}.`;
  const existing = await searchIssues(requestJira, `project = ${wanted} AND labels = "${CONFIG_LABEL}" ORDER BY created ASC`, ['summary']);
  if (!existing.ok) return { ok: false, message: 'Could not check the project. Nothing was changed.' };
  const r = existing.issues[0]
    ? await send(requestJira, `/rest/api/3/issue/${existing.issues[0].key}`, { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ fields: { description: toAdf(description) } }) })
    : await createIssue(requestJira, { project: wanted, summary: CONFIG_SUMMARY, description, labels: [CONFIG_LABEL] });
  // Shape-only diagnostic (HTTP status and Jira's own error text; no user data) so a refusal can be diagnosed with `forge logs`.
  if (!r.ok) console.warn(`MediMesh could not save the project choice: HTTP ${r.status} ${String(r.message).slice(0, 200)}`);
  return r.ok ? { ok: true, key: wanted } : { ok: false, message: `Could not save the project choice in ${wanted} (it needs permission to create and edit issues there). Nothing was changed.` };
}
