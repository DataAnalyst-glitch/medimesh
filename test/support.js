// Test helpers (not a test file): builds Jira-shaped issues and an in-memory fake Jira.
import { SAMPLE_ISSUES, SAMPLE_DESCRIPTION, labelsFor } from '../src/lib/sample-data.js';

export const ok = (body, status = 200) => ({ ok: true, status, json: async () => body });
export const bad = (status, body = {}) => ({ ok: false, status, json: async () => body });

const STATUS_NAME = { new: 'To Do', indeterminate: 'In Progress', done: 'Done' };
export function jiraIssue(key, summary, labels, priority = 'Medium', statusCat = 'new', created = '2026-12-19T09:00:00.000+0000') {
  return { id: key.replace('MESH-', '1'), key, comments: [], fields: { summary, labels, created, priority: { name: priority }, status: { name: STATUS_NAME[statusCat], statusCategory: { key: statusCat } } } };
}

export const sampleAsJira = () => SAMPLE_ISSUES.map((s, i) => jiraIssue(`MESH-${i + 1}`, s.summary, labelsFor(s), s.priority));

// Minimal fake: understands `labels = "x"`, `labels in ("a","b")` and `statusCategory != Done` in JQL.
export function fakeJira(initial = []) {
  const issues = [...initial];
  const calls = [];
  let next = initial.length + 1;
  const request = async (path, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : null;
    calls.push({ path, method: options.method || 'GET', body });
    if (path === '/rest/api/3/search/jql') {
      const jql = body.jql;
      const all = [...jql.matchAll(/labels = "([^"]+)"/g)].map((m) => m[1]);
      const any = (/labels in \(([^)]*)\)/.exec(jql)?.[1].match(/"([^"]+)"/g) || []).map((s) => s.replace(/"/g, ''));
      const open = jql.includes('statusCategory != Done');
      const hits = issues.filter((i) => {
        const l = i.fields.labels;
        return all.every((x) => l.includes(x)) && (!any.length || any.some((x) => l.includes(x))) && (!open || i.fields.status.statusCategory.key !== 'done');
      });
      return ok({ issues: hits, isLast: true });
    }
    if (path === '/rest/api/3/issue') {
      const f = body.fields;
      // Jira refuses an assignee who cannot be assigned in the project (simulated by the id "acc-bad").
      if (f.assignee?.accountId === 'acc-bad') return bad(400, { errors: { assignee: 'User cannot be assigned issues.' } });
      const issue = jiraIssue(`MESH-${next++}`, f.summary, f.labels, f.priority?.name);
      issue.description = f.description;
      issue.fields.assignee = f.assignee || null;
      issues.push(issue);
      return ok({ key: issue.key });
    }
    if (path === '/rest/api/3/issueLink') return ok(null, 201);
    // Lifecycle endpoints: read issue, comments, transitions (To Do -> In Progress -> Done).
    const m = /^\/rest\/api\/3\/issue\/(MESH-\d+)(\/comment|\/transitions)?(\?.*)?$/.exec(path);
    if (m) {
      const issue = issues.find((i) => i.key === m[1]);
      if (!issue) return bad(404, { errorMessages: ['Issue does not exist'] });
      const method = options.method || 'GET';
      if (!m[2]) return ok(issue);
      if (m[2] === '/comment') {
        if (method === 'GET') return ok({ comments: issue.comments });
        issue.comments.push({ body });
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
