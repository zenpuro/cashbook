import { describe, expect, it } from 'vitest';
import {
	insertTxnLine,
	parseMonth,
	removeTxnLine,
	replaceCategoryName,
	replaceTxnLine,
	serializeTxnLine,
} from '../../src/data/codec';
import { cents } from '../../src/model';
import { txn } from './helpers';

const FILE = 'Cashbook/默认账本/2026-12.md';
const MONTH = '2026-12';

const A = '- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐';
const B = '- [category:: 咖啡] [amount:: -9.9]';
const C = '- [time:: 09:00] [category:: 工资] [amount:: 8000] 12月工资';
const BASE = '## 2026-12-04\n\n' + A + '\n' + B + '\n\n## 2026-12-05\n\n' + C + '\n';

describe('insertTxnLine', () => {
	it('appends to the end of an existing day, before the next heading', () => {
		const next = txn({ time: '18:30', category: '交通', amount: cents(-300), note: '地铁' });
		const line = serializeTxnLine(next);
		expect(insertTxnLine(BASE, next)).toBe(BASE.replace(B + '\n', B + '\n' + line + '\n'));
	});

	it('appends after prose at the end of the day block', () => {
		const text = '## 2026-12-04\n' + A + '\n今天心情不错\n';
		const next = txn({ note: '晚饭' });
		expect(insertTxnLine(text, next)).toBe(text + serializeTxnLine(next) + '\n');
	});

	it('inserts a missing day in ascending order with a blank separator', () => {
		const text = '## 2026-12-04\n- a\n\n## 2026-12-06\n- b\n';
		const next = txn({ day: '2026-12-05', note: 'new' });
		expect(insertTxnLine(text, next)).toBe(
			'## 2026-12-04\n- a\n\n## 2026-12-05\n' + serializeTxnLine(next) + '\n\n## 2026-12-06\n- b\n',
		);
	});

	it('inserts a day before the first heading when it is the earliest', () => {
		const text = '## 2026-12-06\n- b\n';
		const next = txn({ note: 'new' });
		expect(insertTxnLine(text, next)).toBe(
			'## 2026-12-04\n' + serializeTxnLine(next) + '\n\n## 2026-12-06\n- b\n',
		);
	});

	it('appends a new day at the end after existing content', () => {
		const next = txn({ day: '2026-12-06', note: 'new' });
		expect(insertTxnLine(BASE, next)).toBe(BASE + '\n## 2026-12-06\n' + serializeTxnLine(next) + '\n');
	});

	it('inserts a new day before a trailing non-day section, never after it', () => {
		const text = '## 2026-12-04\n' + A + '\n\n## 备注\n随手记\n';
		const next = txn({ day: '2026-12-06', note: 'new' });
		expect(insertTxnLine(text, next)).toBe(
			'## 2026-12-04\n' + A + '\n\n## 2026-12-06\n' + serializeTxnLine(next) + '\n\n## 备注\n随手记\n',
		);
	});

	it('inserts a new day before a trailing section even when no day exists yet', () => {
		const text = '# 十二月\n\n## 备注\n随手记\n';
		expect(insertTxnLine(text, txn())).toBe(
			'# 十二月\n\n## 2026-12-04\n' + serializeTxnLine(txn()) + '\n\n## 备注\n随手记\n',
		);
	});

	it('inserts a new day after the last day block when a foreign-month heading follows', () => {
		const text = '## 2026-12-04\n' + A + '\n\n## 2027-01-01\n- x\n';
		const next = txn({ day: '2026-12-06', note: 'new' });
		expect(insertTxnLine(text, next)).toBe(
			'## 2026-12-04\n' + A + '\n\n## 2026-12-06\n' + serializeTxnLine(next) + '\n\n## 2027-01-01\n- x\n',
		);
	});

	it('edits an unpadded day heading through its normalized day', () => {
		const text = '## 2026-12-4\n' + A + '\n';
		const next = txn({ note: '改' });
		expect(replaceTxnLine(text, MONTH, 0, next)).toBe('## 2026-12-4\n' + serializeTxnLine(next) + '\n');
		const added = txn({ note: '追加' });
		expect(insertTxnLine(text, added)).toBe('## 2026-12-4\n' + A + '\n' + serializeTxnLine(added) + '\n');
		expect(removeTxnLine(text, MONTH, 0)).toBe('');
	});

	it('creates the file content from empty text', () => {
		expect(insertTxnLine('', txn())).toBe('## 2026-12-04\n' + serializeTxnLine(txn()) + '\n');
	});

	it('treats a whitespace-only file as empty', () => {
		expect(insertTxnLine('\n\n', txn())).toBe('## 2026-12-04\n' + serializeTxnLine(txn()) + '\n');
	});

	it('preserves frontmatter, H1, and prose byte-for-byte', () => {
		const text = '---\ntags: x\n---\n\n# 十二月\n\n随手记\n';
		const result = insertTxnLine(text, txn());
		expect(result.startsWith(text)).toBe(true);
		expect(result).toBe(text + '\n## 2026-12-04\n' + serializeTxnLine(txn()) + '\n');
	});

	it('terminates a last line that has no newline', () => {
		const text = '## 2026-12-04\n' + A;
		const next = txn({ note: 'new' });
		expect(insertTxnLine(text, next)).toBe(text + '\n' + serializeTxnLine(next) + '\n');
	});

	it('uses CRLF for inserted lines in a CRLF file', () => {
		const text = '## 2026-12-04\r\n' + A + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n';
		const next = txn({ note: 'new' });
		expect(insertTxnLine(text, next)).toBe(
			'## 2026-12-04\r\n' + A + '\r\n' + serializeTxnLine(next) + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n',
		);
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

	it('returns the text unchanged for an out-of-range index', () => {
		expect(replaceTxnLine(BASE, MONTH, 9, txn())).toBe(BASE);
	});

	it('keeps the CRLF terminator of the replaced line', () => {
		const text = '## 2026-12-04\r\n' + A + '\r\n';
		const next = txn({ note: '改' });
		expect(replaceTxnLine(text, MONTH, 0, next)).toBe(
			'## 2026-12-04\r\n' + serializeTxnLine(next) + '\r\n',
		);
	});
});

describe('removeTxnLine', () => {
	it('removes only the target line while the day keeps other txns', () => {
		expect(removeTxnLine(BASE, MONTH, 1)).toBe(BASE.replace(B + '\n', ''));
	});

	it('deletes the day heading and its separator when the last txn goes', () => {
		const text = '## 2026-12-04\n' + A + '\n\n## 2026-12-05\n' + C + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('## 2026-12-05\n' + C + '\n');
	});

	it('empties the file when the last txn of the last day goes', () => {
		const text = '## 2026-12-04\n' + A + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('');
	});

	it('keeps prose byte-for-byte when the heading goes', () => {
		const text = '## 2026-12-04\n\n今天心情不错\n' + A + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('今天心情不错\n');
	});

	it('keeps a day heading that carries user text when the last txn goes', () => {
		const text = '## 2026-12-04 生日\n' + A + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('## 2026-12-04 生日\n');
	});

	it('keeps an annotated heading together with its prose', () => {
		const text = '## 2026-12-04 生日\n\n蛋糕预订\n' + A + '\n\n## 2026-12-05\n' + C + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('## 2026-12-04 生日\n\n蛋糕预订\n\n## 2026-12-05\n' + C + '\n');
	});

	it('keeps indented child lines of a removed txn', () => {
		const text = '## 2026-12-04\n' + A + '\n\t- 发票明细\n  附注\n' + B + '\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('## 2026-12-04\n\t- 发票明细\n  附注\n' + B + '\n');
	});

	it('keeps indented child lines even when the bare day heading goes', () => {
		const text = '## 2026-12-04\n' + A + '\n\t- 发票明细\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('\t- 发票明细\n');
	});

	it('returns the text unchanged for an out-of-range index', () => {
		expect(removeTxnLine(BASE, MONTH, 9)).toBe(BASE);
	});

	it('keeps CRLF intact', () => {
		const text = '## 2026-12-04\r\n' + A + '\r\n\r\n## 2026-12-05\r\n' + C + '\r\n';
		expect(removeTxnLine(text, MONTH, 0)).toBe('## 2026-12-05\r\n' + C + '\r\n');
	});
});

describe('surgical writes on a hand-edited file', () => {
	const TEXT =
		'---\ntags: x\n---\n\n# 十二月\n\n## 2026-12-04 周五\n\n今天和朋友吃饭\n' +
		A +
		'\n普通散文 [foo:: bar]\n\n## 2026-12-05\n' +
		C +
		'\n\n尾巴随笔\n';

	it('insert leaves every original byte in place', () => {
		const line = serializeTxnLine(txn({ note: '新增' }));
		const result = insertTxnLine(TEXT, txn({ note: '新增' }));
		expect(result.replace(line + '\n', '')).toBe(TEXT);
	});

	it('replace leaves every other byte in place', () => {
		const next = txn({ amount: cents(-100), note: '改' });
		const result = replaceTxnLine(TEXT, MONTH, 0, next);
		expect(result.replace(serializeTxnLine(next), A)).toBe(TEXT);
	});

	it('remove takes only the txn line; the annotated heading survives', () => {
		expect(removeTxnLine(TEXT, MONTH, 0)).toBe(TEXT.replace(A + '\n', ''));
	});
});

describe('replaceCategoryName', () => {
	it('rewrites only the effective category field of matching txn lines', () => {
		const text =
			'---\ntitle: x\n---\n\n## 2026-12-04\n' +
			'- [time:: 12:01] [category:: 咖啡] [amount:: -9.9] 拿铁\n' +
			'普通散文 [category:: 咖啡] 不动\n' +
			'- [category:: 咖啡] [amount:: -1] 假字段 [category:: 咖啡]\n' +
			'- [category:: 餐饮] [amount:: -14.86] 午餐\n';
		const next = replaceCategoryName(text, MONTH, ['咖啡'], '茶');
		expect(next).toContain('- [time:: 12:01] [category:: 茶] [amount:: -9.9] 拿铁');
		expect(next).toContain('普通散文 [category:: 咖啡] 不动');
		expect(next).toContain('- [category:: 茶] [amount:: -1] 假字段 [category:: 咖啡]');
		expect(next).toContain('- [category:: 餐饮] [amount:: -14.86] 午餐');
		expect(next.replace(/\[category:: 茶\]/g, '[category:: 咖啡]')).toBe(text);
	});

	it('matches aliases case-insensitively and keeps CRLF', () => {
		const text = '## 2026-12-04\r\n- [category:: Coffee] [amount:: -9] x\r\n';
		expect(replaceCategoryName(text, MONTH, ['coffee'], '茶')).toBe(
			'## 2026-12-04\r\n- [category:: 茶] [amount:: -9] x\r\n',
		);
	});

	it('leaves fenced and task lines untouched', () => {
		const text = '## 2026-12-04\n```\n- [category:: 咖啡] [amount:: -1]\n```\n- [ ] [category:: 咖啡] [amount:: -1]\n';
		expect(replaceCategoryName(text, MONTH, ['咖啡'], '茶')).toBe(text);
	});
});

describe('round-trip', () => {
	it('builds a file by repeated inserts and parses back the same txns in day order', () => {
		const t1 = txn({ day: '2026-12-05', category: '工资', amount: cents(800000), note: '工资' });
		const t2 = txn();
		const t3 = txn({ time: '', category: '咖啡', amount: cents(-990), note: '' });
		const t4 = txn({ day: '2026-12-06', note: '报销 [foo:: bar]' });
		const text = [t1, t2, t3, t4].reduce(insertTxnLine, '');
		const parsed = parseMonth(text, FILE, MONTH);
		expect(parsed.map((t) => ({ ...t, loc: undefined }))).toEqual(
			[t2, t3, t1, t4].map((t) => ({ ...t, loc: undefined })),
		);
		expect(text.indexOf('## 2026-12-04')).toBeLessThan(text.indexOf('## 2026-12-05'));
		expect(text.indexOf('## 2026-12-05')).toBeLessThan(text.indexOf('## 2026-12-06'));
	});
});
