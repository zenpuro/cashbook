import { Platform, setIcon } from 'obsidian';
import { formatAmountGrouped, formatSignedGrouped } from '../data/amount';
import { byCategory, summarize } from '../data/stats';
import { t } from '../i18n';
import { cents, type Category, type Kind, type LocatedTxn } from '../model';
import { categoryDisplay } from './detail-page';
import { categoryColor } from './palette';

export interface StatsPageOpts {
	txns: LocatedTxn[];
	categories: Category[];
	compose: Kind;
	onCompose(kind: Kind): void;
	onPickCategory(key: string): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
	tag: K,
	attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
	const el = document.createElementNS(SVG_NS, tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	return el;
}

function card(parent: HTMLElement, key: string, label: string, value: string, colorCls: string): void {
	const el = parent.createDiv('cb-card');
	el.createDiv({ cls: 'cb-card-label', text: label });
	el.createDiv({ cls: 'cb-card-value ' + colorCls, text: value, attr: { 'data-cb-total': key } });
}

/** r chosen so the circumference is 100: dash values are percentages directly. */
const DONUT_R = '15.91549431';

/* Desktop callout geometry: the wider viewBox leaves label room on both sides
   of the ring. Leader lines run radial (just outside the stroke) then bend
   horizontally toward the label. */
const CX = 54;
const CY = 23;
const CALLOUT_MAX = 6;
const CALLOUT_GAP = 4.4;
const CALLOUT_TOP = 3.5;
const CALLOUT_BOTTOM = 42.5;

interface Callout {
	name: string;
	text: string;
	side: 1 | -1;
	p1x: number;
	p1y: number;
	p2x: number;
	p2y: number;
	y: number;
}

/** Top parts get "name xx.xx%" labels beside the ring; same-side labels are
   pushed apart vertically so they never overlap. */
function appendCallouts(
	svg: SVGSVGElement,
	parts: Array<{ total: number; key: string; name: string }>,
	total: number,
	categories: Category[],
): void {
	const right: Callout[] = [];
	const left: Callout[] = [];
	let acc = 0;
	for (const p of parts.slice(0, CALLOUT_MAX)) {
		const pct = (p.total / total) * 100;
		const phi = ((acc + pct / 2) / 100) * Math.PI * 2;
		acc += pct;
		const sx = Math.sin(phi);
		const sy = -Math.cos(phi);
		const side: 1 | -1 = sx >= 0 ? 1 : -1;
		const disp = categoryDisplay(p.key, categories);
		const label = disp.label.length > 6 ? disp.label.slice(0, 5) + '…' : disp.label;
		const y = Math.min(CALLOUT_BOTTOM, Math.max(CALLOUT_TOP, CY + sy * 22.6));
		(side === 1 ? right : left).push({
			name: p.name,
			text: label + ' ' + pct.toFixed(2) + '%',
			side,
			p1x: CX + sx * 19.6,
			p1y: CY + sy * 19.6,
			p2x: CX + sx * 22.6,
			p2y: CY + sy * 22.6,
			y,
		});
	}
	for (const list of [left, right]) {
		list.sort((a, b) => a.y - b.y);
		for (let i = 1; i < list.length; i++) list[i].y = Math.max(list[i].y, list[i - 1].y + CALLOUT_GAP);
		const overflow = list.length > 0 ? list[list.length - 1].y - CALLOUT_BOTTOM : 0;
		if (overflow > 0) for (const c of list) c.y -= overflow;
		for (let i = list.length - 2; i >= 0; i--) list[i].y = Math.min(list[i].y, list[i + 1].y - CALLOUT_GAP);
		for (const c of list) {
			svg.appendChild(
				svgEl('polyline', {
					points: `${c.p1x},${c.p1y} ${c.p2x},${c.p2y} ${CX + c.side * 26},${c.y}`,
					fill: 'none', stroke: 'var(--cb-ink-3)', 'stroke-opacity': '0.6', 'stroke-width': '0.45',
					class: 'cb-donut-callout-line',
				}),
			);
			const text = svgEl('text', {
				x: String(CX + c.side * 27), y: String(c.y),
				'text-anchor': c.side === 1 ? 'start' : 'end', 'dominant-baseline': 'central',
				'font-size': '2.8', fill: 'var(--cb-ink-2)',
				class: 'cb-donut-callout', 'data-cb-callout': c.name,
			});
			text.textContent = c.text;
			svg.appendChild(text);
		}
	}
}

function donut(
	parts: Array<{ total: number; key: string; name: string }>,
	total: number,
	categories: Category[],
	kind: Kind,
	mobile: boolean,
): SVGSVGElement {
	const svg = mobile
		? svgEl('svg', { viewBox: '0 0 42 42', class: 'cb-donut', role: 'img' })
		: svgEl('svg', { viewBox: '0 0 108 46', class: 'cb-donut cb-donut-wide', role: 'img' });
	const cx = mobile ? '21' : String(CX);
	const cy = mobile ? '21' : String(CY);
	if (parts.length === 0) {
		svg.appendChild(
			svgEl('circle', {
				cx, cy, r: DONUT_R, fill: 'none',
				stroke: 'var(--cb-line)', 'stroke-width': '5.5',
			}),
		);
	} else {
		let acc = 0;
		for (const p of parts) {
			const pct = (p.total / total) * 100;
			const dash = parts.length === 1 ? 100 : Math.max(pct - 0.7, 0.3);
			svg.appendChild(
				svgEl('circle', {
					cx, cy, r: DONUT_R, fill: 'none',
					stroke: categoryColor(p.key, categories),
					'stroke-width': '5.5',
					'stroke-dasharray': dash + ' ' + (100 - dash),
					'stroke-dashoffset': String(25 - acc),
				}),
			);
			acc += pct;
		}
	}
	if (mobile) {
		const label = svgEl('text', {
			x: '21', y: '17.8', 'text-anchor': 'middle', 'dominant-baseline': 'central',
			'font-size': '2.6', fill: 'var(--cb-ink-2)', class: 'cb-donut-label',
		});
		label.textContent = kind === 'expense' ? t('总支出') : t('总收入');
		const value = svgEl('text', {
			x: '21', y: '23.6', 'text-anchor': 'middle', 'dominant-baseline': 'central',
			'font-size': '4.8', fill: 'var(--cb-ink)', class: 'cb-donut-total',
		});
		value.textContent = formatAmountGrouped(cents(total));
		svg.appendChild(label);
		svg.appendChild(value);
	} else {
		appendCallouts(svg, parts, total, categories);
	}
	return svg;
}

export function renderStatsPage(container: HTMLElement, opts: StatsPageOpts): void {
	const mobile = Platform.isMobile;
	const sums = summarize(opts.txns);
	const cards = container.createDiv('cb-cards');
	card(cards, 'income', t('收入'), formatAmountGrouped(sums.income), 'cb-income');
	card(cards, 'expense', t('支出'), formatAmountGrouped(sums.expense), 'cb-expense');
	card(cards, 'balance', t('结余'), formatSignedGrouped(sums.balance), sums.balance < 0 ? 'cb-expense' : 'cb-income');

	const composeGrid = container.createDiv('cb-compose-grid');
	const chartPanel = composeGrid.createDiv('cb-panel');
	const composeHead = chartPanel.createDiv('cb-compose-head');
	composeHead.createDiv({
		cls: 'cb-section-title',
		text: opts.compose === 'expense' ? t('支出构成') : t('收入构成'),
	});
	const toggle = composeHead.createDiv('cb-compose');
	for (const kind of ['expense', 'income'] as const) {
		const btn = toggle.createEl('button', {
			cls: 'cb-compose-btn' + (opts.compose === kind ? ' is-active' : ''),
			text: kind === 'expense' ? t('支出') : t('收入'),
			attr: { 'data-cb-compose': kind, type: 'button' },
		});
		btn.addEventListener('click', () => opts.onCompose(kind));
	}

	const parts = byCategory(opts.txns, opts.compose, opts.categories);
	const total = parts.reduce((s, p) => s + p.total, 0);
	chartPanel.appendChild(donut(parts, total, opts.categories, opts.compose, mobile));

	const rankPanel = composeGrid.createDiv('cb-panel');
	if (parts.length === 0) {
		rankPanel.createDiv({ cls: 'cb-empty', text: t('本月暂无记录') });
		return;
	}

	const list = rankPanel.createDiv('cb-bars');
	for (const p of parts) {
		const row = list.createEl('button', { cls: 'cb-bar-row', attr: { 'data-cb-bar': p.name, type: 'button' } });
		const disp = categoryDisplay(p.key, opts.categories);
		const iconEl = row.createDiv('cb-bar-icon');
		iconEl.style.setProperty('--c', categoryColor(p.key, opts.categories));
		setIcon(iconEl, disp.icon);
		const mid = row.createDiv('cb-bar-mid');
		const top = mid.createDiv('cb-bar-top');
		top.createSpan({ cls: 'cb-bar-name', text: disp.label });
		// Desktop percentages live on the donut callouts, not in the rank rows.
		if (mobile) top.createSpan({ cls: 'cb-bar-pct', text: ((p.total / total) * 100).toFixed(2) + '%' });
		const track = mid.createDiv('cb-bar-track');
		const fill = track.createDiv('cb-bar-fill');
		fill.style.setProperty('--c', categoryColor(p.key, opts.categories));
		fill.setCssStyles({ width: Math.max((p.total / total) * 100, 2).toFixed(1) + '%' });
		row.createDiv({ cls: 'cb-bar-amount', text: formatAmountGrouped(p.total) });
		setIcon(row.createDiv('cb-bar-chev'), 'chevron-right');
		row.addEventListener('click', () => opts.onPickCategory(p.key));
	}
}
