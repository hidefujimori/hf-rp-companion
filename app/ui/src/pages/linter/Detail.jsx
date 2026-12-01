import React, { useEffect, useState } from 'react';
import Message from '@splunk/react-ui/Message';
import Button from '@splunk/react-ui/Button';
import TextArea from '@splunk/react-ui/TextArea';
import P from '@splunk/react-ui/Paragraph';
import { SEVERITY_LABEL } from '../../lib/lint/rules';
import { savePlanPurpose } from '../../lib/lint/store';
import { Card, Chip, Muted } from '../workspace/ui';
import { Head, Sev, DiffTable, STATUS_LABEL, APPLY_NOTE } from './parts';

export default function Detail({ plan, finding, decision, canDecide, onDecide, purpose }) {
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState('');
    const [purposeText, setPurposeText] = useState(purpose || '');
    const [msg, setMsg] = useState(null);
    useEffect(() => {
        setEditing(false);
        setMsg(null);
        setText(JSON.stringify(finding.items.filter((i) => i.apply && i.apply.type === 'meta').map((i) => ({ task: i.target_name, target_id: i.target_id, patch: i.apply.patch })), null, 2));
    }, [finding]);
    const types = [...new Set(finding.items.map((i) => (i.apply || {}).type))];
    const hasMeta = types.includes('meta');

    const decide = async (status) => {
        setMsg(null);
        try {
            let items = finding.items;
            if (status === 'edited') {
                const edited = JSON.parse(text);
                if (!Array.isArray(edited)) throw new Error('配列の形式で入力してください');
                const byId = Object.fromEntries(edited.map((e) => [e.target_id, e.patch]));
                items = finding.items
                    .filter((i) => !(i.apply && i.apply.type === 'meta') || byId[i.target_id])
                    .map((i) => (i.apply && i.apply.type === 'meta' ? { ...i, apply: { ...i.apply, patch: byId[i.target_id] } } : i));
            }
            if (finding.rule_id === 'P-01' && status !== 'rejected') {
                if (!purposeText.trim()) throw new Error('目的を入力してください');
                await savePlanPurpose(plan, purposeText.trim());
            }
            const rec = await onDecide(finding, status, items);
            setMsg({ type: 'success', text: `${STATUS_LABEL[status]}しました${rec.applied_task_ids && rec.applied_task_ids.length ? `（${rec.applied_task_ids.length} タスクのメタデータを更新）` : ''}。` });
            setEditing(false);
        } catch (e) {
            setMsg({ type: 'error', text: e.message });
        }
    };

    return (
        <Card>
            <Head>
                <Sev sev={finding.severity}>{SEVERITY_LABEL[finding.severity]}</Sev> {finding.rule_id} {finding.title}{' '}
                {decision && <Chip tone={decision.status === 'rejected' ? undefined : 'done'}>{STATUS_LABEL[decision.status]}</Chip>}
            </Head>
            <div style={{ padding: 10 }}>
                <P style={{ margin: '0 0 8px' }}>{finding.message}</P>
                <DiffTable>
                    <thead>
                        <tr>
                            <th style={{ width: '24%' }}>対象</th>
                            <th className="cur">現状</th>
                            <th className="new">修正案</th>
                        </tr>
                    </thead>
                    <tbody>
                        {finding.items.map((i) => (
                            <tr key={i.target_id + (i.current || '')}>
                                <td>
                                    {i.target_name}
                                    {i.phase_name && (
                                        <div>
                                            <Muted>{i.phase_name}</Muted>
                                        </div>
                                    )}
                                </td>
                                <td className="cur">{i.current}</td>
                                <td className="new">
                                    {i.proposed}
                                    <div style={{ marginTop: 4 }}>
                                        <Muted>
                                            {i.reason}
                                            {i.evidence && i.evidence.excerpt ? ` 根拠：${i.evidence.field}「${String(i.evidence.excerpt).slice(0, 120)}」` : ` 根拠：${(i.evidence || {}).field || ''}`}
                                        </Muted>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </DiffTable>
                <div style={{ marginTop: 8 }}>
                    {types.map((t) => (
                        <div key={t}>
                            <Muted>反映方法：{APPLY_NOTE[t] || t}</Muted>
                        </div>
                    ))}
                </div>
                {finding.rule_id === 'P-01' && canDecide && (
                    <div style={{ marginTop: 8 }}>
                        <Muted>目的と使う場面</Muted>
                        <TextArea rowsMin={3} value={purposeText} onChange={(e, { value }) => setPurposeText(value)} />
                    </div>
                )}
                {editing && (
                    <div style={{ marginTop: 8 }}>
                        <Muted>反映するメタデータ（JSON）。不要なタスクは行ごと削除できます。</Muted>
                        <TextArea rowsMin={10} rowsMax={30} value={text} onChange={(e, { value }) => setText(value)} />
                    </div>
                )}
                {canDecide ? (
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                        <Button appearance="primary" label="採用" onClick={() => decide('accepted')} />
                        {hasMeta && !editing && <Button appearance="secondary" label="編集して採用" onClick={() => setEditing(true)} />}
                        {editing && <Button appearance="primary" label="編集内容で採用" onClick={() => decide('edited')} />}
                        <Button appearance="secondary" label="却下" onClick={() => decide('rejected')} />
                        <Button appearance="subtle" label="フロー図で確認" to={`flow?plan=${encodeURIComponent(plan.id)}`} />
                    </div>
                ) : (
                    <div style={{ marginTop: 10 }}>
                        <Muted>採否の判断には RP 管理者（rpc_rp_admin）または admin ロールが必要です。</Muted>
                    </div>
                )}
                {decision && (
                    <div style={{ marginTop: 6 }}>
                        <Muted>
                            {STATUS_LABEL[decision.status]}：{decision.decided_by} {new Date(decision.decided_at * 1000).toLocaleString('ja-JP')}
                        </Muted>
                    </div>
                )}
                {msg && <Message type={msg.type}>{msg.text}</Message>}
            </div>
        </Card>
    );
}

