// LOCAL PREVIEW ONLY (never bundled into the Forge build): same core code, in-memory fake Jira.
import { createActions } from '../../../src/lib/actions-core.js';
import { fakeJira, sampleAsJira } from '../../../test/support.js';


// Fake Teamwork Graph for screenshots: one fictional team per hospital, one fictional member. `?twg=off` simulates no graph.
const names = ['Kukatpally Sample Hospital', 'Gachibowli Sample Medical Centre', 'Secunderabad Sample Hospital', 'Banjara Hills Sample Hospital', 'LB Nagar Sample Hospital', 'Madhapur Sample Hospital'];
const ok = (data) => ({ ok: true, status: 200, json: async () => ({ data }) });
const fakeTwg = async (query, v) => {
  if (new URLSearchParams(window.location.search).get('twg') === 'down') return { ok: false, status: 500, json: async () => ({}) };
  if (new URLSearchParams(window.location.search).get('twg') === 'off') return ok({ atlassianUserInTeams: { edges: [] } });
  if (query.includes('atlassianUserInTeams')) return ok({ atlassianUserInTeams: { edges: names.map((n, i) => ({ node: { __typename: 'AtlassianTeam', id: `team-${i}`, displayName: n } })) } });
  return ok({ atlassianTeamMembers: { edges: [{ node: { __typename: 'AtlassianUser', accountId: 'acc-demo', name: 'Demo Approver' } }] } });
};
const params = new URLSearchParams(window.location.search);
// ?empty=1 starts with no data (onboarding screenshots); ?twg=down makes the graph fail (retry state).
const jira = fakeJira(params.get('empty') === '1' ? [] : sampleAsJira(), { projects: [{ key: 'MESH', name: 'MediMesh' }, { key: 'OPS', name: 'Operations' }] });
const actions = createActions(jira.request, () => new Date(), fakeTwg, { sleep: async () => {}, accountId: 'acc-demo' });
const ctx = { principal: { accountId: 'acc-demo' } };
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
export async function invoke(name, payload = {}) {
  await delay(250);
  switch (name) {
    case 'get-network': return actions.getNetwork();
    case 'find-relay': return { ...(await actions.findMatches({ needKey: payload.needKey }, ctx)), serverMs: 1 };
    case 'what-if': return actions.whatIf(payload);
    case 'approve-exchange': return actions.createExchangeRequest(payload, ctx);
    case 'exchange-status': return actions.getExchangeStatus(payload);
    case 'get-setup': return actions.getSetup({}, ctx);
    case 'set-project': return actions.setProject(payload);
    case 'load-sample': return actions.loadSampleNetwork();
    case 'run-nudge': return actions.runNudgeNow();
    case 'dashboard': return actions.getDashboard();
    case 'issue-panel': return actions.getIssuePanel(payload, ctx);
    default: throw new Error(`unknown resolver ${name}`);
  }
}
export const router = { open: () => {} };
// ?module=gadget previews the dashboard gadget.
export const view = { theme: { enable: async () => {} }, getContext: async () => ({ extension: { type: params.get('module') === 'gadget' ? 'jira:dashboardGadget' : 'jira:globalPage' } }) };
