// UI language (English / Japanese), the same approach as Second Opinion Triage:
// Splunk Web takes its language from the locale in the URL (/en-US/app/..., /ja-JP/app/...),
// so switching moves to the same page under the other locale and Splunk's own menus follow.
// The choice is remembered in this browser (default English).
//
// Strings are written in Japanese in the source and wrapped in tx(): tx('開始') returns the English
// text from messages.en.js when the page language is English. Placeholders: tx('{0} 件', [n]).
import EN from '../i18n/messages.en';

const KEY = 'rpc_lang';
const LOCALE = { en: 'en-US', ja: 'ja-JP' };

function urlLang() {
    if (typeof window === 'undefined' || !window.location) return 'ja';
    const m = /^\/([a-z]{2})-[A-Za-z]{2}\//.exec(window.location.pathname);
    return m && m[1] === 'ja' ? 'ja' : 'en';
}

export const LANG = urlLang();

function stored() {
    try {
        const v = window.localStorage.getItem(KEY);
        return v === 'ja' || v === 'en' ? v : null;
    } catch (e) {
        return null;
    }
}
function remember(lang) {
    try {
        window.localStorage.setItem(KEY, lang);
    } catch (e) {
        /* private mode */
    }
}

function go(lang) {
    const { pathname, search, hash } = window.location;
    const path = /^\/[a-z]{2}-[A-Za-z]{2}\//.test(pathname)
        ? pathname.replace(/^\/[a-z]{2}-[A-Za-z]{2}\//, `/${LOCALE[lang]}/`)
        : `/${LOCALE[lang]}${pathname}`;
    window.location.assign(path + search + hash);
}

/** Call before rendering: returns false if the page is being moved to the remembered locale. */
export function ensureLocale() {
    const want = stored() || 'en';
    if (urlLang() !== want) {
        go(want);
        return false;
    }
    document.documentElement.lang = want;
    return true;
}

/** Remember a language chosen outside the React pages (e.g. a ?lang= link from a dashboard). */
export function rememberLang(lang) {
    if (lang === 'en' || lang === 'ja') remember(lang);
}

export function setLang(lang) {
    if (lang !== LANG) {
        remember(lang);
        go(lang);
    }
}

export function fmt(s, vars) {
    if (!vars) return s;
    return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars[k] == null ? '' : vars[k]));
}

const missing = new Set();
export function tx(ja, vars) {
    let s = ja;
    if (LANG === 'en') {
        if (Object.prototype.hasOwnProperty.call(EN, ja)) s = EN[ja];
        else if (!missing.has(ja)) {
            missing.add(ja);
            // eslint-disable-next-line no-console
            if (typeof console !== 'undefined') console.warn('[rpc i18n] missing:', ja);
        }
    }
    return fmt(s, vars);
}

// Same as tx(), but the English catalog can hold a different text for one context,
// keyed "context|日本語" (e.g. a button "Accept" vs. the status "Accepted").
export function txc(ctx, ja, vars) {
    const k = `${ctx}|${ja}`;
    if (LANG === 'en' && Object.prototype.hasOwnProperty.call(EN, k)) return fmt(EN[k], vars);
    return tx(ja, vars);
}

// Locale for dates in the UI.
export const DATE_LOCALE = LANG === 'en' ? 'en-US' : 'ja-JP';
export const t = tx;
