// Thin wrappers around splunkd REST, used by every page.
import { createRESTURL } from '@splunk/splunk-utils/url';
import { getDefaultFetchInit } from '@splunk/splunk-utils/fetch';
import { username } from '@splunk/splunk-utils/config';

export const APP = 'rp_companion';
export const MC_NS = { owner: 'nobody', app: 'missioncontrol' };
export const currentUser = username;

function url(endpoint, ns, params) {
    const u = createRESTURL(endpoint, ns);
    const q = new URLSearchParams({ output_mode: 'json', ...(params || {}) });
    return `${u}${u.includes('?') ? '&' : '?'}${q}`;
}

async function parse(res) {
    const text = await res.text();
    let body = null;
    try {
        body = text ? JSON.parse(text) : null;
    } catch (e) {
        body = text;
    }
    if (!res.ok) {
        const msg = (body && body.messages && body.messages[0] && body.messages[0].text) || (body && body.message) || `HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        throw err;
    }
    return body;
}

export async function restGet(endpoint, { ns, params } = {}) {
    const res = await fetch(url(endpoint, ns, params), { ...getDefaultFetchInit(), method: 'GET' });
    return parse(res);
}

export async function restPostJSON(endpoint, data, { ns } = {}) {
    const init = getDefaultFetchInit();
    const res = await fetch(url(endpoint, ns), {
        ...init,
        method: 'POST',
        headers: { ...init.headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
    });
    return parse(res);
}

// Runs a blocking (oneshot) search and returns result rows.
export async function oneshot(spl, { earliest = '-90d', latest = 'now', count = 100 } = {}) {
    const init = getDefaultFetchInit();
    const body = new URLSearchParams({
        search: spl.trim().startsWith('|') ? spl : `search ${spl}`,
        exec_mode: 'oneshot',
        earliest_time: earliest,
        latest_time: latest,
        count: String(count),
        output_mode: 'json',
    });
    const res = await fetch(createRESTURL('search/jobs', { app: APP }), {
        ...init,
        method: 'POST',
        headers: { ...init.headers, 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
    });
    const json = await parse(res);
    return { rows: (json && json.results) || [], messages: (json && json.messages) || [] };
}

/**
 * Runs a search as a normal job and polls until it finishes. Use for slow searches
 * (e.g. `| ai`), where a oneshot request can hit Splunk Web's proxy timeout.
 */
export async function runJob(spl, { earliest = '-1m', latest = 'now', count = 100, timeoutMs = 180000 } = {}) {
    const init = getDefaultFetchInit();
    const post = (url, params) =>
        fetch(url, {
            ...init,
            method: 'POST',
            headers: { ...init.headers, 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams(params),
        }).then(parse);
    const created = await post(createRESTURL('search/jobs', { app: APP }), {
        search: spl.trim().startsWith('|') ? spl : `search ${spl}`,
        earliest_time: earliest,
        latest_time: latest,
        output_mode: 'json',
    });
    const sid = created && created.sid;
    if (!sid) throw new Error('search job was not created');
    const base = `search/jobs/${encodeURIComponent(sid)}`;
    const started = Date.now();
    for (;;) {
        // eslint-disable-next-line no-await-in-loop
        const st = await restGet(base, { ns: { app: APP } });
        const c = (st && st.entry && st.entry[0] && st.entry[0].content) || {};
        if (c.isFailed) {
            const msg = (c.messages || []).map((m) => m.text).join(' / ');
            throw new Error(msg || 'search failed');
        }
        if (c.isDone) break;
        if (Date.now() - started > timeoutMs) {
            post(createRESTURL(`${base}/control`, { app: APP }), { action: 'cancel', output_mode: 'json' }).catch(() => {});
            throw new Error('search timed out');
        }
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 1500));
    }
    const res = await restGet(`${base}/results`, { ns: { app: APP }, params: { count, output_mode: 'json' } });
    return { rows: (res && res.results) || [], messages: (res && res.messages) || [] };
}

// --- App KV store -------------------------------------------------------
const kvPath = (collection, key) =>
    `storage/collections/data/${collection}${key ? `/${encodeURIComponent(key)}` : ''}`;

export async function kvGet(collection, key) {
    try {
        return await restGet(kvPath(collection, key), { ns: { owner: 'nobody', app: APP } });
    } catch (e) {
        if (e.status === 404) return null;
        throw e;
    }
}

export async function kvQuery(collection, query) {
    return restGet(kvPath(collection), {
        ns: { owner: 'nobody', app: APP },
        params: { query: JSON.stringify(query || {}), limit: 1000 },
    });
}

/** Insert or replace many records at once (each needs _key). */
export async function kvBatchSave(collection, records) {
    if (!records.length) return null;
    return restPostJSON(`${kvPath(collection)}/batch_save`, records, { ns: { owner: 'nobody', app: APP } });
}

export async function kvUpsert(collection, key, record) {
    const existing = await kvGet(collection, key);
    const ns = { owner: 'nobody', app: APP };
    if (existing) return restPostJSON(kvPath(collection, key), { ...record, _key: key }, { ns });
    return restPostJSON(kvPath(collection), { ...record, _key: key }, { ns });
}

// --- Mission Control public API ------------------------------------------
export const mc = {
    investigation: (idOrGuid) =>
        restGet('public/v2/investigations', { ns: MC_NS, params: { ids: idOrGuid } }).then((r) =>
            Array.isArray(r) ? r[0] : r
        ),
    investigations: (params) => restGet('public/v2/investigations', { ns: MC_NS, params }),
    history: (guid, params) => restGet(`public/v2/investigations/${guid}/history`, { ns: MC_NS, params }),
    notes: (guid, params = {}) => restGet(`public/v2/investigations/${guid}/notes`, { ns: MC_NS, params: { limit: 100, sort: 'create_time:-1', ...params } }),
    taskNotes: (guid, rp, phase, task) =>
        restGet(`public/v2/investigations/${guid}/responseplans/${rp}/phase/${phase}/tasks/${task}/notes`, {
            ns: MC_NS,
        }),
    finding: (eventId) =>
        restGet(`public/v2/findings/${encodeURIComponent(eventId)}`, { ns: MC_NS }).then((r) =>
            Array.isArray(r) ? r[0] : r
        ),
    responsePlans: (params) => restGet('public/v2/responseplans', { ns: MC_NS, params }),
    responsePlan: (id) => restGet(`public/v2/responseplans/${id}`, { ns: MC_NS }),
};
