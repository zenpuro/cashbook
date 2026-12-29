import { describe, expect, it } from 'vitest';
import { cents } from '../../src/model';
import { describeExpression, evaluateExpression, type InputDisplay } from '../../src/ui/calculator';

describe('evaluateExpression: valid expressions', () => {
	const cases: Array<[string, number]> = [
		['0', 0],
		['100', 10000],
		['14.86', 1486],
		['0.05', 5],
		['.5', 50],
		['12.', 1200],
		['0.1+0.2', 30],
		['0.3-0.1', 20],
		['1.005', 101],
		['1.005+1.005', 201],
		['0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1+0.1', 100],
		['2+3×4', 1400],
		['2*3+4', 1000],
		['10-2-3', 500],
		['10÷3', 333],
		['10/4', 250],
		['1÷3×3', 100],
		['1.5×2', 300],
		['0.1×0.2', 2],
		['6÷4', 150],
		['1+2×3-4÷2', 500],
		['−5', -500],
		['-5+2', -300],
		['+3', 300],
		[' 1 + 2 ', 300],
		['99999999.99', 9999999999],
	];
	for (const [expr, want] of cases) {
		it(`${expr} = ${want} cents`, () => {
			expect(evaluateExpression(expr)).toBe(cents(want));
		});
	}
});

describe('evaluateExpression: invalid input', () => {
	const cases = [
		'',
		' ',
		'abc',
		'1+',
		'1++2',
		'+',
		'-',
		'×3',
		'1..2',
		'1.2.3',
		'(1+2)',
		'1 2',
		'5÷0',
		'0÷0',
		'1+2÷0',
		'5/0×0',
		'999999999×999999999',
		'12元',
	];
	for (const expr of cases) {
		it(`rejects ${JSON.stringify(expr)}`, () => {
			expect(evaluateExpression(expr)).toBeNull();
		});
	}
});

describe('describeExpression', () => {
	it('empty state', () => {
		expect(describeExpression('')).toEqual({
			value: null,
			preview: null,
			pendingOp: null,
			invalid: false,
			tape: '',
			hasOp: false,
		});
	});

	it('single number has no tape and no pending operator', () => {
		expect(describeExpression('12.5')).toEqual({
			value: cents(1250),
			preview: cents(1250),
			pendingOp: null,
			invalid: false,
			tape: '',
			hasOp: false,
		});
	});

	it('trailing operator previews the left side and highlights the operator', () => {
		const cases: Array<[string, InputDisplay['pendingOp'], string]> = [
			['12+', 'add', '12 +'],
			['12−', 'sub', '12 −'],
			['12×', 'mul', '12 ×'],
			['12÷', 'div', '12 ÷'],
		];
		for (const [expr, pendingOp, tape] of cases) {
			expect(describeExpression(expr)).toEqual({
				value: null,
				preview: cents(1200),
				pendingOp,
				invalid: false,
				tape,
				hasOp: true,
			});
		}
	});

	it('completed expression evaluates with a spaced tape', () => {
		expect(describeExpression('2+3×4')).toEqual({
			value: cents(1400),
			preview: cents(1400),
			pendingOp: null,
			invalid: false,
			tape: '2 + 3 × 4',
			hasOp: true,
		});
	});

	it('chained operators with a trailing operator preview the prefix', () => {
		expect(describeExpression('1+2×')).toEqual({
			value: null,
			preview: cents(300),
			pendingOp: 'mul',
			invalid: false,
			tape: '1 + 2 ×',
			hasOp: true,
		});
		expect(describeExpression('1+2+')).toEqual({
			value: null,
			preview: cents(300),
			pendingOp: 'add',
			invalid: false,
			tape: '1 + 2 +',
			hasOp: true,
		});
	});

	it('divide by zero is invalid with a tape', () => {
		expect(describeExpression('5÷0')).toEqual({
			value: null,
			preview: null,
			pendingOp: null,
			invalid: true,
			tape: '5 ÷ 0',
			hasOp: true,
		});
	});

	it('divide by zero with a trailing operator stays invalid and pending', () => {
		expect(describeExpression('5÷0+')).toEqual({
			value: null,
			preview: null,
			pendingOp: 'add',
			invalid: true,
			tape: '5 ÷ 0 +',
			hasOp: true,
		});
	});

	it('zero preview is valid and not pending', () => {
		expect(describeExpression('5−5')).toEqual({
			value: cents(0),
			preview: cents(0),
			pendingOp: null,
			invalid: false,
			tape: '5 − 5',
			hasOp: true,
		});
		expect(describeExpression('0')).toEqual({
			value: cents(0),
			preview: cents(0),
			pendingOp: null,
			invalid: false,
			tape: '',
			hasOp: false,
		});
	});

	it('normalizes whitespace around operators in the tape', () => {
		expect(describeExpression('  1  +   2 ×  3 ')).toEqual({
			value: cents(700),
			preview: cents(700),
			pendingOp: null,
			invalid: false,
			tape: '1 + 2 × 3',
			hasOp: true,
		});
	});
});
