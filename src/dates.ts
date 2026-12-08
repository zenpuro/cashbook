/** Local-time date helpers. Strings only, no Date timezone traps. */

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

function pad(n: number): string {
	return n < 10 ? '0' + n : String(n);
}

export function todayStr(now: Date = new Date()): string {
	return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
}

export function monthOf(day: string): string {
	return day.slice(0, 7);
}

export function nowTimeStr(now: Date = new Date()): string {
	return pad(now.getHours()) + ':' + pad(now.getMinutes());
}

export function isValidDay(s: string): boolean {
	if (!DAY_RE.test(s)) return false;
	const [y, m, d] = s.split('-').map(Number);
	if (m < 1 || m > 12 || d < 1) return false;
	return d <= new Date(y, m, 0).getDate();
}

export function isValidMonth(s: string): boolean {
	if (!MONTH_RE.test(s)) return false;
	const m = Number(s.slice(5, 7));
	return m >= 1 && m <= 12;
}

/** month ± delta, normalized. */
export function shiftMonth(month: string, delta: number): string {
	const [y, m] = month.split('-').map(Number);
	const total = y * 12 + (m - 1) + delta;
	return Math.floor(total / 12) + '-' + pad((total % 12) + 1);
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK_HEADER_ZH = ['日', '一', '二', '三', '四', '五', '六'];
const WEEK_HEADER_EN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

/** Calendar header row, Sunday first. */
export function weekdayHeader(locale: 'zh' | 'en'): string[] {
	return locale === 'zh' ? WEEK_HEADER_ZH : WEEK_HEADER_EN;
}

export function weekdayName(day: string, locale: 'zh' | 'en'): string {
	const [y, m, d] = day.split('-').map(Number);
	const w = new Date(y, m - 1, d).getDay();
	return locale === 'zh' ? WEEKDAYS_ZH[w] : WEEKDAYS_EN[w];
}

const MONTHS_ZH = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Short display name for a month number 1..12. */
export function monthName(month: number, locale: 'zh' | 'en'): string {
	return locale === 'zh' ? MONTHS_ZH[month - 1] : MONTHS_EN[month - 1];
}

/** Top-bar month label: zh `2026年12月`, en `Dec 2026`. */
export function monthLabel(month: string, locale: 'zh' | 'en'): string {
	const y = Number(month.slice(0, 4));
	const m = Number(month.slice(5, 7));
	return locale === 'zh' ? y + '年' + m + '月' : monthName(m, locale) + ' ' + y;
}

/** Date button label: zh `12月8日`, en `Dec 8`. */
export function dayLabel(day: string, locale: 'zh' | 'en'): string {
	const m = Number(day.slice(5, 7));
	const d = Number(day.slice(8, 10));
	return locale === 'zh' ? m + '月' + d + '日' : monthName(m, locale) + ' ' + d;
}
