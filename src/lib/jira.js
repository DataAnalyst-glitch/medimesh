// ============================================================
// Jira REST helpers for MediMesh. The request function is injected
// (`requestJira(path, options)`), so everything here is unit-testable and
// runs as the CURRENT USER in Forge (api.asUser().requestJira).
// All data lives in Jira issues of project MESH; nothing else is stored.
// ============================================================
export const PROJECT_KEY = 'MESH';
export const DATA_LABEL = 'Jira (live)';
export const ERROR_LABEL = 'Jira (error)';
const NEED_OR_OFFER_JQL = `project = ${PROJECT_KEY} AND labels in ("mesh-offer", "mesh-need") AND statusCategory != Done ORDER BY key ASC`;
const ISSUE_KEY = /^MESH-\d{1,9}$/;
const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };

export function normaliseKey(value) {
  if (typeof value !== 'string') return null;
  const key = value.trim().toUpperCase();
  return ISSUE_KEY.test(key) ? key : null;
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

export const RESOURCE_FIELDS = ['summary', 'labels', 'priority', 'status'];

// All open offers and needs in MESH.
export const loadResourceIssues = (requestJira) => searchIssues(requestJira, NEED_OR_OFFER_JQL, RESOURCE_FIELDS);

// Creates one issue; returns { ok, key } or the failure.
export async function createIssue(requestJira, { summary, description, labels, priority, issueType = 'Task' }) {
  const r = await send(requestJira, '/rest/api/3/issue', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({
      fields: {
        project: { key: PROJECT_KEY },
        issuetype: { name: issueType },
        summary: String(summary).slice(0, 200),
        description: toAdf(description),
        labels,
        ...(priority ? { priority: { name: priority } } : {})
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
