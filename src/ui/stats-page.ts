import { setIcon } from 'obsidian';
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

function donut(
	parts: Array<{ total: number; key: string }>,
	total: number,
	categories: Category[],
	kind: Kind,
): SVGSVGElement {
	const svg = svgEl('svg', { viewBox: '0 0 42 42', class: 'cb-donut', role: 'img' });
	if (parts.length === 0) {
		svg.appendChild(
			svgEl('circle', {
				cx: '21', cy: '21', r: DONUT_R, fill: 'none',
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
					cx: '21', cy: '21', r: DONUT_R, fill: 'none',
					stroke: categoryColor(p.key, categories),
					'stroke-width': '5.5',
					'stroke-dasharray': dash + ' ' + (100 - dash),
					'stroke-dashoffset': String(25 - acc),
				}),
			);
			acc += pct;
		}
	}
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
	return svg;
}

export function renderStatsPage(container: HTMLElement, opts: StatsPageOpts): void {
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
	chartPanel.appendChild(donut(parts, total, opts.categories, opts.compose));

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
		top.createSpan({ cls: 'cb-bar-pct', text: ((p.total / total) * 100).toFixed(2) + '%' });
		const track = mid.createDiv('cb-bar-track');
		const fill = track.createDiv('cb-bar-fill');
		fill.style.setProperty('--c', categoryColor(p.key, opts.categories));
		fill.setCssStyles({ width: Math.max((p.total / total) * 100, 2).toFixed(1) + '%' });
		row.createDiv({ cls: 'cb-bar-amount', text: formatAmountGrouped(p.total) });
		setIcon(row.createDiv('cb-bar-chev'), 'chevron-right');
		row.addEventListener('click', () => opts.onPickCategory(p.key));
	}
}
