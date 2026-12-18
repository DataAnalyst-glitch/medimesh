# MediMesh

Atlassian Forge app (Codegeist 2026, Healthcare). Hospitals list idle equipment/supplies (offers) and urgent requirements (needs) as Jira issues in project MESH. A Rovo agent finds direct matches and multi-hop Resource Relay chains, and, only after human confirmation, creates Jira approval tasks. The app never moves anything.

All data in this repo is fictional SAMPLE DATA. No patient data.

- Jira page **MediMesh Network** (Apps menu): graph of the network, relay drawing, Approve, status timeline. Source in `static/ui` (build with `npm run build` there).
- `src/lib/fhir-adapter.js`: FHIR-ready (unit-tested), not connected to any server.
- `npm test` runs the unit tests.
- `forge lint`, `forge deploy -e development`, `forge install`.
- `node tools/run-live.mjs --site <site> --action <name>` runs a handler against a real Jira site (needs `FORGE_EMAIL` and `FORGE_API_TOKEN` in the environment; never commit them).

See `docs/DECISIONS.md`.

Judges: see `docs/JUDGE_GUIDE.md`.
