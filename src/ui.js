// Resolver for the "MediMesh Network" page. The Custom UI calls these with
// invoke('<name>', payload). It reuses createActions, so the page and the Rovo
// agent run the same code, as the signed-in user (asUser).
import * as forgeApi from '@forge/api';
import * as resolverModule from '@forge/resolver';
import { createActions } from './lib/actions-core.js';

// Both packages are CommonJS; unwrap `.default` however the bundler nested it.
const unwrap = (m) => {
  const outer = m && m.default !== undefined ? m.default : m;
  return outer && outer.default !== undefined ? outer.default : outer;
};
const api = unwrap(forgeApi);
const Resolver = unwrap(resolverModule);
const assumeTrustedRoute = forgeApi.assumeTrustedRoute || forgeApi.default?.assumeTrustedRoute;

// Paths are fixed strings or contain only issue/project keys validated against Jira's key pattern.
const requestJira = (path, options) => api.asUser().requestJira(assumeTrustedRoute(path), options);
// Teamwork Graph is optional (read-only, Preview): approvers are suggested only when it answers.
const requestTwg = (query, variables) => api.asUser().requestTeamworkGraph(query, variables);
// The project is resolved on every call from the saved choice (default MESH). The stuck-days threshold can be set with
// `forge variables set MEDIMESH_STUCK_DAYS <n>`; default 2.
const actions = createActions(requestJira, () => new Date(), requestTwg, { stuckDaysEnv: process.env.MEDIMESH_STUCK_DAYS });

// The resolver knows the signed-in user; actions expect it in the same shape Rovo uses.
const asContext = (context) => ({ principal: { accountId: context?.accountId } });

const resolver = new Resolver();
resolver.define('get-network', ({ context }) => actions.getNetwork());
resolver.define('find-relay', async ({ payload, context }) => {
  const started = Date.now();
  const result = await actions.findMatches({ needKey: payload?.needKey }, asContext(context));
  return { ...result, serverMs: Date.now() - started };
});
resolver.define('what-if', ({ payload, context }) => actions.whatIf(payload || {}));
resolver.define('approve-exchange', ({ payload, context }) => actions.createExchangeRequest(payload || {}, asContext(context)));
resolver.define('exchange-status', ({ payload, context }) => actions.getExchangeStatus(payload || {}));
// Onboarding ("Get started"), dashboard gadget, issue panel, and the on-demand nudge run.
resolver.define('get-setup', ({ context }) => actions.getSetup({}, asContext(context)));
resolver.define('set-project', ({ payload, context }) => actions.setProject(payload || {}));
resolver.define('load-sample', ({ context }) => actions.loadSampleNetwork());
resolver.define('run-nudge', ({ context }) => actions.runNudgeNow());
resolver.define('dashboard', ({ context }) => actions.getDashboard());
resolver.define('issue-panel', ({ payload, context }) => actions.getIssuePanel(payload || {}, asContext(context)));

export const handler = resolver.getDefinitions();
