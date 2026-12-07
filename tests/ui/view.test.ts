import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import { WorkspaceLeaf as MockLeaf } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { CashbookStore } from '../../src/data/store';
import { monthOf, shiftMonth, todayStr } from '../../src/dates';
import { cents, type Txn } from '../../src/model';
import { CashbookView, VIEW_TYPE_CASHBOOK } from '../../src/ui/view';
import { flush, LEDGER, makeHost, q } from './helpers';

const DAY = todayStr();
const MONTH = monthOf(DAY);
const PATH = 'Cashbook/' + LEDGER + '/' + MONTH + '.md';

function txn(over: Partial<Txn> = {}): Txn {
	return { day: DAY, time: '12:01', category: '餐饮', amount: cents(-1486), note: '午餐', ...over };
}

async function seed(store: CashbookStore): Promise<void> {
	await store.addTxn(LEDGER, txn());
	await store.addTxn(LEDGER, txn({ time: '08:27', category: '交通', amount: cents(-1880), note: '' }));
	await store.addTxn(LEDGER, txn({ time: '09:00', category: '工资', amount: cents(2), note: '红包' }));
}

async function makeView(host: CashbookHost): Promise<CashbookView> {
	const view = new CashbookView(new MockLeaf() as unknown as WorkspaceLeaf, host);
	document.body.appendChild(view.containerEl);
	await view.onOpen();
	return view;
}

afterEach(() => {
	document.body.innerHTML = '';
});

describe('CashbookView: stats home', () => {
	it('exposes the pinned view type', () => {
		expect(VIEW_TYPE_CASHBOOK).toBe('cashbook-view');
	});

	it('renders income / expense / balance totals for the current month', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		expect(view.getViewType()).toBe(VIEW_TYPE_CASHBOOK);
		expect(view.containerEl.hasAttribute('data-cb-view')).toBe(true);
		expect(q(view.containerEl, '[data-cb-total="income"]').textContent).toBe('0.02');
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('33.66');
		expect(q(view.containerEl, '[data-cb-total="balance"]').textContent).toBe('-33.64');
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(MONTH);
		expect(q(view.containerEl, '[data-cb-tab="stats"]').classList.contains('is-active')).toBe(true);
	});

	it('lists category bars sorted desc with percentages and a donut', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		const bars = [...view.containerEl.querySelectorAll('[data-cb-bar]')];
		expect(bars.map((b) => b.getAttribute('data-cb-bar'))).toEqual(['交通', '餐饮']);
		expect(q(view.containerEl, '[data-cb-bar="交通"]').textContent).toContain('55.85%');
		expect(q(view.containerEl, '[data-cb-bar="交通"]').textContent).toContain('18.80');
		expect(view.containerEl.querySelectorAll('svg.cb-donut circle').length).toBe(2);
	});

	it('compose toggle switches to the income breakdown', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-compose="income"]').click();
		await flush();
		expect([...view.containerEl.querySelectorAll('[data-cb-bar]')].map((b) => b.getAttribute('data-cb-bar'))).toEqual(['工资']);
		expect(q(view.containerEl, '[data-cb-bar="工资"]').textContent).toContain('100.00%');
	});

	it('clicking a category bar opens the detail tab filtered by it', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-bar="餐饮"]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-tab="detail"]').classList.contains('is-active')).toBe(true);
		const filter = q(view.containerEl, '[data-cb-filter]') as HTMLSelectElement;
		expect(filter.selectedOptions[0].textContent).toBe('餐饮');
		const rows = view.containerEl.querySelectorAll('[data-cb-txn]');
		expect(rows).toHaveLength(1);
		expect(rows[0].textContent).toContain('-14.86');
	});

	it('collapses id / zh / en aliases into one bar and one filter', async () => {
		const { host, store } = makeHost();
		await store.addTxn(LEDGER, txn({ category: '餐饮', amount: cents(-1000), note: '' }));
		await store.addTxn(LEDGER, txn({ category: 'food', amount: cents(-2000), time: '13:00', note: '' }));
		await store.addTxn(LEDGER, txn({ category: 'Food', amount: cents(-3000), time: '14:00', note: '' }));
		await store.addTxn(LEDGER, txn({ category: '交通', amount: cents(-500), time: '09:00', note: '' }));
		const view = await makeView(host);

		const bars = [...view.containerEl.querySelectorAll('[data-cb-bar]')];
		expect(bars.map((b) => b.getAttribute('data-cb-bar'))).toEqual(['餐饮', '交通']);
		expect(q(view.containerEl, '[data-cb-bar="餐饮"]').textContent).toContain('92.31%');
		expect(q(view.containerEl, '[data-cb-bar="餐饮"]').textContent).toContain('60.00');
		expect(view.containerEl.querySelectorAll('svg.cb-donut circle').length).toBe(2);

		q(view.containerEl, '[data-cb-bar="餐饮"]').click();
		await flush();
		const filter = q(view.containerEl, '[data-cb-filter]') as HTMLSelectElement;
		expect([...filter.options].filter((o) => o.textContent === '餐饮')).toHaveLength(1);
		expect(view.containerEl.querySelectorAll('[data-cb-txn]')).toHaveLength(3);
	});

	it('shows unregistered categories as their raw name with a tag icon', async () => {
		const { host, store } = makeHost();
		await store.addTxn(LEDGER, txn({ category: '咖啡', amount: cents(-990), note: '' }));
		const view = await makeView(host);
		const bar = q(view.containerEl, '[data-cb-bar="咖啡"]');
		expect(q(bar, '.cb-bar-name').textContent).toBe('咖啡');
		expect(q(bar, '.cb-bar-icon').getAttribute('data-icon')).toBe('tag');
	});

	it('keeps adjacent donut segments distinguishable past five categories', async () => {
		const { host, store } = makeHost();
		const names = ['餐饮', '交通', '服饰', '购物', '教育', '娱乐', '运动'];
		for (const [i, name] of names.entries()) {
			await store.addTxn(LEDGER, txn({ category: name, amount: cents(-100 * (i + 1)), note: '' }));
		}
		const view = await makeView(host);
		const opacities = [...view.containerEl.querySelectorAll('svg.cb-donut circle')].map((c) =>
			c.getAttribute('stroke-opacity'),
		);
		expect(opacities).toHaveLength(7);
		for (let i = 1; i < opacities.length; i++) {
			expect(opacities[i]).not.toBe(opacities[i - 1]);
		}
	});

	it('shows an empty state for a month without records', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		expect(q(view.containerEl, '.cb-empty').textContent).toBe('本月暂无记录');
	});
});

describe('CashbookView: detail tab', () => {
	it('groups by day with weekday and per-day totals, rows sorted by time desc', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const otherDay = MONTH + (DAY.endsWith('-01') ? '-02' : '-01');
		await store.addTxn(LEDGER, txn({ day: otherDay, time: '10:00', amount: cents(-500), note: '旧账' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		const days = [...view.containerEl.querySelectorAll('[data-cb-day]')];
		expect(days.map((d) => d.getAttribute('data-cb-day'))).toEqual([DAY, otherDay].sort().reverse());
		const todayGroup = q(view.containerEl, '[data-cb-day="' + DAY + '"]');
		expect(todayGroup.textContent).toContain('今天');
		expect(todayGroup.textContent).toContain('出 33.66');
		expect(todayGroup.textContent).toContain('入 0.02');

		const rows = [...todayGroup.querySelectorAll('[data-cb-txn]')];
		expect(rows).toHaveLength(3);
		expect(rows[0].textContent).toContain('12:01 | 午餐');
		expect(rows[0].textContent).toContain('-14.86');
		expect(rows[1].textContent).toContain('+0.02');
		expect(rows[2].textContent).toContain('08:27');
		expect(q(rows[0], '.cb-txn-icon').getAttribute('data-icon')).toBe('utensils');
	});

	it('row click opens the add modal prefilled with the txn and its location', async () => {
		const { host, store, openAddModal } = makeHost();
		await seed(store);
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		q(view.containerEl, '[data-cb-txn]').click();
		expect(openAddModal).toHaveBeenCalledWith({
			...txn(),
			loc: { file: PATH, day: DAY, index: 0 },
		});
	});

	it('category filter narrows rows and includes unregistered names', async () => {
		const { host, store } = makeHost();
		await seed(store);
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		const filter = q(view.containerEl, '[data-cb-filter]') as HTMLSelectElement;
		expect([...filter.options].map((o) => o.value)).toContain('咖啡');

		filter.value = '咖啡';
		filter.dispatchEvent(new Event('change'));
		await flush();
		const rows = view.containerEl.querySelectorAll('[data-cb-txn]');
		expect(rows).toHaveLength(1);
		expect(q(rows[0], '.cb-txn-icon').getAttribute('data-icon')).toBe('tag');
		expect(rows[0].textContent).toContain('咖啡');

		filter.value = '';
		filter.dispatchEvent(new Event('change'));
		await flush();
		expect(view.containerEl.querySelectorAll('[data-cb-txn]')).toHaveLength(4);
	});

	it('groups filter options under expense / income optgroups', async () => {
		const { host, store } = makeHost();
		await seed(store);
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ time: '', category: '外快', amount: cents(1200), note: '' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		const filter = q(view.containerEl, '[data-cb-filter]') as HTMLSelectElement;
		const groups = [...filter.querySelectorAll('optgroup')];
		expect(groups.map((g) => g.label)).toEqual(['支出', '收入']);

		const groupOf = (value: string): string => {
			const opt = [...filter.options].find((o) => o.value === value);
			if (!opt) throw new Error('Missing option: ' + value);
			return (opt.parentElement as HTMLOptGroupElement).label;
		};
		expect(groupOf('food')).toBe('支出');
		expect(groupOf('salary')).toBe('收入');
		expect(groupOf('咖啡')).toBe('支出');
		expect(groupOf('外快')).toBe('收入');

		expect(filter.options[0].value).toBe('');
		expect(filter.options[0].parentElement).toBe(filter);
		// ids present in both kinds (transfer / other) still collapse to one option.
		expect([...filter.options].filter((o) => o.value === 'transfer')).toHaveLength(1);
		expect([...filter.options].filter((o) => o.value === 'other')).toHaveLength(1);
	});
});

describe('CashbookView: shell wiring', () => {
	it('re-renders on store changes and stops after close', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		await store.addTxn(LEDGER, txn({ category: '购物', amount: cents(-1000), note: '' }));
		await flush();
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('43.66');

		await view.onClose();
		await store.addTxn(LEDGER, txn({ category: '购物', amount: cents(-1000), note: '' }));
		await flush();
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('43.66');
	});

	it('refresh() redraws the current tab on demand', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);
		await view.onClose();
		await store.addTxn(LEDGER, txn({ category: '购物', amount: cents(-1000), note: '' }));
		await flush();
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('33.66');

		await view.refresh();
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('43.66');
	});

	it('month chevrons step between months and load their records', async () => {
		const { host, store } = makeHost();
		const prevMonth = shiftMonth(MONTH, -1);
		await store.addTxn(LEDGER, txn({ day: prevMonth + '-15', amount: cents(-500), note: '' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-prev]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(prevMonth);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('5.00');

		q(view.containerEl, '[data-cb-month-next]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(MONTH);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('0.00');
	});

	it('rapid chevron taps each step a month', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		const prev = q(view.containerEl, '[data-cb-month-prev]');
		prev.click();
		prev.click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(shiftMonth(MONTH, -2));
	});

	it('ledger switch persists settings, resets the filter and refreshes', async () => {
		const { host, store, settings, saveSettings } = makeHost();
		settings.ledgers.push('旅行');
		await store.addTxn('旅行', txn({ amount: cents(-700), note: '' }));
		const view = await makeView(host);
		const refreshAll = vi.fn(() => {
			void view.refresh();
		});
		host.refreshAll = refreshAll;

		const ledgerEl = q(view.containerEl, '[data-cb-ledger]') as HTMLSelectElement;
		ledgerEl.value = '旅行';
		ledgerEl.dispatchEvent(new Event('change'));
		await flush();
		expect(settings.activeLedger).toBe('旅行');
		expect(saveSettings).toHaveBeenCalled();
		expect(refreshAll).toHaveBeenCalled();
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('7.00');
	});

	it('ignores a ledger change event with a value outside settings.ledgers', async () => {
		const { host, saveSettings, refreshAll } = makeHost();
		const view = await makeView(host);

		const ledgerEl = q(view.containerEl, '[data-cb-ledger]') as HTMLSelectElement;
		ledgerEl.value = '不存在的账本';
		expect(ledgerEl.value).toBe('');
		ledgerEl.dispatchEvent(new Event('change'));
		await flush();
		expect(host.settings.activeLedger).toBe(LEDGER);
		expect(saveSettings).not.toHaveBeenCalled();
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('gear opens the plugin settings tab and fab opens the add modal', async () => {
		const { host, app, openAddModal } = makeHost();
		const open = vi.spyOn(app.setting, 'open');
		const openTab = vi.spyOn(app.setting, 'openTabById');
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-settings]').click();
		expect(open).toHaveBeenCalled();
		expect(openTab).toHaveBeenCalledWith('cashbook');

		q(view.containerEl, '[data-cb-add]').click();
		expect(openAddModal).toHaveBeenCalledWith();
	});
});

describe('CashbookView: month picker', () => {
	const YEAR = Number(MONTH.slice(0, 4));

	it('clicking the month label opens a popover with a year row and 12 months', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		const popover = q(view.containerEl, '[data-cb-month-popover]');
		expect(q(popover, '.cb-picker-year-num').textContent).toBe(String(YEAR));
		const cells = [...popover.querySelectorAll('[data-cb-picker-month]')];
		expect(cells.map((c) => c.textContent)).toEqual([
			'1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月',
		]);
		const active = cells.filter((c) => c.classList.contains('is-active'));
		expect(active).toHaveLength(1);
		expect(active[0].getAttribute('data-cb-picker-month')).toBe(String(Number(MONTH.slice(5, 7))));
	});

	it('year chevrons step the picker year without touching the displayed month', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		q(view.containerEl, '[data-cb-picker-prev-year]').click();
		expect(q(view.containerEl, '.cb-picker-year-num').textContent).toBe(String(YEAR - 1));
		expect(view.containerEl.querySelectorAll('[data-cb-picker-month].is-active')).toHaveLength(0);
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(MONTH);

		q(view.containerEl, '[data-cb-picker-next-year]').click();
		expect(q(view.containerEl, '.cb-picker-year-num').textContent).toBe(String(YEAR));
		expect(view.containerEl.querySelectorAll('[data-cb-picker-month].is-active')).toHaveLength(1);
	});

	it('picking a month updates the label, reloads via store.getMonth and closes the popover', async () => {
		const { host, store } = makeHost();
		const target = YEAR + '-01';
		await store.addTxn(LEDGER, txn({ day: target + '-15', amount: cents(-500), note: '' }));
		const view = await makeView(host);
		const getMonth = vi.spyOn(store, 'getMonth');

		q(view.containerEl, '[data-cb-month-pick]').click();
		q(view.containerEl, '[data-cb-picker-month="1"]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(target);
		expect(getMonth).toHaveBeenCalledWith(LEDGER, target);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('5.00');
		expect(view.containerEl.querySelector('[data-cb-month-popover]')).toBeNull();
	});

	it('picking a month in another year loads that month', async () => {
		const { host, store } = makeHost();
		const target = YEAR - 1 + '-03';
		await store.addTxn(LEDGER, txn({ day: target + '-15', amount: cents(-700), note: '' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		q(view.containerEl, '[data-cb-picker-prev-year]').click();
		q(view.containerEl, '[data-cb-picker-month="3"]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(target);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('7.00');
		expect(view.containerEl.querySelector('[data-cb-month-popover]')).toBeNull();
	});

	it('Escape closes the popover', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
		expect(view.containerEl.querySelector('[data-cb-month-popover]')).toBeNull();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toBe(MONTH);
	});

	it('an outside click closes the popover', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
		expect(view.containerEl.querySelector('[data-cb-month-popover]')).toBeNull();
	});
});
