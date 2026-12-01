import React, { useEffect, useRef, useState } from 'react';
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

function NextAction({ inv, plan, task, isNext, onPrev, onNext, canEditMeta, onMetaSaved, record, onToggleCriteria }) {
    const [editing, setEditing] = useState(false);
    useEffect(() => setEditing(false), [task && task.id]);
    if (!task) return <Message type="success">すべてのタスクが完了しています。</Message>;
    const m = task.meta || {};
    const steps = Array.isArray(m.steps) && m.steps.length ? m.steps : stepsFromDescription(task.description);
    const criteria = Array.isArray(m.completion_criteria) ? m.completion_criteria : [];
    const checked = new Set((record && record.criteria_checked) || []);
    const sug = task.suggestions || {};
    const searches = [...(sug.searches || []).map((s) => ({ label: s.name || s.description || 'サーチ', spl: s.spl || s.search || s.query || '' })), ...((m.related_spl || []))].filter((s) => s.spl);
    const actions = sug.actions || [];
    const playbooks = sug.playbooks || [];
    const idx = plan.tasks.findIndex((t) => t.id === task.id);

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Chip tone={isNext ? 'active' : undefined}>{isNext ? 'Next Action' : '選択中のタスク'}</Chip>
                <Muted>
                    {task.phaseName} · {idx + 1}/{plan.tasks.length}
                </Muted>
                <span style={{ flex: 1 }} />
                <Button appearance="subtle" label="← 前" onClick={onPrev} disabled={idx <= 0} />
                <Button appearance="subtle" label="次 →" onClick={onNext} disabled={idx >= plan.tasks.length - 1} />
            </div>
            <h2 style={{ margin: '6px 0', fontSize: 18 }}>
                {m.condition ? '◇ ' : ''}
                {task.name}
            </h2>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Chip tone={statusTone(task.status)}>{STATUS_LABEL[task.status] || task.status}</Chip>
                {task.is_note_required && <Chip tone="warn">記録必須</Chip>}
                {m.role && <Chip>推奨ロール：{m.role}</Chip>}
                {m.est_minutes ? <Chip>目安 {m.est_minutes} 分</Chip> : null}
                {task.owner && <Muted>担当 {task.owner}</Muted>}
                {task.start_time ? <Muted>開始 {fmtTime(task.start_time)}</Muted> : null}
                {task.status === DONE && <Muted>所要 {fmtDuration(task.total_time_taken)}</Muted>}
            </div>
            {m.condition && m.condition.text && (
                <Message type="info">条件：{m.condition.text}</Message>
            )}
            {m.wait && m.wait.team && (
                <Message type="warning">
                    {m.wait.team} の対応待ち{m.wait.release_condition ? `（解除条件：${m.wait.release_condition}）` : ''}
                </Message>
            )}

            <H>手順</H>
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
                <Muted>手順は登録されていません。</Muted>
            )}

            {criteria.length > 0 && (
                <>
                    <H>完了条件</H>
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
                    <H>関連サーチ</H>
                    {searches.map((s, i) => (
                        // eslint-disable-next-line react/no-array-index-key
                        <div key={i}>
                            <a href={searchURL(s.spl)} target="_blank" rel="noopener noreferrer">
                                {s.label}
                            </a>{' '}
                            <Muted>
                                <code>{s.spl.slice(0, 120)}</code>
                            </Muted>
                        </div>
                    ))}
                </>
            )}

            {(actions.length > 0 || playbooks.length > 0) && (
                <>
                    <H>SOAR（実行は ES の画面から）</H>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {actions.map((a) => (
                            <Chip key={a.id} title={a.description}>
                                ⚡ {a.name}
                            </Chip>
                        ))}
                        {playbooks.map((p) => (
                            <Chip key={p.id || p.name}>▶ {p.name || p.playbook_name}</Chip>
                        ))}
                    </div>
                </>
            )}

            <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                <Button
                    appearance="primary"
                    label="ES で開いて開始・完了する"
                    to={esInvestigationURL(inv.investigation_guid)}
                    openInNewContext
                />
                {canEditMeta && (
                    <Button appearance="secondary" label={editing ? 'メタデータ編集を閉じる' : 'メタデータを編集'} onClick={() => setEditing(!editing)} />
                )}
            </div>
            <div style={{ marginTop: 4 }}>
                <Muted>開始・完了の操作は ES の画面で行います（MVP は読み取りのみ）。ES での更新は 30 秒以内にこの画面へ反映されます。</Muted>
            </div>
            {editing && <MetaEditor plan={plan} task={task} onSaved={onMetaSaved} />}
        </div>
    );
}

function fieldWidth(type) {
    return type === 'text' ? '100%' : 'calc(50% - 6px)';
}

function RecordPanel({ task, record, onSave, notesCount }) {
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
    if (!task) return null;
    const missing = fields.filter((f) => f.required && !String(values[f.key] || '').trim());

    const save = async () => {
        setBusy(true);
        try {
            await onSave({ values, memo });
            setMsg({ type: 'success', text: `保存しました（${new Date().toLocaleTimeString('ja-JP')}）` });
        } catch (e) {
            setMsg({ type: 'error', text: `保存できませんでした：${e.message}` });
        }
        setBusy(false);
    };

    return (
        <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <strong>記録</strong>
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
                    <Muted>このタスクには記録テンプレートがありません（メタデータで追加、またはリンターで提案予定）。</Muted>
                </div>
            )}
            <div style={{ marginTop: 10 }}>
                <Muted>メモ</Muted>
                <TextArea rowsMin={5} rowsMax={16} value={memo} onChange={(e, { value }) => setMemo(value)} />
            </div>
            {task.is_note_required && missing.length > 0 && (
                <Message type="warning">記録必須のタスクです。未入力：{missing.map((f) => f.label).join('、')}</Message>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
                <Button appearance="primary" label="保存" onClick={save} disabled={busy} />
                <Button appearance="secondary" label="AIで項目に整理（P4）" disabled />
                <Button appearance="secondary" label="タスクノートに保存（次期）" disabled />
            </div>
            {msg && <Message type={msg.type}>{msg.text}</Message>}
            <div style={{ marginTop: 6 }}>
                <Muted>
                    App 内に保存され、ES には書き込まれません。
                    {record && record.updated_by ? ` 最終更新：${record.updated_by} ${fmtTime(record.updated_at)}` : ''}
                    {notesCount ? ` · ES のタスクノート ${notesCount} 件` : ''}
                </Muted>
            </div>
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
            <Split ref={wrapRef} style={stacked ? { flexDirection: 'column' } : undefined}>
                <div style={{ flex: 1, minWidth: stacked ? 0 : MIN_ACTION, paddingRight: stacked ? 0 : 8 }}>
                    <NextAction {...props} />
                </div>
                {!stacked && <Handle
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="記録欄の幅を調整（左右キー）"
                    tabIndex={0}
                    onMouseDown={onMouseDown}
                    onKeyDown={onKey}
                />}
                <div style={stacked ? { marginTop: 16, borderTop: '1px solid rgba(127,127,127,.3)', paddingTop: 12 } : { flex: `0 0 ${width}px`, minWidth: MIN_RECORD, paddingLeft: 8 }}>
                    <RecordPanel task={props.task} record={props.record} onSave={props.onSaveRecord} notesCount={props.task && (props.task.notes || []).length} />
                </div>
            </Split>
        </Card>
    );
}
