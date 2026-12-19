// Entry point for the daily scheduled trigger "stuck nudge" (see manifest.yml).
// No user is present, so Jira calls run as the app (asApp). Scopes stay read:jira-work / write:jira-work;
// the only write is ONE comment per stuck task per stuck period. It never changes status or any other field.
import * as forgeApi from '@forge/api';
import { runStuckNudge, configuredStuckDays } from './lib/nudge-core.js';

const unwrap = (m) => {
  const outer = m && m.default !== undefined ? m.default : m;
  return outer && outer.default !== undefined ? outer.default : outer;
};
const api = unwrap(forgeApi);
const assumeTrustedRoute = forgeApi.assumeTrustedRoute || forgeApi.default?.assumeTrustedRoute;

// Paths contain only fixed strings and issue keys that Jira itself returned.
const requestJira = (path, options) => api.asApp().requestJira(assumeTrustedRoute(path), options);
// Teamwork Graph as the APP: verified on a live site that api.asApp() has no requestTeamworkGraph, so the lookup is
// only wired up if a future SDK adds it. Until then a task with no assignee gets a clear comment without a mention
// (tasks created by MediMesh are assigned to the suggested approver when they are created, so they are mentioned).
const requestTwg = typeof api.asApp().requestTeamworkGraph === 'function' ? (query, variables) => api.asApp().requestTeamworkGraph(query, variables) : null;

export const handler = async () => {
  // project: null = every project that holds MediMesh exchange tasks. Logs are counts only.
  await runStuckNudge({ requestJira, requestTwg, now: () => new Date(), project: null, stuckDays: configuredStuckDays(process.env.MEDIMESH_STUCK_DAYS), log: console.log });
};
