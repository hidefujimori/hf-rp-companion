import { tx, txc, LANG } from '../../lib/i18n';
import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import AiPanel, { AiList } from '../../components/AiPanel';
import RpTabs from '../../components/RpTabs';
import { rpSummaryData, reportData, reportMarkdown } from '../../lib/context';
import { addInvestigationNote } from '../../lib/esWrite';
import styled, { css } from 'styled-components';
import { variables } from '@splunk/themes';
import Button from '@splunk/react-ui/Button';
import { Section, RichText, Muted, Chip, ProgressBar, STATUS_LABEL, statusTone } from './ui';
import { fmtTime, fmtDuration, flowColumns, DONE, ACTIVE } from '../../lib/model';

const ACCENT = '#2f7fd1';

/* ---------------- Timeline (horizontal, oldest -> newest) ---------------- */
const TL = styled.div`
    display: flex;
    overflow-x: auto;
    padding: 8px 0 4px;
    position: relative;
`;
const TLItem = styled.div`
    flex: 0 0 180px;
    position: relative;
    padding-top: 18px;
    &::before {
        content: '';
        position: absolute;
        top: 6px;
        left: 0;
        right: 0;
        height: 2px;
        background: ${(p) => (p.future ? 'transparent' : ACCENT)};
        border-top: ${(p) => (p.future ? `2px dashed ${ACCENT}` : 'none')};
    }
    &::after {
        content: '';
        position: absolute;
        top: 1px;
        left: 0;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: ${(p) => (p.future ? 'transparent' : ACCENT)};
        border: 2px ${(p) => (p.future ? 'dashed' : 'solid')} ${ACCENT};
        box-sizing: border-box;
    }
`;
const TLText = styled.div`
    font-size: 12px;
    padding-right: 12px;
    line-height: 1.4;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 3;
    -webkit-box-orient: vertical;
`;

export function describeHistory(h) {
    const d = Array.isArray(h.short_description) ? h.short_description.join(' / ') : h.short_description;
    return d || h.message || tx('更新');
}

function Timeline({ items }) {
    if (!items) return <Muted>{tx('読み込み中…')}</Muted>;
    if (!items.length) return <Muted>{tx('履歴はまだありません。')}</Muted>;
    return (
        <TL>
            {items.map((h) => (
                <TLItem key={h.request_id || h._time} title={describeHistory(h)}>
                    <Muted>
                        {fmtTime(h._time)} · {h.realname || h.user}
                    </Muted>
                    <TLText>{describeHistory(h)}</TLText>
                </TLItem>
            ))}
            <TLItem future>
                <Muted>{tx('現在')}</Muted>
            </TLItem>
        </TL>
    );
}

/* ---------------- Phase cards + horizontal flow, joined as one shape ---------------- */
const PhaseRow = styled.div`
    display: flex;
    gap: 8px;
    align-items: flex-end;
    overflow-x: auto;
`;
const PhaseCard = styled.button`
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    flex: 1 1 0;
    min-width: 150px;
    padding: 8px 10px;
    border: 1px solid ${variables.borderColor};
    border-radius: 6px;
    background: ${variables.backgroundColorPage};
    position: relative;
    &:focus-visible {
        outline: 2px solid ${variables.focusColor};
    }
    ${(p) =>
        p.current &&
        css`
            border-color: ${ACCENT};
        `}
    ${(p) =>
        p.selected &&
        css`
            border: 2px solid ${ACCENT};
            border-bottom: none;
            border-radius: 6px 6px 0 0;
            padding-bottom: 16px;
            background: ${variables.backgroundColorSection};
            z-index: 1;
        `}
`;
// Hides the flow box's top border under the selected phase card so the two read as one shape.
const FlowWrap = styled.div`
    position: relative;
`;
const JoinMask = styled.div`
    position: absolute;
    top: 0;
    height: 2px;
    background: ${variables.backgroundColorSection};
    pointer-events: none;
`;
const FlowBox = styled.div`
    border: 2px solid ${ACCENT};
    border-radius: ${(p) => (p.first ? '0 6px 6px 6px' : '6px')};
    padding: 12px;
    overflow-x: auto;
    background: ${variables.backgroundColorSection};
`;
const Flow = styled.div`
    display: flex;
    align-items: center;
    gap: 0;
`;
const Col = styled.div`
    display: flex;
    flex-direction: column;
    gap: 6px;
    ${(p) =>
        p.parallel &&
        css`
            border-left: 2px dashed ${variables.borderColorStrong};
            border-right: 2px dashed ${variables.borderColorStrong};
            padding: 4px 6px;
            border-radius: 6px;
        `}
`;
const Arrow = styled.div`
    flex: 0 0 22px;
    text-align: center;
    color: ${variables.contentColorMuted};
`;
const TaskBox = styled.button`
    all: unset;
    box-sizing: border-box;
    cursor: pointer;
    width: 190px;
    padding: 6px 8px;
    border-radius: 6px;
    font-size: 12px;
    line-height: 1.35;
    border: 1px solid ${variables.borderColor};
    background: ${variables.backgroundColorPage};
    &:focus-visible {
        outline: 2px solid ${variables.focusColor};
    }
    ${(p) =>
        p.status === DONE &&
        css`
            background: rgba(47, 127, 209, 0.15);
            border-color: ${ACCENT};
        `}
    ${(p) =>
        p.status === ACTIVE &&
        css`
            border: 2px solid ${ACCENT};
        `}
    ${(p) =>
        p.wait &&
        css`
            border: 2px dashed #e07b00;
        `}
    ${(p) =>
        p.selected &&
        css`
            box-shadow: 0 0 0 3px rgba(47, 127, 209, 0.45);
        `}
`;
const TaskName = styled.div`
    font-weight: 600;
    overflow: hidden;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
`;

function PhaseFlow({ phase, selectedTaskId, onSelectTask }) {
    const cols = flowColumns(phase.tasks);
    if (!cols.length) return <Muted>{tx('このフェーズにはタスクがありません。')}</Muted>;
    return (
        <Flow>
            {cols.map((col, i) => (
                <React.Fragment key={col.tasks[0].id}>
                    {i > 0 && <Arrow aria-hidden>{cols[i - 1].group || col.group ? '⇢' : '→'}</Arrow>}
                    <Col parallel={col.tasks.length > 1}>
                        {col.tasks.map((t) => {
                            const m = t.meta || {};
                            return (
                                <TaskBox
                                    key={t.id}
                                    status={t.status}
                                    wait={!!(m.wait && m.wait.team)}
                                    selected={t.id === selectedTaskId}
                                    onClick={() => onSelectTask(t.id)}
                                    title={t.name}
                                >
                                    <TaskName>
                                        {m.condition ? '◇ ' : ''}
                                        {t.name}
                                    </TaskName>
                                    <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                                        <Chip tone={statusTone(t.status)}>{STATUS_LABEL[t.status] || t.status}</Chip>
                                        {t.is_note_required && <Chip tone="warn">{tx('記録必須')}</Chip>}
                                        {m.wait && m.wait.team && <Chip tone="warn">{tx('待ち：')}{m.wait.team}</Chip>}
                                        {t.owner && <Muted>{t.owner}</Muted>}
                                    </div>
                                </TaskBox>
                            );
                        })}
                    </Col>
                </React.Fragment>
            ))}
        </Flow>
    );
}

/* ---------------- Status pane ---------------- */
function originLabel(o) {
    if (!o) return '—';
    if (typeof o === 'string') return o;
    return [o.name, o.version && `v${o.version}`].filter(Boolean).join(' ') || '—';
}

/* ---------------- second_opinion_triage results (read only) ---------------- */
const DISPO_TONE = { TP: 'bad', FP: 'done', Benign: 'done' };
const pct = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : `${Math.round(Number(v) * 100)}%`);

function TriageList({ rows }) {
    const [openId, setOpenId] = useState(null);
    return (
        <div>
            {rows.map((r) => (
                <div key={r.event_id} style={{ padding: '6px 0', borderBottom: '1px solid rgba(127,127,127,.2)' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <Chip tone={DISPO_TONE[r.jev_disposition]}>{r.jev_disposition}</Chip>
                        <span>{r.rule_title}</span>
                        <Muted>
                            {tx('確信度 {0}', [pct(r.jev_disposition_confidence)])} · Urgency {r.jev_urgency}
                            {r.jev_escalate !== '' && r.jev_escalate != null ? tx(' · エスカレーション {0}', [pct(r.jev_escalate)]) : ''}
                            {r.jev_tactic ? ` · ${r.jev_tactic}` : ''}
                            {r.jev_time ? ` · ${fmtTime(r.jev_time)}` : ''}
                        </Muted>
                        {(r.jev_explanation || r.jev_guide) && (
                            <Button
                                appearance="subtle"
                                label={openId === r.event_id ? tx('閉じる') : tx('説明と対応ガイド')}
                                onClick={() => setOpenId(openId === r.event_id ? null : r.event_id)}
                            />
                        )}
                    </div>
                    {openId === r.event_id && (
                        <div style={{ marginTop: 4 }}>
                            {r.jev_explanation && <RichText text={r.jev_explanation} />}
                            {r.jev_guide && (
                                <>
                                    <Muted>{tx('対応ガイド')}</Muted>
                                    <RichText text={r.jev_guide} />
                                </>
                            )}
                        </div>
                    )}
                </div>
            ))}
            <div style={{ marginTop: 6 }}>
                <Muted>{tx('Second Opinion Triage の提案（参考情報）。')}</Muted>{' '}
                <a href={`../second_opinion_triage/${LANG === 'ja' ? 'jev_triage_ja' : 'jev_triage'}`} target="_blank" rel="noopener noreferrer">
                    {tx('Second Opinion Triage で開く')}
                </a>
            </div>
        </div>
    );
}

/* ---------------- G6: report draft ---------------- */
const REPORT_HEADINGS = () => ({
    report: tx('対応報告（ドラフト）'),
    timeline: txc('report', '経過'),
    actions: tx('実施した対応'),
    status: tx('現在の状況'),
    open: tx('未完了の事項'),
    next: tx('次のステップ'),
    footer: tx('RP Companion の AI が記録をもとに作成したドラフトです。内容を確認してください。'),
});

function ReportView({ r, inv, onSaved }) {
    const md = useMemo(() => reportMarkdown(r, REPORT_HEADINGS()), [r]);
    const [msg, setMsg] = useState(null);
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const h = REPORT_HEADINGS();
    const copy = () => {
        const done = () => setMsg({ ok: true, text: tx('Markdown をコピーしました。') });
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(md).then(done, () => setMsg({ ok: false, text: tx('コピーできませんでした。') }));
        else setMsg({ ok: false, text: tx('コピーできませんでした。') });
    };
    const save = async () => {
        setBusy(true);
        try {
            await addInvestigationNote(inv.investigation_guid, { title: r.title || h.report, content: md });
            setMsg({ ok: true, text: tx('Investigation のノートとして ES に保存しました。') });
            if (onSaved) onSaved();
        } catch (e) {
            setMsg({ ok: false, text: tx('ES に保存できませんでした：{0}', [e.message]) });
        }
        setBusy(false);
        setConfirm(false);
    };
    const L = ({ title, items }) => <AiList title={title} items={items} />;
    return (
        <div>
            <strong>{r.title}</strong>
            <div style={{ marginTop: 4 }}>{r.summary}</div>
            <L title={h.timeline} items={r.timeline.map((x) => `${x.time ? `${x.time}  ` : ''}${x.event}`)} />
            <L title={h.actions} items={r.actions_taken} />
            {r.status && (
                <div style={{ marginTop: 6 }}>
                    <strong style={{ fontSize: 12 }}>{h.status}</strong>
                    <div>{r.status}</div>
                </div>
            )}
            <L title={h.open} items={r.open_items} />
            <L title={h.next} items={r.next_steps} />
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
                <Button appearance="secondary" label={tx('Markdown をコピー')} onClick={copy} />
                {confirm ? (
                    <>
                        <Muted>{tx('この内容を Investigation のノートとして ES に保存します。')}</Muted>
                        <Button appearance="primary" label={tx('保存する')} onClick={save} disabled={busy} />
                        <Button appearance="subtle" label={tx('やめる')} onClick={() => setConfirm(false)} />
                    </>
                ) : (
                    <Button appearance="secondary" label={tx('Investigation のノートに保存…')} onClick={() => setConfirm(true)} />
                )}
                {msg && <span style={{ color: msg.ok ? '#2e7d32' : '#c62828' }}>{msg.text}</span>}
            </div>
        </div>
    );
}

/* ---------------- ES notes on the investigation ---------------- */
// The public API stores the title as the first line of the content (title comes back empty).
function noteHead(n) {
    const content = String(n.content || '');
    const first = content.split('\n')[0].replace(/^#+\s*/, '').trim();
    return { title: n.title || first || tx('（無題）'), body: n.title ? content : content.split('\n').slice(1).join('\n').trim() };
}

function NotesList({ notes, onSelectTask }) {
    const [open, setOpen] = useState(() => new Set());
    const [all, setAll] = useState(false);
    if (notes == null) return <Muted>{tx('読み込み中…')}</Muted>;
    if (!notes.length) return <Muted>{tx('ES のノートはまだありません。')}</Muted>;
    const shown = all ? notes : notes.slice(0, 10);
    const toggle = (id) => setOpen((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
    });
    return (
        <div>
            {shown.map((n) => {
                const h = noteHead(n);
                const a = n.author || {};
                const task = n.source_type === 'Task' && n.response_plan_info && n.response_plan_info.response_task;
                const isOpen = open.has(n.id);
                return (
                    <div key={n.id} style={{ padding: '6px 0', borderBottom: '1px solid rgba(127,127,127,.2)' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                            <button
                                type="button"
                                onClick={() => toggle(n.id)}
                                style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', fontWeight: 600, color: 'inherit', textAlign: 'left' }}
                                aria-expanded={isOpen}
                            >
                                {isOpen ? '▾ ' : '▸ '}
                                {h.title}
                            </button>
                            <Muted>
                                {a.realname || a.username || ''} · {fmtTime(n.create_time)}
                            </Muted>
                            {task ? (
                                <Button appearance="pill" label={tx('タスク：{0}', [task.name])} onClick={() => onSelectTask && onSelectTask(task.id)} />
                            ) : (
                                <Chip>{tx('Investigation')}</Chip>
                            )}
                        </div>
                        {isOpen && h.body && (
                            <div style={{ marginTop: 4, paddingLeft: 14 }}>
                                <RichText text={h.body} />
                            </div>
                        )}
                    </div>
                );
            })}
            {notes.length > 10 && (
                <Button appearance="subtle" label={all ? tx('最新 10 件だけ表示') : tx('すべて表示（{0} 件）', [notes.length])} onClick={() => setAll(!all)} />
            )}
        </div>
    );
}

export default function StatusPane({ onOpenFlow, inv, plan, planMeta, history, prefs, onPrefs, selectedPhaseId, onSelectPhase, selectedTaskId, onSelectTask, triage, aiEnabled, records, invNotes, onNotesChanged, rpSummaries, rpIndex, onSelectRp }) {
    const sec = prefs.sections;
    const toggle = (k) => onPrefs({ ...prefs, sections: { ...sec, [k]: !sec[k] } });
    const rp = plan.rp;
    const purpose = (planMeta && planMeta.purpose) || '';
    const latest = history && history.length ? history[history.length - 1] : null;
    const selPhase = plan.phases.find((p) => p.id === selectedPhaseId);
    const curPhase = plan.phases.find((p) => p.id === plan.currentPhaseId);
    const elapsed = Date.now() / 1000 - Number(inv.create_time || 0);
    const summaryData = useMemo(() => rpSummaryData(plan), [plan]);
    const [reportOpen, setReportOpen] = useState(false);
    const repData = useMemo(() => (reportOpen ? reportData(inv, plan, records, history, triage, describeHistory, rpSummaries) : null), [reportOpen, inv, plan, records, history, triage, rpSummaries]);
    const triageOpen = sec.triage !== false;

    const rowRef = useRef(null);
    const wrapRef = useRef(null);
    const cardRefs = useRef({});
    const [join, setJoin] = useState(null);
    const measureJoin = useCallback(() => {
        const card = selectedPhaseId && cardRefs.current[selectedPhaseId];
        const wrap = wrapRef.current;
        if (!card || !wrap) return setJoin(null);
        const c = card.getBoundingClientRect();
        const w = wrap.getBoundingClientRect();
        const left = Math.max(2, c.left - w.left + 2);
        const right = Math.min(w.width - 2, c.right - w.left - 2);
        return setJoin(right > left ? { left, width: right - left } : null);
    }, [selectedPhaseId]);
    useLayoutEffect(() => {
        measureJoin();
        if (typeof ResizeObserver === 'undefined' || !wrapRef.current) return undefined;
        const ro = new ResizeObserver(measureJoin);
        ro.observe(wrapRef.current);
        return () => ro.disconnect();
    }, [measureJoin, sec.phase, plan]);

    const multi = rpSummaries && rpSummaries.length > 1;
    const allDone = multi ? rpSummaries.reduce((n, p) => n + p.done, 0) : 0;
    const allTotal = multi ? rpSummaries.reduce((n, p) => n + p.total, 0) : 0;
    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 16 }}>{rp.name}</strong>
                <Muted>
                    {originLabel(rp.origin)} · v{rp.version ?? '?'} {tx('· 適用')} {fmtTime(rp.create_time)}
                </Muted>
                <div style={{ flex: '0 0 160px' }}>
                    <ProgressBar done={plan.done} total={plan.total} />
                </div>
                <span>
                    {plan.done}/{plan.total} {tx('完了')}
                </span>
                <Muted>{tx('経過')} {fmtDuration(elapsed)}</Muted>
            </div>

            <Section
                title={tx('概要')}
                open={sec.about}
                onToggle={() => toggle('about')}
                summary={purpose || (rp.description || '').split('\n')[0] || tx('説明なし')}
            >
                {purpose && (
                    <div style={{ marginBottom: 8 }}>
                        <Muted>{tx('目的（App で設定）')}</Muted>
                        <div>{purpose}</div>
                    </div>
                )}
                {rp.description ? (
                    <>
                        <Muted>{rp.orig_description ? tx('RP の説明（AI 翻訳）') : tx('RP の説明（原文）')}</Muted>
                        <RichText text={rp.description} />
                        {rp.orig_description && (
                            <details style={{ marginTop: 4 }}>
                                <summary style={{ cursor: 'pointer', fontSize: 12 }}>{tx('原文を表示')}</summary>
                                <RichText text={rp.orig_description} />
                            </details>
                        )}
                    </>
                ) : (
                    <Muted>{tx('この RP には説明がありません。RP リンターで目的を設定できます（ステップ 4）。')}</Muted>
                )}
                <AiPanel
                    skill="rp_summary"
                    data={summaryData}
                    enabled={aiEnabled}
                    label={tx('AI で要約')}
                    intro={tx('RP の名前・説明・フェーズとタスク名を AI に送り、目的と流れを要約します。')}
                    render={(r) => (
                        <div>
                            <div>{r.purpose}</div>
                            {r.when_to_use && (
                                <div style={{ marginTop: 4 }}>
                                    <Muted>{tx('使う場面：')}</Muted>
                                    {r.when_to_use}
                                </div>
                            )}
                            <AiList title={tx('流れのポイント')} items={r.key_points} />
                        </div>
                    )}
                />
            </Section>

            {triage && triage.length > 0 && (
                <Section
                    title={tx('セカンドオピニオン（トリアージ）')}
                    open={triageOpen}
                    onToggle={() => onPrefs({ ...prefs, sections: { ...sec, triage: !triageOpen } })}
                    summary={triage.map((r) => `${r.jev_disposition} ${pct(r.jev_disposition_confidence)}`).join(' / ')}
                >
                    <TriageList rows={triage} />
                </Section>
            )}

            <Section
                title={tx('タイムライン')}
                open={sec.timeline}
                onToggle={() => toggle('timeline')}
                summary={latest ? tx('最新：{0} {1}', [fmtTime(latest._time), describeHistory(latest)]) : tx('履歴なし')}
                right={
                    <Button
                        appearance="subtle"
                        label={reportOpen ? tx('報告書ドラフトを閉じる') : tx('報告書ドラフト')}
                        onClick={() => {
                            setReportOpen(!reportOpen);
                            if (!sec.timeline) toggle('timeline');
                        }}
                    />
                }
            >
                <Timeline items={history} />
                {reportOpen && repData && (
                    <AiPanel
                        skill="report_draft"
                        data={repData}
                        enabled={aiEnabled}
                        scope={{ investigation_guid: inv.investigation_guid }}
                        label={tx('AI で報告書ドラフトを作成')}
                        intro={tx('Investigation の情報、タスクの状態、記録、履歴、トリアージ結果を AI に送り、引き継ぎ用の報告書ドラフトを作成します。')}
                        render={(r) => <ReportView r={r} inv={inv} onSaved={onNotesChanged} />}
                    />
                )}
            </Section>

            <Section
                title={tx('ES のノート')}
                open={sec.notes !== false}
                onToggle={() => onPrefs({ ...prefs, sections: { ...sec, notes: sec.notes === false } })}
                summary={
                    invNotes && invNotes.length
                        ? tx('{0} 件 · 最新：{1} {2}', [invNotes.length, fmtTime(invNotes[0].create_time), noteHead(invNotes[0]).title])
                        : tx('なし')
                }
                right={<Button appearance="subtle" label={tx('再読み込み')} onClick={onNotesChanged} />}
            >
                <NotesList notes={invNotes} onSelectTask={onSelectTask} />
            </Section>

            <Section
                title={tx('フェーズと進捗')}
                open={sec.phase}
                onToggle={() => toggle('phase')}
                summary={`${multi ? `${rp.name} · ` : ''}${curPhase ? tx('現在：{0}（{1}/{2}）', [curPhase.name, curPhase.done, curPhase.total]) : ''}`}
                right={<Button appearance="subtle" label={tx('全体フロー図を開く')} onClick={onOpenFlow} />}
            >
                {multi && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                        <strong>{tx('Response Plan {0} 件の合計', [rpSummaries.length])}</strong>
                        <div style={{ flex: '0 0 200px' }}>
                            <ProgressBar done={allDone} total={allTotal} />
                        </div>
                        <span>{tx('{0}/{1} 完了', [allDone, allTotal])}</span>
                    </div>
                )}
                <RpTabs plans={rpSummaries} selected={rpIndex} onSelect={onSelectRp} />
                <PhaseRow ref={rowRef} onScroll={measureJoin}>
                    {plan.phases.map((ph) => (
                        <PhaseCard
                            key={ph.id}
                            ref={(el) => {
                                cardRefs.current[ph.id] = el;
                            }}
                            selected={ph.id === selectedPhaseId}
                            current={ph.id === plan.currentPhaseId}
                            onClick={() => onSelectPhase(ph.id === selectedPhaseId ? null : ph.id)}
                            aria-pressed={ph.id === selectedPhaseId}
                        >
                            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                                <strong style={{ fontSize: 13 }}>{ph.name}</strong>
                                {ph.id === plan.currentPhaseId && <Chip tone="active">{tx('現在')}</Chip>}
                            </div>
                            <div style={{ margin: '6px 0 4px' }}>
                                <ProgressBar done={ph.done} total={ph.total} />
                            </div>
                            <Muted>
                                {ph.done}/{ph.total} {tx('完了')}{ph.noteRequired ? tx(' · 記録必須 {0}', [ph.noteRequired]) : ''}
                            </Muted>
                        </PhaseCard>
                    ))}
                </PhaseRow>
                {selPhase && (
                    <FlowWrap ref={wrapRef}>
                    {join && <JoinMask style={{ left: join.left, width: join.width }} />}
                    <FlowBox first={plan.phases[0] && plan.phases[0].id === selPhase.id}>
                        <PhaseFlow phase={selPhase} selectedTaskId={selectedTaskId} onSelectTask={onSelectTask} />
                        <div style={{ marginTop: 8 }}>
                            <Muted>{tx('縦に並ぶタスクは並行実施可 · ◇ は条件付き · オレンジ破線は他チーム待ち（App のメタデータで定義）')}</Muted>
                        </div>
                    </FlowBox>
                    </FlowWrap>
                )}
            </Section>
        </div>
    );
}
