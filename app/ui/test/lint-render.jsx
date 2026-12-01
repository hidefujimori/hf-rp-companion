// Server-renders the linter detail panel for every finding of every plan in a dump.
import React from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import Detail from '../src/pages/linter/Detail';
import FlowDiagram from '../src/components/FlowDiagram';
import { buildPlan } from '../src/lib/model';
import { buildDictionary, parseConf } from '../src/lib/lint/dictionary';
import { lintPlan } from '../src/lib/lint/rules';
const dict = buildDictionary(parseConf(readFileSync('../rp_companion/default/rpc_lint_dictionary.conf', 'utf8')));
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const items = raw.items || (raw.results && raw.results[0].items) || raw;
let n = 0;
for (const plan of items) {
    const { findings } = lintPlan(plan, dict);
    const byTask = {};
    findings.forEach((f) => f.items.forEach((i) => (byTask[i.target_id] = byTask[i.target_id] || []).push(f)));
    const meta = { [plan.phases[0].tasks[0].id]: { branch: { question: '侵害あり？', options: [{ label: 'はい', next_task_ids: [plan.phases[1].tasks[0].id] }] }, wait: { team: 'HD' }, condition: { text: 'x' } } };
    renderToString(<FlowDiagram plan={buildPlan({}, plan, meta)} lint={byTask} showLint showStatus />);
    for (const f of findings) {
        renderToString(<Detail plan={plan} finding={f} decision={{ status: 'accepted', decided_by: 'x', decided_at: 1 }} canDecide onDecide={() => {}} purpose="" />);
        n += 1;
    }
}
console.log('rendered findings:', n);
