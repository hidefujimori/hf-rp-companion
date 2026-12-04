# Installation and setup

## Requirements

| Component | Requirement |
|---|---|
| Splunk Enterprise Security | 8.6 or later (Mission Control). Verified on ES 8.8.0 / Mission Control 6.8.0 / Splunk 10.4.2 |
| Users | Search access to `mc_history` and `mc_investigations`; access to Mission Control investigations (any ES analyst role) |
| Optional: AI Toolkit | For AI features (planned). The `| ai` command and an LLM connection |
| Optional: Splunk SOAR | Paired with ES. Needed to run SOAR actions and playbooks from the app |
| Optional: Second Opinion Triage | Detected automatically when installed (integration planned) |

> ES 8.6 compatibility of the page template and of some Mission Control endpoints is being
> verified. See [ES API usage](es-api-usage.md).

## Install

1. In Splunk Web: **Apps → Manage Apps → Install app from file**, select `rp_companion-<version>.tgz`.
   When upgrading, select **Upgrade app**.
2. Restart Splunk if asked.
3. Assign roles (see [Permissions](permissions.md)):
   - Analysts: `rpc_user` (or keep their ES role; read access to the app is granted to all roles)
   - Response plan maintainers: `rpc_rp_admin`
   - App administrators: `rpc_admin`
4. Open **RP Companion → 設定／診断 (Settings / diagnostics)** and check:
   - the detected tier (Tier 0 = ES only, Tier 1 = AI Toolkit, Tier 2 = SOAR)
   - the current user's permissions (history index, Mission Control API, SOAR run permission, app KV store)
5. Optionally adjust the settings (stall multiplier, translation default, AI Toolkit connection name).

## First use

- **Workspace**: open from the app navigation (your investigations), or from a finding in the
  ES analyst queue with **RP Companion で開く** (Open in RP Companion). The finding's
  investigation is opened.
- **RP linter**: open once as an RP maintainer. This also stores plan quality and task counts used
  by the manager dashboard.
- **Manager**: Dashboard Studio view built from Mission Control history.
- **AI features (optional)**: an administrator chooses the AI Toolkit connection under
  **AITK connection name** in Settings / Diagnostics, runs **Test connection**, and saves.

## Optional: add RP Companion to the ES menu

ES does not let apps add items to the investigation "…" menus (they are fixed), and workflow
actions appear only on findings. To reach RP Companion directly from ES, an ES administrator can
add it to the ES navigation:

1. In ES, open **Configure → General → Navigation**.
2. Add a **link** with the label `RP Companion` and the URL `/app/rp_companion/workspace`
   (it opens the list of the user's investigations; `?investigation=ES-00006` opens one directly).
3. Save. The change is stored in ES's own navigation settings, so it survives RP Companion upgrades.

RP Companion cannot add this itself: an app may not change another app's navigation.

## Upgrade

Install the new package with **Upgrade app**. App data in the KV store (`rpc_*` collections) is kept.

## Uninstall

Removing the app removes its KV store collections and their data (task metadata, app records,
linter decisions, user preferences). Records written to ES (task status, task notes, SOAR runs)
stay in ES.

## Troubleshooting

| Symptom | Check |
|---|---|
| Workspace shows "この環境では App からタスクを操作できません" | The Mission Control task endpoint is not available for this ES version or user. Use **ES で開く**; see [ES API usage](es-api-usage.md) |
| SOAR actions show "SOAR を実行する権限がありません" | The user needs the ES SOAR integration role (for example `es_soar_integration`) |
| Manager dashboard is empty | Widen the time range; investigations are included when they were updated in the selected period. Open the RP linter once as an RP maintainer to store task counts |
| AI features fail with `Error in 'ai' command: 'messages'` | Known issue with AI Toolkit connections that use Gemini (AI Toolkit 6.1.0). Choose another connection (for example OpenAI) under **AITK connection name** in Settings / Diagnostics and use **Test connection**. A blank name uses AI Toolkit's default connection |
| AI features fail with `No configuration found for llm connection: <name>` | The AI Toolkit connection is private to the user who created it. Share it with the analysts' roles in AI Toolkit (Connections → permissions) |
| AI buttons are disabled with "no permission" | The user lacks `apply_ai_commander_command`. Assign the `rpc_ai_user` role |
| Diagnostics: `mc_history` search returns 0 | The user's role cannot search the index, or there were no updates in the last 30 days |
