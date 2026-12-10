import { resolveCategory, type Category } from '../model';

/** Calm pastel palette, keyed by preset id; mirrors the variant-a prototype. */
const PAL: Record<string, string> = {
	food: '#E58A3C',
	transport: '#5B8DEF',
	clothing: '#C76BC9',
	shopping: '#E56B8C',
	education: '#6B7BE8',
	entertainment: '#9B6BE8',
	sports: '#43B077',
	travel: '#33B3A6',
	medical: '#E55B6B',
	communication: '#4C9FE8',
	transfer: '#8B93A8',
	'transfer-in': '#8B93A8',
	other: '#A89F91',
	'other-in': '#A89F91',
	salary: '#3EAF6E',
	'red-packet': '#E55B6B',
	'side-job': '#5B8DEF',
};

const FALLBACK = ['#D9A03E', '#5B8DEF', '#C76BC9', '#33B3A6', '#E56B8C', '#8B93A8'];

/** Stable color for a category key (registry id or raw unregistered name). */
export function categoryColor(key: string, categories: Category[]): string {
	const cat = resolveCategory(key, categories);
	const id = cat?.id ?? key;
	if (PAL[id]) return PAL[id];
	const name = cat?.name ?? key;
	let h = 0;
	for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
	return FALLBACK[h % FALLBACK.length];
}
