import { describe, expect, it } from 'vitest';
import { parseMonth, serializeTxnLine } from '../../src/data/codec';
import { cents, resolveCategory } from '../../src/model';
import { presetCategories } from '../../src/presets';
import { txn } from './helpers';

const FILE = 'Cashbook/默认账本/2026-12.md';
const MONTH = '2026-12';

const SAMPLE = [
	'## 2026-12-04',
	'',
	'- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐',
	'- [category:: 咖啡] [amount:: -9.9]',
	'',
	'## 2026-12-05',
	'',
	'- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资',
	'',
].join('\n');

describe('parseMonth', () => {
	it('parses the design sample with day-local indices', () => {
		const txns = parseMonth(SAMPLE, FILE, MONTH);
		expect(txns).toHaveLength(3);
		expect(txns[0]).toEqual({
			day: '2026-12-04',
			time: '12:01',
			category: '餐饮',
			amount: cents(-1486),
			note: '小湘厨现炒简餐',
			loc: { file: FILE, day: '2026-12-04', index: 0 },
		});
		expect(txns[1]).toEqual({
			day: '2026-12-04',
			time: '',
			category: '咖啡',
			amount: cents(-990),
			note: '',
			loc: { file: FILE, day: '2026-12-04', index: 1 },
		});
		expect(txns[2].amount).toBe(cents(800000));
		expect(txns[2].loc).toEqual({ file: FILE, day: '2026-12-05', index: 0 });
	});

	it('accepts a hand-changed amount', () => {
		const txns = parseMonth(SAMPLE.replace('-14.86', '-20'), FILE, MONTH);
		expect(txns[0].amount).toBe(cents(-2000));
	});

	it('accepts a hand-added line without time', () => {
		const text = '## 2026-12-04\n- [category:: 交通] [amount:: -3]\n';
		const txns = parseMonth(text, FILE, MONTH);
		expect(txns[0].time).toBe('');
		expect(txns[0].amount).toBe(cents(-300));
	});

	it('keeps unregistered category names as written', () => {
		const txns = parseMonth(SAMPLE, FILE, MONTH);
		expect(txns[1].category).toBe('咖啡');
		expect(resolveCategory('咖啡', presetCategories())).toBeNull();
	});

	it('takes only the date prefix of a day heading', () => {
		const text = '## 2026-12-04 周五\n- [category:: 餐饮] [amount:: -10] x\n';
		expect(parseMonth(text, FILE, MONTH)[0].day).toBe('2026-12-04');
	});

	it('accepts any field order, * bullets, and keeps unknown fields in the note', () => {
		const text = '## 2026-12-04\n* [amount:: +5] [category:: 其他] 退款 [foo:: bar]\n';
		const t = parseMonth(text, FILE, MONTH)[0];
		expect(t.amount).toBe(cents(500));
		expect(t.category).toBe('其他');
		expect(t.note).toBe('退款 [foo:: bar]');
	});

	it('ignores prose, malformed lines, and txn-like lines outside day headings', () => {
		const text = [
			'---',
			'tags: [cashbook]',
			'---',
			'',
			'# 2026年12月',
			'',
			'- [category:: 餐饮] [amount:: -5] 标题外的行',
			'',
			'## 2026-12-04',
			'',
			'今天和朋友吃饭',
			'- 普通清单项',
			'- [category:: 餐饮] 缺金额',
			'- [amount:: -5] 缺分类',
			'- [category:: 餐饮] [amount:: abc] 坏金额',
			'- [category:: 餐饮] [amount:: -10] 真交易',
			'',
			'## 2026-12-05',
			'- [category:: 工资] [amount:: 100] y',
			'',
		].join('\n');
		const txns = parseMonth(text, FILE, MONTH);
		expect(txns.map((t) => t.note)).toEqual(['真交易', 'y']);
		expect(txns[0].loc.index).toBe(0);
	});

	it('ignores day headings of another month: the file name is authoritative', () => {
		const text =
			'## 2026-11-30\n- [category:: 餐饮] [amount:: -1] x\n\n## 2026-12-01\n- [category:: 餐饮] [amount:: -2] y\n';
		const txns = parseMonth(text, FILE, MONTH);
		expect(txns).toHaveLength(1);
		expect(txns[0].day).toBe('2026-12-01');
	});

	it('returns [] for empty text', () => {
		expect(parseMonth('', FILE, MONTH)).toEqual([]);
	});
});

describe('serializeTxnLine', () => {
	it('writes time, category, signed amount, note in canonical order', () => {
		expect(serializeTxnLine(txn())).toBe(
			'- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐',
		);
	});

	it('omits empty time and note, and writes income unsigned', () => {
		expect(serializeTxnLine(txn({ time: '', note: '' }))).toBe(
			'- [category:: 餐饮] [amount:: -14.86]',
		);
		expect(
			serializeTxnLine(txn({ time: '09:00', category: '工资', amount: cents(800000), note: '12月工资' })),
		).toBe('- [time:: 09:00] [category:: 工资] [amount:: 8000.00] 12月工资');
	});

	it('round-trips through parseMonth', () => {
		for (const t of [
			txn(),
			txn({ time: '', note: '' }),
			txn({ amount: cents(800000), category: '工资', note: '12月工资' }),
			txn({ category: '咖啡', note: '报销 [foo:: bar]' }),
		]) {
			const text = '## ' + t.day + '\n' + serializeTxnLine(t) + '\n';
			const parsed = parseMonth(text, FILE, MONTH)[0];
			expect({ ...parsed, loc: undefined }).toEqual({ ...t, loc: undefined });
		}
	});
});
