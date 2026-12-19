// Entry points referenced by `function` modules in manifest.yml.
// Requests run as the user chatting with the agent (asUser), so Jira applies
// that user's own permissions.
import * as forgeApi from '@forge/api';
import { createActions } from './lib/actions-core.js';

// @forge/api is CommonJS; with "type": "module" the bundler may nest the real
// export under .default (once or twice), so unwrap defensively.
const unwrap = (m) => {
  const outer = m && m.default !== undefined ? m.default : m;
  return outer && outer.default !== undefined ? outer.default : outer;
};
const api = unwrap(forgeApi);
const assumeTrustedRoute = forgeApi.assumeTrustedRoute || forgeApi.default?.assumeTrustedRoute;

// Paths are built only from fixed strings and issue keys validated against the chosen project.
const requestJira = (path, options) => api.asUser().requestJira(assumeTrustedRoute(path), options);

// Teamwork Graph is optional (read-only, Preview): approvers are suggested only when it answers.
const requestTwg = (query, variables) => api.asUser().requestTeamworkGraph(query, variables);

// The project is resolved on every call from the saved choice (default MESH), so the agent and the page agree.
const actions = createActions(requestJira, () => new Date(), requestTwg);

export const searchResources = actions.searchResources;
export const findMatches = actions.findMatches;
export const createExchangeRequest = actions.createExchangeRequest;
export const getExchangeStatus = actions.getExchangeStatus;
export const loadSampleNetwork = actions.loadSampleNetwork;
export const updateExchangeStatus = actions.updateExchangeStatus;
