# MediMesh judge guide

MediMesh finds hospital equipment matches and multi-hop **Resource Relay** chains (A needs X; B offers X but needs Y; C offers Y). After a human confirms, it creates Jira approval tasks. It never moves anything itself. All data is fictional **SAMPLE DATA**; there is no patient data.

## Install

Install link: <https://developer.atlassian.com/console/install/0b1a3ac8-51cc-43ba-8758-4f2dc0da8e74?signature=AYABeKMGnePaIbGgoOwuTDzC9vkAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucB0UyTkIzON32efzm5wIzabAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDB44W%2B3PFwvh8hoSdwIBEIA7GApsNhSKTv6r%2FUBoQ42hEORmH61xfMKUmxCbIwbbYFf3ulqSPbU3JgE%2F2Fv%2FnxHM7OmhsO9LwL8n%2BAIAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgEv8x6fojW4VF%2B3srx8D3P0AAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM54q0mFaGYujjrUD4AgEQgDtYdu5sglNxOtTHJfr%2F7X%2BoyjEgWtQPEcHbJeUZmuewMLgKC0EyF0RU6uxrQZ2DXzgg0YPT6QOR9kQHRQAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZp8Aqr4MNqiV0DI5%2FP0BKkAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwKBOjlW9a3yfMjdXACARCAO0R9KWcpTiwUAm2zyMgBMFBz8u30v85s%2F1ShH3ig%2BNMPPb%2FhfaEku3oFGgLu3opI6QosnXo%2FA7Jpubn3AgAAAAAMAAAQAAAAAAAAAAAAAAAAAJZlIYTu4%2BV3J1eH3GuzmIb%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADL7oT%2F7xnAPjf15TTh6UtlnhR4grh0VH1%2BFy6akP5VdXPHNrlHAa4CcOg6LFdJvCf9s6PZhMg4%2F6jX5zsxaeNejWsQ%3D&product=jira>

1. Open the link and choose your Jira site.
2. Accept the permissions: read and write Jira work, and read-only Teamwork Graph (user and team). Every scope is explained in [ARCHITECTURE.md](ARCHITECTURE.md#scopes).
3. Use any Jira project you can browse. The default key is **MESH**; pick another in Get started if you prefer. MediMesh never creates projects, so create or choose one first.

## Start in minutes

1. Jira > Apps > **MediMesh Network** > **Get started**.
2. Step 1: pick the project and press **Use this project**.
3. Step 2: **Load sample network**. It creates 8 fictional offers and needs, and running it again creates nothing new.

## What to click, in order

1. **Judge Tour** (header button): a read-only tour. Its last step only previews the confirmation sheet with the confirm button disabled.
2. Select the need **Portable ventilator x1** (Kukatpally) and press **Find relay**. Expected: a chain draws edge by edge. Secunderabad sends pulse oximeters to Gachibowli, and Gachibowli sends a ventilator to Kukatpally. The recommended direct match is shown too, with a "why this path" line.
3. Look at the recalled Madhapur ventilator: it is greyed out and never proposed. The counter "Unsafe offers excluded" shows 1.
4. Select the Secunderabad offer and press **What if this hospital withdraws?** Expected: a SIMULATION banner; nothing is written to Jira.
5. Press **Approve exchange**, read the confirmation sheet, and confirm. Expected: linked Jira approval tasks are created in your project, and a status timeline appears. This is the only step in this list that writes to Jira.
6. Open one of the new tasks in Jira. The **MediMesh relay** panel shows the relay chain, approver and timeline.
7. Optional: add the **MediMesh Network** gadget to a dashboard.
8. Optional: in Get started, press **Run it once now** for the stuck nudge. It comments only on exchange tasks that are still To Do after the threshold (default 2 days), so on a fresh install it may report nothing.

## Rovo questions

Open Rovo chat and choose the agent **MediMesh Coordinator** (needs a plan that includes Rovo).

- "Show me all open needs"
- "Who can supply a ventilator for Kukatpally?" Expected: a recommended option, alternatives, excluded offers with reasons, and one line of impact.
- "Find matches and relay chains for every open need"
- "Create the exchange request for that chain": the agent must ask you to confirm first. Say yes only if you want the tasks.
- "What is the status of our exchange requests?"
- "Which exchange tasks are stuck?"

## Proactive trigger

Create a need in the chosen project with the labels `mesh-need`, `hospital-sample-<name>`, `item-<name>` and `mesh-sample`, and a summary ending in `x1`. Within about a minute one comment "MediMesh proposal (SAMPLE DATA)" appears. No tasks are created; the comment says a human must approve.

## Suggested approvers (optional)

Create an Atlassian Team named after a hospital (for example "Kukatpally"). Results then show "Teamwork Graph (live)" with suggested approvers. Without a team you see "No team mapped" and everything else works. Approvers are suggestions only.

## Remove the sample data

MediMesh has no delete function. Sample issues are ordinary Jira issues carrying the label `mesh-sample`, so remove them in Jira yourself:

1. Issue search with JQL `labels = mesh-sample`.
2. Select all > Bulk change > Delete (or move them to another project).
3. Exchange tasks created by an approval carry the label `mesh-exchange`; remove them the same way with `labels = mesh-exchange`.
4. The choice of project is stored as one small issue labelled `mesh-config`; delete it too with `labels = mesh-config`.

## Intentionally not done

- **No real hospital data.** The sample hospitals, items and quantities are fictional. There is no live hospital directory.
- **No auto-approval.** MediMesh never approves or moves anything. Every transfer is a task for a person at the sending hospital.
- **FHIR-ready is a unit-tested adapter only**, not connected to a server.
- Distances are placeholders, not routing. No time or money savings are claimed.
- Teamwork Graph is a Preview API; the scheduled nudge cannot use it as the app and mentions the assignee only.

## What is tested

`npm test` runs 82 unit tests: eligibility, ranking, the 3-hospital limit, idempotent sample load, validation, lifecycle, the FHIR adapter, the Teamwork Graph retry and paging logic, the nudge and panel logic. Live checks done by the builder are recorded in [DECISIONS.md](DECISIONS.md).
