/** Domain types. Amounts are integer cents; the sign encodes the kind. */

export type Kind = 'expense' | 'income';

export type Cents = number & { readonly __cents: unique symbol };

export function cents(n: number): Cents {
	return Math.round(n) as Cents;
}

export interface Category {
	/** Stable id, unique within a ledger. Presets use English ids. */
	id: string;
	kind: Kind;
	/** Lucide icon id (Obsidian bundles lucide). */
	icon: string;
	/** Display name as written into markdown. Presets carry the zh name. */
	name: string;
	/** English name for presets; custom categories leave this empty. */
	nameEn: string;
	preset: boolean;
}

/** One transaction. `category` is the name exactly as written in the file. */
export interface Txn {
	/** YYYY-MM-DD, local time. */
	day: string;
	/** HH:mm, or '' when the line carries no time field. */
	time: string;
	category: string;
	/** Signed: negative = expense, positive = income. */
	amount: Cents;
	note: string;
}

/** Where a transaction lives, captured at parse time for surgical edits. */
export interface TxnLocation {
	file: string;
	day: string;
	/** Zero-based index among the transaction lines of that day. */
	index: number;
}

export interface LocatedTxn extends Txn {
	loc: TxnLocation;
}

export interface CashbookSettings {
	/** Vault-relative folder holding all ledgers. */
	rootDir: string;
	/** Ledger ids = folder names under rootDir. Pure isolation. */
	ledgers: string[];
	activeLedger: string;
	/** Per-ledger category registries. */
	categories: Record<string, Category[]>;
	expenseColor: string;
	incomeColor: string;
	locale: 'auto' | 'zh' | 'en';
}

/** Shared ledger-name rule for the store boundary and the settings UI. */
export function ledgerNameProblem(name: string): 'empty' | 'path' | null {
	const id = name.trim();
	if (!id) return 'empty';
	if (id === '.' || id === '..' || /[\\/]/.test(id)) return 'path';
	return null;
}

export function kindOf(amount: Cents): Kind {
	return amount < 0 ? 'expense' : 'income';
}

/** Resolve a name as written in markdown against a ledger's registry. */
export function resolveCategory(name: string, categories: Category[]): Category | null {
	const needle = name.trim().toLowerCase();
	for (const c of categories) {
		if (
			c.id.toLowerCase() === needle ||
			c.name.toLowerCase() === needle ||
			(c.nameEn && c.nameEn.toLowerCase() === needle)
		) {
			return c;
		}
	}
	return null;
}

/** Grouping identity: registry id when known, raw name otherwise. Aliases
 * (id / zh / en) of one category collapse to one bar and one filter. */
export function categoryKey(name: string, categories: Category[]): string {
	return resolveCategory(name, categories)?.id ?? name;
}
