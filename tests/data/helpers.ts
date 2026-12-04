import { cents, type LocatedTxn, type Txn } from '../../src/model';

export function txn(over: Partial<Txn> = {}): Txn {
	return {
		day: '2026-12-04',
		time: '12:01',
		category: '餐饮',
		amount: cents(-1486),
		note: '小湘厨现炒简餐',
		...over,
	};
}

export function located(over: Partial<Txn> = {}, index = 0): LocatedTxn {
	const t = txn(over);
	return { ...t, loc: { file: 'Cashbook/默认账本/' + t.day.slice(0, 7) + '.md', day: t.day, index } };
}
