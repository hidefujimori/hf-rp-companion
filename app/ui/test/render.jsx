import React from 'react';
import { renderToString } from 'react-dom/server';
import { ServerStyleSheet } from 'styled-components';
import StatusPane from '../src/pages/workspace/StatusPane';
import WorkPane from '../src/pages/workspace/WorkPane';
import { buildPlan, pickNextTask } from '../src/lib/model';

const task = (id, order, status, extra = {}) => ({ id, order, status, name: `Task ${id}`, description: 'Step one\n- step two [HERE](/app/x)', is_note_required: false, notes: [], tag: 't' + id, suggestions: { actions: [{ id: 'a1', name: 'create ticket', description: 'd' }], playbooks: [], searches: [] }, owner: status === 'Pending' ? '' : 'hf', start_time: 1796027526, end_time: null, total_time_taken: 27.1, ...extra });
const rp = { id: 'rp1', name: 'Copy of Generic', description: 'desc', version: 3, template_id: 'tpl', create_time: 1795573416, origin: { id: 'o', name: 'splunk', version: '1' },
  phases: [ { id: 'p1', name: 'Init', order: 1, tasks: [task('a', 1, 'Ended'), task('b', 2, 'Pending', { is_note_required: true })] },
            { id: 'p2', name: 'Analysis', order: 2, tasks: [task('c', 1, 'Pending'), task('d', 2, 'Pending'), task('e', 3, 'Started')] } ] };
const inv = { investigation_guid: 'g', investigation_id: 'ES-1', name: 'n', create_time: 1795573416, current_response_plan_phase: { response_plan_id: 'rp1', phase_id: 'p1' }, response_plans: [rp] };
const meta = { b: { related_spl: [{ label: 'test', spl: 'index=main | head 1' }], record_fields: [{ key: 'host', label: 'Host', type: 'host', required: true }], completion_criteria: [{ id: 'c1', label: 'done' }], condition: { text: 'if x' }, wait: { team: 'HD' } }, c: { parallel_group: 'g' }, d: { parallel_group: 'g' } };
const plan = buildPlan(inv, rp, meta);
const next = pickNextTask(plan);
const prefs = { sections: { about: true, timeline: true, phase: true }, record_width: 520 };
const history = [{ _time: 1796027526, request_id: 'r', user: 'hf', short_description: ['x'] }];
const sheet = new ServerStyleSheet();
const html = renderToString(sheet.collectStyles(<div>
  <StatusPane inv={inv} plan={plan} planMeta={null} history={history} prefs={prefs} onPrefs={() => {}} selectedPhaseId="p2" onSelectPhase={() => {}} selectedTaskId={next.id} onSelectTask={() => {}} />
  <WorkPane inv={inv} plan={plan} task={next} isNext record={null} onSaveRecord={() => {}} onToggleCriteria={() => {}} canEditMeta onMetaSaved={() => {}} prefs={prefs} onPrefs={() => {}} onPrev={() => {}} onNext={() => {}} />
</div>));
console.log('next=', next.id, 'html length', html.length, html.includes('Task b'), html.includes('Host'));
if (process.env.RPC_LANG === 'en') {
    const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    const ja = text.match(/[^\s]*[぀-ヿ一-鿿（）：][^\s]*/g) || [];
    console.log('japanese left in EN render:', ja.length ? ja.slice(0, 20) : 'none');
}
