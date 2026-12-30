import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { Modal as MockModal, Platform } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { cents } from '../../src/model';
import { AddModal } from '../../src/ui/add-modal';
import { CashbookSettingTab } from '../../src/ui/settings-tab';
import { MonthPickerSheet, NoteSheet } from '../../src/ui/sheet';
import { closeSheets, loadStyles, makeHost, q } from './helpers';

// The mock Modal never mounts to document; capture sheets so computed styles apply.
const sheets: MockModal[] = [];
vi.spyOn(MockModal.prototype, 'open').mockImplementation(function (this: MockModal) {
	sheets.push(this);
	document.body.appendChild(this.containerEl);
	this.onOpen();
});

beforeEach(() => {
	loadStyles();
	document.body.addClass('is-mobile');
	Platform.isMobile = true;
});

afterEach(() => {
	closeSheets(sheets);
	Platform.isMobile = false;
	document.body.removeClass('is-mobile');
	for (const sheet of sheets) sheet.close();
	document.body.innerHTML = '';
	sheets.length = 0;
});

const lastSheet = (): MockModal => {
	const s = sheets.at(-1);
	if (!s) throw new Error('no sheet was opened');
	return s;
};

function gridSize(height: string, cell: string): void {
	const { host } = makeHost();
	const modal = new AddModal(host);
	modal.open();
	const grid = q(modal.modalEl, '.cb-grid');
	const before = getComputedStyle(grid);
	expect([before.height, before.maxHeight, before.overflowY, getComputedStyle(q(grid, '.cb-cell')).height]).toEqual([
		height, 'none', 'auto', cell,
	]);
	if (Platform.isMobile) expect(before.flexShrink).toBe('1');
	q(modal.modalEl, '[data-cb-kind="income"]').click();
	const after = getComputedStyle(grid);
	expect([after.height, after.maxHeight, after.overflowY]).toEqual([before.height, 'none', 'auto']);
}

function mountTab(): { tab: CashbookSettingTab; container: HTMLElement } {
	const { host } = makeHost();
	const tab = new CashbookSettingTab(host.app, host as unknown as CashbookHost & Plugin);
	tab.display();
	document.body.appendChild(tab.containerEl);
	return { tab, container: tab.containerEl };
}

function fakeViewport(): EventTarget & { height: number; offsetTop: number } {
	const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
	Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
	return viewport;
}

function openNoteSheet(): MockModal {
	const { host } = makeHost();
	new NoteSheet(host.app, '', () => {}).open();
	return lastSheet();
}

const inset = (sheet: MockModal): string => sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset');

describe('category grid sizing', () => {
	it('mobile keeps a fixed two-row height across a kind switch', () => {
		gridSize('158px', '64px');
	});
	it('desktop keeps a fixed two-row height across a kind switch', () => {
		Platform.isMobile = false;
		document.body.removeClass('is-mobile');
		gridSize('168px', '68px');
	});
});

describe('settings rows', () => {
	it('mobile lays every non-heading item out as one row with a visible label', () => {
		const { container } = mountTab();
		const items = [...container.querySelectorAll('[data-cb-section] .setting-item:not(.setting-item-heading)')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) {
			const cs = getComputedStyle(item);
			expect([cs.flexDirection, cs.alignItems]).toEqual(['row', 'center']);
			const info = q(item, '.setting-item-info');
			expect([getComputedStyle(info).flexGrow, getComputedStyle(info).minWidth, getComputedStyle(info).alignSelf]).toEqual([
				'1', '0', 'center',
			]);
			const control = q(item, '.setting-item-control');
			expect([getComputedStyle(control).marginTop, getComputedStyle(control).alignItems]).toEqual(['0px', 'center']);
			if (q(item, '.setting-item-name').textContent !== '') {
				expect([getComputedStyle(control).flexGrow, getComputedStyle(control).width]).toEqual(['0', 'auto']);
			}
		}
		expect(getComputedStyle(q(container, '[data-cb-root-apply]')).width).toBe('auto');
		for (const sel of ['[data-cb-ledger-add]', '[data-cb-category-add]']) {
			const control = q(container, sel).parentElement;
			if (!control) throw new Error('Missing control for ' + sel);
			expect(getComputedStyle(control).flexGrow).toBe('1');
			expect(getComputedStyle(control).justifyContent).toBe('flex-end');
			expect(getComputedStyle(q(control, 'input[type="text"]')).flexGrow).toBe('1');
		}
		const names = [...container.querySelectorAll('[data-cb-section="general"] .setting-item-name')].map((n) => n.textContent);
		expect(names).toContain('语言');
		expect(names).toContain('数据根目录');
		const categoryRow = q(container, '[data-cb-cat-row]');
		const categoryNameEl = q(categoryRow, '.setting-item-name');
		expect([getComputedStyle(categoryNameEl).display, getComputedStyle(categoryNameEl).alignItems]).toEqual(['flex', 'center']);
		expect(getComputedStyle(q(categoryRow, '.cb-cicon')).flex).toBe('0 0 auto');
		expect(q(categoryRow, '.cb-cat-name').textContent).not.toBe('');
	});

	it('desktop lays every item out as one row with divider lines and no card chrome', () => {
		Platform.isMobile = false;
		document.body.removeClass('is-mobile');
		const { container } = mountTab();
		const items = [...container.querySelectorAll('[data-cb-section] .setting-item')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) {
			const cs = getComputedStyle(item);
			expect([cs.flexDirection, cs.alignItems, cs.borderRadius, cs.backgroundColor]).toEqual([
				'row', 'center', '0', 'rgba(0, 0, 0, 0)',
			]);
			expect(getComputedStyle(q(item, '.setting-item-info')).flexGrow).toBe('1');
			if (!item.hasClass('setting-item-heading')) {
				expect([cs.borderTopWidth, cs.borderTopStyle]).toEqual(['1px', 'solid']);
			}
		}
		expect(getComputedStyle(q(container, '[data-cb-color="expense"]')).borderWidth).toBe('0px');
		const select = q(container, '[data-cb-section="general"] select');
		expect(select.hasClass('dropdown')).toBe(true);
		expect(getComputedStyle(select).borderWidth).toBe('0px');
		expect(getComputedStyle(select).appearance).toBe('none');
	});

	it('keeps desktop stats cards on one row', () => {
		const cards = document.body.createDiv('cb-cards');
		expect(getComputedStyle(cards).gridTemplateColumns).toBe('1fr 1fr 1.25fr');
	});
});

describe('mobile edit keypad', () => {
	it('renders delete and confirm at the same height', () => {
		const { host } = makeHost();
		const modal = new AddModal(host, {
			day: '2026-12-01', time: '12:01', category: '餐饮', amount: cents(-1486), note: '',
			loc: { file: '默认账本/2026-12.md', day: '2026-12-01', index: 0 },
		});
		modal.open();
		const del = q(modal.modalEl, '[data-cb-delete]');
		const confirm = q(modal.modalEl, '[data-cb-key="confirm"]');
		expect(getComputedStyle(del).minHeight).toBe(getComputedStyle(confirm).minHeight);
		expect(getComputedStyle(q(modal.modalEl, '.cb-keypad')).alignItems).toBe('stretch');
	});
});

describe('mobile keyboard avoidance', () => {
	it('lifts the sheet above the soft keyboard and detaches on close', () => {
		const viewport = fakeViewport();
		try {
			const sheet = openNoteSheet();
			expect(inset(sheet)).toBe('0px');
			viewport.height = window.innerHeight - 320;
			viewport.dispatchEvent(new Event('resize'));
			expect(inset(sheet)).toBe('320px');
			sheet.close();
			expect(inset(sheet)).toBe('');
			viewport.height = window.innerHeight - 200;
			viewport.dispatchEvent(new Event('resize'));
			expect(inset(sheet)).toBe('');
		} finally {
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});

	it('tracks the keyboard even when it fires no viewport events', () => {
		const viewport = fakeViewport();
		vi.useFakeTimers();
		try {
			const sheet = openNoteSheet();
			expect(inset(sheet)).toBe('0px');
			viewport.height = window.innerHeight - 320;
			vi.advanceTimersByTime(400);
			expect(inset(sheet)).toBe('320px');
			viewport.height = window.innerHeight;
			vi.advanceTimersByTime(400);
			expect(inset(sheet)).toBe('0px');
			sheet.close();
			expect(inset(sheet)).toBe('');
			viewport.height = window.innerHeight - 200;
			vi.advanceTimersByTime(400);
			expect(inset(sheet)).toBe('');
		} finally {
			vi.useRealTimers();
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});

	it('lifts from Capacitor keyboard events when the viewport never changes', async () => {
		fakeViewport();
		const callbacks = new Map<string, (info: { keyboardHeight?: number }) => void>();
		const removed: string[] = [];
		const resolvers: Array<() => void> = [];
		Object.defineProperty(window, 'Capacitor', {
			configurable: true,
			value: {
				Plugins: {
					Keyboard: {
						addListener: (ev: string, cb: (info: { keyboardHeight?: number }) => void) => {
							callbacks.set(ev, cb);
							return new Promise<{ remove: () => void }>((resolve) => {
								resolvers.push(() => resolve({ remove: () => removed.push(ev) }));
							});
						},
					},
				},
			},
		});
		const fire = (ev: string, info: { keyboardHeight?: number }): void => {
			const cb = callbacks.get(ev);
			if (!cb) throw new Error('no listener registered for ' + ev);
			cb(info);
		};
		try {
			const sheet = openNoteSheet();
			expect(inset(sheet)).toBe('0px');
			for (const resolve of resolvers) resolve();
			await new Promise((r) => window.setTimeout(r, 0));
			fire('keyboardWillShow', { keyboardHeight: 320 });
			expect(inset(sheet)).toBe('320px');
			fire('keyboardWillHide', {});
			expect(inset(sheet)).toBe('0px');
			sheet.close();
			expect(inset(sheet)).toBe('');
			expect([...removed].sort()).toEqual([...callbacks.keys()].sort());
			fire('keyboardWillShow', { keyboardHeight: 320 });
			expect(inset(sheet)).toBe('');
		} finally {
			Reflect.deleteProperty(window, 'visualViewport');
			Reflect.deleteProperty(window, 'Capacitor');
		}
	});

	it('rounds the bottom corners while lifted above the keyboard', () => {
		const viewport = fakeViewport();
		try {
			const sheet = openNoteSheet();
			const radius = (): string => getComputedStyle(sheet.modalEl).borderRadius;
			expect(radius()).toBe('24px 24px 0 0');
			viewport.height = window.innerHeight - 320;
			viewport.dispatchEvent(new Event('resize'));
			expect(inset(sheet)).toBe('320px');
			expect(sheet.containerEl.hasClass('cb-sheet-lifted')).toBe(true);
			expect(radius()).toBe('24px');
			viewport.height = window.innerHeight;
			viewport.dispatchEvent(new Event('resize'));
			expect(sheet.containerEl.hasClass('cb-sheet-lifted')).toBe(false);
			expect(radius()).toBe('24px 24px 0 0');
			sheet.close();
			expect(sheet.containerEl.hasClass('cb-sheet-lifted')).toBe(false);
		} finally {
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});
});

describe('sheet chrome', () => {
	it('wheel items stay transparent so only the center band marks the selection', () => {
		const { host } = makeHost();
		new MonthPickerSheet(host.app, '2026-12', () => {}).open();
		const sheet = lastSheet();
		const items = [...sheet.contentEl.querySelectorAll('.cb-wheel-item')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) expect(getComputedStyle(item).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		expect(q(sheet.contentEl, '.cb-wheel-band')).toBeTruthy();
	});

	it('centers the NoteSheet title', () => {
		const sheet = openNoteSheet();
		expect(getComputedStyle(q(sheet.contentEl, '.cb-sheet-head')).justifyContent).toBe('center');
	});
});
