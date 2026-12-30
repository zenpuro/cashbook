import { describe, expect, it } from 'vitest';
import {
	insertTxnLine,
	parseMonth,
	removeTxnLine,
	replaceCategoryName,
	replaceTxnLine,
	serializeTxnLine,
} from '../../src/data/codec';
import { cents, type Txn } from '../../src/model';
import { txn } from './helpers';

const FILE = 'Cashbook/默认账本/2026-12.md';
const MONTH = '2026-12';
const A = '- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐';
const B = '- [category:: 咖啡] [amount:: -9.9]';
const C = '- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资';
const BASE = '## 2026-12-04\n\n' + A + '\n' + B + '\n\n## 2026-12-05\n\n' + C + '\n';
const line = (over: Partial<Txn> = {}): string => serializeTxnLine(txn(over));
const ins = (text: string, over: Partial<Txn> = {}): string => insertTxnLine(text, txn(over));

describe('insertTxnLine', () => {
	it('appends to the end of an existing day, before the next heading', () => {
		const over = { time: '18:30', category: '交通', amount: cents(-300), note: '地铁' };
		expect(insertTxnLine(BASE, txn(over))).toBe(BASE.replace(B + '\n', B + '\n' + line(over) + '\n'));
	});

	it.each([
		['appends after prose at the end of the day block', '## 2026-12-04\n' + A + '\n今天心情不错\n', { note: '晚饭' }, (t: string) => t + line({ note: '晚饭' }) + '\n'],
		['inserts a missing day in ascending order with a blank separator', '## 2026-12-04\n- a\n\n## 2026-12-06\n- b\n', { day: '2026-12-05', note: 'new' }, () => '## 2026-12-04\n- a\n\n## 2026-12-05\n' + line({ day: '2026-12-05', note: 'new' }) + '\n\n## 2026-12-06\n- b\n'],
		['inserts a day before the first heading when it is the earliest', '## 2026-12-06\n- b\n', { note: 'new' }, () => '## 2026-12-04\n' + line({ note: 'new' }) + '\n\n## 2026-12-06\n- b\n'],
		['appends a new day at the end after existing content', BASE, { day: '2026-12-06', note: 'new' }, () => BASE + '\n## 2026-12-06\n' + line({ day: '2026-12-06', note: 'new' }) + '\n'],
		['inserts a new day before a trailing non-day section, never after it', '## 2026-12-04\n' + A + '\n\n## 备注\n随手记\n', { day: '2026-12-06', note: 'new' }, () => '## 2026-12-04\n' + A + '\n\n## 2026-12-06\n' + line({ day: '2026-12-06', note: 'new' }) + '\n\n## 备注\n随手记\n'],
		['inserts a new day before a trailing section even when no day exists yet', '# 十二月\n\n## 备注\n随手记\n', {}, () => '# 十二月\n\n## 2026-12-04\n' + line() + '\n\n## 备注\n随手记\n'],
		['inserts a new day after the last day block when a foreign-month heading follows', '## 2026-12-04\n' + A + '\n\n## 2027-01-01\n- x\n', { day: '2026-12-06', note: 'new' }, () => '## 2026-12-04\n' + A + '\n\n## 2026-12-06\n' + line({ day: '2026-12-06', note: 'new' }) + '\n\n## 2027-01-01\n- x\n'],
		['creates the file content from empty text', '', {}, () => '## 2026-12-04\n' + line() + '\n'],
		['treats a whitespace-only file as empty', '\n\n', {}, () => '## 2026-12-04\n' + line() + '\n'],
		['preserves frontmatter, H1, and prose byte-for-byte', '---\ntags: x\n---\n\n# 十二月\n\n随手记\n', {}, (t: string) => t + '\n## 2026-12-04\n' + line() + '\n'],
		['terminates a last line that has no newline', '## 2026-12-04\n' + A, { note: 'new' }, (t: string) => t + '\n' + line({ note: 'new' }) + '\n'],
		['uses CRLF for inserted lines in a CRLF file', '## 2026-12-04\r\n' + A + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n', { note: 'new' }, () => '## 2026-12-04\r\n' + A + '\r\n' + line({ note: 'new' }) + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n'],
	] as Array<[string, string, Partial<Txn>, (text: string) => string]>)('%s', (_name, text, over, want) => {
		expect(ins(text, over)).toBe(want(text));
	});

	it('edits an unpadded heading through replace and remove too', () => {
		const text = '## 2026-12-4\n' + A + '\n';
		expect(replaceTxnLine(text, MONTH, 0, txn({ note: '改' }))).toBe('## 2026-12-4\n' + line({ note: '改' }) + '\n');
		expect(ins(text, { note: '追加' })).toBe('## 2026-12-4\n' + A + '\n' + line({ note: '追加' }) + '\n');
		expect(removeTxnLine(text, MONTH, 0)).toBe('');
	});
});

describe('replaceTxnLine', () => {
	it('replaces only the target line', () => {
		const next = txn({ amount: cents(-2000), note: '改备注' });
		expect(replaceTxnLine(BASE, MONTH, 0, next)).toBe(BASE.replace(A, serializeTxnLine(next)));
	});
	it('addresses lines across days in month-wide file order', () => {
		const next = txn({ day: '2026-12-05', category: '工资', amount: cents(900000), note: '调整' });
		expect(replaceTxnLine(BASE, MONTH, 2, next)).toBe(BASE.replace(C, serializeTxnLine(next)));
	});
	it('returns the text unchanged for out-of-range index and keeps CRLF', () => {
		expect(replaceTxnLine(BASE, MONTH, 9, txn())).toBe(BASE);
		const text = '## 2026-12-04\r\n' + A + '\r\n';
		expect(replaceTxnLine(text, MONTH, 0, txn({ note: '改' }))).toBe('## 2026-12-04\r\n' + line({ note: '改' }) + '\r\n');
	});
});

describe('removeTxnLine', () => {
	it.each([
		['removes only the target line while the day keeps other txns', BASE, 1, BASE.replace(B + '\n', '')],
		['deletes the day heading and its separator when the last txn goes', '## 2026-12-04\n' + A + '\n\n## 2026-12-05\n' + C + '\n', 0, '## 2026-12-05\n' + C + '\n'],
		['empties the file when the last txn of the last day goes', '## 2026-12-04\n' + A + '\n', 0, ''],
		['keeps prose byte-for-byte when the heading goes', '## 2026-12-04\n\n今天心情不错\n' + A + '\n', 0, '今天心情不错\n'],
		['keeps a day heading that carries user text when the last txn goes', '## 2026-12-04 生日\n' + A + '\n', 0, '## 2026-12-04 生日\n'],
		['keeps an annotated heading together with its prose', '## 2026-12-04 生日\n\n蛋糕预订\n' + A + '\n\n## 2026-12-05\n' + C + '\n', 0, '## 2026-12-04 生日\n\n蛋糕预订\n\n## 2026-12-05\n' + C + '\n'],
		['keeps indented child lines of a removed txn', '## 2026-12-04\n' + A + '\n\t- 发票明细\n  附注\n' + B + '\n', 0, '## 2026-12-04\n\t- 发票明细\n  附注\n' + B + '\n'],
		['keeps indented child lines even when the bare day heading goes', '## 2026-12-04\n' + A + '\n\t- 发票明细\n', 0, '\t- 发票明细\n'],
		['returns the text unchanged for an out-of-range index', BASE, 9, BASE],
		['keeps CRLF intact', '## 2026-12-04\r\n' + A + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n', 0, '## 2026-12-05\r\n' + C + '\r\n'],
	] as Array<[string, string, number, string]>)('%s', (_name, text, index, want) => {
		expect(removeTxnLine(text, MONTH, index)).toBe(want);
	});
});

describe('surgical writes on a hand-edited file', () => {
	const TEXT = '---\ntags: x\n---\n\n# 十二月\n\n## 2026-12-04 周五\n\n今天和朋友吃饭\n' + A + '\n普通散文 [foo:: bar]\n\n## 2026-12-05\n' + C + '\n\n尾巴随笔\n';
	it('insert leaves every original byte in place', () => {
		const added = line({ note: '新增' });
		expect(insertTxnLine(TEXT, txn({ note: '新增' })).replace(added + '\n', '')).toBe(TEXT);
	});
	it('replace leaves every other byte in place', () => {
		const next = txn({ amount: cents(-100), note: '改' });
		expect(replaceTxnLine(TEXT, MONTH, 0, next).replace(serializeTxnLine(next), A)).toBe(TEXT);
	});
	it('remove takes only the txn line; the annotated heading survives', () => {
		expect(removeTxnLine(TEXT, MONTH, 0)).toBe(TEXT.replace(A + '\n', ''));
	});
});

describe('replaceCategoryName', () => {
	it('rewrites only the effective category field of matching txn lines', () => {
		const text = '---\ntitle: x\n---\n\n## 2026-12-04\n- [time:: 12:01] [category:: 咖啡] [amount:: -9.9] 拿铁\n普通散文 [category:: 咖啡] 不动\n- [category:: 咖啡] [amount:: -1] 假字段 [category:: 咖啡]\n- [category:: 餐饮] [amount:: -14.86] 午餐\n';
		const next = replaceCategoryName(text, MONTH, ['咖啡'], '茶');
		for (const part of [
			'- [time:: 12:01] [category:: 茶] [amount:: -9.9] 拿铁',
			'普通散文 [category:: 咖啡] 不动',
			'- [category:: 茶] [amount:: -1] 假字段 [category:: 咖啡]',
			'- [category:: 餐饮] [amount:: -14.86] 午餐',
		]) expect(next).toContain(part);
		expect(next.replace(/\[category:: 茶\]/g, '[category:: 咖啡]')).toBe(text);
	});

	it('matches aliases case-insensitively and keeps CRLF', () => {
		const text = '## 2026-12-04\r\n- [category:: Coffee] [amount:: -9] x\r\n';
		expect(replaceCategoryName(text, MONTH, ['coffee'], '茶')).toBe('## 2026-12-04\r\n- [category:: 茶] [amount:: -9] x\r\n');
	});

	it('leaves fenced and task lines untouched', () => {
		const text = '## 2026-12-04\n```\n- [category:: 咖啡] [amount:: -1]\n```\n- [ ] [category:: 咖啡] [amount:: -1]\n';
		expect(replaceCategoryName(text, MONTH, ['咖啡'], '茶')).toBe(text);
	});
});

describe('round-trip', () => {
	it('builds a file by repeated inserts and parses back the same txns in day order', () => {
		const list = [
			txn({ day: '2026-12-05', category: '工资', amount: cents(800000), note: '工资' }),
			txn(),
			txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }),
			txn({ day: '2026-12-06', note: '报销 [foo:: bar]' }),
		];
		const text = list.reduce(insertTxnLine, '');
		const strip = (t: (typeof list)[number]) => ({ ...t, loc: undefined });
		expect(parseMonth(text, FILE, MONTH).map(strip)).toEqual([list[1], list[2], list[0], list[3]].map(strip));
		expect(text.indexOf('## 2026-12-04')).toBeLessThan(text.indexOf('## 2026-12-05'));
		expect(text.indexOf('## 2026-12-05')).toBeLessThan(text.indexOf('## 2026-12-06'));
	});
});
