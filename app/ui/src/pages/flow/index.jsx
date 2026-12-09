import { tx, ensureLocale } from '../../lib/i18n';
import { LangBar } from '../../components/LangSwitch';
import React, { useEffect, useState } from 'react';
import layout from '@splunk/react-page';
import styled from 'styled-components';
import Heading from '@splunk/react-ui/Heading';
import Message from '@splunk/react-ui/Message';
import Button from '@splunk/react-ui/Button';
import WaitSpinner from '@splunk/react-ui/WaitSpinner';
import { mc } from '../../lib/api';
import { buildPlan, loadTaskMeta, normalizeRp } from '../../lib/model';
import FlowPanel from '../../components/FlowPanel';
import { Muted } from '../workspace/ui';

const Page = styled.div`
    padding: 12px 20px 48px;
    width: 100%;
    box-sizing: border-box;
    contain: inline-size;
`;

// ?investigation=ES-xxxxx  -> the applied plan with live status
// ?plan=<response plan id> -> the template (for RP admins, with linter overlay)
function FlowPage() {
    const q = new URLSearchParams(window.location.search);
    const invId = q.get('investigation');
    const planId = q.get('plan');
    const [data, setData] = useState(null);
    const [error, setError] = useState(null);

    useEffect(() => {
        (async () => {
            try {
                let inv = {};
                let rp;
                if (invId) {
                    inv = await mc.investigation(invId);
                    if (!inv) throw new Error(tx('{0} が見つかりません', [invId]));
                    rp = normalizeRp((inv.response_plans || [])[Number(q.get('rp') || 0)]);
                    if (!rp) throw new Error(tx('この Investigation には Response Plan が適用されていません'));
                } else if (planId) {
                    rp = normalizeRp(await mc.responsePlan(planId));
                } else {
                    throw new Error(tx('URL に ?investigation=ES-xxxxx または ?plan=<RP の ID> を指定してください'));
                }
                const meta = await loadTaskMeta(rp.template_id);
                setData({ inv, rp, meta, plan: buildPlan(inv, rp, meta) });
            } catch (e) {
                setError(e.message);
            }
        })();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    if (error) return <Message type="error">{error}</Message>;
    if (!data) return <WaitSpinner size="medium" />;
    const { inv, rp, plan, meta } = data;
    return (
        <Page>
            <LangBar />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
                {invId ? (
                    <Button appearance="subtle" label={tx('← ワークスペースに戻る')} to={`workspace?investigation=${encodeURIComponent(invId)}`} />
                ) : (
                    <Button appearance="subtle" label={tx('← RP リンターに戻る')} to={`linter?plan=${encodeURIComponent(planId)}`} />
                )}
                <Heading level={1} style={{ margin: 0, fontSize: 20 }}>
                    {tx('全体フロー図：')}{rp.name}
                </Heading>
                <Muted>
                    {invId ? tx('{0}：{1} · {2}/{3} 完了', [inv.investigation_id, inv.name, plan.done, plan.total]) : tx('{0} · v{1} · {2} タスク', [rp.template_status, rp.version, plan.total])}
                </Muted>
            </div>
            <FlowPanel plan={plan} metaByTask={meta} statusMode={!!invId} />
        </Page>
    );
}

if (ensureLocale()) layout(<FlowPage />, { pageTitle: tx('RP Companion - 全体フロー図'), navLayout: 'auto' });
