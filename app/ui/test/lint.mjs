// Runs the linter over a dump of /public/v2/responseplans and prints a summary.
// Usage: node test/lint.mjs <plans.json> [plan name]
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const out = '/tmp/rpc-lint.cjs';
await esbuild.build({ entryPoints: ['test/lint-entry.js'], outfile: out, bundle: true, platform: 'node', logLevel: 'error' });
const { buildDictionary, parseConf, lintPlan, scorePlan } = createRequire(import.meta.url)(out);
const dict = buildDictionary(parseConf(readFileSync('../rp_companion/default/rpc_lint_dictionary.conf', 'utf8')));
const raw = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const items = raw.items || (raw.results && raw.results[0].items) || raw;
for (const p of items) {
    if (process.argv[3] && p.name !== process.argv[3]) continue;
    const { findings, tasks } = lintPlan(p, dict);
    const s = scorePlan(findings);
    console.log(`${s.grade} ${String(s.score).padStart(3)}  高${s.count.high} 中${s.count.medium} 低${s.count.low}  ${p.name}  (unclassified: ${tasks.filter((t) => !t.kind).map((t) => t.name).join(' | ') || '-'})`);
    if (process.argv[3]) for (const f of findings) {
        console.log(`  [${f.severity}] ${f.rule_id} ${f.title}: ${f.items.length}`);
        for (const i of f.items) console.log(`      - ${i.target_name}: ${i.current} → ${i.proposed}`);
    }
}
