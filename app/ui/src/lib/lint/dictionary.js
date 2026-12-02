import { LANG } from '../i18n';

// Loads rpc_lint_dictionary.conf (default + local overrides, merged by splunkd) and
// turns it into the structure used by the rule engine.

const list = (v) =>
    String(v || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

export function parseRecordFields(v) {
    return list(v).map((item) => {
        const [key, label, type, req] = item.split(':').map((x) => (x || '').trim());
        return { key, label: label || key, type: type || 'text', required: req === 'required' };
    });
}

// stanzas: { "phase:containment": { label, keywords, ... }, ... }
// In English, *_en values are used when present.
const loc = (c, k) => (LANG === 'en' && c[`${k}_en`] ? c[`${k}_en`] : c[k]);

export function buildDictionary(stanzas) {
    const phases = [];
    const kinds = [];
    const rules = {};
    Object.entries(stanzas).forEach(([name, c]) => {
        const [type, id] = name.split(':');
        if (type === 'phase') {
            phases.push({
                id,
                label: loc(c, 'label') || id,
                keywords: list(c.keywords),
                order: Number(c.order || 99),
                required: /^(1|true|yes)$/i.test(String(c.required || '')),
            });
        } else if (type === 'kind') {
            kinds.push({
                id,
                label: loc(c, 'label') || id,
                keywords: list(c.keywords),
                phases: list(c.phases),
                role: c.role || '',
                estMinutes: c.est_minutes ? Number(c.est_minutes) : null,
                action: /^(1|true|yes)$/i.test(String(c.action || '')),
                criteria: list(loc(c, 'criteria')),
                recordFields: parseRecordFields(loc(c, 'record_fields')),
                soarActions: list(c.soar_actions),
                spl: c.spl || '',
                priority: Number(c.priority || 99),
            });
        } else if (type === 'rule') {
            const r = {};
            Object.entries(c).forEach(([k, v]) => {
                if (k.startsWith('eai:') || k === 'disabled') return;
                r[k] = /^(threshold|min_description_chars)$/.test(k) ? Number(v) : list(v);
            });
            rules[id] = r;
        }
    });
    phases.sort((a, b) => a.order - b.order);
    kinds.sort((a, b) => a.priority - b.priority);
    return { phases, kinds, rules };
}

// splunkd REST: /servicesNS/nobody/rp_companion/configs/conf-rpc_lint_dictionary
export function stanzasFromREST(json) {
    const out = {};
    ((json && json.entry) || []).forEach((e) => {
        out[e.name] = e.content || {};
    });
    return out;
}

// Plain .conf parser (used by tests and as an offline fallback).
export function parseConf(text) {
    const out = {};
    let cur = null;
    String(text)
        .split('\n')
        .forEach((raw) => {
            const line = raw.replace(/\r$/, '');
            if (/^\s*#/.test(line) || !line.trim()) return;
            const st = line.match(/^\s*\[(.+)\]\s*$/);
            if (st) {
                cur = st[1];
                out[cur] = out[cur] || {};
                return;
            }
            const kv = line.match(/^\s*([^=]+?)\s*=\s*(.*)$/);
            if (kv && cur) out[cur][kv[1]] = kv[2].trim();
        });
    return out;
}

// Case-insensitive keyword test. ASCII words use word boundaries ("block" must not match "blocked"?
// we allow suffixes but require a boundary before), Japanese uses substring match.
export function hasKeyword(text, kw) {
    if (!text || !kw) return false;
    // NFC: some plan text arrives decomposed (e.g. ド as ト + ゛), which breaks substring matches.
    const t = String(text).normalize('NFC').toLowerCase();
    const k = String(kw).normalize('NFC').toLowerCase();
    if (/^[\x20-\x7e]+$/.test(k)) {
        const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^a-z0-9])${esc}`).test(t);
    }
    return t.includes(k);
}

export const firstKeyword = (text, kws) => (kws || []).find((k) => hasKeyword(text, k)) || null;
