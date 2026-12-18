# MediMesh

Atlassian Forge app (Codegeist 2026, Healthcare). Hospitals list idle equipment/supplies (offers) and urgent requirements (needs) as Jira issues in project MESH. A Rovo agent finds direct matches and multi-hop Resource Relay chains, and, only after human confirmation, creates Jira approval tasks. The app never moves anything.

All data in this repo is fictional SAMPLE DATA. No patient data.

- `npm test` runs the unit tests.
- `forge lint`, `forge deploy -e development`, `forge install`.
- `node tools/run-live.mjs --site <site> --action <name>` runs a handler against a real Jira site (needs `FORGE_EMAIL` and `FORGE_API_TOKEN` in the environment; never commit them).

See `docs/DECISIONS.md`.
