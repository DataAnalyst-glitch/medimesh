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

// Paths are fixed strings or contain only keys validated as MESH-<number>.
const requestJira = (path, options) => api.asUser().requestJira(assumeTrustedRoute(path), options);
// Teamwork Graph is optional (read-only, Preview): approvers are suggested only when it answers.
const requestTwg = (query, variables) => api.asUser().requestTeamworkGraph(query, variables);
const actions = createActions(requestJira, () => new Date(), requestTwg);

// The resolver knows the signed-in user; actions expect it in the same shape Rovo uses.
const asContext = (context) => ({ principal: { accountId: context?.accountId } });

const resolver = new Resolver();
resolver.define('get-network', () => actions.getNetwork());
resolver.define('find-relay', async ({ payload, context }) => {
  const started = Date.now();
  const result = await actions.findMatches({ needKey: payload?.needKey }, asContext(context));
  return { ...result, serverMs: Date.now() - started };
});
resolver.define('what-if', ({ payload }) => actions.whatIf(payload || {}));
resolver.define('approve-exchange', ({ payload, context }) => actions.createExchangeRequest(payload || {}, asContext(context)));
resolver.define('exchange-status', ({ payload }) => actions.getExchangeStatus(payload || {}));

export const handler = resolver.getDefinitions();
