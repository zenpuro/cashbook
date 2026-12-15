import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Plugin } from 'obsidian';
import { Modal as MockModal, Platform } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { cents } from '../../src/model';
import { AddModal } from '../../src/ui/add-modal';
import { CashbookSettingTab } from '../../src/ui/settings-tab';
import { MonthPickerSheet, NoteSheet } from '../../src/ui/sheet';
import { loadStyles, makeHost, q } from './helpers';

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
	Platform.isMobile = false;
	document.body.removeClass('is-mobile');
	document.body.innerHTML = '';
	sheets.length = 0;
});

describe('mobile category grid', () => {
	it('keeps a fixed two-row height across a kind switch', () => {
		const { host } = makeHost();
		const modal = new AddModal(host);
		modal.open();
		const grid = q(modal.modalEl, '.cb-grid');
		const before = getComputedStyle(grid);
		expect(before.height).toBe('158px');
		expect(before.maxHeight).toBe('none');
		expect(before.overflowY).toBe('auto');
		// Only the grid shrinks/scrolls; every other row stays fully visible.
		expect(before.flexShrink).toBe('1');
		expect(getComputedStyle(q(grid, '.cb-cell')).height).toBe('64px');

		q(modal.modalEl, '[data-cb-kind="income"]').click();
		const after = getComputedStyle(grid);
		expect(after.height).toBe(before.height);
		expect(after.maxHeight).toBe('none');
		expect(after.overflowY).toBe('auto');
	});
});

describe('desktop category grid', () => {
	it('keeps a fixed two-row height across a kind switch', () => {
		Platform.isMobile = false;
		document.body.removeClass('is-mobile');
		const { host } = makeHost();
		const modal = new AddModal(host);
		modal.open();
		const grid = q(modal.modalEl, '.cb-grid');
		const before = getComputedStyle(grid);
		expect(before.height).toBe('168px');
		expect(before.maxHeight).toBe('none');
		expect(before.overflowY).toBe('auto');
		expect(getComputedStyle(q(grid, '.cb-cell')).height).toBe('68px');

		q(modal.modalEl, '[data-cb-kind="income"]').click();
		const after = getComputedStyle(grid);
		expect(after.height).toBe(before.height);
		expect(after.maxHeight).toBe('none');
		expect(after.overflowY).toBe('auto');
	});
});

describe('mobile settings rows', () => {
	it('lays every non-heading item out as one row with a visible label', () => {
		const { host } = makeHost();
		const tab = new CashbookSettingTab(host.app, host as unknown as CashbookHost & Plugin);
		tab.display();
		document.body.appendChild(tab.containerEl);

		const items = [...tab.containerEl.querySelectorAll('[data-cb-section] .setting-item:not(.setting-item-heading)')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) {
			const cs = getComputedStyle(item);
			expect(cs.flexDirection).toBe('row');
			expect(cs.alignItems).toBe('center');
			const info = q(item, '.setting-item-info');
			expect(getComputedStyle(info).flexGrow).toBe('1');
			expect(getComputedStyle(info).minWidth).toBe('0');
			// The host's narrow-container query top-aligns the info block;
			// align-self keeps the label on the control's midline.
			expect(getComputedStyle(info).alignSelf).toBe('center');
			const control = q(item, '.setting-item-control');
			// The host phone rule pushes the control below the label; the reset
			// keeps both on one vertically centered line.
			expect(getComputedStyle(control).marginTop).toBe('0px');
			expect(getComputedStyle(control).alignItems).toBe('center');
			if (q(item, '.setting-item-name').textContent !== '') {
				expect(getComputedStyle(control).flexGrow).toBe('0');
				expect(getComputedStyle(control).width).toBe('auto');
			}
		}
		// Phone Obsidian stretches controls to width:100%; buttons must stay content-sized.
		expect(getComputedStyle(q(tab.containerEl, '[data-cb-root-apply]')).width).toBe('auto');
		// Nameless add rows: the input stretches left, action buttons hug the right.
		for (const sel of ['[data-cb-ledger-add]', '[data-cb-category-add]']) {
			const control = q(tab.containerEl, sel).parentElement;
			if (!control) throw new Error('Missing control for ' + sel);
			expect(getComputedStyle(control).flexGrow).toBe('1');
			expect(getComputedStyle(control).justifyContent).toBe('flex-end');
			expect(getComputedStyle(q(control, 'input[type="text"]')).flexGrow).toBe('1');
		}
		const names = [...tab.containerEl.querySelectorAll('[data-cb-section="general"] .setting-item-name')].map(
			(n) => n.textContent,
		);
		expect(names).toContain('语言');
		expect(names).toContain('数据根目录');
	});
});

describe('mobile stats cards', () => {
	it('keeps income/expense/balance on one row like desktop', () => {
		const cards = document.body.createDiv('cb-cards');
		expect(getComputedStyle(cards).gridTemplateColumns).toBe('1fr 1fr 1.25fr');
	});
});

describe('desktop settings rows', () => {
	it('lays every item out as one row with divider lines and no card chrome', () => {
		Platform.isMobile = false;
		document.body.removeClass('is-mobile');
		const { host } = makeHost();
		const tab = new CashbookSettingTab(host.app, host as unknown as CashbookHost & Plugin);
		tab.display();
		document.body.appendChild(tab.containerEl);

		const items = [...tab.containerEl.querySelectorAll('[data-cb-section] .setting-item')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) {
			const cs = getComputedStyle(item);
			expect(cs.flexDirection).toBe('row');
			expect(cs.alignItems).toBe('center');
			expect(cs.borderRadius).toBe('0');
			expect(cs.backgroundColor).toBe('rgba(0, 0, 0, 0)');
			expect(getComputedStyle(q(item, '.setting-item-info')).flexGrow).toBe('1');
			if (!item.hasClass('setting-item-heading')) {
				expect(cs.borderTopWidth).toBe('1px');
				expect(cs.borderTopStyle).toBe('solid');
			}
		}
		// Flat controls: zero border width on the color swatch and the language
		// select (cssstyle misreports border-style, width is the honest check).
		expect(getComputedStyle(q(tab.containerEl, '[data-cb-color="expense"]')).borderWidth).toBe('0px');
		const select = q(tab.containerEl, '[data-cb-section="general"] select');
		expect(select.hasClass('dropdown')).toBe(true);
		expect(getComputedStyle(select).borderWidth).toBe('0px');
		expect(getComputedStyle(select).appearance).toBe('none');
	});
});

describe('mobile edit keypad', () => {
	it('renders delete and confirm at the same height', () => {
		const { host } = makeHost();
		const modal = new AddModal(host, {
			day: '2026-12-01',
			time: '12:01',
			category: '餐饮',
			amount: cents(-1486),
			note: '',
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
		const viewport = Object.assign(new EventTarget(), { height: window.innerHeight, offsetTop: 0 });
		Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
		try {
			const { host } = makeHost();
			new NoteSheet(host.app, '', () => {}).open();
			const sheet = sheets.at(-1);
			if (!sheet) throw new Error('no sheet was opened');
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('0px');

			viewport.height = window.innerHeight - 320;
			viewport.dispatchEvent(new Event('resize'));
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('320px');

			sheet.close();
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('');
			viewport.height = window.innerHeight - 200;
			viewport.dispatchEvent(new Event('resize'));
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('');
		} finally {
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});

	it('tracks the keyboard even when it fires no viewport events', () => {
		// Resting height lives on the prototype, like the real visualViewport
		// getter, so deleting an instance shadow restores it.
		class Viewport extends EventTarget {
			get height(): number {
				return window.innerHeight;
			}
			offsetTop = 0;
		}
		const viewport = new Viewport();
		Object.defineProperty(window, 'visualViewport', { value: viewport, configurable: true });
		vi.useFakeTimers();
		try {
			const { host } = makeHost();
			new NoteSheet(host.app, '', () => {}).open();
			const sheet = sheets.at(-1);
			if (!sheet) throw new Error('no sheet was opened');
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('0px');

			// iOS can open the keyboard without any resize/scroll event.
			Object.defineProperty(viewport, 'height', { value: window.innerHeight - 320, configurable: true });
			vi.advanceTimersByTime(400);
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('320px');

			Reflect.deleteProperty(viewport, 'height');
			vi.advanceTimersByTime(400);
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('0px');

			sheet.close();
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('');
			Object.defineProperty(viewport, 'height', { value: window.innerHeight - 200, configurable: true });
			vi.advanceTimersByTime(400);
			expect(sheet.containerEl.style.getPropertyValue('--cb-keyboard-inset')).toBe('');
		} finally {
			vi.useRealTimers();
			Reflect.deleteProperty(window, 'visualViewport');
		}
	});
});

describe('sheet chrome', () => {
	it('wheel items stay transparent so only the center band marks the selection', () => {
		const { host } = makeHost();
		new MonthPickerSheet(host.app, '2026-12', () => {}).open();
		const sheet = sheets.at(-1);
		if (!sheet) throw new Error('no sheet was opened');
		const items = [...sheet.contentEl.querySelectorAll('.cb-wheel-item')];
		expect(items.length).toBeGreaterThan(0);
		for (const item of items) {
			expect(getComputedStyle(item).backgroundColor).toBe('rgba(0, 0, 0, 0)');
		}
		expect(q(sheet.contentEl, '.cb-wheel-band')).toBeTruthy();
	});

	it('centers the NoteSheet title', () => {
		const { host } = makeHost();
		new NoteSheet(host.app, '', () => {}).open();
		const sheet = sheets.at(-1);
		if (!sheet) throw new Error('no sheet was opened');
		expect(getComputedStyle(q(sheet.contentEl, '.cb-sheet-head')).justifyContent).toBe('center');
	});
});
