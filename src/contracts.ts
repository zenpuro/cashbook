/** Module boundaries. main.ts implements CashbookHost; UI and settings code
 * depend only on these interfaces, never on the concrete plugin. */
import type { App } from 'obsidian';
import type { CashbookSettings, Category, Kind, LocatedTxn, Txn, TxnLocation } from './model';

export interface DataStore {
	/** All transactions of one month, in file order. Empty when no file. */
	getMonth(ledger: string, month: string): Promise<LocatedTxn[]>;
	/** Months that have a file, ascending (YYYY-MM). */
	listMonths(ledger: string): Promise<string[]>;
	addTxn(ledger: string, txn: Txn): Promise<void>;
	/** Replace the line at loc. `next.day` may differ (moves the line). */
	updateTxn(ledger: string, loc: TxnLocation, next: Txn): Promise<void>;
	removeTxn(ledger: string, loc: TxnLocation): Promise<void>;
	/** Fires after any vault change under the data root. Returns unsubscribe. */
	subscribe(listener: () => void): () => void;
}

export interface LedgerStore extends DataStore {
	ensureLedger(ledger: string): Promise<void>;
	createLedger(name: string): Promise<string>;
	renameLedger(old: string, next: string): Promise<string>;
	deleteLedger(ledger: string): Promise<void>;
	migrateRoot(newDir: string): Promise<void>;
	renameCategory(
		ledger: string,
		category: Pick<Category, 'id' | 'name' | 'nameEn'>,
		nextName: string,
	): Promise<void>;
}

export interface CashbookHost {
	app: App;
	settings: CashbookSettings;
	store: LedgerStore;
	saveSettings(): Promise<void>;
	/** Open the entry modal, optionally prefilled (edit / re-entry). */
	openAddModal(prefill?: Partial<Txn> & { kind?: Kind; loc?: TxnLocation }): void;
	/** Re-render every open cashbook surface (views, modal category grids). */
	refreshAll(): void;
}
