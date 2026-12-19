#!/usr/bin/env node
// Runs ONE MediMesh action handler (the same createActions code the Forge app uses)
// against a real Jira site, signed in with an API token from the environment.
// NOTE: this is the handler code, not the deployed Forge runtime or Rovo.
//
//   FORGE_EMAIL=... FORGE_API_TOKEN=... node tools/run-live.mjs --site x.atlassian.net \
//     --action find-matches ['{"needKey":"MESH-1"}']
import { createActions } from '../src/lib/actions-core.js';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const email = process.env.FORGE_EMAIL;
const token = process.env.FORGE_API_TOKEN;
const site = (arg('site') || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const action = arg('action');
const payload = JSON.parse(arg('payload') || '{}');
const handlers = { 'load-sample-network': 'loadSampleNetwork', 'search-resources': 'searchResources', 'find-matches': 'findMatches', 'create-exchange-request': 'createExchangeRequest', 'get-exchange-status': 'getExchangeStatus', 'update-exchange-status': 'updateExchangeStatus' };
if (!email || !token || !site || !handlers[action]) {
  console.error('Usage: FORGE_EMAIL=... FORGE_API_TOKEN=... node tools/run-live.mjs --site <site> --action <' + Object.keys(handlers).join('|') + '> [--payload \'{"needKey":"MESH-1"}\']');
  process.exit(2);
}
const authorization = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;
const requestJira = (path, options = {}) => fetch(`https://${site}${path}`, { ...options, headers: { Authorization: authorization, ...(options.headers || {}) } });
const result = await createActions(requestJira)[handlers[action]](payload);
console.log(JSON.stringify(result, null, 2));
process.exit(result.status === 'ERROR' ? 1 : 0);
