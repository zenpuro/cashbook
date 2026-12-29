import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import { Modal as MockModal, Platform, WorkspaceLeaf as MockLeaf } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { CashbookStore } from '../../src/data/store';
import { monthLabel, monthOf, todayStr } from '../../src/dates';
import { cents, type Txn } from '../../src/model';
import { CashbookView, VIEW_TYPE_CASHBOOK } from '../../src/ui/view';
import { closeSheets, flush, LEDGER, makeHost, q } from './helpers';

// The mock Modal never mounts to document; capture sheets so tests can drive their DOM.
const sheets: MockModal[] = [];
vi.spyOn(MockModal.prototype, 'open').mockImplementation(function (this: MockModal) {
	sheets.push(this);
	document.body.appendChild(this.containerEl);
	this.onOpen();
});

function lastSheet(): MockModal {
	const sheet = sheets.at(-1);
	if (!sheet) throw new Error('no sheet was opened');
	return sheet;
}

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
	closeSheets(sheets);
	vi.useRealTimers();
	Platform.isMobile = false;
	for (const sheet of sheets) sheet.close();
	document.body.innerHTML = '';
	sheets.length = 0;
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
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(MONTH, 'zh'));
		expect(q(view.containerEl, '[data-cb-tab="stats"]').classList.contains('is-active')).toBe(true);
	});

	it('lists category bars sorted desc, percentages on donut callouts', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		const bars = [...view.containerEl.querySelectorAll('[data-cb-bar]')];
		expect(bars.map((b) => b.getAttribute('data-cb-bar'))).toEqual(['交通', '餐饮']);
		expect(q(view.containerEl, '[data-cb-bar="交通"]').textContent).toContain('18.80');
		expect(q(view.containerEl, '[data-cb-bar="交通"]').textContent).not.toContain('55.85%');
		expect(q(view.containerEl, '[data-cb-callout="交通"]').textContent).toBe('交通 55.85%');
		expect(q(view.containerEl, '[data-cb-callout="餐饮"]').textContent).toBe('餐饮 44.15%');
		expect(view.containerEl.querySelectorAll('svg.cb-donut circle').length).toBe(2);
	});

	it('compose toggle switches to the income breakdown', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-compose="income"]').click();
		await flush();
		expect([...view.containerEl.querySelectorAll('[data-cb-bar]')].map((b) => b.getAttribute('data-cb-bar'))).toEqual(['工资']);
		expect(q(view.containerEl, '[data-cb-callout="工资"]').textContent).toBe('工资 100.00%');
	});

	it('clicking a category bar opens the detail tab filtered by it', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-bar="餐饮"]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-tab="detail"]').classList.contains('is-active')).toBe(true);
		expect(q(view.containerEl, '[data-cb-filter]').textContent).toContain('餐饮');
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
		expect(q(view.containerEl, '[data-cb-callout="餐饮"]').textContent).toBe('餐饮 92.31%');
		expect(q(view.containerEl, '[data-cb-bar="餐饮"]').textContent).toContain('60.00');
		expect(view.containerEl.querySelectorAll('svg.cb-donut circle').length).toBe(2);

		q(view.containerEl, '[data-cb-bar="餐饮"]').click();
		await flush();
		q(view.containerEl, '[data-cb-filter]').click();
		const sheet = lastSheet();
		expect([...sheet.contentEl.querySelectorAll('[data-cb-filter-option]')].filter((c) => c.textContent === '餐饮')).toHaveLength(1);
		q(sheet.modalEl, '.modal-close-button').click();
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
		const strokes = [...view.containerEl.querySelectorAll('svg.cb-donut circle')].map((c) =>
			c.getAttribute('stroke'),
		);
		expect(strokes).toHaveLength(7);
		for (let i = 1; i < strokes.length; i++) {
			expect(strokes[i]).not.toBe(strokes[i - 1]);
		}
	});

	it('shows one empty state with a way to add instead of zero cards and dead charts', async () => {
		const { host, openAddModal } = makeHost();
		const view = await makeView(host);
		expect(q(view.containerEl, '.cb-empty-text').textContent).toBe('本月暂无记录');
		expect(view.containerEl.querySelector('[data-cb-total]')).toBeNull();
		expect(view.containerEl.querySelector('.cb-compose')).toBeNull();
		q(view.containerEl, '[data-cb-empty-add]').click();
		expect(openAddModal).toHaveBeenCalledWith();
	});

	it('hides the compose toggle and picks the only populated kind automatically', async () => {
		const { host, store } = makeHost();
		await store.addTxn(LEDGER, txn({ category: '餐饮', amount: cents(-1000), note: '' }));
		const view = await makeView(host);
		expect(view.containerEl.querySelector('[data-cb-compose]')).toBeNull();
		expect(q(view.containerEl, '.cb-section-title').textContent).toBe('支出构成');

		const incomeHost = makeHost();
		await incomeHost.store.addTxn(LEDGER, txn({ category: '工资', amount: cents(8000), note: '' }));
		const incomeView = await makeView(incomeHost.host);
		expect(incomeView.containerEl.querySelector('[data-cb-compose]')).toBeNull();
		expect(q(incomeView.containerEl, '.cb-section-title').textContent).toBe('收入构成');
		expect(q(incomeView.containerEl, '[data-cb-bar="工资"]')).toBeTruthy();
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
		expect(todayGroup.textContent).toContain('支出 33.66');
		expect(todayGroup.textContent).toContain('收入 0.02');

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
		q(view.containerEl, '[data-cb-filter]').click();
		q(lastSheet().contentEl, '[data-cb-filter-option="咖啡"]').click();
		await flush();
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(q(view.containerEl, '[data-cb-filter]').textContent).toContain('咖啡');
		const rows = view.containerEl.querySelectorAll('[data-cb-txn]');
		expect(rows).toHaveLength(1);
		expect(q(rows[0], '.cb-txn-icon').getAttribute('data-icon')).toBe('tag');
		expect(rows[0].textContent).toContain('咖啡');

		q(view.containerEl, '[data-cb-filter]').click();
		q(lastSheet().contentEl, '[data-cb-filter-option=""]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-filter]').textContent).toContain('全部分类');
		expect(view.containerEl.querySelectorAll('[data-cb-txn]')).toHaveLength(4);
	});

	it('groups filter chips under expense / income labels', async () => {
		const { host, store } = makeHost();
		await seed(store);
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ time: '', category: '外快', amount: cents(1200), note: '' }));
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		q(view.containerEl, '[data-cb-filter]').click();
		const sheet = lastSheet();
		expect(q(sheet.contentEl, '.cb-sheet-title').textContent).toBe('请选择分类');
		expect([...sheet.contentEl.querySelectorAll('.cb-filter-group')].map((g) => g.textContent)).toEqual(['支出', '收入']);

		const groupOf = (key: string): string => {
			const chip = q(sheet.contentEl, '[data-cb-filter-option="' + key + '"]');
			const grid = chip.parentElement as HTMLElement;
			return (grid.previousElementSibling as HTMLElement).textContent ?? '';
		};
		expect(groupOf('food')).toBe('支出');
		expect(groupOf('salary')).toBe('收入');
		expect(groupOf('咖啡')).toBe('支出');
		expect(groupOf('外快')).toBe('收入');

		const all = q(sheet.contentEl, '[data-cb-filter-option=""]');
		expect(all.textContent).toBe('全部分类');
		expect(all.classList.contains('is-active')).toBe(true);
		expect(all.parentElement?.previousElementSibling).toBeNull();
	});

	it('only offers categories that occur this month', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		q(view.containerEl, '[data-cb-filter]').click();
		const sheet = lastSheet();
		expect(sheet.contentEl.querySelector('[data-cb-filter-option="food"]')).toBeTruthy();
		expect(sheet.contentEl.querySelector('[data-cb-filter-option="shopping"]')).toBeNull();
	});

	it('collapses a category id used in both expense and income into one chip', async () => {
		const { host, store } = makeHost();
		await seed(store);
		await store.addTxn(LEDGER, txn({ time: '', category: '转账', amount: cents(-100), note: '' }));
		await store.addTxn(LEDGER, txn({ time: '', category: '转账', amount: cents(100), note: '' }));
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		q(view.containerEl, '[data-cb-filter]').click();
		const sheet = lastSheet();
		expect(sheet.contentEl.querySelectorAll('[data-cb-filter-option="transfer"]')).toHaveLength(1);
	});

	it('clears a stale filter when its last row is gone', async () => {
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-bar="餐饮"]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-filter]').textContent).toContain('餐饮');

		const target = (await store.getMonth(LEDGER, MONTH)).find((x) => x.category === '餐饮');
		if (!target) throw new Error('missing seed txn');
		await store.removeTxn(LEDGER, target.loc);
		await flush();
		expect(q(view.containerEl, '[data-cb-filter]').textContent).toContain('全部分类');
		expect(view.containerEl.querySelectorAll('[data-cb-txn]')).toHaveLength(2);
	});
});

describe('CashbookView: empty detail', () => {
	it('shows the shared empty state without a dead filter or zero summary', async () => {
		const { host, openAddModal } = makeHost();
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-tab="detail"]').click();
		await flush();
		expect(view.containerEl.querySelector('[data-cb-filter]')).toBeNull();
		expect(view.containerEl.querySelector('[data-cb-ds]')).toBeNull();
		expect(q(view.containerEl, '.cb-empty-text').textContent).toBe('本月暂无记录');
		q(view.containerEl, '[data-cb-empty-add]').click();
		expect(openAddModal).toHaveBeenCalledWith();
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

	it('places the tab bar between the top bar and the page', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		const tabbar = q(view.containerEl, '.cb-tabbar');
		expect(tabbar.previousElementSibling?.classList.contains('cb-topbar')).toBe(true);
		expect(tabbar.nextElementSibling?.classList.contains('cb-page')).toBe(true);
	});

	it('lifts the FAB above the mobile navbar and re-measures on resize', async () => {
		const { host } = makeHost();
		const navbar = document.body.createDiv('mobile-navbar');
		let top = window.innerHeight - 84;
		navbar.getBoundingClientRect = () => ({ top, height: 52 }) as unknown as DOMRect;
		const view = await makeView(host);
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('84px');

		top = window.innerHeight - 80;
		window.dispatchEvent(new Event('resize'));
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('80px');
	});

	it('re-measures the bottom inset on visualViewport resize and stops after unload', async () => {
		const viewport = new EventTarget();
		Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
		try {
			const { host } = makeHost();
			const navbar = document.body.createDiv('mobile-navbar');
			let top = window.innerHeight - 84;
			navbar.getBoundingClientRect = () => ({ top, height: 52 }) as unknown as DOMRect;
			const view = await makeView(host);
			expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('84px');

			top = window.innerHeight - 120;
			viewport.dispatchEvent(new Event('resize'));
			expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('120px');

			view.unload();
			top = window.innerHeight - 40;
			viewport.dispatchEvent(new Event('resize'));
			expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('120px');
		} finally {
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});

	it('ignores a hidden navbar and takes the deepest visible bar', async () => {
		const { host } = makeHost();
		const navbar = document.body.createDiv('mobile-navbar');
		navbar.getBoundingClientRect = () => ({ top: 0, height: 0 }) as unknown as DOMRect;
		const toolbar = document.body.createDiv('mobile-toolbar');
		toolbar.getBoundingClientRect = () => ({ top: window.innerHeight - 40, height: 40 }) as unknown as DOMRect;
		const view = await makeView(host);
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('40px');
	});

	it('keeps a zero bottom inset when no mobile bar exists', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('0px');
	});

	it('observes a mobile bar that mounts after the view opened', async () => {
		Platform.isMobile = true;
		const { host } = makeHost();
		const view = await makeView(host);
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('0px');
		const navbar = document.body.createDiv('mobile-navbar');
		navbar.getBoundingClientRect = () => ({ top: window.innerHeight - 84, height: 52 }) as unknown as DOMRect;
		await flush();
		expect(view.containerEl.style.getPropertyValue('--cb-bottom-inset')).toBe('84px');
		await view.onClose();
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

describe('CashbookView: desktop month grid', () => {
	const YEAR = Number(MONTH.slice(0, 4));

	it('renders the month label button, not a native month input', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		const label = q(view.containerEl, '[data-cb-month]');
		expect(label.tagName).toBe('BUTTON');
		expect(label.hasAttribute('data-cb-month-pick')).toBe(true);
		expect(label.textContent).toContain(monthLabel(MONTH, 'zh'));
		expect(view.containerEl.querySelector('[data-cb-month-select]')).toBeNull();
		expect(view.containerEl.querySelector('input[type="month"]')).toBeNull();
	});

	it('opens a month-only grid on the view year with next capped', async () => {
		const { host } = makeHost();
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		expect(q(sheet.contentEl, '.cb-sheet-title').textContent).toBe('选择月份');
		expect(q(sheet.contentEl, '.cb-cal-title').textContent).toBe(YEAR + '年');
		expect(sheet.contentEl.querySelector('[data-cb-day-cell]')).toBeNull();
		expect(sheet.contentEl.querySelector('[data-cb-picker-year-col]')).toBeNull();
		const cells = [...sheet.contentEl.querySelectorAll('[data-cb-month-cell]')];
		expect(cells.map((c) => c.textContent)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1 + '月'));
		expect(q(sheet.contentEl, '.cb-month-cell.is-active').getAttribute('data-cb-month-cell')).toBe(MONTH);
		expect((q(sheet.contentEl, '[data-cb-cal-next]') as HTMLButtonElement).disabled).toBe(true);
	});

	it('picking a month sets the view month and reloads', async () => {
		const { host, store } = makeHost();
		const target = YEAR - 1 + '-03';
		await store.addTxn(LEDGER, txn({ day: target + '-15', amount: cents(-700), note: '' }));
		const view = await makeView(host);
		const getMonth = vi.spyOn(store, 'getMonth');

		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		q(sheet.contentEl, '[data-cb-cal-prev]').click();
		expect(q(sheet.contentEl, '.cb-cal-title').textContent).toBe(YEAR - 1 + '年');
		expect((q(sheet.contentEl, '[data-cb-cal-next]') as HTMLButtonElement).disabled).toBe(false);
		q(sheet.contentEl, '[data-cb-month-cell="' + target + '"]').click();
		await flush();
		expect(getMonth).toHaveBeenCalledWith(LEDGER, target);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('7.00');
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(target, 'zh'));
		expect(sheet.contentEl.childNodes).toHaveLength(0);

		// Reopening shows the view month, not today's month.
		q(view.containerEl, '[data-cb-month-pick]').click();
		expect(q(lastSheet().contentEl, '.cb-cal-title').textContent).toBe(YEAR - 1 + '年');
		expect(q(lastSheet().contentEl, '.cb-month-cell.is-active').getAttribute('data-cb-month-cell')).toBe(target);
	});

	it('caps at the current month mid-year and floors at 2000', async () => {
		vi.useFakeTimers({ now: new Date('2026-05-15T12:00:00') });
		try {
			const { host } = makeHost();
			const view = await makeView(host);
			expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel('2026-05', 'zh'));
			q(view.containerEl, '[data-cb-month-pick]').click();
			const sheet = lastSheet();
			const next = q(sheet.contentEl, '[data-cb-cal-next]') as HTMLButtonElement;
			const prev = q(sheet.contentEl, '[data-cb-cal-prev]') as HTMLButtonElement;
			expect(next.disabled).toBe(true);
			expect((q(sheet.contentEl, '[data-cb-month-cell="2026-06"]') as HTMLButtonElement).disabled).toBe(true);
			expect((q(sheet.contentEl, '[data-cb-month-cell="2026-05"]') as HTMLButtonElement).disabled).toBe(false);

			prev.click();
			expect(q(sheet.contentEl, '.cb-cal-title').textContent).toBe('2025年');
			expect(next.disabled).toBe(false);
			expect([...sheet.contentEl.querySelectorAll('[data-cb-month-cell]')].every((c) => !(c as HTMLButtonElement).disabled)).toBe(true);

			while (!prev.disabled) prev.click();
			expect(q(sheet.contentEl, '.cb-cal-title').textContent).toBe('2000年');
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('CashbookView: donut layout', () => {
	it('desktop: no center text, callouts capped at six with leader lines', async () => {
		const { host, store } = makeHost();
		const names = ['餐饮', '交通', '服饰', '购物', '教育', '娱乐', '运动'];
		for (const [i, name] of names.entries()) {
			await store.addTxn(LEDGER, txn({ category: name, amount: cents(-100 * (i + 1)), note: '' }));
		}
		const view = await makeView(host);
		expect(view.containerEl.querySelector('.cb-donut-total')).toBeNull();
		expect(view.containerEl.querySelector('.cb-donut-label')).toBeNull();
		const callouts = [...view.containerEl.querySelectorAll('[data-cb-callout]')];
		expect(callouts).toHaveLength(6);
		expect(view.containerEl.querySelectorAll('.cb-donut-callout-line')).toHaveLength(6);
		expect(q(view.containerEl, '.cb-donut').classList.contains('cb-donut-wide')).toBe(true);
	});

	it('disperses dense callouts across both sides in arc order', async () => {
		const { host, store } = makeHost();
		const amounts: Array<[string, number]> = [
			['购物', 2963],
			['餐饮', 275],
			['交通', 198],
			['服饰', 61],
			['通讯', 19],
		];
		for (const [category, amount] of amounts) {
			await store.addTxn(LEDGER, txn({ category, amount: cents(-amount), note: '' }));
		}
		const view = await makeView(host);
		const callout = (name: string) => q(view.containerEl, `[data-cb-callout="${name}"]`);
		expect(callout('购物').textContent).toBe('购物 84.27%');
		expect(callout('餐饮').textContent).toBe('餐饮 7.82%');
		expect(callout('交通').textContent).toBe('交通 5.63%');
		expect(callout('服饰').textContent).toBe('服饰 1.73%');
		expect(callout('通讯').textContent).toBe('通讯 0.54%');
		expect(callout('服饰').getAttribute('x')).toBe('27');
		expect(callout('服饰').getAttribute('y')).toBe('3.5');
		expect(callout('交通').getAttribute('y')).toBe('10.5');
		expect(callout('餐饮').getAttribute('y')).toBe('17.5');
		expect(callout('通讯').getAttribute('x')).toBe('81');
		expect(callout('通讯').getAttribute('y')).toBe('3.5');
		expect(callout('购物').getAttribute('x')).toBe('81');
		expect(callout('购物').getAttribute('y')).toBe('42.5');
	});

	it('keeps dense callouts bounded, spaced >= 7, capped at six with matching leaders', async () => {
		const { host, store } = makeHost();
		const amounts: Array<[string, number]> = [
			['购物', 8400],
			['餐饮', 780],
			['交通', 560],
			['服饰', 175],
			['通讯', 55],
			['教育', 20],
			['娱乐', 10],
		];
		for (const [category, amount] of amounts) {
			await store.addTxn(LEDGER, txn({ category, amount: cents(-amount), note: '' }));
		}
		const view = await makeView(host);
		const callouts = [...view.containerEl.querySelectorAll<SVGTextElement>('[data-cb-callout]')];
		expect(callouts).toHaveLength(6);
		expect(view.containerEl.querySelectorAll('.cb-donut-callout-line')).toHaveLength(callouts.length);
		const sides = new Map<string, number[]>();
		for (const el of callouts) {
			const x = Number(el.getAttribute('x'));
			const y = Number(el.getAttribute('y'));
			expect(y).toBeGreaterThanOrEqual(3.5);
			expect(y).toBeLessThanOrEqual(42.5);
			const key = x < 54 ? 'left' : 'right';
			sides.set(key, [...(sides.get(key) ?? []), y]);
		}
		expect(sides.get('left')).toHaveLength(3);
		expect(sides.get('right')).toHaveLength(3);
		for (const ys of sides.values()) {
			ys.sort((a, b) => a - b);
			for (let i = 1; i < ys.length; i++) {
				expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(7);
			}
		}
	});

	it('mobile: same callout layout as desktop, no center text or bar percentages', async () => {
		Platform.isMobile = true;
		const { host, store } = makeHost();
		await seed(store);
		const view = await makeView(host);
		expect(view.containerEl.querySelector('.cb-donut-total')).toBeNull();
		expect(view.containerEl.querySelector('.cb-donut-label')).toBeNull();
		expect(q(view.containerEl, '.cb-donut').classList.contains('cb-donut-wide')).toBe(true);
		expect(q(view.containerEl, '[data-cb-callout="交通"]').textContent).toBe('交通 55.85%');
		expect(view.containerEl.querySelector('.cb-bar-pct')).toBeNull();
	});
});

describe('CashbookView: month picker sheet', () => {
	const YEAR = Number(MONTH.slice(0, 4));
	const MONTH_NUM = Number(MONTH.slice(5, 7));

	beforeEach(() => {
		Platform.isMobile = true;
	});

	it('clicking the month label opens a wheel initialized to the displayed month', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		expect(sheet.modalEl.classList.contains('cb-sheet')).toBe(true);
		expect(sheet.modalEl.querySelector('[data-cb-sheet-close]')).toBeNull();
		expect(q(sheet.modalEl, '.modal-close-button')).toBeTruthy();
		const yearCol = q(sheet.contentEl, '[data-cb-picker-year-col]');
		const monthCol = q(sheet.contentEl, '[data-cb-picker-month-col]');
		expect(yearCol.scrollTop).toBe((YEAR - 2000) * 44);
		expect(monthCol.scrollTop).toBe((MONTH_NUM - 1) * 44);
		expect(q(yearCol, '.cb-wheel-item.is-active').textContent).toBe(YEAR + '年');
		expect(q(monthCol, '.cb-wheel-item.is-active').getAttribute('data-cb-picker-month')).toBe(String(MONTH_NUM));
		expect(yearCol.querySelector('[data-cb-picker-year="2000"]')).toBeTruthy();
		expect(yearCol.querySelector('[data-cb-picker-year="' + (YEAR + 1) + '"]')).toBeNull();
		expect([...monthCol.querySelectorAll('[data-cb-picker-month]')].map((c) => c.textContent)).toEqual(
			Array.from({ length: MONTH_NUM }, (_, i) => i + 1 + '月'),
		);
	});

	it('rebuilds the month column on year scroll and clamps the selection', async () => {
		// A mid-year "today" so truncation actually happens whatever the real date is.
		vi.useFakeTimers({ now: new Date('2026-05-15T12:00:00') });
		const { host } = makeHost();
		const view = await makeView(host);
		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		const yearCol = q(sheet.contentEl, '[data-cb-picker-year-col]');
		const monthCol = q(sheet.contentEl, '[data-cb-picker-month-col]');
		expect(monthCol.querySelectorAll('[data-cb-picker-month]')).toHaveLength(5);

		yearCol.scrollTop = (2025 - 2000) * 44;
		yearCol.dispatchEvent(new Event('scroll'));
		expect(monthCol.querySelectorAll('[data-cb-picker-month]')).toHaveLength(12);

		monthCol.scrollTop = 11 * 44;
		monthCol.dispatchEvent(new Event('scroll'));
		yearCol.scrollTop = (2026 - 2000) * 44;
		yearCol.dispatchEvent(new Event('scroll'));
		expect(monthCol.querySelectorAll('[data-cb-picker-month]')).toHaveLength(5);
		expect(monthCol.scrollTop).toBe(4 * 44);
		expect(q(monthCol, '.cb-wheel-item.is-active').getAttribute('data-cb-picker-month')).toBe('5');

		vi.useRealTimers();
		q(sheet.contentEl, '[data-cb-picker-confirm]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel('2026-05', 'zh'));
	});

	it('clicking a year item rebuilds the month column without future months', async () => {
		vi.useFakeTimers({ now: new Date('2026-05-15T12:00:00') });
		try {
			const { host } = makeHost();
			const view = await makeView(host);
			q(view.containerEl, '[data-cb-month-pick]').click();
			const sheet = lastSheet();
			const monthCol = q(sheet.contentEl, '[data-cb-picker-month-col]');

			q(sheet.contentEl, '[data-cb-picker-year="2025"]').click();
			expect(monthCol.querySelectorAll('[data-cb-picker-month]')).toHaveLength(12);
			q(sheet.contentEl, '[data-cb-picker-year="2026"]').click();
			expect(monthCol.querySelectorAll('[data-cb-picker-month]')).toHaveLength(5);
			expect(monthCol.querySelector('[data-cb-picker-month="6"]')).toBeNull();
		} finally {
			vi.useRealTimers();
		}
	});

	it('confirm reads both wheel positions, reloads via store.getMonth and closes', async () => {
		const { host, store } = makeHost();
		const target = YEAR - 1 + '-03';
		await store.addTxn(LEDGER, txn({ day: target + '-15', amount: cents(-700), note: '' }));
		const view = await makeView(host);
		const getMonth = vi.spyOn(store, 'getMonth');

		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		q(sheet.contentEl, '[data-cb-picker-year-col]').scrollTop = (YEAR - 1 - 2000) * 44;
		q(sheet.contentEl, '[data-cb-picker-month-col]').scrollTop = 2 * 44;
		q(sheet.contentEl, '[data-cb-picker-confirm]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(target, 'zh'));
		expect(getMonth).toHaveBeenCalledWith(LEDGER, target);
		expect(q(view.containerEl, '[data-cb-total="expense"]').textContent).toBe('7.00');
		expect(sheet.contentEl.childNodes).toHaveLength(0);
		expect(sheet.modalEl.classList.contains('cb-sheet')).toBe(false);
	});

	it('clicking a wheel item scrolls its column to that item', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		// A past year always offers all 12 months, whatever today's month is.
		q(sheet.contentEl, '[data-cb-picker-year="' + (YEAR - 1) + '"]').click();
		q(sheet.contentEl, '[data-cb-picker-month="3"]').click();
		const monthCol = q(sheet.contentEl, '[data-cb-picker-month-col]');
		expect(monthCol.scrollTop).toBe(2 * 44);
		expect(q(monthCol, '.cb-wheel-item.is-active').getAttribute('data-cb-picker-month')).toBe('3');
		q(sheet.contentEl, '[data-cb-picker-confirm]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(YEAR - 1 + '-03', 'zh'));
	});

	it('clamps out-of-range wheel positions to the current year and month', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		const sheet = lastSheet();
		q(sheet.contentEl, '[data-cb-picker-year-col]').scrollTop = 999999;
		q(sheet.contentEl, '[data-cb-picker-month-col]').scrollTop = 999999;
		q(sheet.contentEl, '[data-cb-picker-confirm]').click();
		await flush();
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(MONTH, 'zh'));
	});

	it('cancel and the close button dismiss without changing the month', async () => {
		const { host } = makeHost();
		const view = await makeView(host);

		q(view.containerEl, '[data-cb-month-pick]').click();
		q(lastSheet().contentEl, '[data-cb-picker-cancel]').click();
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(MONTH, 'zh'));

		q(view.containerEl, '[data-cb-month-pick]').click();
		q(lastSheet().modalEl, '.modal-close-button').click();
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(q(view.containerEl, '[data-cb-month]').textContent).toContain(monthLabel(MONTH, 'zh'));
	});
});
