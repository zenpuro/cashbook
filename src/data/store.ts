import { normalizePath, TFile, type App, type EventRef, type TAbstractFile } from 'obsidian';
import type { DataStore } from '../contracts';
import { isValidDay, isValidMonth, monthOf } from '../dates';
import type { CashbookSettings, Category, LocatedTxn, Txn, TxnLocation } from '../model';
import { insertTxnLine, parseMonth, removeTxnLine, replaceCategoryName, replaceTxnLine } from './codec';

interface CacheEntry {
	mtime: number;
	txns: LocatedTxn[];
}

export class CashbookStore implements DataStore {
	/** Handed to main.ts for registerEvent; attach() owns no lifecycle. */
	eventRefs: EventRef[] = [];
	private cache = new Map<string, CacheEntry>();
	private listeners = new Set<() => void>();

	constructor(
		private app: App,
		private getSettings: () => CashbookSettings,
	) {}

	async getMonth(ledger: string, month: string): Promise<LocatedTxn[]> {
		const path = this.monthPath(ledger, month);
		const file = this.app.vault.getAbstractFileByPath(path);
		if (!(file instanceof TFile)) return [];
		const hit = this.cache.get(path);
		if (hit && hit.mtime === file.stat.mtime) return hit.txns;
		const text = await this.app.vault.cachedRead(file);
		const txns = parseMonth(text, path, month);
		this.cache.set(path, { mtime: file.stat.mtime, txns });
		return txns;
	}

	async listMonths(ledger: string): Promise<string[]> {
		const prefix = this.ledgerDir(ledger) + '/';
		const months: string[] = [];
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (!file.path.startsWith(prefix)) continue;
			const name = file.path.slice(prefix.length);
			if (!/^\d{4}-\d{2}\.md$/.test(name)) continue;
			const month = name.slice(0, 7);
			if (isValidMonth(month)) months.push(month);
		}
		return months.sort();
	}

	async addTxn(ledger: string, txn: Txn): Promise<void> {
		if (!isValidDay(txn.day)) throw new Error('Invalid day: ' + txn.day);
		const file = await this.ensureFile(this.monthPath(ledger, monthOf(txn.day)));
		await this.app.vault.process(file, (text) => insertTxnLine(text, txn));
	}

	async updateTxn(ledger: string, loc: TxnLocation, next: Txn): Promise<void> {
		if (!isValidDay(next.day)) throw new Error('Invalid day: ' + next.day);
		this.assertOwnFile(ledger, loc.file);
		const fromMonth = monthOf(loc.day);
		const toMonth = monthOf(next.day);
		const source = this.app.vault.getAbstractFileByPath(loc.file);
		if (!(source instanceof TFile)) return;
		if (fromMonth === toMonth) {
			await this.app.vault.process(source, (text) => {
				const index = this.monthIndex(text, loc);
				if (index < 0) return text;
				if (loc.day === next.day) return replaceTxnLine(text, fromMonth, index, next);
				return insertTxnLine(removeTxnLine(text, fromMonth, index), next);
			});
			return;
		}
		// Cross-month move inserts before removing: a crash mid-move leaves a
		// visible duplicate rather than lost data.
		if (this.monthIndex(await this.app.vault.read(source), loc) < 0) return;
		const target = await this.ensureFile(this.monthPath(ledger, toMonth));
		await this.app.vault.process(target, (text) => insertTxnLine(text, next));
		await this.app.vault.process(source, (text) => {
			const index = this.monthIndex(text, loc);
			return index < 0 ? text : removeTxnLine(text, fromMonth, index);
		});
	}

	async removeTxn(ledger: string, loc: TxnLocation): Promise<void> {
		this.assertOwnFile(ledger, loc.file);
		const file = this.app.vault.getAbstractFileByPath(loc.file);
		if (!(file instanceof TFile)) return;
		await this.app.vault.process(file, (text) => {
			const index = this.monthIndex(text, loc);
			return index < 0 ? text : removeTxnLine(text, monthOf(loc.day), index);
		});
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	attach(): void {
		const onChange = (file: TAbstractFile): void => {
			if (this.invalidateIfInside([file.path])) this.notify();
		};
		this.eventRefs = [
			this.app.vault.on('create', onChange),
			this.app.vault.on('modify', onChange),
			this.app.vault.on('delete', onChange),
			this.app.vault.on('rename', (file, oldPath) => {
				if (this.invalidateIfInside([file.path, oldPath])) this.notify();
			}),
		];
	}

	async ensureLedger(ledger: string): Promise<void> {
		await this.ensureFolder(this.ledgerDir(ledger));
	}

	async createLedger(name: string): Promise<string> {
		const id = name.trim();
		if (!id || id === '.' || id === '..' || /[\\/]/.test(id)) {
			throw new Error('Invalid ledger name: ' + name);
		}
		if (this.getSettings().ledgers.includes(id) || this.app.vault.getAbstractFileByPath(this.ledgerDir(id))) {
			throw new Error('Ledger already exists: ' + id);
		}
		await this.ensureFolder(this.ledgerDir(id));
		return id;
	}

	/** Same validation as createLedger; same name is a noop. Missing old folder just creates the new one. */
	async renameLedger(old: string, next: string): Promise<string> {
		const id = next.trim();
		if (!id || id === '.' || id === '..' || /[\\/]/.test(id)) {
			throw new Error('Invalid ledger name: ' + next);
		}
		if (id === old) return id;
		if (this.getSettings().ledgers.includes(id) || this.app.vault.getAbstractFileByPath(this.ledgerDir(id))) {
			throw new Error('Ledger already exists: ' + id);
		}
		const dir = this.ledgerDir(old);
		const folder = this.app.vault.getAbstractFileByPath(dir);
		if (folder) await this.app.vault.rename(folder, this.ledgerDir(id));
		else await this.ensureFolder(this.ledgerDir(id));
		this.clearCacheUnder(dir);
		return id;
	}

	/** Rename a category in the registry's monthly files so historical lines keep grouping.
	 * Only txn category fields change; prose, notes, and other ledgers stay untouched. */
	async renameCategory(
		ledger: string,
		category: Pick<Category, 'id' | 'name' | 'nameEn'>,
		nextName: string,
	): Promise<void> {
		const aliases = [category.id, category.name, category.nameEn].filter(Boolean);
		for (const month of await this.listMonths(ledger)) {
			const file = this.app.vault.getAbstractFileByPath(this.monthPath(ledger, month));
			if (!(file instanceof TFile)) continue;
			await this.app.vault.process(file, (text) => replaceCategoryName(text, month, aliases, nextName));
		}
		this.clearCacheUnder(this.ledgerDir(ledger));
	}

	async deleteLedger(ledger: string): Promise<void> {
		const dir = this.ledgerDir(ledger);
		const folder = this.app.vault.getAbstractFileByPath(dir);
		// fileManager.trashFile honors the user's system/local trash preference.
		if (folder) await this.app.fileManager.trashFile(folder);
		this.clearCacheUnder(dir);
	}

	async migrateRoot(newDir: string): Promise<void> {
		const target = normalizePath(newDir);
		const current = this.rootDir();
		if (!target || target === '/' || target === current) return;
		if (this.app.vault.getAbstractFileByPath(target)) throw new Error('Target folder exists: ' + target);
		const old = this.app.vault.getAbstractFileByPath(current);
		if (!old) return;
		await this.app.vault.rename(old, target);
		this.cache.clear();
	}

	private rootDir(): string {
		return normalizePath(this.getSettings().rootDir);
	}

	private ledgerDir(ledger: string): string {
		return normalizePath(this.rootDir() + '/' + ledger);
	}

	private monthPath(ledger: string, month: string): string {
		return this.ledgerDir(ledger) + '/' + month + '.md';
	}

	/** Isolation guard: a loc handed back by the UI must never write into another ledger. */
	private assertOwnFile(ledger: string, file: string): void {
		if (!file.startsWith(this.ledgerDir(ledger) + '/')) {
			throw new Error('Location outside ledger: ' + file);
		}
	}

	private monthIndex(text: string, loc: TxnLocation): number {
		return parseMonth(text, loc.file, monthOf(loc.day)).findIndex(
			(t) => t.loc.day === loc.day && t.loc.index === loc.index,
		);
	}

	private async ensureFolder(path: string): Promise<void> {
		if (this.app.vault.getAbstractFileByPath(path)) return;
		const slash = path.lastIndexOf('/');
		// slice(0, -1) would chop the last char and create prefix siblings
		const parent = slash > 0 ? path.slice(0, slash) : '';
		if (parent) await this.ensureFolder(parent);
		try {
			await this.app.vault.createFolder(path);
		} catch {
			// A concurrent creator won the race; folder existence is the goal.
		}
	}

	private async ensureFile(path: string): Promise<TFile> {
		const existing = this.app.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) return existing;
		await this.ensureFolder(path.slice(0, path.lastIndexOf('/')));
		try {
			return await this.app.vault.create(path, '');
		} catch (err) {
			const raced = this.app.vault.getAbstractFileByPath(path);
			if (raced instanceof TFile) return raced;
			throw err;
		}
	}

	private invalidateIfInside(paths: string[]): boolean {
		const root = this.rootDir();
		let hit = false;
		for (const path of paths) {
			const p = normalizePath(path);
			if (!p.endsWith('.md') || !(p === root || p.startsWith(root + '/'))) continue;
			this.cache.delete(p);
			hit = true;
		}
		return hit;
	}

	private clearCacheUnder(prefix: string): void {
		for (const path of [...this.cache.keys()]) {
			if (path === prefix || path.startsWith(prefix + '/')) this.cache.delete(path);
		}
	}

	private notify(): void {
		for (const listener of this.listeners) listener();
	}
}
