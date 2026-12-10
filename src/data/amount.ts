/** Amount parsing and display. Shared primitive; owner: operator. */
import { cents, type Cents } from '../model';

const AMOUNT_RE = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/;

/** Parse a decimal string into cents. Returns null for invalid input. */
export function parseAmount(text: string): Cents | null {
	const s = text.trim();
	if (!AMOUNT_RE.test(s)) return null;
	const neg = s.startsWith('-');
	const body = s.replace(/^[+-]/, '').replace(/,/g, '');
	const [whole, frac = ''] = body.split('.');
	const value = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
	if (!Number.isSafeInteger(value)) return null;
	return cents(neg ? -value : value);
}

/** 1486 -> '14.86'. Always two decimals, no sign. */
export function formatAmount(c: Cents): string {
	const abs = Math.abs(c);
	const whole = Math.floor(abs / 100);
	const frac = abs % 100;
	return whole + '.' + (frac < 10 ? '0' + frac : String(frac));
}

/** Signed display: '+10.00' / '-14.86'. */
export function formatSigned(c: Cents): string {
	return (c < 0 ? '-' : '+') + formatAmount(c);
}

/** Display-only thousands grouping: 123456 -> '1,234.56'. Storage serialization
 * keeps using the ungrouped formatAmount. */
export function formatAmountGrouped(c: Cents): string {
	const [whole, frac] = formatAmount(c).split('.');
	return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + frac;
}

/** Signed display with grouping: '+1,234.56' / '-14.86'. */
export function formatSignedGrouped(c: Cents): string {
	return (c < 0 ? '-' : '+') + formatAmountGrouped(c);
}
