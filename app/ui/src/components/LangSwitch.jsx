import React from 'react';
import RadioBar from '@splunk/react-ui/RadioBar';
import { LANG, setLang } from '../lib/i18n';

// "日本語 (JA)": the "(JA)" part stays readable where no Japanese font is installed.
export default function LangSwitch() {
    return (
        <RadioBar value={LANG} onChange={(e, { value }) => setLang(value)} style={{ width: 200 }} aria-label="Language">
            <RadioBar.Option value="en" label="English" title="English" lang="en" />
            <RadioBar.Option value="ja" label="日本語 (JA)" title="Japanese" aria-label="Japanese" lang="ja" />
        </RadioBar>
    );
}

/** Right-aligned bar at the top of each page. */
export function LangBar() {
    return (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
            <LangSwitch />
        </div>
    );
}
