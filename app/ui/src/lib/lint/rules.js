import { tx } from '../i18n';
// RP linter rule engine (案A). Pure functions: no I/O, so it runs in the browser and in tests.
// Design: claude/04_p3_mvp_design.md, section 2.
import { hasKeyword, firstKeyword } from './dictionary';

export const SEVERITY = { high: 15, medium: 6, low: 2 };
export const SEVERITY_LABEL = { high: tx('高'), medium: tx('中'), low: tx('低') };

const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
const norm = (s) => String(s || '').trim();

export function classifyTask(task, dict) {
    const name = norm(task.name);
    const desc = norm(task.description);
    const hit = (text) => dict.kinds.find((k) => k.keywords.some((kw) => hasKeyword(text, kw)));
    return hit(name) || hit(desc) || null;
}

export function classifyPhase(phase, dict) {
    return dict.phases.find((p) => p.keywords.some((kw) => hasKeyword(phase.name, kw))) || null;
}

// Returns the sentence of `text` that contains keyword `kw`.
function sentenceWith(text, kw) {
    const parts = String(text || '').split(/(?<=[。．.!?！？])\s*|\n+/);
    return (parts.find((p) => hasKeyword(p, kw)) || '').trim();
}

function bigrams(s) {
    const t = String(s || '').toLowerCase().replace(/\s+/g, '');
    const out = new Map();
    for (let i = 0; i < t.length - 1; i += 1) {
        const g = t.slice(i, i + 2);
        out.set(g, (out.get(g) || 0) + 1);
    }
    return out;
}
export function similarity(a, b) {
    const A = bigrams(a);
    const B = bigrams(b);
    let inter = 0;
    let total = 0;
    A.forEach((n, g) => {
        inter += Math.min(n, B.get(g) || 0);
        total += n;
    });
    B.forEach((n) => {
        total += n;
    });
    return total ? (2 * inter) / total : 0;
}

// Flattened tasks in flow order with phase info, kind and metadata.
export function flatten(plan, dict, metaByTask = {}) {
    const phases = [...(plan.phases || [])].sort(byOrder).map((ph, i) => ({
        ...ph,
        index: i,
        category: classifyPhase(ph, dict),
        tasks: [...(ph.tasks || [])].sort(byOrder),
    }));
    const tasks = [];
    phases.forEach((ph) =>
        ph.tasks.forEach((t) =>
            tasks.push({ ...t, phase: ph, kind: classifyTask(t, dict), meta: metaByTask[t.id] || {}, flowIndex: tasks.length })
        )
    );
    return { phases, tasks };
}

const taskTarget = (t) => ({ target_id: t.id, target_name: t.name, phase_name: t.phase.name });

export function lintPlan(plan, dict, { metaByTask = {}, planMeta = null } = {}) {
    const { phases, tasks } = flatten(plan, dict, metaByTask);
    const findings = [];
    const add = (rule_id, severity, title, message, items, extra = {}) => {
        if (items.length) findings.push({ rule_id, severity, title, message, items, ...extra });
    };
    const phaseForCategory = (catId) => phases.find((p) => p.category && p.category.id === catId);
    const R = dict.rules || {};

    /* ---- R-01 phase misplacement ---- */
    add(
        'R-01',
        'high',
        tx('フェーズの誤配置'),
        tx('作業の種類と所属フェーズが合っていません。'),
        tasks
            .filter((t) => t.kind && t.phase.category && t.kind.phases.length && !t.kind.phases.includes(t.phase.category.id))
            .map((t) => {
                const target = t.kind.phases.map(phaseForCategory).find(Boolean);
                const label = target ? target.name : (dict.phases.find((p) => p.id === t.kind.phases[0]) || {}).label;
                return {
                    ...taskTarget(t),
                    current: tx('フェーズ：{0}', [t.phase.name]),
                    proposed: tx('フェーズ：{0}', [label || t.kind.phases[0]]),
                    reason: tx('「{0}」の作業は {1} に置くのが一般的です。', [t.kind.label, t.kind.phases.map((id) => (dict.phases.find((p) => p.id === id) || {}).label || id).join(tx('・'))]),
                    evidence: { field: 'task.name', excerpt: t.name, kind: t.kind.id, phase_category: t.phase.category.id },
                    apply: { type: 'structural', change: 'move_phase', to_phase_id: target ? target.id : null },
                };
            })
    );

    /* ---- R-02 buried condition / wait / branch ---- */
    const condKws = (R['R-02'] && R['R-02'].keywords) || [];
    const condExclude = (R['R-02'] && R['R-02'].exclude) || [];
    add(
        'R-02',
        'high',
        tx('分岐・条件・待ちの埋没'),
        tx('説明文に条件や待ちが書かれていますが、フロー上で表現されていません。'),
        tasks
            .filter((t) => !(t.meta.condition || t.meta.wait || t.meta.branch))
            .map((t) => {
                const sentences = String(t.description || '')
                    .split(/(?<=[。．.!?！？])\s*|\n+/)
                    .filter((x) => !firstKeyword(x, condExclude));
                const sentence = sentences.find((x) => firstKeyword(x, condKws));
                return { t, kw: sentence ? firstKeyword(sentence, condKws) : null, sentence };
            })
            .filter((x) => x.kw)
            .map(({ t, kw, sentence }) => {
                const team = (sentence.match(/(ヘルプデスク|デスクトップエンジニアリング|[^\s、。]*チーム|helpdesk|help desk|[A-Za-z]+ team)/i) || [])[1];
                const patch = team
                    ? { wait: { team, release_condition: sentence } }
                    : { condition: { type: 'manual', text: sentence } };
                return {
                    ...taskTarget(t),
                    current: tx('条件・待ちの定義なし'),
                    proposed: team ? tx('待ち：{0}（解除条件：{1}）', [team, sentence]) : tx('条件：{0}', [sentence]),
                    reason: tx('説明文の「{0}」は実施条件を表しています。フロー上で ◇／待ちとして見えるようにします。', [kw.trim()]),
                    evidence: { field: 'task.description', excerpt: sentence },
                    apply: { type: 'meta', patch },
                };
            })
    );

    /* ---- R-03 placed before its prerequisite ---- */
    const r03 = R['R-03'] || {};
    const r03Items = [];
    Object.entries(r03).forEach(([kindId, phrases]) => {
        if (!Array.isArray(phrases)) return;
        const producer = tasks.find((t) => t.kind && t.kind.id === kindId);
        if (!producer) return;
        tasks
            .filter((t) => t.id !== producer.id && t.flowIndex < producer.flowIndex && (!t.kind || t.kind.id !== kindId))
            .forEach((t) => {
                const kw = firstKeyword(`${t.name}\n${t.description}`, phrases);
                if (!kw || (t.meta.depends_on || []).includes(producer.id)) return;
                r03Items.push({
                    ...taskTarget(t),
                    current: tx('{0} の {1} 番目（「{2}」より前）', [t.phase.name, t.order, producer.name]),
                    proposed: tx('「{0}」の後ろへ移動し、前提タスクとして設定', [producer.name]),
                    reason: tx('「{0}」は「{1}」が終わっていることを前提にしています。', [kw, producer.name]),
                    evidence: { field: 'task.name/description', excerpt: sentenceWith(`${t.name}。${t.description}`, kw) || kw },
                    apply: { type: 'meta', patch: { depends_on: [producer.id] }, structural: { change: 'move_after', after_task_id: producer.id } },
                });
            });
    });
    add('R-03', 'high', tx('前提タスクより前に配置'), tx('他のタスクの結果を前提にしたタスクが、そのタスクより前にあります。'), r03Items);

    /* ---- R-04 missing required phase ---- */
    add(
        'R-04',
        'high',
        tx('必須フェーズの欠落'),
        tx('標準的な対応フローに必要なフェーズがない、またはタスクがありません。'),
        dict.phases
            .filter((c) => c.required)
            .map((c) => ({ c, ph: phaseForCategory(c.id) }))
            .filter(({ ph }) => !ph || !ph.tasks.length)
            .map(({ c, ph }) => ({
                target_id: ph ? ph.id : `missing:${c.id}`,
                target_name: ph ? ph.name : c.label,
                current: ph ? tx('{0}（タスク 0 件）', [ph.name]) : tx('なし'),
                proposed: tx('{0} フェーズを追加（要否は担当者が判断）', [c.label]),
                reason: tx('{0} は NIST SP 800-61 の対応フローで必要な段階です。', [c.label]),
                evidence: { field: 'phases[].name', excerpt: phases.map((p) => p.name).join(' / ') },
                apply: { type: 'structural', change: 'add_phase', category: c.id },
            })),
        { target_type: 'phase' }
    );

    /* ---- R-10 no completion criteria ---- */
    add(
        'R-10',
        'medium',
        tx('完了条件なし'),
        tx('対応系のタスクに完了条件と記録項目がありません。'),
        tasks
            .filter((t) => t.kind && t.kind.action && !t.is_note_required && !(t.meta.completion_criteria || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: tx('完了条件なし・記録任意'),
                proposed: tx('完了条件：{0}／記録項目：{1}', [t.kind.criteria.join(' / ') || tx('（なし）'), t.kind.recordFields.map((f) => f.label).join(tx('・')) || tx('（なし）')]),
                reason: tx('「{0}」の作業は、何をもって完了とし何を残すかを決めておくと、引き継ぎと監査が楽になります。', [t.kind.label]),
                evidence: { field: 'task.is_note_required', excerpt: String(!!t.is_note_required) },
                apply: {
                    type: 'meta',
                    patch: {
                        completion_criteria: t.kind.criteria.map((label, i) => ({ id: `c${i + 1}`, label, type: 'check' })),
                        record_fields: t.meta.record_fields && t.meta.record_fields.length ? t.meta.record_fields : t.kind.recordFields,
                    },
                },
            }))
    );

    /* ---- R-11 order gaps ---- */
    add(
        'R-11',
        'medium',
        tx('順序の飛び'),
        tx('フェーズ内のタスク番号が連番になっていません。'),
        phases
            .filter((ph) => ph.tasks.length && ph.tasks.some((t, i) => Number(t.order) !== i + 1))
            .map((ph) => ({
                target_id: ph.id,
                target_name: ph.name,
                current: ph.tasks.map((t) => t.order).join(', '),
                proposed: ph.tasks.map((t, i) => i + 1).join(', '),
                reason: tx('フェーズをまたいだ通し番号になっていると、フェーズ内の順番が読み取りにくくなります。'),
                evidence: { field: 'phases[].tasks[].order', excerpt: ph.tasks.map((t) => `${t.order}:${t.name}`).join(' / ') },
                apply: { type: 'structural', change: 'renumber' },
            })),
        { target_type: 'phase' }
    );

    /* ---- R-12 compound task ---- */
    const r12 = R['R-12'] || {};
    const joinRe = new RegExp(
        `(${(r12.joiners || [tx('と')]).map((j) => j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).map((j) => (/^[a-z]+$/i.test(j) ? `\\s${j}\\s` : j)).join('|')})`,
        'i'
    );
    add(
        'R-12',
        'medium',
        tx('複合タスク'),
        tx('1 つのタスクに複数の作業が入っています。'),
        tasks
            .map((t) => {
                const parts = norm(t.name).split(joinRe).filter((p, i) => i % 2 === 0).map((p) => p.trim()).filter(Boolean);
                const acts = parts.filter((p) => (r12.actions || []).some((a) => hasKeyword(p, a)));
                return { t, parts, ok: parts.length >= 2 && acts.length >= 2 };
            })
            .filter((x) => x.ok)
            .map(({ t, parts }) => ({
                ...taskTarget(t),
                current: t.name,
                proposed: parts.map((p, i) => `${i + 1}. ${p}`).join(tx(' ／ ')),
                reason: tx('担当や完了のタイミングが異なる作業は、別のタスクにすると進捗と記録が正確になります。'),
                evidence: { field: 'task.name', excerpt: t.name },
                apply: { type: 'structural', change: 'split', parts },
            }))
    );

    /* ---- R-13 role missing ---- */
    add(
        'R-13',
        'medium',
        tx('ロール未設定'),
        tx('タスクに推奨ロールが設定されていません。'),
        tasks
            .filter((t) => !t.meta.role)
            .map((t) => ({
                ...taskTarget(t),
                current: tx('ロール：未設定'),
                proposed: tx('ロール：{0}', [(t.kind && t.kind.role) || 'L1']),
                reason: t.kind ? tx('「{0}」の作業の既定ロールです。', [t.kind.label]) : tx('作業の種類を判定できないため L1 を仮に提案します。'),
                evidence: { field: 'rpc_task_meta.role', excerpt: '' },
                apply: { type: 'meta', patch: { role: (t.kind && t.kind.role) || 'L1' } },
            }))
    );

    /* ---- R-14 duplicate tasks ---- */
    const th = (R['R-14'] && R['R-14'].threshold) || 0.8;
    const dup = [];
    tasks.forEach((a, i) =>
        tasks.slice(i + 1).forEach((b) => {
            const s = similarity(a.name, b.name);
            if (s >= th)
                dup.push({
                    ...taskTarget(b),
                    current: tx('「{0}」と「{1}」（類似度 {2}）', [a.name, b.name, s.toFixed(2)]),
                    proposed: tx('「{0}」に統合', [a.name]),
                    reason: tx('同じ作業が 2 回出てくると、どちらを完了すべきか迷います。'),
                    evidence: { field: 'task.name', excerpt: `${a.name} / ${b.name}` },
                    apply: { type: 'structural', change: 'merge', into_task_id: a.id },
                });
        })
    );
    add('R-14', 'medium', tx('重複タスク'), tx('名前がほぼ同じタスクがあります。'), dup);

    /* ---- R-15 short description ---- */
    const minChars = (R['R-15'] && R['R-15'].min_description_chars) || 40;
    add(
        'R-15',
        'medium',
        tx('説明不足'),
        tx('タスクの説明が短く、手順や対象が読み取れません。'),
        tasks
            .filter((t) => norm(t.description).length < minChars && !(t.meta.steps || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: tx('説明：{0}（{1} 字）', [norm(t.description) || tx('（なし）'), norm(t.description).length]),
                proposed: tx('手順をメタデータに追加（P4 で AI 下書き）'),
                reason: tx('経験の浅いアナリストが迷わないよう、{0} 字以上で手順と対象を書くことを推奨します。', [minChars]),
                evidence: { field: 'task.description', excerpt: norm(t.description) },
                apply: { type: 'manual' },
            }))
    );

    /* ---- R-20 no SOAR action ---- */
    add(
        'R-20',
        'low',
        tx('SOAR アクション未紐付け'),
        tx('自動化できる作業に SOAR アクションが紐付いていません。'),
        tasks
            .filter((t) => t.kind && t.kind.action && t.kind.soarActions.length && !((t.suggestions || {}).actions || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: tx('SOAR アクション：なし'),
                proposed: tx('候補：{0}', [t.kind.soarActions.join(' / ')]),
                reason: tx('SOAR と連携している環境では、タスクからアクションを実行できるようになります（ES の RP 編集で設定）。'),
                evidence: { field: 'task.suggestions.actions', excerpt: '[]' },
                apply: { type: 'structural', change: 'add_soar_action', candidates: t.kind.soarActions },
            }))
    );

    /* ---- R-21 no related search ---- */
    add(
        'R-21',
        'low',
        tx('関連 SPL 未設定'),
        tx('調査系のタスクに関連サーチがありません。'),
        tasks
            .filter(
                (t) =>
                    t.kind &&
                    !t.kind.action &&
                    !((t.suggestions || {}).searches || []).length &&
                    !(t.meta.related_spl || []).length
            )
            .map((t) => ({
                ...taskTarget(t),
                current: tx('関連サーチ：なし'),
                proposed: t.kind.spl ? tx('サーチ：{0}', [t.kind.spl]) : tx('サーチを追加'),
                reason: tx('調査の入口になるサーチがあると、L1 でも同じ手順で確認できます。'),
                evidence: { field: 'task.suggestions.searches', excerpt: '[]' },
                apply: t.kind.spl
                    ? { type: 'meta', patch: { related_spl: [{ label: tx('{0}（テンプレート）', [t.kind.label]), spl: t.kind.spl }] } }
                    : { type: 'manual' },
            }))
    );

    /* ---- R-22 no estimated time ---- */
    add(
        'R-22',
        'low',
        tx('目安時間未設定'),
        tx('目安時間がないため、滞留を判定できません。'),
        tasks
            .filter((t) => !t.meta.est_minutes)
            .map((t) => ({
                ...taskTarget(t),
                current: tx('目安時間：未設定'),
                proposed: tx('目安時間：{0} 分', [(t.kind && t.kind.estMinutes) || 30]),
                reason: t.kind ? tx('「{0}」の既定値です。', [t.kind.label]) : tx('作業の種類を判定できないため 30 分を仮に提案します。'),
                evidence: { field: 'rpc_task_meta.est_minutes', excerpt: '' },
                apply: { type: 'meta', patch: { est_minutes: (t.kind && t.kind.estMinutes) || 30 } },
            }))
    );

    /* ---- P-01 purpose missing ---- */
    if (!norm(plan.description) && !(planMeta && norm(planMeta.purpose))) {
        add(
            'P-01',
            'medium',
            tx('目的が未設定'),
            tx('RP の説明（目的・使う場面）がありません。'),
            [
                {
                    target_id: plan.id,
                    target_name: plan.name,
                    current: tx('説明：なし'),
                    proposed: tx('目的と使う場面を設定'),
                    reason: tx('ワークスペースの「概要」に表示され、どの RP を使うべきかの判断材料になります。'),
                    evidence: { field: 'description', excerpt: '' },
                    apply: { type: 'plan_purpose' },
                },
            ],
            { target_type: 'plan' }
        );
    }

    findings.forEach((f) => {
        f.target_type = f.target_type || 'task';
    });
    return { findings, tasks, phases };
}

// decisions: { [rule_id]: { status } } — rejected findings are excluded from the score.
export function scorePlan(findings, decisions = {}) {
    const counted = findings.filter((f) => !(decisions[f.rule_id] && decisions[f.rule_id].status === 'rejected'));
    const penalty = counted.reduce((s, f) => s + (SEVERITY[f.severity] || 0), 0);
    const score = Math.max(0, 100 - penalty);
    const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : 'D';
    const count = { high: 0, medium: 0, low: 0 };
    counted.forEach((f) => {
        count[f.severity] += 1;
    });
    return { score, grade, count };
}
