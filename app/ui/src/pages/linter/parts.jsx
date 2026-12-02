import { tx, LANG } from '../../lib/i18n';
import { SEVERITY_LABEL } from '../../lib/lint/rules';
import styled from 'styled-components';
import { variables } from '@splunk/themes';

export const STATUS_LABEL = { accepted: tx('採用'), edited: tx('編集して採用'), rejected: tx('却下') };

export const SEV_COLOR = { high: '#c62828', medium: '#b26b00', low: '#6b7280' };

export const APPLY_NOTE = {
    meta: tx('App のメタデータに反映（ワークスペースにすぐ表示）'),
    structural: tx('ES の RP 編集画面で反映が必要（draft 版の自動保存は次期）'),
    manual: tx('担当者が手で対応'),
    plan_purpose: tx('RP の目的を App に保存'),
};

// One letter in the badge (高/中/低 or H/M/L); the full label goes in the title.
export const sevShort = (sev) => (LANG === 'en' ? { high: 'H', medium: 'M', low: 'L' }[sev] : SEVERITY_LABEL[sev]);

export const Sev = styled.span`
    display: inline-block;
    width: 22px;
    text-align: center;
    border-radius: 4px;
    font-size: 12px;
    font-weight: 700;
    color: #fff;
    background: ${(p) => SEV_COLOR[p.sev]};
`;

export const Head = styled.div`
    padding: 8px 10px;
    font-weight: 600;
    border-bottom: 1px solid ${variables.borderColor};
`;

export const DiffTable = styled.table`
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    td,
    th {
        border-bottom: 1px solid ${variables.borderColor};
        padding: 6px;
        vertical-align: top;
        text-align: left;
    }
    th {
        color: ${variables.contentColorMuted};
        font-weight: 600;
    }
    .cur {
        background: rgba(198, 40, 40, 0.07);
    }
    .new {
        background: rgba(26, 127, 55, 0.08);
    }
`;
