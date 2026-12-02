# Data contracts

Objects other apps (for example other ES companion apps) may read. Fields listed here are kept
stable across minor versions; additions are allowed, removals or renames only in a major version.

## Macros

| Macro | Returns |
|---|---|
| `rpc_history_index` | `index=mc_history sourcetype=mc_history` (override if ES writes history elsewhere) |
| `rpc_task_events` | One row per task status change: `_time user investigation_id investigation_guid response_plan_id phase_id task_id task_name status owner start_time end_time total_time_taken` |
| `rpc_task_state(stall_multiplier)` | Latest state per task: `investigation_guid investigation_id response_plan_id phase_id task_id task_name status owner start_time end_time total_time_taken est_minutes elapsed_min stalled` |
| `rpc_investigations` | Latest state per investigation from history: `investigation_guid investigation_id name owner urgency status status_name status_end is_closed rp_plan_id rp_count updated` |

## Lookups (KV store)

| Lookup | Key | Main fields |
|---|---|---|
| `rpc_plan_meta_lookup` | `template_id` | `plan_id plan_name template_status task_count purpose purpose_source lint_score lint_grade lint_high lint_medium lint_low lint_run_at` |
| `rpc_task_meta_lookup` | `template_id:task_id` | `template_id phase_id task_id task_tag role est_minutes parallel_group` (also, in the collection: `condition wait branch depends_on completion_criteria record_fields steps related_spl source`) |
| `rpc_task_records_lookup` | `investigation_guid:response_plan_id:task_id` | `investigation_guid response_plan_id task_id memo updated_by updated_at` (also `values criteria_checked es_sync`) |
| `rpc_lint_findings_lookup` | `template_id:version:rule_id` | `template_id version rule_id severity target_type target_id status decided_by decided_at` |

Notes:

- `template_id` is the `template_id` returned by the Mission Control public API for a plan
  template and for plans applied to investigations. Applied plans keep the template's phase and
  task IDs, so `template_id` + `task_id` identifies a task across investigations.
- `plan_id` is the template's `id` in `public/v2/responseplans`. In `mc_history`,
  `record.response_plans[].source_template_id` holds this value.
- KV keys use `:` as the separator.

## Workflow action

`rpc_open_workspace` (`display_location = both`, field `event_id`) opens
`/app/rp_companion/workspace?finding=$event_id$`. Other apps can link to the workspace with
`?investigation=<ES-xxxxx or GUID>` or `?finding=<event_id>`, and to the flow view with
`/app/rp_companion/flow?investigation=<id>` or `?plan=<response plan id>`.
