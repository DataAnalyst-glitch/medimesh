// Entry point for the product trigger in manifest.yml (avi:jira:created:issue).
// No user is present when a trigger runs, so Jira calls are made as the app.
// Scopes stay read:jira-work / write:jira-work; only ONE comment is ever written.
import * as forgeApi from '@forge/api';
import { handleNeedCreated } from './lib/trigger-core.js';

const unwrap = (m) => {
  const outer = m && m.default !== undefined ? m.default : m;
  return outer && outer.default !== undefined ? outer.default : outer;
};
const api = unwrap(forgeApi);
const assumeTrustedRoute = forgeApi.assumeTrustedRoute || forgeApi.default?.assumeTrustedRoute;

// Paths contain only fixed strings and keys validated as MESH-<number>.
const requestJira = (path, options) => api.asApp().requestJira(assumeTrustedRoute(path), options);

export const handler = async (event) => {
  const outcome = await handleNeedCreated(event, requestJira, () => new Date(), console.warn);
  console.log(`MediMesh trigger: ${outcome.status}${outcome.reason ? ` (${outcome.reason})` : ''}`);
};
