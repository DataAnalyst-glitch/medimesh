# MediMesh

Atlassian Forge app (Codegeist 2026, Healthcare). Hospitals list idle equipment/supplies (offers) and urgent requirements (needs) as Jira issues in project MESH. A Rovo agent finds direct matches and multi-hop Resource Relay chains, and, only after human confirmation, creates Jira approval tasks. The app never moves anything.

All data in this repo is fictional SAMPLE DATA. No patient data.

## Quick start (about 30 seconds)
1. **Install**: install MediMesh on your Jira site. Install link: **[PLACEHOLDER: add the Forge distribution/install link here]**. It asks for the same Jira read/write and Teamwork Graph read scopes as before; nothing new.
2. **Load sample**: Jira > Apps > **MediMesh Network** > **Get started**. Step 1 picks the project (default MESH; you can use any project you can browse, MediMesh never creates projects). Step 2, **Load sample network**, creates fictional SAMPLE DATA.
3. **Find relay**: click the need "Portable ventilator x1" and press **Find relay**. Then try the Rovo agent "MediMesh Coordinator" (step 4 in Get started).

Also new: the **MediMesh relay** issue panel on need and exchange tasks (Apps icon under the issue title), the **MediMesh Network** dashboard gadget, and a daily "stuck nudge" comment (one per stuck task per stuck period; it never changes a status; "Run it once now" in Get started). Optional: name an Atlassian Team after a hospital (for example "Kukatpally") to see suggested approvers.


- Jira page **MediMesh Network** (Apps menu): graph of the network, relay drawing, Approve, status timeline. Source in `static/ui` (build with `npm run build` there).
- The page has two themes: **Clinical Glass** (light, default) and **Command Center** (dark), switched in the header and remembered per viewer.
- `src/lib/fhir-adapter.js`: FHIR-ready (unit-tested), not connected to any server.
- `npm test` runs the unit tests.
- `forge lint`, `forge deploy -e development`, `forge install`.
- `node tools/run-live.mjs --site <site> --action <name>` runs a handler against a real Jira site (needs `FORGE_EMAIL` and `FORGE_API_TOKEN` in the environment; never commit them).

See `docs/DECISIONS.md`.

Judges: see `docs/JUDGE_GUIDE.md`.

## Deeper Atlassian usage (agent, trigger, lifecycle, Teamwork Graph)
- **Rovo skill `relay-planner`** (`agent/skills/relay-planner/SKILL.md`): a playbook for the agent (which action when, answer format, confirmation before writes, SAMPLE DATA wording).
- **Proactive trigger** (`avi:jira:created:issue`, `src/trigger.js`): a new MESH need gets ONE comment "MediMesh proposal" with the recommended option, alternatives, excluded offers and impact. Nothing is created; a human must approve.
- **Lifecycle**: action `update-exchange-status` (To Do, In Progress, Done, only for MediMesh tasks, after confirmation) and `get-exchange-status` with `view: stuck`.
- **Teamwork Graph (read-only, Preview API)**: suggested approvers from an Atlassian Team named after a hospital. Optional: without a team the app shows "No team mapped" and works as before.
