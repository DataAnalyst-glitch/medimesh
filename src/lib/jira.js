// ============================================================
// Jira REST helpers for MediMesh. The request function is injected
// (`requestJira(path, options)`), so everything here is unit-testable and
// runs as the CURRENT USER in Forge (api.asUser().requestJira).
// All data lives in Jira issues of project MESH; nothing else is stored.
// ============================================================
export const PROJECT_KEY = 'MESH';
export const DATA_LABEL = 'Jira (live)';
export const ERROR_LABEL = 'Jira (error)';
const needOrOfferJql = (project) => `project = ${project} AND labels in ("mesh-offer", "mesh-need") AND statusCategory != Done ORDER BY key ASC`;
// Jira project keys: an uppercase letter, then up to 9 uppercase letters, digits or underscores.
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,9}$/;
const ANY_ISSUE_KEY = /^[A-Z][A-Z0-9_]{1,9}-\d{1,9}$/;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

// Returns an upper-case issue key that belongs to `project`, or null. Keys are validated before they
// are put into a URL or JQL, so nothing else can ever reach a request path.
export function normaliseKey(value, project = PROJECT_KEY) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase();
  return ANY_ISSUE_KEY.test(key) && key.startsWith(`${project}-`) ? key : null;
}

// Jira v3 wants rich text as ADF. One paragraph per non-empty line.
export function toAdf(text) {
  const content = String(text)
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => ({ type: 'paragraph', content: [{ type: 'text', text: l }] }));
  return { type: 'doc', version: 1, content };
}

// Sends a request; never throws. Returns { ok, status, body } or { ok:false, message }.
export async function send(requestJira, path, options) {
  try {
    const res = await requestJira(path, options);
    let body = null;
    try {
      body = await res.json();
    } catch (e) {
      body = null; // some successful replies have no body
    }
    if (!res.ok) {
      const msgs = [...(body?.errorMessages || []), ...Object.values(body?.errors || {})].slice(0, 5).map((m) => String(m).slice(0, 300));
      return { ok: false, status: res.status, message: `Jira refused the request (HTTP ${res.status}). ${msgs.join(' | ')}`.trim() };
    }
    return { ok: true, status: res.status, body };
  } catch (error) {
    return { ok: false, status: 0, message: `Request failed: ${error.message}` };
  }
}

// Searches with JQL and follows pagination (capped at 500 issues).
export async function searchIssues(requestJira, jql, fields) {
  const issues = [];
  let nextPageToken;
  for (let page = 0; page < 5; page++) {
    const r = await send(requestJira, '/rest/api/3/search/jql', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ jql, fields, maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) })
    });
    if (!r.ok) return r;
    issues.push(...(r.body?.issues || []));
    nextPageToken = r.body?.nextPageToken;
    if (r.body?.isLast !== false || !nextPageToken) break;
  }
  return { ok: true, issues };
}

// reporter and assignee are read only to find people whose Teamwork Graph teams may map to a hospital.
export const RESOURCE_FIELDS = ['summary', 'labels', 'priority', 'status', 'reporter', 'assignee'];

// All open offers and needs in the project.
export const loadResourceIssues = (requestJira, project = PROJECT_KEY) => searchIssues(requestJira, needOrOfferJql(project), RESOURCE_FIELDS);

// Creates one issue; returns { ok, key } or the failure.
export async function createIssue(requestJira, { project = PROJECT_KEY, summary, description, labels, priority, assigneeAccountId, issueType = 'Task' }) {
  const r = await send(requestJira, '/rest/api/3/issue', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      fields: {
        project: { key: project },
        issuetype: { name: issueType },
        summary: String(summary).slice(0, 200),
        description: toAdf(description),
        labels,
        ...(priority ? { priority: { name: priority } } : {}),
        ...(assigneeAccountId ? { assignee: { accountId: assigneeAccountId } } : {})
      }
    })
  });
  return r.ok ? { ok: true, key: r.body?.key || null } : r;
}

// Links two issues with the standard "Relates" link type.
export async function linkIssues(requestJira, keyA, keyB) {
  return send(requestJira, '/rest/api/3/issueLink', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ type: { name: 'Relates' }, inwardIssue: { key: keyA }, outwardIssue: { key: keyB } })
  });
}

// ---------- Lifecycle helpers (issue read, comments, transitions) ----------

// Reads one issue (only the named fields). `key` must already be validated with normaliseKey.
export const getIssue = (requestJira, key, fields) =>
  send(requestJira, `/rest/api/3/issue/${key}?fields=${fields.join(',')}`, { method: 'GET', headers: { Accept: 'application/json' } });

// Adds one plain-text comment (converted to ADF) to an issue.
export const addComment = (requestJira, key, text) =>
  send(requestJira, `/rest/api/3/issue/${key}/comment`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ body: toAdf(text) }) });

// Adds a comment from a ready-made ADF document (used when the comment needs an @mention).
export const addAdfComment = (requestJira, key, adfBody) =>
  send(requestJira, `/rest/api/3/issue/${key}/comment`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ body: adfBody }) });

// Lists the comments of an issue (first 100 are enough to find our own marker comment).
export const listComments = (requestJira, key) =>
  send(requestJira, `/rest/api/3/issue/${key}/comment?maxResults=100`, { method: 'GET', headers: { Accept: 'application/json' } });

// Lists the transitions the caller may currently perform on an issue.
export const getTransitions = (requestJira, key) =>
  send(requestJira, `/rest/api/3/issue/${key}/transitions`, { method: 'GET', headers: { Accept: 'application/json' } });

// Performs one workflow transition by id (Jira replies 204 with no body).
export const doTransition = (requestJira, key, transitionId) =>
  send(requestJira, `/rest/api/3/issue/${key}/transitions`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ transition: { id: String(transitionId) } }) });
