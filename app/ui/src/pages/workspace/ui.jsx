import { tx } from '../../lib/i18n';
// Shared building blocks for the workspace page.
import React from 'react';
import styled, { css } from 'styled-components';
import { variables } from '@splunk/themes';

export const Card = styled.div`
    border: 1px solid ${variables.borderColor};
    border-radius: 6px;
    background: ${variables.backgroundColorSection};
`;

export const Muted = styled.span`
    color: ${variables.contentColorMuted};
    font-size: 12px;
`;

export const Chip = styled.span`
    display: inline-block;
    padding: 1px 8px;
    border-radius: 10px;
    font-size: 12px;
    line-height: 18px;
    white-space: nowrap;
    border: 1px solid ${variables.borderColor};
    ${(p) =>
        p.tone === 'done' &&
        css`
            background: rgba(47, 127, 209, 0.15);
            border-color: #2f7fd1;
        `}
    ${(p) =>
        p.tone === 'active' &&
        css`
            border-color: ${variables.statusColorInfo};
            color: ${variables.statusColorInfo};
            font-weight: 600;
        `}
    ${(p) =>
        p.tone === 'warn' &&
        css`
            border-color: ${variables.statusColorMedium};
            color: ${variables.statusColorMedium};
        `}
    ${(p) =>
        p.tone === 'bad' &&
        css`
            border-color: ${variables.statusColorHigh};
            color: ${variables.statusColorHigh};
        `}
`;

export const STATUS_LABEL = { Ended: tx('完了'), Started: tx('対応中'), Pending: tx('未着手'), Reopened: tx('再開') };
export const statusTone = (s) => (s === 'Ended' ? 'done' : s === 'Started' ? 'active' : undefined);

const SectionHead = styled.button`
    all: unset;
    box-sizing: border-box;
    display: flex;
    width: 100%;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    cursor: pointer;
    font-weight: 600;
    &:hover {
        background: ${variables.backgroundColorHover};
    }
    &:focus-visible {
        outline: 2px solid ${variables.focusColor};
    }
`;
const Summary = styled.span`
    font-weight: 400;
    color: ${variables.contentColorMuted};
    font-size: 12px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    flex: 1;
`;

// Collapsible section: keeps a one-line summary when closed (UI principle).
export function Section({ title, open, onToggle, summary, right, children }) {
    return (
        <Card style={{ marginTop: 8 }}>
            <SectionHead onClick={onToggle} aria-expanded={open}>
                <span aria-hidden>{open ? '▾' : '▸'}</span>
                <span>{title}</span>
                <Summary>{!open && summary}</Summary>
                {right && (
                    <span onClick={(e) => e.stopPropagation()} role="presentation">
                        {right}
                    </span>
                )}
            </SectionHead>
            {open && <div style={{ padding: '4px 12px 12px' }}>{children}</div>}
        </Card>
    );
}

// Minimal, safe rendering of RP descriptions: line breaks and [text](url) links only.
export function RichText({ text }) {
    if (!text) return null;
    const lines = String(text).split('\n');
    return (
        <div style={{ lineHeight: 1.6, overflowWrap: 'anywhere' }}>
            {lines.map((line, i) => {
                const parts = [];
                const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
                let last = 0;
                let m;
                // eslint-disable-next-line no-cond-assign
                while ((m = re.exec(line))) {
                    parts.push(line.slice(last, m.index));
                    const href = m[2];
                    const safe = /^(https?:\/\/|\/)/.test(href);
                    parts.push(
                        safe ? (
                            <a key={m.index} href={href.startsWith('/app/') ? `/${window.$C?.LOCALE || 'en-US'}${href}` : href} target="_blank" rel="noopener noreferrer">
                                {m[1]}
                            </a>
                        ) : (
                            m[1]
                        )
                    );
                    last = m.index + m[0].length;
                }
                parts.push(line.slice(last));
                return <div key={i}>{line.trim() ? parts : ' '}</div>;
            })}
        </div>
    );
}

export function ProgressBar({ done, total, height = 6 }) {
    const pct = total ? Math.round((done / total) * 100) : 0;
    return (
        <div
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            style={{ height, borderRadius: height, background: 'rgba(127,127,127,.25)', overflow: 'hidden' }}
        >
            <div style={{ width: `${pct}%`, height: '100%', background: 'var(--rpc-accent, #2f7fd1)' }} />
        </div>
    );
}
