import type { Category, CashbookSettings, Kind } from './model';

interface Preset {
	id: string;
	name: string;
	nameEn: string;
	icon: string;
}

const EXPENSE: Preset[] = [
	{ id: 'food', name: '餐饮', nameEn: 'Food', icon: 'utensils' },
	{ id: 'transport', name: '交通', nameEn: 'Transport', icon: 'bus' },
	{ id: 'clothing', name: '服饰', nameEn: 'Clothing', icon: 'shirt' },
	{ id: 'shopping', name: '购物', nameEn: 'Shopping', icon: 'shopping-bag' },
	{ id: 'education', name: '教育', nameEn: 'Education', icon: 'graduation-cap' },
	{ id: 'entertainment', name: '娱乐', nameEn: 'Fun', icon: 'gamepad-2' },
	{ id: 'sports', name: '运动', nameEn: 'Sports', icon: 'dumbbell' },
	{ id: 'travel', name: '旅行', nameEn: 'Travel', icon: 'plane' },
	{ id: 'medical', name: '医疗', nameEn: 'Medical', icon: 'pill' },
	{ id: 'communication', name: '通讯', nameEn: 'Phone', icon: 'smartphone' },
	{ id: 'transfer', name: '转账', nameEn: 'Transfer', icon: 'arrow-right-left' },
	{ id: 'other', name: '其他', nameEn: 'Other', icon: 'tag' },
];

const INCOME: Preset[] = [
	{ id: 'salary', name: '工资', nameEn: 'Salary', icon: 'banknote' },
	{ id: 'red-packet', name: '红包', nameEn: 'Red packet', icon: 'gift' },
	{ id: 'transfer', name: '转账', nameEn: 'Transfer', icon: 'arrow-right-left' },
	{ id: 'side-job', name: '副业', nameEn: 'Side job', icon: 'briefcase' },
	{ id: 'other', name: '其他', nameEn: 'Other', icon: 'tag' },
];

function toCategories(presets: Preset[], kind: Kind): Category[] {
	return presets.map((p) => ({ ...p, kind, preset: true }));
}

export function presetCategories(): Category[] {
	return [...toCategories(EXPENSE, 'expense'), ...toCategories(INCOME, 'income')];
}

export const DEFAULT_LEDGER = '默认账本';
export const DEFAULT_ROOT = 'Cashbook';
export const DEFAULT_EXPENSE_COLOR = '#F2994A';
export const DEFAULT_INCOME_COLOR = '#3EAF6E';

export function defaultSettings(): CashbookSettings {
	return {
		rootDir: DEFAULT_ROOT,
		ledgers: [DEFAULT_LEDGER],
		activeLedger: DEFAULT_LEDGER,
		categories: { [DEFAULT_LEDGER]: presetCategories() },
		expenseColor: DEFAULT_EXPENSE_COLOR,
		incomeColor: DEFAULT_INCOME_COLOR,
		locale: 'auto',
	};
}
