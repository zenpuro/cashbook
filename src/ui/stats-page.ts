import { setIcon } from 'obsidian';
import { formatAmountGrouped, formatSignedGrouped } from '../data/amount';
import { byCategory, summarize } from '../data/stats';
import { t } from '../i18n';
import type { Category, Kind, LocatedTxn } from '../model';
import { categoryDisplay, renderEmptyState } from './detail-page';
import { animate, EASE_OUT, motionOK } from './motion';
import { categoryColor } from './palette';

export interface StatsPageOpts {
	txns: LocatedTxn[];
	categories: Category[];
	compose: Kind;
	onCompose(kind: Kind): void;
	onPickCategory(key: string): void;
	onAdd(): void;
	/** Previous donut/bar state so a re-render morphs instead of snapping. */
	animateFrom?: { arcs?: Map<string, ArcState>; bars?: Map<string, string> };
}

export interface ArcState {
	dash: string;
	offset: string;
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

const CX = 54;
const CY = 23;
const CALLOUT_MAX = 6;
const CALLOUT_GAP = 7.0;
const CALLOUT_TOP = 3.5;
const CALLOUT_BOTTOM = 42.5;
const CALLOUT_START_R = 19.6;
const CALLOUT_ANCHOR_R = 22.6;
const CALLOUT_MAX_PER_SIDE = 3;
const CALLOUT_FLIP_DX = 8;
const CALLOUT_LINE_DX = 26;
const CALLOUT_LABEL_DX = 27;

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
	const callouts: Callout[] = [];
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
		const anchorY = CY + sy * CALLOUT_ANCHOR_R;
		const y = Math.min(CALLOUT_BOTTOM, Math.max(CALLOUT_TOP, anchorY));
		callouts.push({
			name: p.name,
			text: label + ' ' + pct.toFixed(2) + '%',
			side,
			p1x: CX + sx * CALLOUT_START_R,
			p1y: CY + sy * CALLOUT_START_R,
			p2x: CX + sx * CALLOUT_ANCHOR_R,
			p2y: anchorY,
			y,
		});
	}
	for (let moved = true; moved; ) {
		moved = false;
		for (const over of [-1, 1] as const) {
			const sideItems = callouts.filter((c) => c.side === over);
			if (sideItems.length <= CALLOUT_MAX_PER_SIDE) continue;
			const candidate = sideItems
				.filter((c) => Math.abs(c.p2x - CX) <= CALLOUT_FLIP_DX)
				.sort((a, b) => Math.abs(a.p2x - CX) - Math.abs(b.p2x - CX))[0];
			if (!candidate) continue;
			candidate.side = over === 1 ? -1 : 1;
			moved = true;
		}
	}
	const left = callouts.filter((c) => c.side === -1);
	const right = callouts.filter((c) => c.side === 1);
	for (const list of [left, right]) {
		list.sort((a, b) => a.p2y - b.p2y);
		for (let i = 1; i < list.length; i++) list[i].y = Math.max(list[i].y, list[i - 1].y + CALLOUT_GAP);
		const overflow = list.length > 0 ? list[list.length - 1].y - CALLOUT_BOTTOM : 0;
		if (overflow > 0) for (const c of list) c.y -= overflow;
		for (let i = list.length - 2; i >= 0; i--) list[i].y = Math.min(list[i].y, list[i + 1].y - CALLOUT_GAP);
		for (const c of list) {
			svg.appendChild(
				svgEl('polyline', {
					points: `${c.p1x},${c.p1y} ${c.p2x},${c.p2y} ${CX + c.side * CALLOUT_LINE_DX},${c.y}`,
					fill: 'none', stroke: 'var(--cb-ink-3)', 'stroke-opacity': '0.6', 'stroke-width': '0.45',
					class: 'cb-donut-callout-line',
				}),
			);
			const text = svgEl('text', {
				x: String(CX + c.side * CALLOUT_LABEL_DX), y: String(c.y),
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
	prevArcs?: Map<string, ArcState>,
): SVGSVGElement {
	const svg = svgEl('svg', { viewBox: '0 0 108 46', class: 'cb-donut cb-donut-wide', role: 'img' });
	const cx = String(CX);
	const cy = String(CY);
	if (parts.length === 0) {
		svg.appendChild(
			svgEl('circle', {
				cx, cy, r: DONUT_R, fill: 'none',
				stroke: 'var(--cb-line)', 'stroke-width': '5.5',
			}),
		);
	} else {
		let acc = 0;
		let idx = 0;
		for (const p of parts) {
			const pct = (p.total / total) * 100;
			const dash = parts.length === 1 ? 100 : Math.max(pct - 0.7, 0.3);
			const dashValue = dash + ' ' + (100 - dash);
			const offsetValue = String(25 - acc);
			const arc = svgEl('circle', {
				cx, cy, r: DONUT_R, fill: 'none',
				stroke: categoryColor(p.key, categories),
				'stroke-width': '5.5',
				'stroke-dasharray': dashValue,
				'stroke-dashoffset': offsetValue,
				'data-cb-arc': p.name,
			});
			svg.appendChild(arc);
			if (motionOK()) {
				const from = prevArcs?.get(p.name) ?? { dash: '0 100', offset: offsetValue };
				animate(
					arc,
					[
						{ strokeDasharray: from.dash, strokeDashoffset: from.offset },
						{ strokeDasharray: dashValue, strokeDashoffset: offsetValue },
					],
					{ duration: 360, easing: EASE_OUT, delay: Math.min(idx, 6) * 18 },
				);
			}
			acc += pct;
			idx++;
		}
	}
	appendCallouts(svg, parts, total, categories);
	const callouts = svg.querySelectorAll('.cb-donut-callout, .cb-donut-callout-line');
	if (callouts.length > 0 && motionOK()) {
		for (const el of callouts) {
			animate(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: EASE_OUT, delay: 140 });
		}
	}
	return svg;
}

export function renderStatsPage(container: HTMLElement, opts: StatsPageOpts): void {
	if (opts.txns.length === 0) {
		renderEmptyState(container, () => opts.onAdd());
		return;
	}
	const sums = summarize(opts.txns);
	const cards = container.createDiv('cb-cards');
	card(cards, 'income', t('收入'), formatAmountGrouped(sums.income), 'cb-income');
	card(cards, 'expense', t('支出'), formatAmountGrouped(sums.expense), 'cb-expense');
	card(cards, 'balance', t('结余'), formatSignedGrouped(sums.balance), sums.balance < 0 ? 'cb-expense' : 'cb-income');

	const expenseParts = byCategory(opts.txns, 'expense', opts.categories);
	const incomeParts = byCategory(opts.txns, 'income', opts.categories);
	const hasExpense = expenseParts.length > 0;
	const hasIncome = incomeParts.length > 0;
	// The system picks the populated side instead of showing a dead empty chart;
	// the toggle only exists when both sides are worth switching between.
	const compose: Kind = hasExpense && hasIncome ? opts.compose : hasExpense ? 'expense' : 'income';
	const composeGrid = container.createDiv('cb-compose-grid');
	const chartPanel = composeGrid.createDiv('cb-panel');
	const composeHead = chartPanel.createDiv('cb-compose-head');
	composeHead.createDiv({
		cls: 'cb-section-title',
		text: compose === 'expense' ? t('支出构成') : t('收入构成'),
	});
	if (hasExpense && hasIncome) {
		const toggle = composeHead.createDiv('cb-compose');
		for (const kind of ['expense', 'income'] as const) {
			const btn = toggle.createEl('button', {
				cls: 'cb-compose-btn' + (compose === kind ? ' is-active' : ''),
				text: kind === 'expense' ? t('支出') : t('收入'),
				attr: { 'data-cb-compose': kind, type: 'button', 'aria-pressed': String(compose === kind) },
			});
			btn.addEventListener('click', () => opts.onCompose(kind));
		}
	}

	const parts = compose === 'expense' ? expenseParts : incomeParts;
	const total = parts.reduce((s, p) => s + p.total, 0);
	chartPanel.appendChild(donut(parts, total, opts.categories, opts.animateFrom?.arcs));

	const rankPanel = composeGrid.createDiv('cb-panel');
	if (parts.length === 0) {
		rankPanel.createDiv({ cls: 'cb-empty', text: t('本月暂无记录') });
		return;
	}

	const list = rankPanel.createDiv('cb-bars');
	let barIndex = 0;
	for (const p of parts) {
		const row = list.createEl('button', { cls: 'cb-bar-row', attr: { 'data-cb-bar': p.name, type: 'button' } });
		const disp = categoryDisplay(p.key, opts.categories);
		const iconEl = row.createDiv('cb-bar-icon');
		iconEl.style.setProperty('--c', categoryColor(p.key, opts.categories));
		setIcon(iconEl, disp.icon);
		const mid = row.createDiv('cb-bar-mid');
		const top = mid.createDiv('cb-bar-top');
		top.createSpan({ cls: 'cb-bar-name', text: disp.label });
		// Percentages live on the donut callouts, not in the rank rows.
		const track = mid.createDiv('cb-bar-track');
		const fill = track.createDiv('cb-bar-fill');
		fill.style.setProperty('--c', categoryColor(p.key, opts.categories));
		const target = Math.max((p.total / total) * 100, 2).toFixed(1) + '%';
		fill.setCssStyles({ width: target });
		if (opts.animateFrom && motionOK()) {
			const from = opts.animateFrom.bars?.get(p.name) ?? '0%';
			if (from !== target) {
				animate(fill, [{ width: from }, { width: target }], {
					duration: 340,
					easing: EASE_OUT,
					delay: Math.min(barIndex, 8) * 18,
				});
			}
		}
		row.createDiv({ cls: 'cb-bar-amount', text: formatAmountGrouped(p.total) });
		setIcon(row.createDiv('cb-bar-chev'), 'chevron-right');
		row.addEventListener('click', () => opts.onPickCategory(p.key));
		barIndex++;
	}
}
