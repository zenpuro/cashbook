import { cents, kindOf, type Cents, type Kind, type LocatedTxn } from '../model';

export function summarize(txns: LocatedTxn[]): { income: Cents; expense: Cents; balance: Cents } {
	let income = 0;
	let expense = 0;
	for (const t of txns) {
		if (t.amount < 0) expense -= t.amount;
		else income += t.amount;
	}
	return { income: cents(income), expense: cents(expense), balance: cents(income - expense) };
}

export function byCategory(
	txns: LocatedTxn[],
	kind: Kind,
): Array<{ name: string; total: Cents; count: number }> {
	const groups = new Map<string, { total: number; count: number }>();
	for (const t of txns) {
		if (kindOf(t.amount) !== kind) continue;
		const g = groups.get(t.category) ?? { total: 0, count: 0 };
		g.total += Math.abs(t.amount);
		g.count++;
		groups.set(t.category, g);
	}
	return [...groups.entries()]
		.map(([name, g]) => ({ name, total: cents(g.total), count: g.count }))
		.sort((a, b) => b.total - a.total);
}

export function groupByDay(
	txns: LocatedTxn[],
): Array<{ day: string; txns: LocatedTxn[]; income: Cents; expense: Cents }> {
	const groups = new Map<string, LocatedTxn[]>();
	for (const t of txns) {
		const list = groups.get(t.day) ?? [];
		list.push(t);
		groups.set(t.day, list);
	}
	return [...groups.entries()]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([day, list]) => {
			const { income, expense } = summarize(list);
			return { day, txns: list, income, expense };
		});
}
