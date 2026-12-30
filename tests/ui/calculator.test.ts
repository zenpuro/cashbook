import { describe, expect, it } from 'vitest';
import { cents } from '../../src/model';
import { describeExpression, evaluateExpression, type InputDisplay } from '../../src/ui/calculator';

const valid: Array<[string, number]> = [
	['0', 0], ['100', 10000], ['14.86', 1486], ['0.05', 5], ['.5', 50], ['12.', 1200],
	['0.1+0.2', 30], ['0.3-0.1', 20], ['1.005', 101], ['1.005+1.005', 201],
	['0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1', 100], ['2+3×4', 1400], ['2*3+4', 1000],
	['10-2-3', 500], ['10÷3', 333], ['10/4', 250], ['1÷3×3', 100], ['1.5×2', 300],
	['0.1×0.2', 2], ['6÷4', 150], ['1+2×3-4÷2', 500], ['−5', -500], ['-5+2', -300],
	['+3', 300], [' 1 + 2 ', 300], ['99999999.99', 9999999999],
];
const invalid = ['', ' ', 'abc', '1+', '1++2', '+', '-', '×3', '1..2', '1.2.3', '(1+2)', '1 2', '5÷0', '0÷0', '1+2÷0', '5/0×0', '999999999×999999999', '12元'];

describe('evaluateExpression', () => {
	for (const [expr, want] of valid) {
		it(`${expr} = ${want} cents`, () => expect(evaluateExpression(expr)).toBe(cents(want)));
	}
	for (const expr of invalid) {
		it(`rejects ${JSON.stringify(expr)}`, () => expect(evaluateExpression(expr)).toBeNull());
	}
});

type Row = [string, CentsOrNull, CentsOrNull, InputDisplay['pendingOp'], boolean, string, boolean];
type CentsOrNull = ReturnType<typeof cents> | null;
const rows: Row[] = [
	['', null, null, null, false, '', false],
	['12.5', cents(1250), cents(1250), null, false, '', false],
	['12+', null, cents(1200), 'add', false, '12 +', true],
	['12−', null, cents(1200), 'sub', false, '12 −', true],
	['12×', null, cents(1200), 'mul', false, '12 ×', true],
	['12÷', null, cents(1200), 'div', false, '12 ÷', true],
	['2+3×4', cents(1400), cents(1400), null, false, '2 + 3 × 4', true],
	['1+2×', null, cents(300), 'mul', false, '1 + 2 ×', true],
	['1+2+', null, cents(300), 'add', false, '1 + 2 +', true],
	['5÷0', null, null, null, true, '5 ÷ 0', true],
	['5÷0+', null, null, 'add', true, '5 ÷ 0 +', true],
	['5−5', cents(0), cents(0), null, false, '5 − 5', true],
	['0', cents(0), cents(0), null, false, '', false],
	['  1  +   2 ×  3 ', cents(700), cents(700), null, false, '1 + 2 × 3', true],
];

describe('describeExpression', () => {
	for (const [expr, value, preview, pendingOp, invalidFlag, tape, hasOp] of rows) {
		it(`describes ${JSON.stringify(expr)}`, () => {
			expect(describeExpression(expr)).toEqual({ value, preview, pendingOp, invalid: invalidFlag, tape, hasOp });
		});
	}
});
