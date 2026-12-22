# MediMesh

**One hospital's idle equipment is another's lifeline.**

MediMesh is an Atlassian Forge app for Jira that matches hospitals' urgent equipment needs with other hospitals' idle offers, including multi-hop relay chains, and asks humans to approve every transfer. Built for Codegeist 2026 (Healthcare).

> All data in this repository and in the demo is fictional **SAMPLE DATA**. There is no patient data anywhere.

[![MediMesh demo](docs/video/thumbnail.png)](https://youtu.be/0djGn64nX5Q)

Demo video: https://youtu.be/0djGn64nX5Q

## Install (one click)

Install it on a Jira Cloud site: [Install MediMesh](https://developer.atlassian.com/console/install/0b1a3ac8-51cc-43ba-8758-4f2dc0da8e74?signature=AYABeKMGnePaIbGgoOwuTDzC9vkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB0UyTkIzON32efzm5wIzabAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDB44W%2B3PFwvh8hoSdwIBEIA7GApsNhSKTv6r%2FUBoQ42hEORmH61xfMKUmxCbIwbbYFf3ulqSPbU3JgE%2F2Fv%2FnxHM7OmhsO9LwL8n%2BAIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEv8x6fojW4VF%2B3srx8D3P0AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM54q0mFaGYujjrUD4AgEQgDtYdu5sglNxOtTHJfr%2F7X%2BoyjEgWtQPEcHbJeUZmuewMLgKC0EyF0RU6uxrQZ2DXzgg0YPT6QOR9kQHRQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZp8Aqr4MNqiV0DI5%2FP0BKkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwKBOjlW9a3yfMjdXACARCAO0R9KWcpTiwUAm2zyMgBMFBz8u30v85s%2F1ShH3ig%2BNMPPb%2FhfaEku3oFGgLu3opI6QosnXo%2FA7Jpubn3AgAAAAAMAAAQAAAAAAAAAAAAAAAAAJZlIYTu4%2BV3J1eH3GuzmIb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL7oT%2F7xnAPjf15TTh6UtlnhR4grh0VH1%2BFy6akP5VdXPHNrlHAa4CcOg6LFdJvCf9s6PZhMg4%2F6jX5zsxaeNejWsQ%3D&product=jira)

Choose your Jira site and approve the permissions. Then open the MediMesh 'Get started' panel to pick a project and load the sample network.

The Rovo agent features need a Jira site with Rovo enabled; everything else works without it (see [Honest limits](#honest-limits)).

## The problem

An ICU needs a portable ventilator. A hospital nearby has one sitting idle, but nobody knows. Today that gets sorted out with phone calls and group chats, and a recalled or expired device can slip into the conversation. MediMesh keeps offers and needs as Jira issues, finds the safe match, and leaves the decision to people.

## What it does

- **Relay planner with eligibility rules.** Finds direct matches and Resource Relay chains up to 3 hospitals (A needs X; B offers X but needs Y; C offers Y). Recalled, expired and uncertified offers are never proposed; the rules live in code (`src/lib/relay-core.js`), not in a prompt, and are unit-tested.
- **Explain, why-not and what-if.** Each result says why it was recommended and why other offers were rejected. "What if this hospital withdraws?" is a read-only simulation; nothing is written to Jira.
- **Judge Tour.** A guided, read-only walk through the page. Its final step only previews the confirmation sheet, with the confirm button disabled.
- **Rovo agent "MediMesh Coordinator"** with the **`relay-planner` skill**: answers in a fixed format (recommended, alternatives, excluded with reasons, impact) and asks for explicit confirmation before any write.
- **Issue-created trigger.** A new need gets one "MediMesh proposal" comment. Nothing is created.
- **Teamwork Graph approvers.** Name an Atlassian Team after a hospital and MediMesh suggests its first members as approvers. Suggestions only.
- **Issue panel** (UI Kit) on need and exchange tasks: relay chain, approver, timeline, why this match.
- **Dashboard gadget:** open needs, open offers, needs with a match, unsafe offers excluded, stuck exchanges.
- **Daily stuck nudge.** One comment per stuck task per stuck period; it never changes a status.
- **Get started onboarding** with a project picker (any project you can browse; MediMesh never creates projects) and a one-click sample load.

Humans decide: creating exchange tasks only asks people at the hospitals to approve. MediMesh never moves equipment and never approves a transfer.

![Get started](docs/img/get-started.png)

## Quick start

1. **Create or pick a Jira project first** (MediMesh never creates projects), then **install** MediMesh with the [Install (one click)](#install-one-click) link above.
2. **Load sample network:** Jira > Apps > **MediMesh Network** > **Get started** > **Load sample network**.
3. **Find relay:** click the need "Portable ventilator x1" and press **Find relay**.

Step by step, with Rovo questions and expected results: [docs/JUDGE_GUIDE.md](docs/JUDGE_GUIDE.md).

## Architecture

![MediMesh architecture](docs/img/architecture.png)

Jira issues are the database (labels carry the data model). The page, panel and Rovo actions share one core that runs as the signed-in user. Diagram, modules, every scope and why: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Design decisions: [docs/DECISIONS.md](docs/DECISIONS.md).

Layout:

- `manifest.yml`: modules, scopes, Rovo agent and skill
- `src/`: resolvers, Rovo actions, trigger, nudge; `src/lib/` holds the pure, tested core
- `static/ui/`: Custom UI bundle (React, Vite) for the network page and the gadget
- `src/frontend/panel.jsx`: UI Kit issue panel
- `agent/skills/relay-planner/`: the Rovo skill
- `test/`: unit tests; `tools/`: live-run helper and demo-video tooling

## Honest limits

- **SAMPLE DATA only.** Hospitals, items and quantities are fictional. Distances come from a static table of approximate area centres, a placeholder and not routing.
- **FHIR-ready means a unit-tested adapter only** (`src/lib/fhir-adapter.js`, tested on a hand-written fictional bundle). It is not connected to any FHIR server.
- **Rovo needs a plan that includes Rovo.** The page, panel, gadget and trigger work without it.
- **Teamwork Graph is a Preview API.** Any failure shows "temporarily unavailable" or "No team mapped" and the main flow keeps working.
- **The scheduled nudge cannot use the Teamwork Graph as the app** (`api.asApp()` has no graph client), so it mentions the task's assignee only.
- No egress, no Forge storage, no real hospital directory.
- No time or money savings are claimed.

## Develop and test

```
npm install
npm test            # 82 tests, all passing
forge lint          # manifest and code checks
cd static/ui && npm install && npm run build    # Custom UI bundle
forge deploy -e development
forge install -e development
```

`node tools/run-live.mjs --site <site> --action <name>` runs a handler against a real Jira site and needs `FORGE_EMAIL` and `FORGE_API_TOKEN` in your environment. Never commit them.

## License

MIT, see [LICENSE](LICENSE). Copyright (c) 2026 Venkateswara Rao Pathuri.
