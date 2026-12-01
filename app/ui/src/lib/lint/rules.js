// RP linter rule engine (案A). Pure functions: no I/O, so it runs in the browser and in tests.
// Design: claude/04_p3_mvp_design.md, section 2.
import { hasKeyword, firstKeyword } from './dictionary';

export const SEVERITY = { high: 15, medium: 6, low: 2 };
export const SEVERITY_LABEL = { high: '高', medium: '中', low: '低' };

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
        'フェーズの誤配置',
        '作業の種類と所属フェーズが合っていません。',
        tasks
            .filter((t) => t.kind && t.phase.category && t.kind.phases.length && !t.kind.phases.includes(t.phase.category.id))
            .map((t) => {
                const target = t.kind.phases.map(phaseForCategory).find(Boolean);
                const label = target ? target.name : (dict.phases.find((p) => p.id === t.kind.phases[0]) || {}).label;
                return {
                    ...taskTarget(t),
                    current: `フェーズ：${t.phase.name}`,
                    proposed: `フェーズ：${label || t.kind.phases[0]}`,
                    reason: `「${t.kind.label}」の作業は ${t.kind.phases.map((id) => (dict.phases.find((p) => p.id === id) || {}).label || id).join('・')} に置くのが一般的です。`,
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
        '分岐・条件・待ちの埋没',
        '説明文に条件や待ちが書かれていますが、フロー上で表現されていません。',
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
                    current: '条件・待ちの定義なし',
                    proposed: team ? `待ち：${team}（解除条件：${sentence}）` : `条件：${sentence}`,
                    reason: `説明文の「${kw.trim()}」は実施条件を表しています。フロー上で ◇／待ちとして見えるようにします。`,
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
                    current: `${t.phase.name} の ${t.order} 番目（「${producer.name}」より前）`,
                    proposed: `「${producer.name}」の後ろへ移動し、前提タスクとして設定`,
                    reason: `「${kw}」は「${producer.name}」が終わっていることを前提にしています。`,
                    evidence: { field: 'task.name/description', excerpt: sentenceWith(`${t.name}。${t.description}`, kw) || kw },
                    apply: { type: 'meta', patch: { depends_on: [producer.id] }, structural: { change: 'move_after', after_task_id: producer.id } },
                });
            });
    });
    add('R-03', 'high', '前提タスクより前に配置', '他のタスクの結果を前提にしたタスクが、そのタスクより前にあります。', r03Items);

    /* ---- R-04 missing required phase ---- */
    add(
        'R-04',
        'high',
        '必須フェーズの欠落',
        '標準的な対応フローに必要なフェーズがない、またはタスクがありません。',
        dict.phases
            .filter((c) => c.required)
            .map((c) => ({ c, ph: phaseForCategory(c.id) }))
            .filter(({ ph }) => !ph || !ph.tasks.length)
            .map(({ c, ph }) => ({
                target_id: ph ? ph.id : `missing:${c.id}`,
                target_name: ph ? ph.name : c.label,
                current: ph ? `${ph.name}（タスク 0 件）` : 'なし',
                proposed: `${c.label} フェーズを追加（要否は担当者が判断）`,
                reason: `${c.label} は NIST SP 800-61 の対応フローで必要な段階です。`,
                evidence: { field: 'phases[].name', excerpt: phases.map((p) => p.name).join(' / ') },
                apply: { type: 'structural', change: 'add_phase', category: c.id },
            })),
        { target_type: 'phase' }
    );

    /* ---- R-10 no completion criteria ---- */
    add(
        'R-10',
        'medium',
        '完了条件なし',
        '対応系のタスクに完了条件と記録項目がありません。',
        tasks
            .filter((t) => t.kind && t.kind.action && !t.is_note_required && !(t.meta.completion_criteria || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: '完了条件なし・記録任意',
                proposed: `完了条件：${t.kind.criteria.join(' / ') || '（なし）'}／記録項目：${t.kind.recordFields.map((f) => f.label).join('・') || '（なし）'}`,
                reason: `「${t.kind.label}」の作業は、何をもって完了とし何を残すかを決めておくと、引き継ぎと監査が楽になります。`,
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
        '順序の飛び',
        'フェーズ内のタスク番号が連番になっていません。',
        phases
            .filter((ph) => ph.tasks.length && ph.tasks.some((t, i) => Number(t.order) !== i + 1))
            .map((ph) => ({
                target_id: ph.id,
                target_name: ph.name,
                current: ph.tasks.map((t) => t.order).join(', '),
                proposed: ph.tasks.map((t, i) => i + 1).join(', '),
                reason: 'フェーズをまたいだ通し番号になっていると、フェーズ内の順番が読み取りにくくなります。',
                evidence: { field: 'phases[].tasks[].order', excerpt: ph.tasks.map((t) => `${t.order}:${t.name}`).join(' / ') },
                apply: { type: 'structural', change: 'renumber' },
            })),
        { target_type: 'phase' }
    );

    /* ---- R-12 compound task ---- */
    const r12 = R['R-12'] || {};
    const joinRe = new RegExp(
        `(${(r12.joiners || ['と']).map((j) => j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).map((j) => (/^[a-z]+$/i.test(j) ? `\\s${j}\\s` : j)).join('|')})`,
        'i'
    );
    add(
        'R-12',
        'medium',
        '複合タスク',
        '1 つのタスクに複数の作業が入っています。',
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
                proposed: parts.map((p, i) => `${i + 1}. ${p}`).join(' ／ '),
                reason: '担当や完了のタイミングが異なる作業は、別のタスクにすると進捗と記録が正確になります。',
                evidence: { field: 'task.name', excerpt: t.name },
                apply: { type: 'structural', change: 'split', parts },
            }))
    );

    /* ---- R-13 role missing ---- */
    add(
        'R-13',
        'medium',
        'ロール未設定',
        'タスクに推奨ロールが設定されていません。',
        tasks
            .filter((t) => !t.meta.role)
            .map((t) => ({
                ...taskTarget(t),
                current: 'ロール：未設定',
                proposed: `ロール：${(t.kind && t.kind.role) || 'L1'}`,
                reason: t.kind ? `「${t.kind.label}」の作業の既定ロールです。` : '作業の種類を判定できないため L1 を仮に提案します。',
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
                    current: `「${a.name}」と「${b.name}」（類似度 ${s.toFixed(2)}）`,
                    proposed: `「${a.name}」に統合`,
                    reason: '同じ作業が 2 回出てくると、どちらを完了すべきか迷います。',
                    evidence: { field: 'task.name', excerpt: `${a.name} / ${b.name}` },
                    apply: { type: 'structural', change: 'merge', into_task_id: a.id },
                });
        })
    );
    add('R-14', 'medium', '重複タスク', '名前がほぼ同じタスクがあります。', dup);

    /* ---- R-15 short description ---- */
    const minChars = (R['R-15'] && R['R-15'].min_description_chars) || 40;
    add(
        'R-15',
        'medium',
        '説明不足',
        'タスクの説明が短く、手順や対象が読み取れません。',
        tasks
            .filter((t) => norm(t.description).length < minChars && !(t.meta.steps || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: `説明：${norm(t.description) || '（なし）'}（${norm(t.description).length} 字）`,
                proposed: '手順をメタデータに追加（P4 で AI 下書き）',
                reason: `経験の浅いアナリストが迷わないよう、${minChars} 字以上で手順と対象を書くことを推奨します。`,
                evidence: { field: 'task.description', excerpt: norm(t.description) },
                apply: { type: 'manual' },
            }))
    );

    /* ---- R-20 no SOAR action ---- */
    add(
        'R-20',
        'low',
        'SOAR アクション未紐付け',
        '自動化できる作業に SOAR アクションが紐付いていません。',
        tasks
            .filter((t) => t.kind && t.kind.action && t.kind.soarActions.length && !((t.suggestions || {}).actions || []).length)
            .map((t) => ({
                ...taskTarget(t),
                current: 'SOAR アクション：なし',
                proposed: `候補：${t.kind.soarActions.join(' / ')}`,
                reason: 'SOAR と連携している環境では、タスクからアクションを実行できるようになります（ES の RP 編集で設定）。',
                evidence: { field: 'task.suggestions.actions', excerpt: '[]' },
                apply: { type: 'structural', change: 'add_soar_action', candidates: t.kind.soarActions },
            }))
    );

    /* ---- R-21 no related search ---- */
    add(
        'R-21',
        'low',
        '関連 SPL 未設定',
        '調査系のタスクに関連サーチがありません。',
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
                current: '関連サーチ：なし',
                proposed: t.kind.spl ? `サーチ：${t.kind.spl}` : 'サーチを追加',
                reason: '調査の入口になるサーチがあると、L1 でも同じ手順で確認できます。',
                evidence: { field: 'task.suggestions.searches', excerpt: '[]' },
                apply: t.kind.spl
                    ? { type: 'meta', patch: { related_spl: [{ label: `${t.kind.label}（テンプレート）`, spl: t.kind.spl }] } }
                    : { type: 'manual' },
            }))
    );

    /* ---- R-22 no estimated time ---- */
    add(
        'R-22',
        'low',
        '目安時間未設定',
        '目安時間がないため、滞留を判定できません。',
        tasks
            .filter((t) => !t.meta.est_minutes)
            .map((t) => ({
                ...taskTarget(t),
                current: '目安時間：未設定',
                proposed: `目安時間：${(t.kind && t.kind.estMinutes) || 30} 分`,
                reason: t.kind ? `「${t.kind.label}」の既定値です。` : '作業の種類を判定できないため 30 分を仮に提案します。',
                evidence: { field: 'rpc_task_meta.est_minutes', excerpt: '' },
                apply: { type: 'meta', patch: { est_minutes: (t.kind && t.kind.estMinutes) || 30 } },
            }))
    );

    /* ---- P-01 purpose missing ---- */
    if (!norm(plan.description) && !(planMeta && norm(planMeta.purpose))) {
        add(
            'P-01',
            'medium',
            '目的が未設定',
            'RP の説明（目的・使う場面）がありません。',
            [
                {
                    target_id: plan.id,
                    target_name: plan.name,
                    current: '説明：なし',
                    proposed: '目的と使う場面を設定',
                    reason: 'ワークスペースの「概要」に表示され、どの RP を使うべきかの判断材料になります。',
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
