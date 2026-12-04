import { setIcon } from 'obsidian';
import { formatAmount, formatSigned } from '../data/amount';
import { groupByDay, summarize } from '../data/stats';
import { todayStr, weekdayName } from '../dates';
import { getLocale, t } from '../i18n';
import { categoryKey, kindOf, resolveCategory, type Category, type LocatedTxn } from '../model';

/** Canonical display of a raw category name; unregistered names keep their name with a tag icon. */
export function categoryDisplay(name: string, categories: Category[]): { icon: string; label: string } {
	const cat = resolveCategory(name, categories);
	if (!cat) return { icon: 'tag', label: name };
	return { icon: cat.icon, label: getLocale() === 'en' && cat.nameEn ? cat.nameEn : cat.name };
}

export interface DetailPageOpts {
	txns: LocatedTxn[];
	categories: Category[];
	/** Category key: registry id, or raw name when unregistered; '' shows all. */
	filter: string;
	onFilter(key: string): void;
	onOpenTxn(txn: LocatedTxn): void;
}

function dayLabel(day: string): string {
	const today = todayStr();
	const [y, m, d] = today.split('-').map(Number);
	const yesterday = todayStr(new Date(y, m - 1, d - 1));
	const marker = day === today ? t('今天') : day === yesterday ? t('昨天') : weekdayName(day, getLocale());
	const date = getLocale() === 'zh' ? Number(day.slice(5, 7)) + '月' + Number(day.slice(8, 10)) + '日' : day.slice(5);
	return date + ' ' + marker;
}

export function renderDetailPage(container: HTMLElement, opts: DetailPageOpts): void {
	const { txns, categories, filter } = opts;
	const visible = filter ? txns.filter((x) => categoryKey(x.category, categories) === filter) : txns;

	const filterEl = container.createEl('select', {
		cls: 'cb-filter',
		attr: { 'data-cb-filter': '', 'aria-label': t('分类筛选') },
	});
	filterEl.createEl('option', { value: '', text: t('全部分类') });
	// One option per key so aliases (id / zh / en) of one category collapse.
	const options = new Map<string, string>();
	for (const c of categories) {
		if (!options.has(c.id)) options.set(c.id, categoryDisplay(c.id, categories).label);
	}
	for (const x of txns) {
		const key = categoryKey(x.category, categories);
		if (!options.has(key)) options.set(key, categoryDisplay(key, categories).label);
	}
	for (const [key, label] of options) {
		filterEl.createEl('option', { value: key, text: label });
	}
	filterEl.value = filter;
	filterEl.addEventListener('change', () => opts.onFilter(filterEl.value));

	const sums = summarize(visible);
	const summary = container.createDiv('cb-detail-summary');
	summary.createSpan({ cls: 'cb-expense', text: t('总支出') + ' ' + formatAmount(sums.expense) });
	summary.createSpan({ cls: 'cb-income', text: t('总收入') + ' ' + formatAmount(sums.income) });

	if (visible.length === 0) {
		container.createDiv({ cls: 'cb-empty', text: t('本月暂无记录') });
		return;
	}

	for (const group of groupByDay(visible).reverse()) {
		const groupEl = container.createDiv({ cls: 'cb-day', attr: { 'data-cb-day': group.day } });
		const head = groupEl.createDiv('cb-day-head');
		head.createSpan({ cls: 'cb-day-date', text: dayLabel(group.day) });
		const totals = head.createDiv('cb-day-totals');
		totals.createSpan({ text: t('出') + ' ' + formatAmount(group.expense) });
		totals.createSpan({ text: t('入') + ' ' + formatAmount(group.income) });

		const rows = [...group.txns].sort((a, b) =>
			a.time === b.time ? 0 : a.time === '' ? 1 : b.time === '' ? -1 : a.time < b.time ? 1 : -1,
		);
		for (const txn of rows) {
			const colorCls = kindOf(txn.amount) === 'income' ? 'cb-income' : 'cb-expense';
			const row = groupEl.createEl('button', { cls: 'cb-txn', attr: { 'data-cb-txn': '', type: 'button' } });
			const iconEl = row.createDiv('cb-txn-icon ' + colorCls);
			const disp = categoryDisplay(txn.category, categories);
			setIcon(iconEl, disp.icon);
			const main = row.createDiv('cb-txn-main');
			main.createDiv({ cls: 'cb-txn-name', text: disp.label });
			const sub = [txn.time, txn.note].filter(Boolean).join(' | ');
			if (sub) main.createDiv({ cls: 'cb-txn-sub', text: sub });
			row.createDiv({ cls: 'cb-txn-amount ' + colorCls, text: formatSigned(txn.amount) });
			row.addEventListener('click', () => opts.onOpenTxn(txn));
		}
	}
}
