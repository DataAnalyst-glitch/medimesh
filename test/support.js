// Test helpers (not a test file): builds Jira-shaped issues and an in-memory fake Jira.
import { SAMPLE_ISSUES, SAMPLE_DESCRIPTION, labelsFor } from '../src/lib/sample-data.js';

export const ok = (body, status = 200) => ({ ok: true, status, json: async () => body });
export const bad = (status, body = {}) => ({ ok: false, status, json: async () => body });

const STATUS_NAME = { new: 'To Do', indeterminate: 'In Progress', done: 'Done' };
export function jiraIssue(key, summary, labels, priority = 'Medium', statusCat = 'new', created = '2026-12-19T09:00:00.000+0000', changed = undefined) {
  return { id: key.replace(/\D+/g, '1'), key, comments: [], fields: { summary, labels, created, statuscategorychangedate: changed, priority: { name: priority }, status: { name: STATUS_NAME[statusCat], statusCategory: { key: statusCat } } } };
}

export const sampleAsJira = () => SAMPLE_ISSUES.map((s, i) => jiraIssue(`MESH-${i + 1}`, s.summary, labelsFor(s), s.priority));

// Minimal fake: understands `project = X`, `labels = "x"`, `labels in ("a","b")`, `statusCategory != Done` and
// `statusCategory = "To Do"` in JQL, plus the project list.
// config.projects: browsable projects (default only MESH);
// config.noCreate: refuse issue creation and edits (403).
export function fakeJira(initial = [], config = {}) {
  const issues = [...initial];
  const calls = [];
  const projects = (config.projects || [{ key: 'MESH', name: 'MediMesh' }]).map((p) => ({ ...p }));
  const counters = {};
  let tick = 0;
  const touch = (issue) => { issue.fields.updated = new Date(Date.UTC(2026, 11, 19, 0, 0, ++tick)).toISOString(); };
  const nextKey = (project) => {
    counters[project] ??= Math.max(0, ...issues.filter((i) => i.key.startsWith(`${project}-`)).map((i) => Number(i.key.split('-').pop())));
    return `${project}-${++counters[project]}`;
  };
  const request = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, method: options.method || 'GET', body });
    if (path.startsWith('/rest/api/3/project/search')) return ok({ values: projects, isLast: true });
    if (path === '/rest/api/3/search/jql') {
      const jql = body.jql;
      const project = /project = ([A-Z0-9_]+)/.exec(jql)?.[1];
      if (project && !projects.some((p) => p.key === project)) return bad(400, { errorMessages: [`The value '${project}' does not exist for the field 'project'.`] });
      const todo = jql.includes('statusCategory = "To Do"');
      const all = [...jql.matchAll(/labels = "([^"]+)"/g)].map((m) => m[1]);
      const any = (/labels in \(([^)]*)\)/.exec(jql)?.[1].match(/"([^"]+)"/g) || []).map((s) => s.replace(/"/g, ''));
      const open = jql.includes('statusCategory != Done');
      const hits = issues.filter((i) => {
        const l = i.fields.labels;
        if (project && !i.key.startsWith(`${project}-`)) return false;
        if (todo && i.fields.status.statusCategory.key !== 'new') return false;
        return all.every((x) => l.includes(x)) && (!any.length || any.some((x) => l.includes(x))) && (!open || i.fields.status.statusCategory.key !== 'done');
      });
      const ordered = /ORDER BY updated DESC/.test(jql) ? [...hits].sort((a, b) => String(b.fields.updated).localeCompare(String(a.fields.updated))) : hits;
      return ok({ issues: ordered.slice(0, body.maxResults || 100), isLast: true });
    }
    if (path === '/rest/api/3/issue') {
      const f = body.fields;
      // Jira refuses an assignee who cannot be assigned in the project (simulated by the id "acc-bad").
      if (f.assignee?.accountId === 'acc-bad') return bad(400, { errors: { assignee: 'User cannot be assigned issues.' } });
      const issue = jiraIssue(nextKey(f.project.key), f.summary, f.labels, f.priority?.name);
      if (config.noCreate) return bad(403, { errorMessages: ['No permission to create issues.'] });
      issue.description = f.description;
      touch(issue);
      issue.fields.assignee = f.assignee || null;
      issues.push(issue);
      return ok({ key: issue.key });
    }
    if (path === '/rest/api/3/issueLink') return ok(null, 201);
    // Lifecycle endpoints: read issue, comments, transitions (To Do -> In Progress -> Done).
    const m = /^\/rest\/api\/3\/issue\/([A-Z][A-Z0-9_]*-\d+)(\/comment|\/transitions)?(\?.*)?$/.exec(path);
    if (m) {
      const issue = issues.find((i) => i.key === m[1]);
      if (!issue) return bad(404, { errorMessages: ['Issue does not exist'] });
      const method = options.method || 'GET';
      if (!m[2] && method === 'PUT') {
        if (config.noCreate) return bad(403, { errorMessages: ['No permission.'] });
        issue.description = body.fields.description;
        touch(issue);
        return ok(null, 204);
      }
      if (!m[2]) return ok(issue);
      if (m[2] === '/comment') {
        if (method === 'GET') return ok({ comments: issue.comments });
        issue.comments.push({ body: body.body, created: '2026-12-19T10:00:00.000+0000' });
        return ok({ id: String(issue.comments.length) }, 201);
      }
      const cat = issue.fields.status.statusCategory.key;
      const next = { new: ['In Progress', 'indeterminate'], indeterminate: ['Done', 'done'] }[cat];
      const transitions = next ? [{ id: cat === 'new' ? '21' : '31', name: next[0], to: { name: next[0], statusCategory: { key: next[1] } } }] : [];
      if (method === 'GET') return ok({ transitions });
      const t = transitions.find((x) => x.id === body.transition.id);
      if (!t) return bad(400, { errorMessages: ['Invalid transition'] });
      issue.fields.status = { name: t.to.name, statusCategory: { key: t.to.statusCategory.key } };
      return ok(null, 204);
    }
    return bad(404);
  };
  return { request, issues, calls };
}

export { SAMPLE_DESCRIPTION };
