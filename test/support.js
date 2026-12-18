// Test helpers (not a test file): builds Jira-shaped issues and an in-memory fake Jira.
import { SAMPLE_ISSUES, SAMPLE_DESCRIPTION, labelsFor } from '../src/lib/sample-data.js';

export const ok = (body, status = 200) => ({ ok: true, status, json: async () => body });
export const bad = (status, body = {}) => ({ ok: false, status, json: async () => body });

export function jiraIssue(key, summary, labels, priority = 'Medium', statusCat = 'new') {
  return { id: key.replace('MESH-', '1'), key, fields: { summary, labels, priority: { name: priority }, status: { name: statusCat === 'done' ? 'Done' : 'To Do', statusCategory: { key: statusCat } } } };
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
      const issue = jiraIssue(`MESH-${next++}`, f.summary, f.labels, f.priority?.name);
      issue.description = f.description;
      issues.push(issue);
      return ok({ key: issue.key });
    }
    if (path === '/rest/api/3/issueLink') return ok(null, 201);
    return bad(404);
  };
  return { request, issues, calls };
}

export { SAMPLE_DESCRIPTION };
