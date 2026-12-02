// "Manager" menu entry: opens the Dashboard Studio dashboard in the UI language
// (manager_en / manager_ja). The dashboards link back here with ?lang=en|ja to switch.
import { ensureLocale, rememberLang, LANG } from '../../lib/i18n';

const params = new URLSearchParams(window.location.search);
rememberLang(params.get('lang'));
params.delete('lang');
if (ensureLocale()) {
    const q = params.toString();
    window.location.replace(`manager_${LANG}${q ? `?${q}` : ''}`);
}
