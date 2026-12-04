/** Chinese text is the key; the en dictionary maps it. Missing keys fall
 * back to Chinese, so partial dictionaries never break the UI. */
import { EN } from './i18n-en';

let locale: 'zh' | 'en' = 'zh';

export function setLocale(l: 'zh' | 'en'): void {
	locale = l;
}

export function getLocale(): 'zh' | 'en' {
	return locale;
}

export function resolveLocale(setting: 'auto' | 'zh' | 'en', appLanguage: string): 'zh' | 'en' {
	if (setting !== 'auto') return setting;
	return appLanguage.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

export function t(zh: string): string {
	return locale === 'en' ? (EN[zh] ?? zh) : zh;
}
