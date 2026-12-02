# RP Companion for Splunk Enterprise Security

A companion app for Splunk Enterprise Security (ES 8.6 and later) that turns Response Plans
into something analysts can follow: the plan is shown as a flow, the next task is always on
screen, and recording what was done is structured and quick.

> Status: early development (v0.5.x). Task start / end / reopen / owner and task notes can be
> written to ES from the app; ES remains the system of record (the same history is recorded
> whichever screen is used).

## What it does

- **Workspace** for one investigation
  - Status pane: plan summary, horizontal timeline from the investigation history,
    phase cards joined to a horizontal flow of the selected phase (parallel tasks,
    conditional tasks, waits on other teams)
  - Work pane: the next action (steps, completion criteria, related searches, SOAR actions)
    and a structured record panel with an adjustable splitter
  - "My investigations" list, and an **Open in RP Companion** action on findings in the
    ES analyst queue
- **Task metadata** kept in the app's KV store (role, estimated time, parallel group,
    condition, wait, steps, completion criteria, record fields) without changing the ES plan
- **Response Plan linter** (proposal A): rule- and dictionary-based checks of every plan
  template (phase misplacement, buried conditions, prerequisites, completion criteria,
  ordering, compound tasks, roles, SOAR actions, searches, estimated time), a quality
  score (A-D), and a diff review to accept, edit or reject each proposal. Accepted
  metadata proposals are stored in the app's KV store; the dictionary is configurable in
  `rpc_lint_dictionary.conf`
- **Full flow view**: every phase as a swimlane, parallel groups, conditions, waits,
  branches and dependencies, live task status, and linter findings overlaid on the tasks
  (from the workspace as an overlay, or for a plan template from the linter)
- **Manager dashboard** (Dashboard Studio): open investigations, plans applied or not,
  completed and stalled tasks, per-investigation progress, per-analyst status and plan
  quality, built from Mission Control history (`mc_history`)
- **Settings / diagnostics**: detects ES, AI Toolkit, Cloud Connect, SOAR pairing and
  Second Opinion Triage, and checks the current user's permissions

- **Task operations from the app**: start, end, reopen, owner and task notes are written to ES
  through the same API as the ES Response tab; related searches, SOAR actions and playbooks can
  be run from the task (SOAR rights required)
- **AI assistance** (AI Toolkit `| ai`, optional): plan summary, task explanation for the
  current investigation, and next-task suggestions with reasons. Nothing is sent until the user
  asks; every answer is marked as AI-generated, shows exactly what was sent, and is cached in the
  app's KV store
- **Second Opinion Triage** (optional): triage suggestions for the investigation's findings
  (disposition, confidence, urgency, escalation, tactic, explanation and guide)

## Known issues

- **AI Toolkit connections using Gemini fail** with `Error in 'ai' command: 'messages'`
  (seen with AI Toolkit 6.1.0; the error is raised inside AI Toolkit before the request is
  sent). In **Settings / Diagnostics**, choose a working connection (for example OpenAI) under
  **AITK connection name** and check it with **Test connection**. When the field is blank, AI
  Toolkit's default connection is used, which fails in the same way if it is a Gemini
  connection.

## Language

The UI is available in English and Japanese. Use the English / 日本語 switch at the top right of each page; the choice is remembered in the browser (default English) and Splunk Web follows it through the URL locale (`/en-US/`, `/ja-JP/`). Translations live in `app/ui/src/i18n/messages.en.js` (source strings are Japanese), the linter dictionary has `label_en`, `criteria_en` and `record_fields_en`, and the manager dashboard is generated in both languages by `tools/gen_manager_dashboard.py`.

## Requirements

- Splunk Enterprise Security 8.6 or later (Mission Control public API)
- Users need search access to `mc_history` and `mc_investigations`
- Optional: AI Toolkit (Tier 1), SOAR pairing (Tier 2),
  [Second Opinion Triage](https://github.com/hidefujimori/hf-second-opinion-triage)

## Repository layout

| Path | Contents |
|---|---|
| `app/rp_companion/` | The Splunk app (conf files, metadata, built pages) |
| `app/ui/` | React sources for the pages, build script and render tests |
| `docs/` | Design and validation notes |

## Build

```sh
cd app/ui
npm ci
npm run build          # writes app/rp_companion/appserver/static/pages/*.js
npm run test:render    # server-side render of the workspace panes with sample data
cd ..
tar --owner=0 --group=0 -czf rp_companion-<version>.tgz rp_companion
```

Run AppInspect before release:

```sh
splunk-appinspect inspect rp_companion-<version>.tgz --mode precert --included-tags cloud
```

## License

Apache License 2.0 — see [LICENSE](LICENSE) and [NOTICE](NOTICE).
