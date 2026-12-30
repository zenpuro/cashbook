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
const parse = (text: string) => parseMonth(text, FILE, MONTH);

describe('parseMonth', () => {
	it('parses the design sample with day-local indices', () => {
		const txns = parse(SAMPLE);
		expect(txns).toEqual([
			{ day: '2026-12-04', time: '12:01', category: '餐饮', amount: cents(-1486), note: '小湘厨现炒简餐', loc: { file: FILE, day: '2026-12-04', index: 0 } },
			{ day: '2026-12-04', time: '', category: '咖啡', amount: cents(-990), note: '', loc: { file: FILE, day: '2026-12-04', index: 1 } },
			{ day: '2026-12-05', time: '09:00', category: '工资', amount: cents(800000), note: '12月工资', loc: { file: FILE, day: '2026-12-05', index: 0 } },
		]);
	});

	it('accepts hand edits and unregistered categories', () => {
		expect(parse(SAMPLE.replace('-14.86', '-20'))[0].amount).toBe(cents(-2000));
		const text = '## 2026-12-04\n- [category:: 交通] [amount:: -3]\n';
		expect(parse(text)[0]).toMatchObject({ time: '', amount: cents(-300) });
		expect(parse(SAMPLE)[1].category).toBe('咖啡');
		expect(resolveCategory('咖啡', presetCategories())).toBeNull();
	});

	it('accepts a date-prefixed heading, any field order, and * bullets', () => {
		const text = '## 2026-12-04 周五\n* [amount:: +5] [category:: 其他] 退款 [foo:: bar]\n';
		expect(parse(text)[0]).toMatchObject({ day: '2026-12-04', amount: cents(500), category: '其他', note: '退款 [foo:: bar]' });
	});

	it('ignores prose, malformed lines, and txn-like lines outside day headings', () => {
		const text = [
			'---', 'tags: [cashbook]', '---', '', '# 2026年12月', '',
			'- [category:: 餐饮] [amount:: -5] 标题外的行', '', '## 2026-12-04', '',
			'今天和朋友吃饭', '- 普通清单项', '- [category:: 餐饮] 缺金额', '- [amount:: -5] 缺分类',
			'- [category:: 餐饮] [amount:: abc] 坏金额', '- [category:: 餐饮] [amount:: -10] 真交易', '',
			'## 2026-12-05', '- [category:: 工资] [amount:: 100] y', '',
		].join('\n');
		const txns = parse(text);
		expect(txns.map((t) => t.note)).toEqual(['真交易', 'y']);
		expect(txns[0].loc.index).toBe(0);
	});

	it('ignores day headings of another month and returns [] for empty text', () => {
		const text = '## 2026-11-30\n- [category:: 餐饮] [amount:: -1] x\n\n## 2026-12-01\n- [category:: 餐饮] [amount:: -2] y\n';
		expect(parse(text).map((t) => t.day)).toEqual(['2026-12-01']);
		expect(parse('')).toEqual([]);
	});
});

describe('parseMonth field precedence', () => {
	it('first field match per key wins and duplicates stay in the note', () => {
		const amount = parse('## 2026-12-04\n- [category:: 餐饮] [amount:: -12.00] 中奖了 [amount:: 999]\n')[0];
		expect(amount).toMatchObject({ amount: cents(-1200), category: '餐饮', note: '中奖了 [amount:: 999]' });
		const dup = parse('## 2026-12-04\n- [time:: 08:00] [category:: 餐饮] [amount:: -1] [category:: 工资] [time:: 09:00]\n')[0];
		expect(dup).toMatchObject({ category: '餐饮', time: '08:00', note: '[category:: 工资] [time:: 09:00]' });
	});

	it('round-trips a note containing fake fields byte-for-byte', () => {
		const original = txn({ note: '报销 [amount:: 999] [category:: 工资]' });
		const serialized = serializeTxnLine(original);
		const parsed = parseMonth('## ' + original.day + '\n' + serialized + '\n', FILE, MONTH)[0];
		expect({ ...parsed, loc: undefined }).toEqual({ ...original, loc: undefined });
		expect(serializeTxnLine(parsed)).toBe(serialized);
	});
});

describe('parseMonth illegal and lenient lines', () => {
	it('ignores txn-like lines and day headings inside a code fence', () => {
		const text = ['## 2026-12-04', '', '- [category:: 餐饮] [amount:: -10] 真交易', '', '```md', '## 2026-12-05', '- [category:: 工资] [amount:: 999] 示例', '```', '', '- [category:: 交通] [amount:: -3] 地铁', ''].join('\n');
		const txns = parse(text);
		expect(txns.map((t) => t.note)).toEqual(['真交易', '地铁']);
		expect(txns.every((t) => t.day === '2026-12-04')).toBe(true);
		expect(parse('```\n## 2026-12-04\n- [category:: 餐饮] [amount:: -10] x\n```\n')).toEqual([]);
	});

	it.each(['- [ ] ', '- [x] ', '- [X] '])('refuses task checkbox lines: %j', (prefix) => {
		expect(parse('## 2026-12-04\n' + prefix + '买咖啡 [category:: 咖啡] [amount:: -9.9]\n')).toEqual([]);
	});

	it.each(['0', '0.00', '-0.00', '+0'])('does not parse zero amount: %j', (amt) => {
		expect(parse('## 2026-12-04\n- [category:: 餐饮] [amount:: ' + amt + '] x\n')).toEqual([]);
	});

	it('accepts comma amounts and normalizes unpadded headings', () => {
		expect(parse('## 2026-12-04\n- [category:: 工资] [amount:: 1,000] x\n')[0].amount).toBe(cents(100000));
		const t = parse('## 2026-12-4 周五\n- [category:: 餐饮] [amount:: -10] x\n')[0];
		expect([t.day, t.loc.day]).toEqual(['2026-12-04', '2026-12-04']);
	});
});

describe('serializeTxnLine', () => {
	it('writes canonical fields and omits empty time/note', () => {
		expect(serializeTxnLine(txn())).toBe('- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐');
		expect(serializeTxnLine(txn({ time: '', note: '' }))).toBe('- [category:: 餐饮] [amount:: -14.86]');
		expect(serializeTxnLine(txn({ time: '09:00', category: '工资', amount: cents(800000), note: '12月工资' }))).toBe(
			'- [time:: 09:00] [category:: 工资] [amount:: 8000.00] 12月工资',
		);
	});

	it('round-trips through parseMonth', () => {
		for (const t of [txn(), txn({ time: '', note: '' }), txn({ amount: cents(800000), category: '工资', note: '12月工资' }), txn({ category: '咖啡', note: '报销 [foo:: bar]' })]) {
			const parsed = parseMonth('## ' + t.day + '\n' + serializeTxnLine(t) + '\n', FILE, MONTH)[0];
			expect({ ...parsed, loc: undefined }).toEqual({ ...t, loc: undefined });
		}
	});
});
