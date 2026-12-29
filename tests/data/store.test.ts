import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp, TFile, TFolder } from '../mocks/obsidian';
import { CashbookStore } from '../../src/data/store';
import { cents, type CashbookSettings } from '../../src/model';
import { defaultSettings } from '../../src/presets';
import { txn } from './helpers';

const LEDGER = '默认账本';
const MONTH = '2026-12';
const PATH = 'Cashbook/默认账本/2026-12.md';
const LINE = '- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐';

function makeStore(overrides: Partial<CashbookSettings> = {}) {
	const app = new MockApp();
	const settings: CashbookSettings = { ...defaultSettings(), ...overrides };
	// The mock App is a partial stand-in for obsidian's App; runtime alias makes them the same class.
	const store = new CashbookStore(app as unknown as App, () => settings);
	return { app, vault: app.vault, settings, store };
}

describe('addTxn / getMonth / listMonths', () => {
	it('creates the month file and reads the txn back', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		expect(vault.files.get(PATH)).toBe('## 2026-12-04\n' + LINE + '\n');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([
			{ ...txn(), loc: { file: PATH, day: '2026-12-04', index: 0 } },
		]);
	});

	it('creates only the needed folders, no prefix siblings', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		expect(vault.folderPaths().sort()).toEqual(['Cashbook', 'Cashbook/默认账本']);
	});

	it('returns [] when the month file is missing', async () => {
		const { store } = makeStore();
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
	});

	it('appends in file order with day-local indices', async () => {
		const { store } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ day: '2026-12-05', note: '次日' }));
		const txns = await store.getMonth(LEDGER, MONTH);
		expect(txns.map((t) => t.loc.index)).toEqual([0, 1, 0]);
		expect(txns.map((t) => t.day)).toEqual(['2026-12-04', '2026-12-04', '2026-12-05']);
	});

	it('lists only valid YYYY-MM.md files directly under the ledger, ascending', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ day: '2026-11-03' }));
		await store.addTxn(LEDGER, txn({ day: '2027-01-01' }));
		await vault.create('Cashbook/默认账本/notes.md', 'x');
		await vault.create('Cashbook/默认账本/sub/2026-10.md', 'x');
		await vault.create('Cashbook/默认账本/2026-13.md', 'x');
		expect(await store.listMonths(LEDGER)).toEqual(['2026-11', '2026-12', '2027-01']);
	});

	it('rejects an invalid day', async () => {
		const { store } = makeStore();
		await expect(store.addTxn(LEDGER, txn({ day: '2026-02-30' }))).rejects.toThrow();
	});
});

describe('updateTxn', () => {
	it('replaces amount and note on the same day', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		const loc = (await store.getMonth(LEDGER, MONTH))[0].loc;
		await store.updateTxn(LEDGER, loc, txn({ amount: cents(-2000), note: '改' }));
		expect(vault.files.get(PATH)).toContain('[amount:: -20.00] 改');
		expect((await store.getMonth(LEDGER, MONTH))[0].amount).toBe(cents(-2000));
	});

	it('moves a txn across days within the month', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ day: '2026-12-06', note: 'y' }));
		const loc = (await store.getMonth(LEDGER, MONTH))[0].loc;
		await store.updateTxn(LEDGER, loc, txn({ day: '2026-12-05' }));
		const after = await store.getMonth(LEDGER, MONTH);
		expect(after.map((t) => [t.day, t.note])).toEqual([
			['2026-12-04', ''],
			['2026-12-05', '小湘厨现炒简餐'],
			['2026-12-06', 'y'],
		]);
		const text = vault.files.get(PATH) ?? '';
		expect(text.indexOf('## 2026-12-04')).toBeLessThan(text.indexOf('## 2026-12-05'));
		expect(text.indexOf('## 2026-12-05')).toBeLessThan(text.indexOf('## 2026-12-06'));
	});

	it('removes the source day heading when its last txn moves away', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		const loc = (await store.getMonth(LEDGER, MONTH))[0].loc;
		await store.updateTxn(LEDGER, loc, txn({ day: '2026-12-05' }));
		const text = vault.files.get(PATH) ?? '';
		expect(text).not.toContain('## 2026-12-04');
		expect(text).toContain('## 2026-12-05');
	});

	it('moves a txn across months into a new file', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ day: '2026-12-31' }));
		const loc = (await store.getMonth(LEDGER, '2026-12'))[0].loc;
		await store.updateTxn(LEDGER, loc, txn({ day: '2027-01-01' }));
		expect(await store.getMonth(LEDGER, '2026-12')).toEqual([]);
		const moved = await store.getMonth(LEDGER, '2027-01');
		expect(moved[0].day).toBe('2027-01-01');
		expect(vault.files.has('Cashbook/默认账本/2027-01.md')).toBe(true);
	});

	it('is a no-op for a stale location', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ note: '第二笔' }));
		const locs = (await store.getMonth(LEDGER, MONTH)).map((t) => t.loc);
		await store.removeTxn(LEDGER, locs[0]);
		const before = vault.files.get(PATH);
		await store.updateTxn(LEDGER, locs[1], txn({ note: '改' }));
		expect(vault.files.get(PATH)).toBe(before);
	});
});

describe('removeTxn', () => {
	it('deletes the day heading when the last txn of the day goes', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ day: '2026-12-05', note: 'y' }));
		const loc = (await store.getMonth(LEDGER, MONTH))[0].loc;
		await store.removeTxn(LEDGER, loc);
		expect(vault.files.get(PATH)).toBe(
			'## 2026-12-05\n- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] y\n',
		);
		expect(await store.getMonth(LEDGER, MONTH)).toHaveLength(1);
	});

	it('empties the file when the last txn goes', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		const loc = (await store.getMonth(LEDGER, MONTH))[0].loc;
		await store.removeTxn(LEDGER, loc);
		expect(vault.files.get(PATH)).toBe('');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
	});
});

describe('cache invalidation', () => {
	it('serves repeated reads from cache while the file is unchanged', async () => {
		const { store } = makeStore();
		await store.addTxn(LEDGER, txn());
		const first = await store.getMonth(LEDGER, MONTH);
		expect(await store.getMonth(LEDGER, MONTH)).toBe(first);
	});

	it('invalidates on modify even when mtime is unchanged', async () => {
		const { store, vault } = makeStore();
		store.attach();
		await store.addTxn(LEDGER, txn());
		const before = await store.getMonth(LEDGER, MONTH);
		vault.files.set(PATH, '## 2026-12-04\n- [category:: 餐饮] [amount:: -20] 改\n');
		expect(await store.getMonth(LEDGER, MONTH)).toBe(before);
		const file = vault.getAbstractFileByPath(PATH);
		if (file instanceof TFile) vault.trigger('modify', file);
		expect((await store.getMonth(LEDGER, MONTH))[0].amount).toBe(cents(-2000));
	});

	it('invalidates on delete', async () => {
		const { store, vault } = makeStore();
		store.attach();
		await store.addTxn(LEDGER, txn());
		await store.getMonth(LEDGER, MONTH);
		const file = vault.getAbstractFileByPath(PATH);
		if (file instanceof TFile) await vault.delete(file);
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
	});

	it('invalidates the old path on rename', async () => {
		const { store, vault } = makeStore();
		store.attach();
		await store.addTxn(LEDGER, txn());
		await store.getMonth(LEDGER, MONTH);
		const file = vault.getAbstractFileByPath(PATH);
		if (file instanceof TFile) await vault.rename(file, 'Cashbook/默认账本/2026-11.md');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
		expect(await store.listMonths(LEDGER)).toEqual(['2026-11']);
	});
});

describe('subscribe', () => {
	it('fires only for .md changes under rootDir, and unsubscribe stops it', async () => {
		const { store, vault } = makeStore();
		store.attach();
		let hits = 0;
		const off = store.subscribe(() => hits++);
		await vault.create('Outside/note.md', 'x');
		const outside = vault.getAbstractFileByPath('Outside/note.md');
		if (outside instanceof TFile) await vault.modify(outside, 'y');
		await vault.create('Cashbook/默认账本/notes.txt', 'x');
		expect(hits).toBe(0);
		await store.addTxn(LEDGER, txn());
		expect(hits).toBe(2);
		const file = vault.getAbstractFileByPath(PATH);
		if (file instanceof TFile) await vault.modify(file, 'z');
		expect(hits).toBe(3);
		off();
		if (file instanceof TFile) await vault.modify(file, 'w');
		expect(hits).toBe(3);
	});

	it('exposes eventRefs that detach the listeners', async () => {
		const { store, vault } = makeStore();
		store.attach();
		expect(store.eventRefs).toHaveLength(4);
		let hits = 0;
		store.subscribe(() => hits++);
		for (const ref of store.eventRefs) vault.offref(ref as Parameters<typeof vault.offref>[0]);
		await store.addTxn(LEDGER, txn());
		expect(hits).toBe(0);
	});
});

describe('ledger management', () => {
	it('ensureLedger is idempotent', async () => {
		const { store, vault } = makeStore();
		await store.ensureLedger(LEDGER);
		await store.addTxn(LEDGER, txn());
		await store.ensureLedger(LEDGER);
		expect(vault.getAbstractFileByPath('Cashbook/默认账本')).toBeInstanceOf(TFolder);
		expect(await store.getMonth(LEDGER, MONTH)).toHaveLength(1);
	});

	it('createLedger returns the trimmed id and creates the folder', async () => {
		const { store, vault } = makeStore();
		expect(await store.createLedger(' 旅行 ')).toBe('旅行');
		await store.addTxn('旅行', txn());
		expect(vault.getAbstractFileByPath('Cashbook/旅行')).toBeInstanceOf(TFolder);
	});

	it('createLedger rejects duplicates from settings and from the vault', async () => {
		const { store } = makeStore();
		await expect(store.createLedger(LEDGER)).rejects.toThrow();
		await store.ensureLedger('旅行');
		await store.addTxn('旅行', txn());
		await expect(store.createLedger('旅行')).rejects.toThrow();
	});

	it('createLedger rejects empty names and path separators', async () => {
		const { store } = makeStore();
		for (const name of ['', '   ', 'a/b', 'a\\b', '.', '..']) {
			await expect(store.createLedger(name)).rejects.toThrow();
		}
	});

	it('renameLedger moves the folder and its files and returns the trimmed id', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		expect(await store.renameLedger(LEDGER, ' 旅行 ')).toBe('旅行');
		expect(vault.files.has('Cashbook/旅行/2026-12.md')).toBe(true);
		expect(vault.files.has(PATH)).toBe(false);
		expect(await store.getMonth('旅行', MONTH)).toEqual([
			{ ...txn(), loc: { file: 'Cashbook/旅行/2026-12.md', day: '2026-12-04', index: 0 } },
		]);
	});

	it('renameLedger is a noop for the same name', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		expect(await store.renameLedger(LEDGER, LEDGER)).toBe(LEDGER);
		expect(vault.files.has(PATH)).toBe(true);
	});

	it('renameLedger rejects invalid names and duplicates from settings or the vault', async () => {
		const { store, vault } = makeStore({ ledgers: [LEDGER, '旅行'] });
		await store.addTxn(LEDGER, txn());
		for (const name of ['', '   ', 'a/b', 'a\\b', '.', '..', '旅行']) {
			await expect(store.renameLedger(LEDGER, name)).rejects.toThrow();
		}
		await vault.create('Cashbook/旧账/note.md', 'x');
		await expect(store.renameLedger(LEDGER, '旧账')).rejects.toThrow();
		expect(vault.files.has(PATH)).toBe(true);
	});

	it('renameLedger creates the new folder when the old one is missing', async () => {
		const { store, vault } = makeStore();
		expect(await store.renameLedger(LEDGER, '旅行')).toBe('旅行');
		expect(vault.folderPaths()).toContain('Cashbook/旅行');
	});

	it('keeps two ledgers fully isolated', async () => {
		const { store } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn('旅行', txn({ category: '机票', amount: cents(-50000), note: '出差' }));
		const mine = await store.getMonth(LEDGER, MONTH);
		const theirs = await store.getMonth('旅行', MONTH);
		expect(mine.map((t) => t.category)).toEqual(['餐饮']);
		expect(theirs.map((t) => t.category)).toEqual(['机票']);
		await store.deleteLedger('旅行');
		expect(await store.getMonth('旅行', MONTH)).toEqual([]);
		expect(await store.getMonth(LEDGER, MONTH)).toEqual(mine);
	});

	it('deleteLedger on a missing folder is a no-op', async () => {
		const { store } = makeStore();
		await expect(store.deleteLedger('不存在')).resolves.toBeUndefined();
	});

	it('deleteLedger trashes through fileManager, honoring the user trash preference', async () => {
		const { store, app, vault } = makeStore();
		await store.addTxn('旅行', txn());
		const trashFile = vi.spyOn(app.fileManager, 'trashFile');
		await store.deleteLedger('旅行');
		expect(trashFile).toHaveBeenCalledTimes(1);
		expect(trashFile.mock.calls[0][0].path).toBe('Cashbook/旅行');
		expect(vault.files.has('Cashbook/旅行/2026-12.md')).toBe(false);
		expect(await store.getMonth('旅行', MONTH)).toEqual([]);
	});

	it('refuses to update or remove through another ledger\'s location', async () => {
		const { store } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn('旅行', txn());
		const loc = (await store.getMonth('旅行', MONTH))[0].loc;
		await expect(store.updateTxn(LEDGER, loc, txn())).rejects.toThrow();
		await expect(store.removeTxn(LEDGER, loc)).rejects.toThrow();
	});
});

describe('renameCategory', () => {
	it('updates category fields across the ledger months and leaves everything else intact', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ category: '咖啡', day: '2026-12-04', amount: cents(-990), note: '拿铁' }));
		await store.addTxn(LEDGER, txn({ category: '咖啡', day: '2026-11-04', amount: cents(-1500), note: '豆子' }));
		await store.addTxn(LEDGER, txn({ category: '餐饮', day: '2026-12-04' }));
		await store.addTxn('旅行', txn({ category: '咖啡', day: '2026-12-04' }));
		const decBefore = vault.files.get(PATH) ?? '';
		const prose = '今天 wrote [category:: 咖啡] in a note\n';
		const decFile = vault.getAbstractFileByPath(PATH);
		if (!(decFile instanceof TFile)) throw new Error('missing month file');
		await vault.modify(decFile, decBefore.replace('## 2026-12-04\n', '## 2026-12-04\n' + prose));

		await store.renameCategory(LEDGER, { id: 'custom-cafe', name: '咖啡', nameEn: '' }, '茶');

		const dec = vault.files.get(PATH) ?? '';
		expect(dec).toContain(prose);
		expect(dec).toContain('[category:: 茶] [amount:: -9.90] 拿铁');
		expect(dec).toContain('[category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐');
		expect(vault.files.get('Cashbook/默认账本/2026-11.md')).toContain('[category:: 茶]');
		expect(vault.files.get('Cashbook/旅行/2026-12.md')).toContain('[category:: 咖啡]');
	});

	it('matches the category id and english alias case-insensitively', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ category: 'Food', day: '2026-12-04' }));
		await store.renameCategory(LEDGER, { id: 'food', name: '餐饮', nameEn: 'Food' }, '吃饭');
		expect(vault.files.get(PATH)).toContain('[category:: 吃饭]');
	});
});

describe('migrateRoot', () => {
	it('moves the root folder and keeps file contents byte-for-byte', async () => {
		const { store, vault, settings } = makeStore();
		await store.addTxn(LEDGER, txn());
		const before = vault.files.get(PATH);
		await store.migrateRoot('Archive');
		expect(vault.files.get('Archive/默认账本/2026-12.md')).toBe(before);
		expect(vault.files.has(PATH)).toBe(false);
		settings.rootDir = 'Archive';
		const txns = await store.getMonth(LEDGER, MONTH);
		expect(txns[0].loc.file).toBe('Archive/默认账本/2026-12.md');
		expect(await store.listMonths(LEDGER)).toEqual([MONTH]);
	});

	it('rejects when the target folder exists and changes nothing', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await vault.create('Archive/placeholder.md', '');
		await expect(store.migrateRoot('Archive')).rejects.toThrow();
		expect(vault.files.has(PATH)).toBe(true);
	});

	it('is a no-op when the old root does not exist', async () => {
		const { store, vault } = makeStore();
		await expect(store.migrateRoot('Archive')).resolves.toBeUndefined();
		expect(vault.getAbstractFileByPath('Archive')).toBeNull();
	});

	it('is a no-op when the target equals the current root', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await expect(store.migrateRoot('Cashbook')).resolves.toBeUndefined();
		expect(vault.files.has(PATH)).toBe(true);
	});

	it('normalizes the target path', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.migrateRoot('Archive/');
		expect(vault.files.has('Archive/默认账本/2026-12.md')).toBe(true);
	});
});
