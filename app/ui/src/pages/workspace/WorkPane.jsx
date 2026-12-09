import { tx, DATE_LOCALE } from '../../lib/i18n';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AiPanel, { AiList } from '../../components/AiPanel';
import { runSkill } from '../../lib/ai';
import { taskGuideData, nextActionData } from '../../lib/context';
import styled from 'styled-components';
import { variables } from '@splunk/themes';
import Button from '@splunk/react-ui/Button';
import Message from '@splunk/react-ui/Message';
import Text from '@splunk/react-ui/Text';
import TextArea from '@splunk/react-ui/TextArea';
import Switch from '@splunk/react-ui/Switch';
import { createURL } from '@splunk/splunk-utils/url';
import { Card, Muted, Chip, RichText, STATUS_LABEL, statusTone } from './ui';
import { fmtTime, fmtDuration, stepsFromDescription, DONE } from '../../lib/model';
import MetaEditor from './MetaEditor';
import { SearchRunner, ActionRunner, PlaybookRunner } from './RunPanels';
import { nextActions, recordToNote } from '../../lib/esWrite';
import { currentUser } from '../../lib/api';

const MIN_RECORD = 300;
const MIN_ACTION = 380;

const Split = styled.div`
    display: flex;
    min-width: 0;
    align-items: stretch;
    min-height: 320px;
`;
const Handle = styled.div`
    flex: 0 0 10px;
    cursor: col-resize;
    position: relative;
    &::after {
        content: '';
        position: absolute;
        top: 0;
        bottom: 0;
        left: 4px;
        width: 2px;
        background: ${variables.borderColor};
    }
    &:hover::after,
    &:focus-visible::after {
        background: #2f7fd1;
    }
    &:focus-visible {
        outline: none;
    }
`;
const H = styled.div`
    font-weight: 600;
    margin: 12px 0 4px;
`;

function esInvestigationURL(guid) {
    return createURL(`/app/SplunkEnterpriseSecuritySuite/mission_control#/${guid}/response`);
}
function searchURL(spl) {
    return createURL('/app/rp_companion/search', { q: spl.trim().startsWith('|') ? spl : `search ${spl}` });
}

const ACTION_LABEL = { start: tx('開始'), end: tx('完了'), reopen: tx('再開') };

// Start / end / reopen and owner, written to ES with the same API as the ES Response tab.
function TaskControls({ inv, task, criteria, checked, canWrite, onTaskAction, notes }) {
    const [busy, setBusy] = useState(false);
    const [msg, setMsg] = useState(null);
    const [confirmEnd, setConfirmEnd] = useState(false);
    const [owner, setOwnerText] = useState('');
    useEffect(() => {
        setMsg(null);
        setConfirmEnd(false);
        setOwnerText('');
    }, [task.id, task.status]);

    const run = async (action, extra) => {
        setBusy(true);
        setMsg(null);
        try {
            await onTaskAction(action, extra);
            setMsg({ type: 'success', text: action === 'owner' ? tx('担当を {0} にしました。', [extra]) : tx('{0}しました（ES に記録済み）。', [ACTION_LABEL[action]]) });
            setConfirmEnd(false);
        } catch (e) {
            setMsg({ type: 'error', text: e.message });
        }
        setBusy(false);
    };

    const notesCount = (notes || []).length;
    const unchecked = criteria.filter((c) => !checked.has(c.id));
    const needsNote = task.is_note_required && notes != null && notesCount === 0;
    const actions = nextActions(task.status);

    const onEnd = () => {
        if (unchecked.length && !confirmEnd) {
            setConfirmEnd(true);
            return;
        }
        run('end');
    };

    if (canWrite === false) {
        return (
            <div style={{ marginTop: 16 }}>
                <Button appearance="primary" label={tx('ES で開いて開始・完了する')} to={esInvestigationURL(inv.investigation_guid)} openInNewContext />
                <div style={{ marginTop: 4 }}>
                    <Muted>{tx('この環境では App からタスクを操作できません（ES のバージョンまたは権限）。ES の画面で操作してください。')}</Muted>
                </div>
            </div>
        );
    }

    return (
        <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {actions.includes('start') && (
                    <Button appearance="primary" label={task.status === 'Reopened' ? tx('開始（再開後）') : tx('開始')} onClick={() => run('start')} disabled={busy || canWrite == null} />
                )}
                {actions.includes('end') && (
                    <Button appearance="primary" label={tx('完了')} onClick={onEnd} disabled={busy || needsNote || notes == null || canWrite == null} />
                )}
                {actions.includes('reopen') && <Button appearance="secondary" label={tx('再開')} onClick={() => run('reopen')} disabled={busy || canWrite == null} />}
                {task.status !== 'Ended' && task.owner !== currentUser && (
                    <Button appearance="secondary" label={tx('自分が担当する')} onClick={() => run('owner', currentUser)} disabled={busy || canWrite == null} />
                )}
                <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                    <span style={{ width: 150 }}>
                        <Text value={owner} placeholder={tx('担当を変更（ユーザー名）')} onChange={(e, { value }) => setOwnerText(value)} />
                    </span>
                    <Button appearance="subtle" label={tx('変更')} onClick={() => owner.trim() && run('owner', owner.trim())} disabled={busy || !owner.trim() || canWrite == null} />
                </span>
                <Button appearance="subtle" label={tx('ES で開く')} to={esInvestigationURL(inv.investigation_guid)} openInNewContext />
            </div>
            {needsNote && task.status === 'Started' && (
                <Message type="warning">{tx('記録必須のタスクです。右の記録欄で「ES のタスクノートに保存」をしてから完了してください。')}</Message>
            )}
            {confirmEnd && (
                <Message type="warning">
                    {tx('未チェックの完了条件が {0} 件あります（{1}）。', [unchecked.length, unchecked.map((c) => c.label).join(tx('、'))])}
                    <span style={{ display: 'inline-flex', gap: 6, marginLeft: 8 }}>
                        <Button appearance="destructive" label={tx('このまま完了')} onClick={() => run('end')} disabled={busy} />
                        <Button appearance="subtle" label={tx('やめる')} onClick={() => setConfirmEnd(false)} />
                    </span>
                </Message>
            )}
            {msg && <Message type={msg.type}>{msg.text}</Message>}
            <div style={{ marginTop: 4 }}>
                <Muted>
                    {canWrite == null
                        ? tx('ES への書き込み可否を確認しています…')
                        : tx('操作は ES の Response タブと同じ API で ES に記録されます（どちらの画面からでも操作できます）。')}
                </Muted>
            </div>
        </div>
    );
}

// G1: AI explanation of the selected task (in this investigation's context).
function TaskGuide({ inv, plan, task, triage, aiEnabled }) {
    const data = useMemo(() => taskGuideData(inv, plan, task, triage), [inv, plan, task, triage]);
    return (
        <AiPanel
            skill="task_guide"
            data={data}
            enabled={aiEnabled}
            scope={{ investigation_guid: inv.investigation_guid, task_id: task.id }}
            label={tx('AI でこのタスクを解説')}
            render={(r) => (
                <div>
                    {r.purpose && <div>{r.purpose}</div>}
                    <AiList title={tx('始める前に確認すること')} items={r.before_you_start} />
                    <AiList title={tx('進め方')} items={r.how_to} ordered />
                    <AiList title={tx('完了の目安')} items={r.done_when} />
                    <AiList title={tx('注意点')} items={r.cautions} />
                </div>
            )}
        />
    );
}

// G2: AI recommendation of what to work on next (only open tasks; the user decides).
function NextAdvice({ inv, plan, triage, aiEnabled, onSelectTask, allPlans, rpIndex, onSelectAnyTask }) {
    const data = useMemo(() => nextActionData(inv, plan, triage, allPlans, rpIndex), [inv, plan, triage, allPlans, rpIndex]);
    // id -> { phaseName, name, status, rpName, open() }
    const byId = useMemo(() => {
        const m = new Map();
        data.tasks.forEach((t) => {
            const [pi, tid] = String(t.id).includes(':') ? String(t.id).split(':') : [null, t.id];
            m.set(t.id, {
                phaseName: t.phase,
                name: t.name,
                status: t.status,
                rpName: t.response_plan,
                open: () => (pi == null || Number(pi) === rpIndex ? onSelectTask(tid) : onSelectAnyTask(Number(pi), tid)),
            });
        });
        return m;
    }, [data, rpIndex, onSelectTask, onSelectAnyTask]);
    return (
        <AiPanel
            skill="next_action"
            data={data}
            enabled={aiEnabled}
            scope={{ investigation_guid: inv.investigation_guid }}
            label={tx('AI に次の作業を相談')}
            render={(r) => (
                <div>
                    <strong style={{ fontSize: 12 }}>{tx('AI のおすすめ（決めるのは担当者です）')}</strong>
                    <ol style={{ margin: '4px 0 0', paddingLeft: 20, lineHeight: 1.7 }}>
                        {r.recommendations.map((x) => {
                            const t = byId.get(x.task_id);
                            return (
                                <li key={x.task_id}>
                                    <Button
                                        appearance="pill"
                                        label={`${t.rpName && allPlans && allPlans.length > 1 ? `${t.rpName} / ` : ''}${t.phaseName} / ${t.name}`}
                                        onClick={t.open}
                                    />{' '}
                                    <Muted>{STATUS_LABEL[t.status] || t.status}</Muted> — {x.reason}
                                </li>
                            );
                        })}
                    </ol>
                    {r.note && <div style={{ marginTop: 4 }}>{r.note}</div>}
                </div>
            )}
        />
    );
}

function NextAction({ inv, plan, task, isNext, onPrev, onNext, canEditMeta, onMetaSaved, record, onToggleCriteria, canWrite, onTaskAction, notes, soarAvailable, onSaveNote, triage, aiEnabled }) {
    const [editing, setEditing] = useState(false);
    useEffect(() => setEditing(false), [task && task.id]);
    if (!task) return <Message type="success">{tx('すべてのタスクが完了しています。')}</Message>;
    const m = task.meta || {};
    const steps = Array.isArray(m.steps) && m.steps.length ? m.steps : stepsFromDescription(task.description);
    const origSteps = !(Array.isArray(m.steps) && m.steps.length) && task.orig_description ? stepsFromDescription(task.orig_description) : null;
    const criteria = Array.isArray(m.completion_criteria) ? m.completion_criteria : [];
    const checked = new Set((record && record.criteria_checked) || []);
    const sug = task.suggestions || {};
    const searches = [...(sug.searches || []).map((s) => ({ label: s.name || s.description || tx('サーチ'), spl: s.spl || s.search || s.query || '' })), ...((m.related_spl || []))].filter((s) => s.spl);
    const actions = sug.actions || [];
    const playbooks = sug.playbooks || [];
    const idx = plan.tasks.findIndex((t) => t.id === task.id);

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Chip tone={isNext ? 'active' : undefined}>{isNext ? 'Next Action' : tx('選択中のタスク')}</Chip>
                <Muted>
                    {task.phaseName} · {idx + 1}/{plan.tasks.length}
                </Muted>
                <span style={{ flex: 1 }} />
                <Button appearance="subtle" label={tx('← 前')} onClick={onPrev} disabled={idx <= 0} />
                <Button appearance="subtle" label={tx('次 →')} onClick={onNext} disabled={idx >= plan.tasks.length - 1} />
            </div>
            <h2 style={{ margin: '6px 0', fontSize: 18 }}>
                {m.condition ? '◇ ' : ''}
                {task.name}
            </h2>
            {task.orig_name && (
                <div style={{ marginTop: -4, marginBottom: 4 }}>
                    <Muted>
                        {tx('原文：')}
                        {task.orig_name}
                    </Muted>
                </div>
            )}
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip tone={statusTone(task.status)}>{STATUS_LABEL[task.status] || task.status}</Chip>
                {task.is_note_required && <Chip tone="warn">{tx('記録必須')}</Chip>}
                {m.role && <Chip>{tx('推奨ロール：')}{m.role}</Chip>}
                {m.est_minutes ? <Chip>{tx('目安')} {m.est_minutes} {tx('分')}</Chip> : null}
                {task.owner && <Muted>{tx('担当')} {task.owner}</Muted>}
                {task.start_time ? <Muted>{tx('開始')} {fmtTime(task.start_time)}</Muted> : null}
                {task.status === DONE && <Muted>{tx('所要')} {fmtDuration(task.total_time_taken)}</Muted>}
            </div>
            {m.condition && m.condition.text && (
                <Message type="info">{tx('条件：')}{m.condition.text}</Message>
            )}
            {m.wait && m.wait.team && (
                <Message type="warning">
                    {tx('{0} の対応待ち', [m.wait.team])}{m.wait.release_condition ? tx('（解除条件：{0}）', [m.wait.release_condition]) : ''}
                </Message>
            )}

            <TaskGuide inv={inv} plan={plan} task={task} triage={triage} aiEnabled={aiEnabled} />

            <H>{tx('手順')}</H>
            {steps.length ? (
                <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
                    {steps.map((s, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <li key={i}>
                            <RichText text={s} />
                        </li>
                    ))}
                </ol>
            ) : (
                <Muted>{tx('手順は登録されていません。')}</Muted>
            )}
            {origSteps && origSteps.length > 0 && (
                <details style={{ marginTop: 4 }}>
                    <summary style={{ cursor: 'pointer', fontSize: 12 }}>{tx('原文を表示')}</summary>
                    <ol style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
                        {origSteps.map((x, i) => (
                            // eslint-disable-next-line react/no-array-index-key
                            <li key={i}>
                                <RichText text={x} />
                            </li>
                        ))}
                    </ol>
                </details>
            )}

            {criteria.length > 0 && (
                <>
                    <H>{tx('完了条件')}</H>
                    {criteria.map((c) => (
                        <div key={c.id}>
                            <Switch
                                appearance="checkbox"
                                selected={checked.has(c.id)}
                                value={c.id}
                                onClick={() => onToggleCriteria(c.id)}
                            >
                                {c.label}
                            </Switch>
                        </div>
                    ))}
                </>
            )}

            {searches.length > 0 && (
                <>
                    <H>{tx('関連サーチ')}</H>
                    {searches.map((sr, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <SearchRunner key={`${task.id}:${i}`} search={sr} onSaveNote={onSaveNote} canWrite={canWrite} />
                    ))}
                </>
            )}

            {(actions.length > 0 || playbooks.length > 0) && (
                <>
                    <H>SOAR{soarAvailable === 'ok' ? '' : soarAvailable === 'forbidden' ? tx('（SOAR を実行する権限がありません。ES の SOAR 連携ロールが必要です）') : tx('（SOAR 未接続のため実行できません）')}</H>
                    {actions.map((a) => (
                        <ActionRunner key={`${task.id}:${a.id}`} inv={inv} action={a} soarAvailable={soarAvailable === 'ok'} />
                    ))}
                    {playbooks.map((pb) => (
                        <PlaybookRunner key={`${task.id}:${pb.id || pb.playbook_id || pb.name}`} inv={inv} playbook={pb} soarAvailable={soarAvailable === 'ok'} />
                    ))}
                </>
            )}

            <TaskControls
                inv={inv}
                task={task}
                criteria={criteria}
                checked={checked}
                canWrite={canWrite}
                onTaskAction={onTaskAction}
                notes={notes}
            />
            {canEditMeta && (
                <div style={{ marginTop: 8 }}>
                    <Button appearance="secondary" label={editing ? tx('メタデータ編集を閉じる') : tx('メタデータを編集')} onClick={() => setEditing(!editing)} />
                </div>
            )}
            {editing && <MetaEditor plan={plan} task={task} onSaved={onMetaSaved} />}
        </div>
    );
}

function authorName(n) {
    const a = n.author || n.created_by || n.user;
    if (!a) return '';
    if (typeof a === 'string') return a;
    return a.realname || a.username || '';
}

function fieldWidth(type) {
    return type === 'text' ? '100%' : 'calc(50% - 6px)';
}

// G3: proposal from the AI to fill record fields from the memo. Nothing changes until the
// user applies it, and applying only fills the form (saving is still the user's action).
function StructureProposal({ fields, values, proposal, onApply, onClose }) {
    const rows = fields.filter((f) => proposal.values[f.key] && proposal.values[f.key] !== (values[f.key] || ''));
    const [pick, setPick] = useState(() => new Set(rows.filter((f) => !String(values[f.key] || '').trim()).map((f) => f.key)));
    if (!rows.length) {
        return (
            <Message type="info">
                {tx('メモから新しく埋められる項目は見つかりませんでした。')}
                {proposal.note ? ` ${proposal.note}` : ''} <Button appearance="subtle" label={tx('閉じる')} onClick={onClose} />
            </Message>
        );
    }
    const toggle = (k) => setPick((s) => {
        const n = new Set(s);
        if (n.has(k)) n.delete(k);
        else n.add(k);
        return n;
    });
    return (
        <div style={{ border: '1px solid rgba(124,92,214,.6)', borderRadius: 4, padding: 8, marginTop: 8 }}>
            <strong style={{ fontSize: 12 }}>{tx('AI の提案（メモから項目を抽出）')}</strong>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 4, fontSize: 13 }}>
                <thead>
                    <tr>
                        <th style={{ width: 28 }} />
                        <th style={{ textAlign: 'left' }}>{tx('項目')}</th>
                        <th style={{ textAlign: 'left' }}>{tx('現在')}</th>
                        <th style={{ textAlign: 'left' }}>{tx('提案')}</th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((f) => (
                        <tr key={f.key}>
                            <td>
                                <input type="checkbox" checked={pick.has(f.key)} onChange={() => toggle(f.key)} aria-label={f.label} />
                            </td>
                            <td>{f.label}</td>
                            <td>
                                <Muted>{values[f.key] || '—'}</Muted>
                            </td>
                            <td>{proposal.values[f.key]}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {proposal.note && <div style={{ marginTop: 4 }}>{proposal.note}</div>}
            <div style={{ display: 'flex', gap: 8, marginTop: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <Button
                    appearance="primary"
                    label={tx('選んだ項目を反映')}
                    disabled={!pick.size}
                    onClick={() => onApply(Object.fromEntries([...pick].map((k) => [k, proposal.values[k]])))}
                />
                <Button appearance="subtle" label={tx('閉じる')} onClick={onClose} />
                <Muted>{tx('AI 生成（参考情報）。反映後に内容を確認してから保存してください。')}</Muted>
            </div>
        </div>
    );
}

function RecordPanel({ task, record, onSave, onSaveToES, canWrite, notes, aiEnabled, invGuid }) {
    const m = (task && task.meta) || {};
    const fields = Array.isArray(m.record_fields) ? m.record_fields : [];
    const [values, setValues] = useState({});
    const [memo, setMemo] = useState('');
    const [msg, setMsg] = useState(null);
    const [busy, setBusy] = useState(false);
    // Reset the form only when the task changes or the saved record changes (not on every poll).
    const recStamp = record ? `${record.updated_at}:${record.updated_by}` : '';
    useEffect(() => {
        setValues((record && record.values) || {});
        setMemo((record && record.memo) || '');
    }, [task && task.id, recStamp]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => setMsg(null), [task && task.id]);
    const [ai, setAi] = useState({ phase: 'idle' });
    useEffect(() => setAi({ phase: 'idle' }), [task && task.id]);
    if (!task) return null;

    const structure = () => {
        setAi({ phase: 'loading' });
        const data = {
            task: task.orig_name || task.name,
            fields: fields.map((f) => ({ key: f.key, label: f.label, type: f.type, required: !!f.required })),
            memo,
            current_values: values,
        };
        runSkill('record_fields', data, { force: true, scope: { investigation_guid: invGuid, task_id: task.id } })
            .then((r) => setAi({ phase: 'done', proposal: r.result }))
            .catch((e) => setAi({ phase: 'error', error: e.message || String(e) }));
    };
    const missing = fields.filter((f) => f.required && !String(values[f.key] || '').trim());

    const save = async () => {
        setBusy(true);
        try {
            await onSave({ values, memo });
            setMsg({ type: 'success', text: tx('保存しました（{0}）', [new Date().toLocaleTimeString(DATE_LOCALE)]) });
        } catch (e) {
            setMsg({ type: 'error', text: tx('保存できませんでした：{0}', [e.message]) });
        }
        setBusy(false);
    };

    const saveToES = async () => {
        setBusy(true);
        try {
            const crit = Array.isArray(m.completion_criteria) ? m.completion_criteria : [];
            const note = recordToNote(task, fields, values, memo, crit, new Set((record && record.criteria_checked) || []));
            await onSaveToES({ values, memo }, note);
            setMsg({ type: 'success', text: tx('ES のタスクノートに保存しました（{0}）', [new Date().toLocaleTimeString(DATE_LOCALE)]) });
        } catch (e) {
            setMsg({ type: 'error', text: tx('ES に保存できませんでした：{0}', [e.message]) });
        }
        setBusy(false);
    };
    const esNotes = notes || [];

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong>{tx('記録')}</strong>
                <Muted>{task.name}</Muted>
            </div>
            {fields.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 8 }}>
                    {fields.map((f) => (
                        <label key={f.key} style={{ width: fieldWidth(f.type) }}>
                            <Muted>
                                {f.label}
                                {f.required ? ' *' : ''}
                            </Muted>
                            <Text
                                value={values[f.key] || ''}
                                placeholder={f.type === 'datetime' ? 'YYYY-MM-DD HH:MM' : ''}
                                onChange={(e, { value }) => setValues((v) => ({ ...v, [f.key]: value }))}
                            />
                        </label>
                    ))}
                </div>
            ) : (
                <div style={{ marginTop: 6 }}>
                    <Muted>{tx('このタスクには記録テンプレートがありません（メタデータで追加、またはリンターで提案予定）。')}</Muted>
                </div>
            )}
            <div style={{ marginTop: 10 }}>
                <Muted>{tx('メモ')}</Muted>
                <TextArea rowsMin={5} rowsMax={16} value={memo} onChange={(e, { value }) => setMemo(value)} />
            </div>
            {ai.phase === 'done' && (
                <StructureProposal
                    key={task.id}
                    fields={fields}
                    values={values}
                    proposal={ai.proposal}
                    onApply={(v) => {
                        setValues((cur) => ({ ...cur, ...v }));
                        setAi({ phase: 'idle' });
                        setMsg({ type: 'info', text: tx('AI の提案を反映しました。内容を確認して保存してください。') });
                    }}
                    onClose={() => setAi({ phase: 'idle' })}
                />
            )}
            {ai.phase === 'error' && <Message type="error">{tx('AI の応答を取得できませんでした：{0}', [ai.error])}</Message>}
            {task.is_note_required && missing.length > 0 && (
                <Message type="warning">{tx('記録必須のタスクです。未入力：')}{missing.map((f) => f.label).join(tx('、'))}</Message>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                <Button appearance="primary" label={tx('保存')} onClick={save} disabled={busy} />
                <Button
                    appearance="secondary"
                    label={ai.phase === 'loading' ? tx('AI が整理中…') : tx('AI で項目に整理')}
                    onClick={structure}
                    disabled={aiEnabled !== true || !fields.length || !memo.trim() || ai.phase === 'loading'}
                    title={!fields.length ? tx('記録項目がないタスクでは使えません') : !memo.trim() ? tx('先にメモを書いてください') : ''}
                />
                <Button
                    appearance="secondary"
                    label={tx('ES のタスクノートに保存')}
                    onClick={saveToES}
                    disabled={busy || !canWrite || (!memo.trim() && !Object.values(values).some((v) => String(v || '').trim()))}
                />
            </div>
            {msg && <Message type={msg.type}>{msg.text}</Message>}
            <div style={{ marginTop: 6 }}>
                <Muted>
                    {tx('「保存」は App 内の下書き、「ES のタスクノートに保存」は ES の記録になります（ES の Response タブにも表示）。')}
                    {record && record.updated_by ? tx(' 最終更新：{0} {1}', [record.updated_by, fmtTime(record.updated_at)]) : ''}
                    {record && record.es_sync && record.es_sync.status === 'synced' ? tx(' · ES 保存済み {0}', [fmtTime(record.es_sync.synced_at)]) : ''}
                </Muted>
            </div>
            <div style={{ marginTop: 10 }}>
                <strong style={{ fontSize: 13 }}>{tx('ES のタスクノート（{0}）', [notes == null ? tx('読み込み中') : tx('{0} 件', [esNotes.length])])}</strong>
                {esNotes.length === 0 && (
                    <div>
                        <Muted>{tx('まだありません。')}</Muted>
                    </div>
                )}
                {[...esNotes]
                    .sort((a, b) => (b.create_time || 0) - (a.create_time || 0))
                    .map((n) => (
                        <div key={n.id} style={{ borderTop: '1px solid rgba(127,127,127,.25)', padding: '6px 0', fontSize: 12 }}>
                            <div>
                                <strong>{n.title || tx('（無題）')}</strong>{' '}
                                <Muted>
                                    {authorName(n)} {fmtTime(n.create_time)}
                                </Muted>
                            </div>
                            <div style={{ whiteSpace: 'pre-wrap' }}>{String(n.content || '').slice(0, 1200)}</div>
                        </div>
                    ))}
            </div>
        </div>
    );
}

// Shown when the work pane is not on the next action: says where the user is and offers a way back.
function ContextBanner({ task, isNext, nextTask, currentPhase, onBackToNext }) {
    if (!task || isNext || !nextTask) return null;
    const otherPhase = currentPhase && task.phaseId !== currentPhase.id;
    return (
        <div
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flexWrap: 'wrap',
                padding: '8px 10px',
                marginBottom: 10,
                borderRadius: 6,
                border: '1px solid #b26b00',
                background: 'rgba(178, 107, 0, 0.08)',
            }}
        >
            <span style={{ fontWeight: 600 }}>
                {otherPhase ? tx('「{0}」を表示中（現在のフェーズは「{1}」）', [task.phaseName, currentPhase.name]) : tx('次にやるタスク以外を表示中')}
            </span>
            <Muted>
                {tx('進行中：')}{tx('{0}（{1}）', [nextTask.name, STATUS_LABEL[nextTask.status] || nextTask.status])}
            </Muted>
            <span style={{ flex: 1 }} />
            <Button appearance="primary" label={tx('進行中のタスクに戻る')} onClick={onBackToNext} />
        </div>
    );
}

export default function WorkPane(props) {
    const { prefs, onPrefs } = props;
    const wrapRef = useRef(null);
    const [width, setWidth] = useState(prefs.record_width || 520);
    const [stacked, setStacked] = useState(false);
    useEffect(() => setWidth(prefs.record_width || 520), [prefs.record_width]);
    useEffect(() => {
        if (!wrapRef.current || typeof ResizeObserver === 'undefined') return undefined;
        const ro = new ResizeObserver(([e]) => setStacked(e.contentRect.width < MIN_ACTION + MIN_RECORD + 40));
        ro.observe(wrapRef.current);
        return () => ro.disconnect();
    }, []);

    const clamp = (w) => {
        const total = wrapRef.current ? wrapRef.current.clientWidth : 1200;
        return Math.max(MIN_RECORD, Math.min(w, total - MIN_ACTION - 10));
    };
    const commit = (w) => onPrefs({ ...prefs, record_width: w });

    const onMouseDown = (e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startW = width;
        let latest = startW;
        const move = (ev) => {
            latest = clamp(startW - (ev.clientX - startX));
            setWidth(latest);
        };
        const up = () => {
            window.removeEventListener('mousemove', move);
            window.removeEventListener('mouseup', up);
            commit(latest);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
    };
    const onKey = (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const w = clamp(width + (e.key === 'ArrowLeft' ? 24 : -24));
        setWidth(w);
        commit(w);
    };

    return (
        <Card style={{ marginTop: 12, padding: 12 }}>
            <ContextBanner {...props} />
            <NextAdvice inv={props.inv} plan={props.plan} triage={props.triage} aiEnabled={props.aiEnabled} onSelectTask={props.onSelectTask} allPlans={props.allPlans} rpIndex={props.rpIndex} onSelectAnyTask={props.onSelectAnyTask} />
            <Split ref={wrapRef} style={stacked ? { flexDirection: 'column' } : undefined}>
                <div style={{ flex: 1, minWidth: stacked ? 0 : MIN_ACTION, paddingRight: stacked ? 0 : 8 }}>
                    <NextAction {...props} />
                </div>
                {!stacked && <Handle
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={tx('記録欄の幅を調整（左右キー）')}
                    tabIndex={0}
                    onMouseDown={onMouseDown}
                    onKeyDown={onKey}
                />}
                <div style={stacked ? { marginTop: 16, borderTop: '1px solid rgba(127,127,127,.3)', paddingTop: 12 } : { flex: `0 0 ${width}px`, minWidth: MIN_RECORD, paddingLeft: 8 }}>
                    <RecordPanel task={props.task} record={props.record} onSave={props.onSaveRecord} onSaveToES={props.onSaveRecordToES} canWrite={props.canWrite} notes={props.notes} aiEnabled={props.aiEnabled} invGuid={props.inv.investigation_guid} />
                </div>
            </Split>
        </Card>
    );
}
