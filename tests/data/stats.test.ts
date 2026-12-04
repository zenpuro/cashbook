import { describe, expect, it } from 'vitest';
import { byCategory, groupByDay, summarize } from '../../src/data/stats';
import { cents } from '../../src/model';
import { presetCategories } from '../../src/presets';
import { located } from './helpers';

describe('summarize', () => {
	it('totals income and expense, with expense as a positive number', () => {
		const txns = [
			located({ amount: cents(800000), category: '工资' }),
			located({ amount: cents(-1486) }),
			located({ amount: cents(-990), category: '咖啡' }),
		];
		expect(summarize(txns)).toEqual({
			income: cents(800000),
			expense: cents(2476),
			balance: cents(797524),
		});
	});

	it('returns zeros for no txns', () => {
		expect(summarize([])).toEqual({ income: cents(0), expense: cents(0), balance: cents(0) });
	});
});

describe('byCategory', () => {
	const cats = presetCategories();

	it('filters by kind, merges names, totals positive, sorts descending', () => {
		const txns = [
			located({ amount: cents(-1486) }),
			located({ amount: cents(-300), category: '交通' }),
			located({ amount: cents(-990) }),
			located({ amount: cents(800000), category: '工资' }),
		];
		expect(byCategory(txns, 'expense', cats)).toEqual([
			{ key: 'food', name: '餐饮', total: cents(2476), count: 2 },
			{ key: 'transport', name: '交通', total: cents(300), count: 1 },
		]);
		expect(byCategory(txns, 'income', cats)).toEqual([
			{ key: 'salary', name: '工资', total: cents(800000), count: 1 },
		]);
	});

	it('collapses id / zh / en aliases of one category into a single group', () => {
		const txns = [
			located({ category: '餐饮', amount: cents(-1000) }),
			located({ category: 'food', amount: cents(-500) }, 1),
			located({ category: 'Food', amount: cents(-250) }, 2),
		];
		expect(byCategory(txns, 'expense', cats)).toEqual([
			{ key: 'food', name: '餐饮', total: cents(1750), count: 3 },
		]);
	});

	it('keeps unregistered category names verbatim as key and name', () => {
		expect(byCategory([located({ category: '咖啡', amount: cents(-990) })], 'expense', cats)).toEqual([
			{ key: '咖啡', name: '咖啡', total: cents(990), count: 1 },
		]);
	});

	it('groups unregistered names raw when the registry is empty', () => {
		expect(byCategory([located({ amount: cents(-1486) })], 'expense', [])).toEqual([
			{ key: '餐饮', name: '餐饮', total: cents(1486), count: 1 },
		]);
	});

	it('returns [] when no txn matches the kind', () => {
		expect(byCategory([located()], 'income', cats)).toEqual([]);
		expect(byCategory([], 'expense', cats)).toEqual([]);
	});
});

describe('groupByDay', () => {
	it('groups ascending by day with per-day totals, keeping file order within a day', () => {
		const first = located({ day: '2026-12-05', amount: cents(10000), category: '工资' });
		const second = located({ day: '2026-12-04' });
		const third = located({ day: '2026-12-04', amount: cents(500), category: '红包' }, 1);
		expect(groupByDay([first, second, third])).toEqual([
			{
				day: '2026-12-04',
				txns: [second, third],
				income: cents(500),
				expense: cents(1486),
			},
			{
				day: '2026-12-05',
				txns: [first],
				income: cents(10000),
				expense: cents(0),
			},
		]);
	});

	it('returns [] for no txns', () => {
		expect(groupByDay([])).toEqual([]);
	});
});
