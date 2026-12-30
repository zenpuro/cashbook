import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp, MockVault, TFile, TFolder } from '../mocks/obsidian';
import { CashbookStore } from '../../src/data/store';
import { cents, type CashbookSettings, type Txn } from '../../src/model';
import { defaultSettings } from '../../src/presets';
import { txn } from './helpers';

const LEDGER = '默认账本';
const MONTH = '2026-12';
const PATH = 'Cashbook/默认账本/2026-12.md';
const LINE = '- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐';

function makeStore(overrides: Partial<CashbookSettings> = {}) {
	const app = new MockApp();
	const settings: CashbookSettings = { ...defaultSettings(), ...overrides };
	const store = new CashbookStore(app as unknown as App, () => settings);
	return { app, vault: app.vault, settings, store };
}

function fileAt(vault: MockVault, path: string): TFile {
	const file = vault.getAbstractFileByPath(path);
	if (!(file instanceof TFile)) throw new Error('missing file: ' + path);
	return file;
}

async function seed(store: CashbookStore, over: Partial<Txn> = {}) {
	await store.addTxn(LEDGER, txn(over));
	return (await store.getMonth(LEDGER, MONTH))[0];
}

describe('addTxn / getMonth / listMonths', () => {
	it('creates the month file and reads the txn back with day-local indices', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		expect(vault.files.get(PATH)).toBe('## 2026-12-04\n' + LINE + '\n');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([{ ...txn(), loc: { file: PATH, day: '2026-12-04', index: 0 } }]);
		expect(vault.folderPaths().sort()).toEqual(['Cashbook', 'Cashbook/默认账本']);
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ day: '2026-12-05', note: '次日' }));
		const txns = await store.getMonth(LEDGER, MONTH);
		expect(txns.map((t) => [t.day, t.loc.index])).toEqual([
			['2026-12-04', 0], ['2026-12-04', 1], ['2026-12-05', 0],
		]);
	});

	it('returns [] for missing month and lists only valid YYYY-MM.md files ascending', async () => {
		const { store, vault } = makeStore();
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ day: '2026-11-03' }));
		await store.addTxn(LEDGER, txn({ day: '2027-01-01' }));
		for (const path of ['Cashbook/默认账本/notes.md', 'Cashbook/默认账本/sub/2026-10.md', 'Cashbook/默认账本/2026-13.md']) {
			await vault.create(path, 'x');
		}
		expect(await store.listMonths(LEDGER)).toEqual(['2026-11', '2026-12', '2027-01']);
	});

	it('rejects an invalid day', async () => {
		const { store } = makeStore();
		await expect(store.addTxn(LEDGER, txn({ day: '2026-02-30' }))).rejects.toThrow();
	});
});

describe('updateTxn / removeTxn', () => {
	it('replaces amount and note on the same day', async () => {
		const { store, vault } = makeStore();
		const t = await seed(store);
		await store.updateTxn(LEDGER, t.loc, txn({ amount: cents(-2000), note: '改' }));
		expect(vault.files.get(PATH)).toContain('[amount:: -20.00] 改');
		expect((await store.getMonth(LEDGER, MONTH))[0].amount).toBe(cents(-2000));
	});

	it('moves a txn across days within the month and source heading removes when empty', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ time: '', category: '咖啡', amount: cents(-990), note: '' }));
		await store.addTxn(LEDGER, txn({ day: '2026-12-06', note: 'y' }));
		const first = (await store.getMonth(LEDGER, MONTH))[0];
		await store.updateTxn(LEDGER, first.loc, txn({ day: '2026-12-05' }));
		const after = await store.getMonth(LEDGER, MONTH);
		expect(after.map((t) => [t.day, t.note])).toEqual([
			['2026-12-04', ''], ['2026-12-05', '小湘厨现炒简餐'], ['2026-12-06', 'y'],
		]);
		const text = vault.files.get(PATH) ?? '';
		expect(text.indexOf('## 2026-12-04')).toBeLessThan(text.indexOf('## 2026-12-05'));
		expect(text.indexOf('## 2026-12-05')).toBeLessThan(text.indexOf('## 2026-12-06'));
		const only = makeStore();
		const one = await seed(only.store);
		await only.store.updateTxn(LEDGER, one.loc, txn({ day: '2026-12-05' }));
		expect(only.vault.files.get(PATH)).not.toContain('## 2026-12-04');
		expect(only.vault.files.get(PATH)).toContain('## 2026-12-05');
	});

	it('moves a txn across months and ignores stale locations', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ day: '2026-12-31' }));
		const loc = (await store.getMonth(LEDGER, '2026-12'))[0].loc;
		await store.updateTxn(LEDGER, loc, txn({ day: '2027-01-01' }));
		expect(await store.getMonth(LEDGER, '2026-12')).toEqual([]);
		expect((await store.getMonth(LEDGER, '2027-01'))[0].day).toBe('2027-01-01');
		expect(vault.files.has('Cashbook/默认账本/2027-01.md')).toBe(true);
		const stale = makeStore();
		await stale.store.addTxn(LEDGER, txn());
		await stale.store.addTxn(LEDGER, txn({ note: '第二笔' }));
		const locs = (await stale.store.getMonth(LEDGER, MONTH)).map((t) => t.loc);
		await stale.store.removeTxn(LEDGER, locs[0]);
		const before = stale.vault.files.get(PATH);
		await stale.store.updateTxn(LEDGER, locs[1], txn({ note: '改' }));
		expect(stale.vault.files.get(PATH)).toBe(before);
	});

	it('removes a txn, deleting the heading or emptying the file when appropriate', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn(LEDGER, txn({ day: '2026-12-05', note: 'y' }));
		await store.removeTxn(LEDGER, (await store.getMonth(LEDGER, MONTH))[0].loc);
		expect(vault.files.get(PATH)).toBe('## 2026-12-05\n- [time:: 12:01] [category:: 餐饮] [amount:: -14.86] y\n');
		await store.removeTxn(LEDGER, (await store.getMonth(LEDGER, MONTH))[0].loc);
		expect(vault.files.get(PATH)).toBe('');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
	});
});

describe('cache invalidation and subscribe', () => {
	it('caches reads and invalidates on modify, delete, rename', async () => {
		const { store, vault } = makeStore();
		store.attach();
		await store.addTxn(LEDGER, txn());
		const first = await store.getMonth(LEDGER, MONTH);
		expect(await store.getMonth(LEDGER, MONTH)).toBe(first);
		vault.files.set(PATH, '## 2026-12-04\n- [category:: 餐饮] [amount:: -20] 改\n');
		expect(await store.getMonth(LEDGER, MONTH)).toBe(first);
		const file = fileAt(vault, PATH);
		vault.trigger('modify', file);
		expect((await store.getMonth(LEDGER, MONTH))[0].amount).toBe(cents(-2000));
		await vault.rename(file, 'Cashbook/默认账本/2026-11.md');
		expect(await store.getMonth(LEDGER, MONTH)).toEqual([]);
		expect(await store.listMonths(LEDGER)).toEqual(['2026-11']);
		const moved = fileAt(vault, 'Cashbook/默认账本/2026-11.md');
		await vault.delete(moved);
		expect(await store.listMonths(LEDGER)).toEqual([]);
	});

	it('notifies only for .md changes under rootDir, and unsubscribe/eventRefs detach', async () => {
		const { store, vault } = makeStore();
		store.attach();
		expect(store.eventRefs).toHaveLength(4);
		let hits = 0;
		const off = store.subscribe(() => hits++);
		await vault.create('Outside/note.md', 'x');
		await vault.create('Cashbook/默认账本/notes.txt', 'x');
		await vault.modify(fileAt(vault, 'Outside/note.md'), 'y');
		expect(hits).toBe(0);
		await store.addTxn(LEDGER, txn());
		const file = fileAt(vault, PATH);
		await vault.modify(file, 'z');
		expect(hits).toBe(3);
		off();
		await vault.modify(file, 'w');
		expect(hits).toBe(3);
		for (const ref of store.eventRefs) vault.offref(ref as Parameters<typeof vault.offref>[0]);
		await store.addTxn(LEDGER, txn({ note: 'second' }));
		expect(hits).toBe(3);
	});
});

describe('ledger management', () => {
	it('ensureLedger is idempotent; createLedger trims and rejects bad or duplicate names', async () => {
		const { store, vault } = makeStore();
		await store.ensureLedger(LEDGER);
		await store.addTxn(LEDGER, txn());
		await store.ensureLedger(LEDGER);
		expect(vault.getAbstractFileByPath('Cashbook/默认账本')).toBeInstanceOf(TFolder);
		expect(await store.getMonth(LEDGER, MONTH)).toHaveLength(1);
		expect(await store.createLedger(' 旅行 ')).toBe('旅行');
		await store.ensureLedger('出差');
		await store.addTxn('出差', txn());
		for (const name of [LEDGER, '出差', '', '   ', 'a/b', 'a\\b', '.', '..']) {
			await expect(store.createLedger(name)).rejects.toThrow();
		}
	});

	it('renameLedger moves files, trims name, noops on same name, rejects bad/duplicate names', async () => {
		const { store, vault } = makeStore({ ledgers: [LEDGER, '旅行'] });
		await store.addTxn(LEDGER, txn());
		expect(await store.renameLedger(LEDGER, LEDGER)).toBe(LEDGER);
		expect(await store.renameLedger(LEDGER, ' 出差 ')).toBe('出差');
		expect(vault.files.has('Cashbook/出差/2026-12.md')).toBe(true);
		expect(vault.files.has(PATH)).toBe(false);
		expect((await store.getMonth('出差', MONTH))[0].loc.file).toBe('Cashbook/出差/2026-12.md');
		for (const name of ['', '   ', 'a/b', 'a\\b', '.', '..', '旅行']) {
			await expect(store.renameLedger('出差', name)).rejects.toThrow();
		}
		const fresh = makeStore();
		await fresh.vault.create('Cashbook/旧账/note.md', 'x');
		await expect(fresh.store.renameLedger(LEDGER, '旧账')).rejects.toThrow();
		expect(await fresh.store.renameLedger(LEDGER, '旅行')).toBe('旅行');
		expect(fresh.vault.folderPaths()).toContain('Cashbook/旅行');
	});

	it('keeps ledgers isolated and deletes through fileManager.trashFile', async () => {
		const { store, app, vault } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn('旅行', txn({ category: '机票', amount: cents(-50000), note: '出差' }));
		expect((await store.getMonth(LEDGER, MONTH)).map((t) => t.category)).toEqual(['餐饮']);
		expect((await store.getMonth('旅行', MONTH)).map((t) => t.category)).toEqual(['机票']);
		const trash = vi.spyOn(app.fileManager, 'trashFile');
		await store.deleteLedger('旅行');
		expect(trash).toHaveBeenCalledTimes(1);
		expect(trash.mock.calls[0][0].path).toBe('Cashbook/旅行');
		expect(vault.files.has('Cashbook/旅行/2026-12.md')).toBe(false);
		expect(await store.getMonth('旅行', MONTH)).toEqual([]);
		expect((await store.getMonth(LEDGER, MONTH)).map((t) => t.category)).toEqual(['餐饮']);
		await expect(store.deleteLedger('不存在')).resolves.toBeUndefined();
	});

	it("refuses to update or remove through another ledger's location", async () => {
		const { store } = makeStore();
		await store.addTxn(LEDGER, txn());
		await store.addTxn('旅行', txn());
		const loc = (await store.getMonth('旅行', MONTH))[0].loc;
		await expect(store.updateTxn(LEDGER, loc, txn())).rejects.toThrow();
		await expect(store.removeTxn(LEDGER, loc)).rejects.toThrow();
	});
});

describe('renameCategory', () => {
	it('updates category fields across ledger months and leaves other ledgers intact', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ category: '咖啡', day: '2026-12-04', amount: cents(-990), note: '拿铁' }));
		await store.addTxn(LEDGER, txn({ category: '咖啡', day: '2026-11-04', amount: cents(-1500), note: '豆子' }));
		await store.addTxn(LEDGER, txn({ category: '餐饮', day: '2026-12-04' }));
		await store.addTxn('旅行', txn({ category: '咖啡', day: '2026-12-04' }));
		const prose = '今天 wrote [category:: 咖啡] in a note\n';
		const decFile = fileAt(vault, PATH);
		await vault.modify(decFile, (vault.files.get(PATH) ?? '').replace('## 2026-12-04\n', '## 2026-12-04\n' + prose));
		await store.renameCategory(LEDGER, { id: 'custom-cafe', name: '咖啡', nameEn: '' }, '茶');
		const dec = vault.files.get(PATH) ?? '';
		expect(dec).toContain(prose);
		expect(dec).toContain('[category:: 茶] [amount:: -9.90] 拿铁');
		expect(dec).toContain('[category:: 餐饮] [amount:: -14.86] 小湘厨现炒简餐');
		expect(vault.files.get('Cashbook/默认账本/2026-11.md')).toContain('[category:: 茶]');
		expect(vault.files.get('Cashbook/旅行/2026-12.md')).toContain('[category:: 咖啡]');
	});

	it('matches id and English alias case-insensitively', async () => {
		const { store, vault } = makeStore();
		await store.addTxn(LEDGER, txn({ category: 'Food', day: '2026-12-04' }));
		await store.renameCategory(LEDGER, { id: 'food', name: '餐饮', nameEn: 'Food' }, '吃饭');
		expect(vault.files.get(PATH)).toContain('[category:: 吃饭]');
	});
});

describe('migrateRoot', () => {
	it('moves root contents byte-for-byte and updates paths', async () => {
		const { store, vault, settings } = makeStore();
		await store.addTxn(LEDGER, txn());
		const before = vault.files.get(PATH);
		await store.migrateRoot('Archive');
		expect(vault.files.get('Archive/默认账本/2026-12.md')).toBe(before);
		expect(vault.files.has(PATH)).toBe(false);
		settings.rootDir = 'Archive';
		expect((await store.getMonth(LEDGER, MONTH))[0].loc.file).toBe('Archive/默认账本/2026-12.md');
		expect(await store.listMonths(LEDGER)).toEqual([MONTH]);
	});

	it('normalizes target, rejects existing target, and noops on missing or same root', async () => {
		const a = makeStore();
		await a.store.addTxn(LEDGER, txn());
		await a.store.migrateRoot('Archive/');
		expect(a.vault.files.has('Archive/默认账本/2026-12.md')).toBe(true);
		const b = makeStore();
		await b.store.addTxn(LEDGER, txn());
		await b.vault.create('Archive/placeholder.md', '');
		await expect(b.store.migrateRoot('Archive')).rejects.toThrow();
		expect(b.vault.files.has(PATH)).toBe(true);
		const c = makeStore();
		await expect(c.store.migrateRoot('Archive')).resolves.toBeUndefined();
		expect(c.vault.getAbstractFileByPath('Archive')).toBeNull();
		const d = makeStore();
		await d.store.addTxn(LEDGER, txn());
		await expect(d.store.migrateRoot('Cashbook')).resolves.toBeUndefined();
		expect(d.vault.files.has(PATH)).toBe(true);
	});
});
