// Server-renders the linter detail panel for every finding of every plan in a dump.
import React from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import Detail from '../src/pages/linter/Detail';
import { buildDictionary, parseConf } from '../src/lib/lint/dictionary';
import { lintPlan } from '../src/lib/lint/rules';
const dict = buildDictionary(parseConf(readFileSync('../rp_companion/default/rpc_lint_dictionary.conf', 'utf8')));
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const items = raw.items || (raw.results && raw.results[0].items) || raw;
let n = 0;
for (const plan of items) {
    for (const f of lintPlan(plan, dict).findings) {
        renderToString(<Detail plan={plan} finding={f} decision={{ status: 'accepted', decided_by: 'x', decided_at: 1 }} canDecide onDecide={() => {}} purpose="" />);
        n += 1;
    }
}
console.log('rendered findings:', n);
