import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp, Modal as MockModal } from './mocks/obsidian';
import CashbookPlugin from '../src/main';
import { cents, kindOf, resolveCategory, type CashbookSettings } from '../src/model';
import { defaultSettings, presetCategories, DEFAULT_LEDGER } from '../src/presets';
import { isValidDay, isValidMonth, monthOf, shiftMonth, todayStr, weekdayName } from '../src/dates';
import { formatAmount, formatSigned, parseAmount } from '../src/data/amount';

describe('scaffold: presets', () => {
	it('seeds 12 expense and 5 income presets per ledger', () => {
		const cats = presetCategories();
		expect(cats.filter((c) => c.kind === 'expense')).toHaveLength(12);
		expect(cats.filter((c) => c.kind === 'income')).toHaveLength(5);
		const s = defaultSettings();
		expect(s.ledgers).toEqual([DEFAULT_LEDGER]);
		expect(s.categories[DEFAULT_LEDGER]).toHaveLength(17);
	});

	it('resolves categories by id, zh name, and en name', () => {
		const cats = presetCategories();
		expect(resolveCategory('餐饮', cats)?.id).toBe('food');
		expect(resolveCategory('Food', cats)?.id).toBe('food');
		expect(resolveCategory('food', cats)?.id).toBe('food');
		expect(resolveCategory('咖啡', cats)).toBeNull();
	});
});

describe('scaffold: dates', () => {
	it('validates days and months', () => {
		expect(isValidDay('2026-02-29')).toBe(false);
		expect(isValidDay('2024-02-29')).toBe(true);
		expect(isValidMonth('2026-13')).toBe(false);
		expect(isValidMonth('2026-12')).toBe(true);
	});

	it('shifts months across year boundaries', () => {
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
		expect(shiftMonth('2026-01', -1)).toBe('2025-12');
		expect(monthOf(todayStr(new Date(2026, 11, 4)))).toBe('2026-12');
	});

	it('names weekdays in both locales', () => {
		expect(weekdayName('2026-12-04', 'zh')).toBe('周五');
		expect(weekdayName('2026-12-04', 'en')).toBe('Fri');
	});
});

describe('scaffold: amount', () => {
	it('parses decimals into cents without float drift', () => {
		expect(parseAmount('14.86')).toBe(cents(1486));
		expect(parseAmount('-0.1')).toBe(cents(-10));
		expect(parseAmount('8000')).toBe(cents(800000));
		expect(parseAmount('1.234')).toBeNull();
		expect(parseAmount('abc')).toBeNull();
		expect(parseAmount('')).toBeNull();
	});

	it('accepts comma-grouped thousands and rejects malformed grouping', () => {
		expect(parseAmount('1,000')).toBe(cents(100000));
		expect(parseAmount('-12,345.67')).toBe(cents(-1234567));
		expect(parseAmount('1,000,000')).toBe(cents(100000000));
		expect(parseAmount('1,00')).toBeNull();
		expect(parseAmount('1,0000')).toBeNull();
		expect(parseAmount(',100')).toBeNull();
		expect(parseAmount('1000,000')).toBeNull();
	});

	it('formats with two decimals and sign', () => {
		expect(formatAmount(cents(1486))).toBe('14.86');
		expect(formatAmount(cents(5))).toBe('0.05');
		expect(formatSigned(cents(-1486))).toBe('-14.86');
		expect(formatSigned(cents(2))).toBe('+0.02');
	});

	it('derives kind from sign', () => {
		expect(kindOf(cents(-1))).toBe('expense');
		expect(kindOf(cents(1))).toBe('income');
	});
});

async function loadWith(data: unknown): Promise<CashbookSettings> {
	const plugin = makePlugin();
	await plugin.saveData(data);
	await plugin.loadSettings();
	return plugin.settings;
}

/** tsc sees obsidian's real Plugin(app, manifest) constructor; the mock ignores the manifest. */
function makePlugin(): CashbookPlugin {
	return new CashbookPlugin(new MockApp() as unknown as App, {
		id: 'cashbook',
		name: 'Cashbook',
		version: '0.1.0',
		minAppVersion: '1.7.2',
		description: 'test',
		author: 'test',
	});
}

describe('scaffold: loadSettings boundary', () => {
	it('falls back to defaults for null data', async () => {
		expect(await loadWith(null)).toEqual(defaultSettings());
	});

	it('keeps a valid saved settings object unchanged', async () => {
		const saved = defaultSettings();
		saved.locale = 'en';
		saved.expenseColor = '#123456';
		expect(await loadWith(saved)).toEqual(saved);
	});

	it('never throws on a sync-conflicted shape and falls back field by field', async () => {
		const settings = await loadWith({
			rootDir: '',
			ledgers: [],
			activeLedger: 7,
			categories: null,
			expenseColor: 42,
			incomeColor: {},
			locale: 'fr',
		});
		expect(settings).toEqual(defaultSettings());
	});

	it('never throws when loadData itself rejects', async () => {
		const plugin = makePlugin();
		vi.spyOn(plugin, 'loadData').mockRejectedValue(new Error('conflicted copy'));
		await expect(plugin.loadSettings()).resolves.toBeUndefined();
		expect(plugin.settings).toEqual(defaultSettings());
	});

	it('filters ledgers to non-empty strings and seeds their registries', async () => {
		const settings = await loadWith({ ledgers: ['旅行', 3, '', '   ', null] });
		expect(settings.ledgers).toEqual(['旅行']);
		expect(settings.activeLedger).toBe('旅行');
		expect(settings.categories['旅行']).toEqual(presetCategories());
	});

	it('falls back to default ledgers when the field is not an array', async () => {
		const settings = await loadWith({ ledgers: '默认账本' });
		expect(settings.ledgers).toEqual([DEFAULT_LEDGER]);
		expect(settings.activeLedger).toBe(DEFAULT_LEDGER);
	});

	it('reseeds presets when a ledger registry is not an array', async () => {
		const settings = await loadWith({ categories: { [DEFAULT_LEDGER]: 'corrupt' } });
		expect(settings.categories[DEFAULT_LEDGER]).toEqual(presetCategories());
	});

	it('drops malformed category entries but keeps well-formed ones', async () => {
		const good = presetCategories()[0];
		const settings = await loadWith({
			categories: { [DEFAULT_LEDGER]: [good, null, { id: 1 }, 'x', { ...good, kind: 'bogus' }] },
		});
		expect(settings.categories[DEFAULT_LEDGER]).toEqual([good]);
	});

	it('reseeds presets when the registry array is empty or categories is an array', async () => {
		const empty = await loadWith({ categories: { [DEFAULT_LEDGER]: [] } });
		expect(empty.categories[DEFAULT_LEDGER]).toEqual(presetCategories());
		const array = await loadWith({ categories: [presetCategories()] });
		expect(array.categories[DEFAULT_LEDGER]).toEqual(presetCategories());
	});

	it('repairs an activeLedger that is not in the ledger list', async () => {
		const settings = await loadWith({ ledgers: ['甲', '乙'], activeLedger: '丙' });
		expect(settings.activeLedger).toBe('甲');
	});

	it('keeps valid locale and colors, rejects bad ones', async () => {
		const good = await loadWith({ locale: 'zh', expenseColor: '#000000', incomeColor: '#ffffff' });
		expect(good.locale).toBe('zh');
		expect(good.expenseColor).toBe('#000000');
		expect(good.incomeColor).toBe('#ffffff');
		const bad = await loadWith({ locale: 'ZH', expenseColor: '', incomeColor: 0 });
		expect(bad.locale).toBe('auto');
		expect(bad.expenseColor).toBe(defaultSettings().expenseColor);
		expect(bad.incomeColor).toBe(defaultSettings().incomeColor);
	});
});

describe('scaffold: refreshAll wiring', () => {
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
