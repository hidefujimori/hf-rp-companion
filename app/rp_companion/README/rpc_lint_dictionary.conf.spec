# RP Companion linter dictionary.
# Copy stanzas to local/rpc_lint_dictionary.conf to adapt the linter to your organization.

[phase:<category>]
label = <string>
label_en = <string>
* English label, shown when the UI is in English. Falls back to label.
* Display name of the phase category.
keywords = <comma-separated list>
* Substrings of a phase name that map it to this category (case-insensitive).
order = <integer>
* Expected position of the category in the response flow.
required = <boolean>
* If true, rule R-04 reports plans that have no phase of this category.

[kind:<name>]
label = <string>
label_en = <string>
* English label, shown when the UI is in English. Falls back to label.
keywords = <comma-separated list>
* Substrings of a task name or description that classify the task.
phases = <comma-separated list of phase categories>
* Categories where this kind of task belongs (rule R-01).
role = <L1|L2|helpdesk|owner_team|other>
est_minutes = <integer>
action = <boolean>
* True for tasks that change something (containment, recovery, records); used by R-10 and R-20.
criteria = <comma-separated list>
criteria_en = <comma-separated list>
* English criteria, shown when the UI is in English. Falls back to criteria.
record_fields = <comma-separated list of key:label:type[:required]>
record_fields_en = <comma-separated list of key:label:type[:required]>
* English record fields, shown when the UI is in English. Falls back to record_fields.
soar_actions = <comma-separated list>
spl = <string>
priority = <integer>
* When several kinds match, the lowest priority wins.

[rule:<rule id>]
* Rule-specific settings. Supported keys depend on the rule:
keywords = <comma-separated list>
* R-02: phrases that signal a condition, wait or branch.
exclude = <comma-separated list>
* R-02: sentences containing these phrases are ignored.
isolate = <comma-separated list>
restore = <comma-separated list>
account = <comma-separated list>
* R-03: phrases that assume a state produced by a task of the given kind.
joiners = <comma-separated list>
actions = <comma-separated list>
* R-12: name joiners and action words.
threshold = <number>
* R-14: name similarity threshold (0-1).
min_description_chars = <integer>
* R-15: minimum description length.
