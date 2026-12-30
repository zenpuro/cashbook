import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp, Modal as MockModal } from './mocks/obsidian';
import CashbookPlugin from '../src/main';
import { cents, kindOf, resolveCategory, type CashbookSettings } from '../src/model';
import { defaultSettings, presetCategories, DEFAULT_LEDGER } from '../src/presets';
import { isValidDay, isValidMonth, monthOf, shiftMonth, todayStr, weekdayName } from '../src/dates';
import { formatAmount, formatSigned, parseAmount } from '../src/data/amount';

describe('scaffold: presets and dates', () => {
	it('seeds 12 expense and 5 income presets per ledger', () => {
		const cats = presetCategories();
		expect([cats.filter((c) => c.kind === 'expense').length, cats.filter((c) => c.kind === 'income').length]).toEqual([12, 5]);
		const s = defaultSettings();
		expect(s.ledgers).toEqual([DEFAULT_LEDGER]);
		expect(s.categories[DEFAULT_LEDGER]).toHaveLength(17);
	});

	it('resolves categories by id, zh name, and en name', () => {
		const cats = presetCategories();
		for (const name of ['餐饮', 'Food', 'food']) expect(resolveCategory(name, cats)?.id).toBe('food');
		expect(resolveCategory('咖啡', cats)).toBeNull();
	});

	it('validates days and months, shifts across years, names weekdays', () => {
		expect([isValidDay('2026-02-29'), isValidDay('2024-02-29'), isValidMonth('2026-13'), isValidMonth('2026-12')]).toEqual([
			false, true, false, true,
		]);
		expect([shiftMonth('2026-12', 1), shiftMonth('2026-01', -1), monthOf(todayStr(new Date(2026, 11, 4)))]).toEqual([
			'2027-01', '2025-12', '2026-12',
		]);
		expect([weekdayName('2026-12-04', 'zh'), weekdayName('2026-12-04', 'en')]).toEqual(['周五', 'Fri']);
	});
});

describe('scaffold: amount', () => {
	it('parses decimals without float drift and rejects invalid forms', () => {
		const good: Array<[string, number]> = [['14.86', 1486], ['-0.1', -10], ['8000', 800000], ['1,000', 100000], ['-12,345.67', -1234567], ['1,000,000', 100000000]];
		for (const [raw, want] of good) expect(parseAmount(raw)).toBe(cents(want));
		for (const raw of ['1.234', 'abc', '', '1,00', '1,0000', ',100', '1000,000']) expect(parseAmount(raw), raw).toBeNull();
	});

	it('formats with two decimals and sign, and derives kind from sign', () => {
		expect([formatAmount(cents(1486)), formatAmount(cents(5)), formatSigned(cents(-1486)), formatSigned(cents(2))]).toEqual([
			'14.86', '0.05', '-14.86', '+0.02',
		]);
		expect([kindOf(cents(-1)), kindOf(cents(1))]).toEqual(['expense', 'income']);
	});
});

/** tsc sees obsidian's real Plugin(app, manifest) constructor; the mock ignores the manifest. */
function makePlugin(): CashbookPlugin {
	return new CashbookPlugin(new MockApp() as unknown as App, {
		id: 'cashbook', name: 'Cashbook', version: '0.1.0', minAppVersion: '1.7.2', description: 'test', author: 'test',
	});
}

async function loadWith(data: unknown): Promise<CashbookSettings> {
	const plugin = makePlugin();
	await plugin.saveData(data);
	await plugin.loadSettings();
	return plugin.settings;
}

describe('scaffold: loadSettings boundary', () => {
	it('falls back to defaults for null data and keeps a valid object', async () => {
		expect(await loadWith(null)).toEqual(defaultSettings());
		const saved = defaultSettings();
		saved.locale = 'en';
		saved.expenseColor = '#123456';
		expect(await loadWith(saved)).toEqual(saved);
	});

	it('falls back field by field for a sync-conflicted shape and rejected loadData', async () => {
		expect(await loadWith({
			rootDir: '', ledgers: [], activeLedger: 7, categories: null, expenseColor: 42, incomeColor: {}, locale: 'fr',
		})).toEqual(defaultSettings());
		const plugin = makePlugin();
		vi.spyOn(plugin, 'loadData').mockRejectedValue(new Error('conflicted copy'));
		await expect(plugin.loadSettings()).resolves.toBeUndefined();
		expect(plugin.settings).toEqual(defaultSettings());
	});

	it('filters ledgers, falls back to defaults, and seeds registries', async () => {
		const settings = await loadWith({ ledgers: ['旅行', 3, '', '   ', null] });
		expect(settings.ledgers).toEqual(['旅行']);
		expect(settings.activeLedger).toBe('旅行');
		expect(settings.categories['旅行']).toEqual(presetCategories());
		const fallback = await loadWith({ ledgers: '默认账本' });
		expect([fallback.ledgers, fallback.activeLedger]).toEqual([[DEFAULT_LEDGER], DEFAULT_LEDGER]);
	});

	it('repairs corrupt or empty registries and drops malformed categories', async () => {
		const good = presetCategories()[0];
		const cases: Array<[unknown, unknown]> = [
			[{ categories: { [DEFAULT_LEDGER]: 'corrupt' } }, presetCategories()],
			[{ categories: { [DEFAULT_LEDGER]: [] } }, presetCategories()],
			[{ categories: [presetCategories()] }, presetCategories()],
			[{ categories: { [DEFAULT_LEDGER]: [good, null, { id: 1 }, 'x', { ...good, kind: 'bogus' }] } }, [good]],
		];
		for (const [input, want] of cases) expect((await loadWith(input)).categories[DEFAULT_LEDGER]).toEqual(want);
	});

	it('repairs activeLedger and validates locale/colors', async () => {
		expect((await loadWith({ ledgers: ['甲', '乙'], activeLedger: '丙' })).activeLedger).toBe('甲');
		const good = await loadWith({ locale: 'zh', expenseColor: '#000000', incomeColor: '#ffffff' });
		expect([good.locale, good.expenseColor, good.incomeColor]).toEqual(['zh', '#000000', '#ffffff']);
		const bad = await loadWith({ locale: 'ZH', expenseColor: '', incomeColor: 0 });
		expect([bad.locale, bad.expenseColor, bad.incomeColor]).toEqual([
			'auto', defaultSettings().expenseColor, defaultSettings().incomeColor,
		]);
	});

	it('refreshAll makes an open add modal follow settings changes', async () => {
		const plugin = makePlugin();
		await plugin.loadSettings();
		const opened: MockModal[] = [];
		const open = vi.spyOn(MockModal.prototype, 'open').mockImplementation(function (this: MockModal) {
			opened.push(this);
			this.onOpen();
		});
		try {
			plugin.openAddModal();
			const modal = opened[0];
			expect(modal.containerEl.style.getPropertyValue('--cb-expense')).toBe('#F2994A');
			plugin.settings.expenseColor = '#123456';
			plugin.refreshAll();
			expect(modal.containerEl.style.getPropertyValue('--cb-expense')).toBe('#123456');
		} finally {
			open.mockRestore();
		}
	});
});
