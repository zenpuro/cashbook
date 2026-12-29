import { cents, type Cents } from '../model';

/**
 * Evaluate in the cents domain: operands parse to exact cents, + and - stay
 * integer-exact, and only × ÷ introduce fractions, rounded once at the end.
 * Float yuan arithmetic would drift on sums like 0.1 + 0.2.
 */
export function evaluateExpression(expr: string): Cents | null {
	const s = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
	let i = 0;

	function skipWs(): void {
		while (/\s/.test(s[i] ?? '')) i++;
	}

	function number(): number | null {
		skipWs();
		const m = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(s.slice(i));
		if (!m) return null;
		i += m[0].length;
		const [whole, frac = ''] = m[0].split('.');
		return (
			Number(whole || '0') * 100 +
			Number(frac.slice(0, 2).padEnd(2, '0')) +
			Number('0.' + (frac.slice(2) || '0'))
		);
	}

	function term(): number | null {
		let left = number();
		if (left === null) return null;
		skipWs();
		while (s[i] === '*' || s[i] === '/') {
			const op = s[i++];
			const right = number();
			if (right === null) return null;
			if (op === '/') {
				if (right === 0) return null;
				left = (left / right) * 100;
			} else {
				left = (left * right) / 100;
			}
			skipWs();
		}
		return left;
	}

	skipWs();
	let sign = 1;
	if (s[i] === '+' || s[i] === '-') {
		if (s[i] === '-') sign = -1;
		i++;
	}
	let total = term();
	if (total === null) return null;
	total *= sign;
	skipWs();
	while (s[i] === '+' || s[i] === '-') {
		const op = s[i++];
		const right = term();
		if (right === null) return null;
		total = op === '+' ? total + right : total - right;
		skipWs();
	}
	if (i !== s.length) return null;
	const rounded = Math.round(total);
	return Number.isSafeInteger(rounded) ? cents(rounded) : null;
}

export type InputDisplay = {
	value: Cents | null;
	preview: Cents | null;
	pendingOp: 'add' | 'sub' | 'mul' | 'div' | null;
	invalid: boolean;
	tape: string;
	hasOp: boolean;
};

const PENDING_OP: Record<string, InputDisplay['pendingOp']> = {
	'+': 'add',
	'−': 'sub',
	'×': 'mul',
	'÷': 'div',
};

export function describeExpression(expr: string): InputDisplay {
	const value = evaluateExpression(expr);
	const pendingOp = PENDING_OP[expr.slice(-1)] ?? null;
	const preview = value ?? (pendingOp ? evaluateExpression(expr.slice(0, -1)) : null);
	const invalid = expr !== '' && preview === null;
	const hasOp = /[+−×÷]/.test(expr);
	const tape = hasOp
		? expr
			.replace(/\s+/g, ' ')
			.replace(/\s*([+−×÷])\s*/g, ' $1 ')
			.trim()
		: '';
	return { value, preview, pendingOp, invalid, tape, hasOp };
}
