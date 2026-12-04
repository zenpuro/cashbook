import { describe, expect, it } from 'vitest';
import { cents, kindOf, resolveCategory } from '../src/model';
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
