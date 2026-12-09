import { normalizeRp } from '../model';
// Loading templates/dictionary and saving linter decisions.
import { restGet, kvQuery, kvUpsert, kvGet, mc, APP, currentUser } from '../api';
import { buildDictionary, stanzasFromREST } from './dictionary';
import { saveTaskMeta } from '../model';

export async function loadDictionary() {
    const r = await restGet('configs/conf-rpc_lint_dictionary', { ns: { owner: 'nobody', app: APP }, params: { count: 0 } });
    return buildDictionary(stanzasFromREST(r));
}

export async function loadTemplates() {
    const all = [];
    let skip = 0;
    for (;;) {
        // eslint-disable-next-line no-await-in-loop
        const r = await mc.responsePlans({ limit: 100, skip });
        const items = (r && r.items) || [];
        all.push(...items.map(normalizeRp));
        if (items.length < 100 || all.length >= (r.total || 0)) break;
        skip += 100;
    }
    return all;
}

export async function loadAllTaskMeta() {
    const rows = await kvQuery('rpc_task_meta', {}).catch(() => []);
    const byTemplate = {};
    (rows || []).forEach((r) => {
        (byTemplate[r.template_id] = byTemplate[r.template_id] || {})[r.task_id] = r;
    });
    return byTemplate;
}

export async function loadAllPlanMeta() {
    const rows = await kvQuery('rpc_plan_meta', {}).catch(() => []);
    const map = {};
    (rows || []).forEach((r) => {
        map[r._key] = r;
    });
    return map;
}

export const decisionKey = (plan, ruleId) => `${plan.template_id}:${plan.version}:${ruleId}`;

export async function loadDecisions() {
    const rows = await kvQuery('rpc_lint_findings', {}).catch(() => []);
    const map = {};
    (rows || []).forEach((r) => {
        map[r._key] = r;
    });
    return map;
}

// status: accepted | edited | rejected. items: the finding items (possibly edited).
export async function saveDecision(plan, finding, status, { items, metaByTask, flatTasks } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const applied = [];
    if (status !== 'rejected') {
        for (const it of items || finding.items) {
            if (!it.apply || it.apply.type !== 'meta' || !it.apply.patch) continue;
            const t = flatTasks.find((x) => x.id === it.target_id);
            if (!t) continue;
            const current = metaByTask[t.id] || {};
            const next = { ...current, ...it.apply.patch };
            if (it.apply.patch.depends_on) {
                next.depends_on = [...new Set([...(current.depends_on || []), ...it.apply.patch.depends_on])];
            }
            ['_key', '_user', 'updated_by', 'updated_at', 'source'].forEach((k) => delete next[k]);
            // eslint-disable-next-line no-await-in-loop
            const saved = await saveTaskMeta(plan.template_id, plan.version, { id: t.id, phaseId: t.phase.id, tag: t.tag }, next, 'linter');
            metaByTask[t.id] = saved;
            applied.push(t.id);
        }
    }
    const rec = {
        template_id: plan.template_id,
        version: plan.version,
        rule_id: finding.rule_id,
        severity: finding.severity,
        target_type: finding.target_type,
        target_id: (finding.items[0] || {}).target_id || '',
        message: finding.title,
        proposal: (items || finding.items).map((i) => ({ target_id: i.target_id, apply: i.apply })),
        status,
        applied_task_ids: applied,
        decided_by: currentUser,
        decided_at: now,
    };
    await kvUpsert('rpc_lint_findings', decisionKey(plan, finding.rule_id), rec);
    return rec;
}

export async function savePlanPurpose(plan, purpose) {
    const cur = (await kvGet('rpc_plan_meta', plan.template_id).catch(() => null)) || {};
    const rec = { ...cur, template_id: plan.template_id, purpose, purpose_source: 'manual', updated_by: currentUser, updated_at: Math.floor(Date.now() / 1000) };
    delete rec._user;
    await kvUpsert('rpc_plan_meta', plan.template_id, rec);
    return rec;
}

export async function savePlanScore(plan, score, existing) {
    const taskCount = (plan.phases || []).reduce((n, ph) => n + (ph.tasks || []).length, 0);
    const rec = {
        ...(existing || {}),
        template_id: plan.template_id,
        plan_id: plan.id,
        plan_name: plan.name,
        template_status: plan.template_status,
        task_count: taskCount,
        lint_score: score.score,
        lint_grade: score.grade,
        lint_high: score.count.high,
        lint_medium: score.count.medium,
        lint_low: score.count.low,
        lint_run_at: Math.floor(Date.now() / 1000),
    };
    delete rec._user;
    await kvUpsert('rpc_plan_meta', plan.template_id, rec);
    return rec;
}
