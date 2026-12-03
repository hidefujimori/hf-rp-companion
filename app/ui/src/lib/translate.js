// Translation of ES text into the UI language (P4, T).
// - Only text that is not already in the UI language is translated (simple script check).
// - Each translated text is cached in the KV collection rpc_text_cache under
//   "<lang>:<hash of the original>", so a plan is translated once for all users.
// - Missing texts are sent to the `translate` skill in batches.
import { kvQuery, kvBatchSave } from './api';
import { LANG } from './i18n';
import { runSkill, sha256 } from './ai';

const KANA = /[぀-ヿ]/;
const CJK = /[぀-ヿ㐀-鿿]/;
const LATIN = /[A-Za-z]{2,}/;

/** True when `text` is likely not in the UI language and worth translating. */
export function needsTranslation(text) {
    const s = String(text || '').trim();
    if (s.length < 2) return false;
    if (LANG === 'ja') return !KANA.test(s) && !CJK.test(s) && LATIN.test(s);
    return CJK.test(s);
}

const cacheKey = async (text) => `${LANG}:${(await sha256(text)).slice(0, 40)}`;

/**
 * Translate texts; returns Map(original -> translation) for the ones translated.
 * onProgress(done, total) is called after each batch.
 */
export async function translateTexts(texts, { onProgress, scope } = {}) {
    const uniq = [...new Set(texts.filter(needsTranslation).map((t) => String(t)))];
    const out = new Map();
    if (!uniq.length) return out;
    const keys = await Promise.all(uniq.map(cacheKey));
    const byKey = new Map(keys.map((k, i) => [k, uniq[i]]));

    // Cached translations (in chunks to keep the query string short).
    for (let i = 0; i < keys.length; i += 80) {
        const part = keys.slice(i, i + 80);
        // eslint-disable-next-line no-await-in-loop
        const rows = await kvQuery('rpc_text_cache', { $or: part.map((k) => ({ _key: k })) }).catch(() => []);
        (rows || []).forEach((r) => byKey.has(r._key) && r.text && out.set(byKey.get(r._key), r.text));
    }

    // The rest, in batches of about 6000 characters.
    const missing = uniq.filter((t) => !out.has(t));
    const batches = [];
    let cur = [];
    let size = 0;
    missing.forEach((t) => {
        if (cur.length && (size + t.length > 6000 || cur.length >= 40)) {
            batches.push(cur);
            cur = [];
            size = 0;
        }
        cur.push(t);
        size += t.length;
    });
    if (cur.length) batches.push(cur);

    let done = uniq.length - missing.length;
    if (onProgress) onProgress(done, uniq.length);
    for (const batch of batches) {
        const items = batch.map((text, i) => ({ id: String(i + 1), text }));
        // eslint-disable-next-line no-await-in-loop
        const r = await runSkill('translate', { items }, { scope });
        const save = [];
        r.result.items.forEach((x) => {
            const orig = batch[Number(x.id) - 1];
            if (orig) {
                out.set(orig, x.text);
                save.push({ orig, text: x.text });
            }
        });
        // eslint-disable-next-line no-await-in-loop
        const recs = await Promise.all(
            save.map(async (s) => ({ _key: await cacheKey(s.orig), lang: LANG, text: s.text, created_at: Math.floor(Date.now() / 1000) })),
        );
        kvBatchSave('rpc_text_cache', recs).catch(() => {});
        done += batch.length;
        if (onProgress) onProgress(done, uniq.length);
    }
    return out;
}

/** The ES texts of a response plan that the workspace shows. */
export function planTexts(rp) {
    const t = [rp.name, rp.description];
    (rp.phases || []).forEach((ph) => {
        t.push(ph.name);
        (ph.tasks || []).forEach((k) => t.push(k.name, k.description));
    });
    return t.filter(Boolean);
}
