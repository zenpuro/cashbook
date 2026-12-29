import { setIcon, type App } from 'obsidian';
import { formatAmountGrouped, formatSignedGrouped } from '../data/amount';
import { groupByDay, summarize } from '../data/stats';
import { todayStr, weekdayName } from '../dates';
import { getLocale, t } from '../i18n';
import { categoryKey, kindOf, resolveCategory, type Category, type Kind, type LocatedTxn } from '../model';
import { categoryColor } from './palette';
import { SheetModal } from './sheet';

/** Canonical display of a raw category name; unregistered names keep their name with a tag icon. */
export function categoryDisplay(name: string, categories: Category[]): { icon: string; label: string } {
	const cat = resolveCategory(name, categories);
	if (!cat) return { icon: 'tag', label: name };
	return { icon: cat.icon, label: getLocale() === 'en' && cat.nameEn ? cat.nameEn : cat.name };
}

export interface DetailPageOpts {
	app: App;
	txns: LocatedTxn[];
	categories: Category[];
	/** Category key: registry id, or raw name when unregistered; '' shows all. */
	filter: string;
	onFilter(key: string): void;
	onOpenTxn(txn: LocatedTxn): void;
	onAdd(): void;
}

/** Shared empty-month card: one explanation and one way forward. */
export function renderEmptyState(container: HTMLElement, onAdd: () => void): void {
	const empty = container.createDiv('cb-empty');
	setIcon(empty.createSpan('cb-empty-orb'), 'wallet');
	empty.createDiv({ cls: 'cb-empty-text', text: t('本月暂无记录') });
	const add = empty.createEl('button', {
		cls: 'cb-empty-add',
		text: t('记一笔'),
		attr: { 'data-cb-empty-add': '', type: 'button' },
	});
	add.addEventListener('click', onAdd);
}

function dayLabel(day: string): string {
	const today = todayStr();
	const [y, m, d] = today.split('-').map(Number);
	const yesterday = todayStr(new Date(y, m - 1, d - 1));
	const marker = day === today ? t('今天') : day === yesterday ? t('昨天') : weekdayName(day, getLocale());
	const date = getLocale() === 'zh' ? Number(day.slice(5, 7)) + '月' + Number(day.slice(8, 10)) + '日' : day.slice(5);
	return date + ' ' + marker;
}

/** Only categories that actually occur in this month are offered, in registry
 * order first; aliases (id / zh / en) collapse to one key per kind. */
function filterGroups(categories: Category[], txns: LocatedTxn[]): Map<Kind, Map<string, string>> {
	const groups = new Map<Kind, Map<string, string>>();
	const seen = new Set<string>();
	const registryIndex = new Map(categories.map((c, i) => [c.id, i]));
	const entries: Array<{ kind: Kind; key: string }> = [];
	for (const x of txns) {
		const key = categoryKey(x.category, categories);
		const kind = kindOf(x.amount);
		if (seen.has(key)) continue;
		seen.add(key);
		entries.push({ kind, key });
	}
	entries.sort((a, b) => (registryIndex.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (registryIndex.get(b.key) ?? Number.MAX_SAFE_INTEGER));
	for (const { kind, key } of entries) {
		let group = groups.get(kind);
		if (!group) {
			group = new Map<string, string>();
			groups.set(kind, group);
		}
		group.set(key, categoryDisplay(key, categories).label);
	}
	return groups;
}

class CategoryFilterSheet extends SheetModal {
	constructor(
		app: App,
		private categories: Category[],
		private txns: LocatedTxn[],
		private current: string,
		private onFilter: (key: string) => void,
	) {
		super(app, t('请选择分类'));
	}

	protected renderSheet(el: HTMLElement): void {
		const wrap = el.createDiv('cb-filter-sheet');
		const chip = (parent: HTMLElement, key: string, label: string): void => {
			const active = key === this.current;
			const btn = parent.createEl('button', {
				cls: 'cb-filter-chip' + (active ? ' is-active' : ''),
				text: label,
				attr: { 'data-cb-filter-option': key, type: 'button', 'aria-pressed': String(active) },
			});
			btn.addEventListener('click', () => {
				this.onFilter(key);
				this.close();
			});
		};
		chip(wrap.createDiv('cb-filter-grid'), '', t('全部分类'));
		const groups = filterGroups(this.categories, this.txns);
		for (const kind of ['expense', 'income'] as const) {
			const group = groups.get(kind);
			if (!group || group.size === 0) continue;
			wrap.createDiv({ cls: 'cb-filter-group', text: kind === 'expense' ? t('支出') : t('收入') });
			const grid = wrap.createDiv('cb-filter-grid');
			for (const [key, label] of group) chip(grid, key, label);
		}
	}
}

export function renderDetailPage(container: HTMLElement, opts: DetailPageOpts): void {
	const { txns, categories, filter } = opts;
	if (txns.length === 0) {
		renderEmptyState(container, () => opts.onAdd());
		return;
	}
	const visible = filter ? txns.filter((x) => categoryKey(x.category, categories) === filter) : txns;

	const head = container.createDiv('cb-detail-head');
	const filterBtn = head.createEl('button', {
		cls: 'cb-filter' + (filter ? ' is-active' : ''),
		attr: { 'data-cb-filter': '', 'aria-label': t('分类筛选'), type: 'button' },
	});
	filterBtn.createSpan({
		cls: 'cb-filter-text',
		text: filter ? categoryDisplay(filter, categories).label : t('全部分类'),
	});
	setIcon(filterBtn.createSpan('cb-filter-chev'), 'chevron-down');
	filterBtn.addEventListener('click', () => {
		new CategoryFilterSheet(opts.app, categories, txns, filter, (key) => opts.onFilter(key)).open();
	});

	const sums = summarize(visible);
	const summary = head.createDiv('cb-detail-summary');
	const sum = (kind: 'expense' | 'income', cls: string, label: string, value: string): void => {
		const ds = summary.createDiv('cb-ds');
		ds.createDiv({ cls: 'cb-ds-label', text: label });
		ds.createDiv({ cls: 'cb-ds-value ' + cls, text: value, attr: { 'data-cb-ds': kind } });
	};
	// A filtered (or single-kind) month has no information in a zero side.
	if (sums.expense > 0) sum('expense', 'cb-expense', t('总支出'), formatAmountGrouped(sums.expense));
	if (sums.income > 0) sum('income', 'cb-income', t('总收入'), formatAmountGrouped(sums.income));
	if (summary.childElementCount === 0) summary.remove();

	if (visible.length === 0) {
		renderEmptyState(container, () => opts.onAdd());
		return;
	}

	for (const group of groupByDay(visible).reverse()) {
		const groupEl = container.createDiv({ cls: 'cb-day', attr: { 'data-cb-day': group.day } });
		const head = groupEl.createDiv('cb-day-head');
		head.createSpan({ cls: 'cb-day-date', text: dayLabel(group.day) });
		const totals = head.createDiv('cb-day-totals');
		if (group.expense > 0) totals.createSpan({ text: t('支出') + ' ' + formatAmountGrouped(group.expense) });
		if (group.income > 0) totals.createSpan({ text: t('收入') + ' ' + formatAmountGrouped(group.income) });

		const rows = [...group.txns].sort((a, b) =>
			a.time === b.time ? 0 : a.time === '' ? 1 : b.time === '' ? -1 : a.time < b.time ? 1 : -1,
		);
		for (const txn of rows) {
			const colorCls = kindOf(txn.amount) === 'income' ? 'cb-income' : 'cb-expense';
			const row = groupEl.createEl('button', { cls: 'cb-txn', attr: { 'data-cb-txn': '', type: 'button' } });
			const iconEl = row.createDiv('cb-txn-icon');
			const disp = categoryDisplay(txn.category, categories);
			iconEl.style.setProperty('--c', categoryColor(txn.category, categories));
			setIcon(iconEl, disp.icon);
			const main = row.createDiv('cb-txn-main');
			main.createDiv({ cls: 'cb-txn-name', text: disp.label });
			const sub = [txn.time, txn.note].filter(Boolean).join(' | ');
			if (sub) main.createDiv({ cls: 'cb-txn-sub', text: sub });
			row.createDiv({ cls: 'cb-txn-amount ' + colorCls, text: formatSignedGrouped(txn.amount) });
			row.addEventListener('click', () => opts.onOpenTxn(txn));
		}
	}
}
