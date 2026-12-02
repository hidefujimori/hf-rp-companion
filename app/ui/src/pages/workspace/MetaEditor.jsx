import { tx } from '../../lib/i18n';
// Simple editor for rpc_task_meta (RP admins). Structured lists are edited as one item per line.
import React, { useEffect, useState } from 'react';
import Button from '@splunk/react-ui/Button';
import Message from '@splunk/react-ui/Message';
import Text from '@splunk/react-ui/Text';
import TextArea from '@splunk/react-ui/TextArea';
import Select from '@splunk/react-ui/Select';
import NumberInput from '@splunk/react-ui/Number';
import ControlGroup from '@splunk/react-ui/ControlGroup';
import { Card, Muted } from './ui';
import { saveTaskMeta } from '../../lib/model';

const ROLES = ['', 'L1', 'L2', 'helpdesk', 'owner_team', 'other'];
const FIELD_TYPES = ['text', 'host', 'ip', 'hash', 'user', 'ticket', 'datetime'];

function toForm(m) {
    m = m || {};
    return {
        role: m.role || '',
        est_minutes: m.est_minutes ? Number(m.est_minutes) : undefined,
        parallel_group: m.parallel_group || '',
        condition: (m.condition && m.condition.text) || '',
        wait_team: (m.wait && m.wait.team) || '',
        wait_release: (m.wait && m.wait.release_condition) || '',
        steps: (m.steps || []).join('\n'),
        criteria: (m.completion_criteria || []).map((c) => c.label).join('\n'),
        fields: (m.record_fields || []).map((f) => `${f.key}:${f.label}:${f.type}${f.required ? ':required' : ''}`).join('\n'),
    };
}

const lines = (s) =>
    String(s || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

function fromForm(f) {
    const fields = lines(f.fields).map((l) => {
        const [key, label, type, req] = l.split(':').map((x) => (x || '').trim());
        return { key, label: label || key, type: FIELD_TYPES.includes(type) ? type : 'text', required: req === 'required' };
    });
    const bad = fields.find((x) => !/^[a-z][a-z0-9_]*$/.test(x.key));
    if (bad) throw new Error(tx('記録項目のキー「{0}」は英小文字・数字・_ で指定してください', [bad.key]));
    return {
        role: f.role || '',
        est_minutes: f.est_minutes || null,
        parallel_group: f.parallel_group || '',
        condition: f.condition ? { type: 'manual', text: f.condition } : null,
        wait: f.wait_team ? { team: f.wait_team, release_condition: f.wait_release } : null,
        steps: lines(f.steps),
        completion_criteria: lines(f.criteria).map((label, i) => ({ id: `c${i + 1}`, label, type: 'check' })),
        record_fields: fields,
    };
}

export default function MetaEditor({ plan, task, onSaved }) {
    const [form, setForm] = useState(toForm(task.meta));
    const [msg, setMsg] = useState(null);
    useEffect(() => {
        setForm(toForm(task.meta));
        setMsg(null);
    }, [task.id]); // eslint-disable-line react-hooks/exhaustive-deps
    const set = (k) => (e, { value }) => setForm((s) => ({ ...s, [k]: value }));

    const save = async () => {
        try {
            const meta = fromForm(form);
            const saved = await saveTaskMeta(plan.rp.template_id, plan.rp.version, task, meta);
            setMsg({ type: 'success', text: tx('保存しました。同じテンプレートを使うすべての Investigation に反映されます。') });
            onSaved(task.id, saved);
        } catch (e) {
            setMsg({ type: 'error', text: e.message });
        }
    };

    return (
        <Card style={{ marginTop: 12, padding: 12 }}>
            <strong>{tx('タスクのメタデータ')}</strong>{' '}
            <Muted>
                {tx('テンプレート {0}… / タスク {1}…（App の KV に保存。ES の RP は変更しません）', [String(plan.rp.template_id).slice(0, 8), task.id.slice(0, 8)])}
            </Muted>
            <ControlGroup label={tx('推奨ロール')} labelWidth={150}>
                <Select value={form.role} onChange={set('role')}>
                    {ROLES.map((r) => (
                        <Select.Option key={r} label={r || tx('（未設定）')} value={r} />
                    ))}
                </Select>
            </ControlGroup>
            <ControlGroup label={tx('目安時間（分）')} labelWidth={150}>
                <NumberInput value={form.est_minutes} min={1} onChange={set('est_minutes')} />
            </ControlGroup>
            <ControlGroup label={tx('並行グループ')} labelWidth={150} help={tx('同じ名前の連続したタスクを縦に並べ、並行実施可として表示')}>
                <Text value={form.parallel_group} onChange={set('parallel_group')} />
            </ControlGroup>
            <ControlGroup label={tx('実施条件')} labelWidth={150} help={tx('入力すると ◇（条件付き）として表示')}>
                <Text value={form.condition} onChange={set('condition')} placeholder={tx('例：マルウェアの痕跡がある場合のみ')} />
            </ControlGroup>
            <ControlGroup label={tx('待ち（チーム）')} labelWidth={150}>
                <Text value={form.wait_team} onChange={set('wait_team')} placeholder={tx('例：ヘルプデスク')} />
            </ControlGroup>
            <ControlGroup label={tx('待ちの解除条件')} labelWidth={150}>
                <Text value={form.wait_release} onChange={set('wait_release')} />
            </ControlGroup>
            <ControlGroup label={tx('手順')} labelWidth={150} help={tx('1 行 1 手順。空なら RP の説明から表示')}>
                <TextArea rowsMin={3} value={form.steps} onChange={set('steps')} />
            </ControlGroup>
            <ControlGroup label={tx('完了条件')} labelWidth={150} help={tx('1 行 1 条件（チェックボックス）')}>
                <TextArea rowsMin={2} value={form.criteria} onChange={set('criteria')} />
            </ControlGroup>
            <ControlGroup label={tx('記録項目')} labelWidth={150} help={tx('1 行 1 項目「key:表示名:型[:required]」。型：{0}', [FIELD_TYPES.join(' / ')])}>
                <TextArea rowsMin={3} value={form.fields} onChange={set('fields')} placeholder={tx('host:ホスト名:host:required\nticket:チケット番号:ticket')} />
            </ControlGroup>
            <Button appearance="primary" label={tx('メタデータを保存')} onClick={save} />
            {msg && <Message type={msg.type}>{msg.text}</Message>}
        </Card>
    );
}
