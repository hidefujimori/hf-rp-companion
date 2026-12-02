# RP linter

The linter checks response plan templates with rules and a configurable dictionary, gives each
plan a score, and lets RP maintainers accept, edit or reject each proposal.

## Rules

| ID | Severity | Finds |
|---|---|---|
| R-01 | high | A task whose kind belongs in another phase (for example a hash block in post-incident) |
| R-02 | high | Conditions, waits or branches written only in the description |
| R-03 | high | A task that assumes another task's result but comes before it |
| R-04 | high | A required phase (containment, recovery) missing or empty |
| R-10 | medium | Action tasks without completion criteria or record fields |
| R-11 | medium | Task numbers within a phase that are not consecutive |
| R-12 | medium | Compound tasks ("A and B" with two actions) |
| R-13 | medium | No recommended role |
| R-14 | medium | Near-duplicate task names |
| R-15 | medium | Description too short |
| R-20 | low | Action tasks without a SOAR action |
| R-21 | low | Investigation tasks without a related search |
| R-22 | low | No estimated time |
| P-01 | medium | Plan without description or purpose |

Score: 100 − 15 per high − 6 per medium − 2 per low finding (one per rule). Grades: A ≥ 90,
B ≥ 75, C ≥ 60, D below. Rejected findings are excluded from the score.

## Accepting a finding

- Metadata proposals (role, estimated time, completion criteria and record fields, conditions
  and waits, prerequisites, related searches) are merged into the app's task metadata
  (`rpc_task_meta`) and appear in the workspace immediately. The ES plan is not changed.
- Structural proposals (move to another phase, renumber, split, merge, add a SOAR action, add a
  phase) are recorded; apply them in the ES response plan editor.

## Dictionary

`default/rpc_lint_dictionary.conf` defines phase categories, task kinds and rule settings
(see `README/rpc_lint_dictionary.conf.spec`). Copy stanzas to `local/rpc_lint_dictionary.conf`
to adapt them:

```ini
[kind:isolate]
keywords = ホスト隔離, isolate, quarantine device, contain host
role = L2
est_minutes = 20
```

- Task names are matched first, then descriptions. ASCII keywords match at a word start,
  Japanese keywords anywhere. Text is normalized (NFC) before matching.
- When several kinds match, the lowest `priority` wins.
- `[rule:R-02] exclude` lists phrases whose sentences are ignored (setup notes rather than
  response conditions).
