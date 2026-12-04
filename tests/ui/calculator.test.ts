import { describe, expect, it } from 'vitest';
import { cents } from '../../src/model';
import { evaluateExpression } from '../../src/ui/calculator';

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
