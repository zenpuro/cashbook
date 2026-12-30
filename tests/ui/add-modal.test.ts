import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal as MockModal, Notice, Platform } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { dayLabel, monthOf, shiftMonth, todayStr } from '../../src/dates';
import { cents, type LocatedTxn } from '../../src/model';
import { AddModal, pressKey, refreshAddModals, type AddPrefill } from '../../src/ui/add-modal';
import { setLocale } from '../../src/i18n';
import { closeSheets, flush, LEDGER, makeHost, q } from './helpers';

const DAY = todayStr();
const PATH = 'Cashbook/' + LEDGER + '/' + monthOf(DAY) + '.md';

// The mock Modal never mounts to document; capture modals/sheets so tests can drive their DOM.
const sheets: MockModal[] = [];
vi.spyOn(MockModal.prototype, 'open').mockImplementation(function (this: MockModal) {
	sheets.push(this);
	document.body.appendChild(this.containerEl);
	this.onOpen();
});

function lastSheet(): MockModal {
	const sheet = sheets.at(-1);
	if (!sheet) throw new Error('no sheet was opened');
	return sheet;
}

function openModal(host: CashbookHost, prefill?: AddPrefill): AddModal {
	const modal = new AddModal(host, prefill);
	modal.open();
	return modal;
}

function openFresh(prefill?: AddPrefill) {
	const made = makeHost();
	return { ...made, modal: openModal(made.host, prefill) };
}

async function openEdit(overrides: AddPrefill = {}) {
	const made = makeHost();
	const txn = await seededTxn(made.host);
	return { ...made, txn, modal: openModal(made.host, { ...txn, ...overrides }) };
}

function setNote(modal: AddModal, value: string): void {
	q(modal.modalEl, '[data-cb-note-open]').click();
	const sheet = lastSheet();
	const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
	input.value = value;
	input.dispatchEvent(new Event('input'));
	q(sheet.contentEl, '[data-cb-note-confirm]').click();
}

function press(modal: AddModal, ...keys: string[]): void {
	for (const key of keys) q(modal.modalEl, '[data-cb-key="' + key + '"]').click();
}

const text = (modal: AddModal, sel: string): string => q(modal.modalEl, sel).textContent ?? '';
const amountText = (modal: AddModal): string => text(modal, '[data-cb-amount]');
const tapeText = (modal: AddModal): string => text(modal, '[data-cb-tape] .cb-tape-text');
const caret = (modal: AddModal): HTMLElement => q(modal.modalEl, '.cb-tape-caret');
const confirmBtn = (modal: AddModal): HTMLButtonElement => q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
const pendingKeys = (modal: AddModal): string[] =>
	[...modal.modalEl.querySelectorAll('[data-cb-key].is-pending')].map((el) => el.getAttribute('data-cb-key') ?? '');

async function seededTxn(host: CashbookHost): Promise<LocatedTxn> {
	await host.store.addTxn(LEDGER, { day: DAY, time: '12:01', category: '餐饮', amount: cents(-1486), note: '午餐' });
	return (await host.store.getMonth(LEDGER, monthOf(DAY)))[0];
}

beforeEach(() => {
	Notice.shown.length = 0;
	Platform.isMobile = true;
});

afterEach(() => {
	closeSheets(sheets);
	Platform.isMobile = false;
	setLocale('zh');
	for (const sheet of sheets) sheet.close();
	document.body.innerHTML = '';
	sheets.length = 0;
});

describe('pressKey reducer', () => {
	const cases: Array<[string, string, string]> = [
		['', 'add', ''],
		['', '.', '0.'],
		['1', '.', '1.'],
		['1.', '.', '1.'],
		['1.2', '.', '1.2'],
		['1.23', '4', '1.23'],
		['123456789', '0', '123456789'],
		['1.', 'add', '1+'],
		['1+', 'sub', '1−'],
		['1−', 'mul', '1×'],
		['1×', 'div', '1÷'],
		['12', 'back', '1'],
		['', 'back', ''],
		['1+', '.', '1+0.'],
		['1+0.2', '3', '1+0.23'],
	];
	for (const [expr, key, want] of cases) {
		it(`(${JSON.stringify(expr)}, ${key}) -> ${JSON.stringify(want)}`, () => {
			expect(pressKey(expr, key)).toBe(want);
		});
	}
});

describe('AddModal: new entry', () => {
	it('defaults to expense, today, first category and zero amount', () => {
		const { modal } = openFresh();
		expect(modal.modalEl.getAttribute('data-cb-modal')).toBe('add');
		expect(q(modal.modalEl, '[data-cb-kind="expense"]').classList.contains('is-active')).toBe(true);
		expect(text(modal, '[data-cb-date]')).toContain(dayLabel(DAY, 'zh'));
		expect(amountText(modal)).toBe('0.00');
		expect(q(modal.modalEl, '[data-cb-amount]').classList.contains('is-zero')).toBe(true);
		expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(false);
		expect(tapeText(modal)).toBe('');
		expect(caret(modal).hidden).toBe(true);
		expect(modal.modalEl.querySelector('[data-cb-expr]')).toBeNull();
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('餐饮');
		expect(modal.modalEl.querySelectorAll('[data-cb-category]')).toHaveLength(12);
	});

	it('keypad builds the expression and confirm writes markdown through the store', async () => {
		const { modal, app } = openFresh();
		press(modal, '1', '2', '.', '5');
		expect(amountText(modal)).toBe('12.50');
		setNote(modal, '午饭');
		confirmBtn(modal).click();
		await flush();
		const markdown = app.vault.files.get(PATH) ?? '';
		expect(markdown).toContain('## ' + DAY);
		expect(markdown).toMatch(/\[time:: \d{2}:\d{2}\] \[category:: 餐饮\] \[amount:: -12\.50\] 午饭/);
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('evaluates 0.1+0.2 to exactly 0.30 on save', async () => {
		const { modal, app } = openFresh();
		press(modal, '0', '.', '1', 'add', '0', '.', '2');
		expect(amountText(modal)).toBe('0.30');
		confirmBtn(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -0.30]');
	});

	it('income toggle switches the grid and saves a positive amount', async () => {
		const { modal, app } = openFresh();
		q(modal.modalEl, '[data-cb-kind="income"]').click();
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('工资');
		expect(modal.modalEl.querySelectorAll('[data-cb-category]')).toHaveLength(5);
		press(modal, '8', '0', '0', '0');
		expect(q(modal.modalEl, '[data-cb-amount]').classList.contains('cb-income')).toBe(true);
		confirmBtn(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[category:: 工资] [amount:: 8000.00]');
	});

	it('keeps confirm disabled until a valid amount is entered', () => {
		const { modal } = openFresh();
		const confirm = confirmBtn(modal);
		expect(confirm.disabled).toBe(true);
		press(modal, '0');
		expect(confirm.disabled).toBe(true);
		press(modal, 'back', '1', 'add');
		expect(amountText(modal)).toBe('1.00');
		expect(tapeText(modal)).toBe('1 +');
		expect(confirm.disabled).toBe(true);
		press(modal, '2');
		expect(confirm.disabled).toBe(false);
		press(modal, 'back', 'back', 'back');
		expect(confirm.disabled).toBe(true);
	});

	it('rejects an invalid date', async () => {
		const { modal, app } = openFresh({ day: 'not-a-day' });
		press(modal, '5');
		confirmBtn(modal).click();
		await flush();
		expect(Notice.shown.at(-1)?.message).toBe('请选择日期');
		expect(app.vault.files.size).toBe(0);
	});

	it('backspace and operator replacement edit the expression', () => {
		const { modal } = openFresh();
		press(modal, '1', '2', 'back');
		expect(amountText(modal)).toBe('1.00');
		press(modal, 'add', 'sub', 'mul', 'div');
		expect(amountText(modal)).toBe('1.00');
		expect(tapeText(modal)).toBe('1 ÷');
		press(modal, '3');
		expect(amountText(modal)).toBe('0.33');
	});

	it('shows the two-line readout with tape and running result', () => {
		const { modal } = openFresh();
		press(modal, '3', '5', '.', '5', 'add', '1', '8');
		expect(amountText(modal)).toBe('53.50');
		expect(tapeText(modal)).toBe('35.5 + 18');
		expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(true);
		expect(caret(modal).hidden).toBe(true);
		expect(pendingKeys(modal)).toEqual([]);
		expect(confirmBtn(modal).disabled).toBe(false);
	});

	it('highlights the pending operator key and caret while trailing', () => {
		const { modal } = openFresh();
		const confirm = confirmBtn(modal);
		press(modal, '1', '2', 'add');
		expect(amountText(modal)).toBe('12.00');
		expect(tapeText(modal)).toBe('12 +');
		expect(pendingKeys(modal)).toEqual(['add']);
		expect(caret(modal).hidden).toBe(false);
		expect(confirm.disabled).toBe(true);
		for (const [key, tape, pending] of [
			['mul', '12 ×', 'mul'],
			['sub', '12 −', 'sub'],
			['div', '12 ÷', 'div'],
		] as const) {
			press(modal, key);
			expect(tapeText(modal)).toBe(tape);
			expect(pendingKeys(modal)).toEqual([pending]);
		}
		press(modal, '4');
		expect(pendingKeys(modal)).toEqual([]);
		expect(caret(modal).hidden).toBe(true);
		expect(tapeText(modal)).toBe('12 ÷ 4');
		expect(amountText(modal)).toBe('3.00');
		expect(confirm.disabled).toBe(false);
	});

	it('shows a dash with error state for divide by zero and recovers on backspace', () => {
		const { modal } = openFresh();
		const confirm = confirmBtn(modal);
		const amount = q(modal.modalEl, '[data-cb-amount]');
		press(modal, '5', 'div', '0');
		expect(amountText(modal)).toBe('—');
		expect(amount.classList.contains('is-error')).toBe(true);
		expect(amount.classList.contains('is-zero')).toBe(false);
		expect(confirm.disabled).toBe(true);
		expect(tapeText(modal)).toBe('5 ÷ 0');
		expect(pendingKeys(modal)).toEqual([]);
		press(modal, 'back');
		expect(amountText(modal)).toBe('5.00');
		expect(amount.classList.contains('is-error')).toBe(false);
		expect(tapeText(modal)).toBe('5 ÷');
		expect(pendingKeys(modal)).toEqual(['div']);
		expect(confirm.disabled).toBe(true);
		press(modal, 'back');
		expect(amountText(modal)).toBe('5.00');
		expect(amount.classList.contains('is-error')).toBe(false);
		expect(tapeText(modal)).toBe('');
		expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(false);
		expect(confirm.disabled).toBe(false);
	});

	it('long-press backspace clears the expression, while a short click deletes one char', () => {
		vi.useFakeTimers();
		try {
			const { modal } = openFresh();
			const back = q(modal.modalEl, '[data-cb-key="back"]');
			const confirm = confirmBtn(modal);
			press(modal, '1', '2', 'add', '3');
			expect(amountText(modal)).toBe('15.00');
			expect(tapeText(modal)).toBe('12 + 3');
			expect(confirm.disabled).toBe(false);
			back.dispatchEvent(new Event('pointerdown'));
			vi.advanceTimersByTime(300);
			back.dispatchEvent(new Event('pointerup'));
			back.click();
			expect(tapeText(modal)).toBe('12 +');
			expect(amountText(modal)).toBe('12.00');
			expect(pendingKeys(modal)).toEqual(['add']);
			expect(caret(modal).hidden).toBe(false);
			back.dispatchEvent(new Event('pointerdown'));
			vi.advanceTimersByTime(520);
			back.dispatchEvent(new Event('pointerup'));
			back.click();
			expect(amountText(modal)).toBe('0.00');
			expect(tapeText(modal)).toBe('');
			expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(false);
			expect(pendingKeys(modal)).toEqual([]);
			expect(caret(modal).hidden).toBe(true);
			expect(confirm.disabled).toBe(true);
			expect(q(modal.modalEl, '[data-cb-amount]').classList.contains('is-zero')).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('AddModal: edit mode', () => {
	it('prefills from the txn and confirm replaces the line', async () => {
		const { modal, app } = await openEdit();
		expect(text(modal, '[data-cb-date]')).toContain(dayLabel(DAY, 'zh'));
		expect(amountText(modal)).toBe('14.86');
		expect(text(modal, '[data-cb-note-open]')).toBe('午餐');
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('餐饮');
		press(modal, 'back', 'back', 'back', 'back', 'back', '2', '0');
		expect(amountText(modal)).toBe('20.00');
		confirmBtn(modal).click();
		await flush();
		const markdown = app.vault.files.get(PATH) ?? '';
		expect(markdown).toContain('[time:: 12:01] [category:: 餐饮] [amount:: -20.00] 午餐');
		expect(markdown).not.toContain('-14.86');
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('keeps a time-less line time-less on save', async () => {
		const { host, app } = makeHost();
		await host.store.addTxn(LEDGER, { day: DAY, time: '', category: '餐饮', amount: cents(-1486), note: '' });
		const txn = (await host.store.getMonth(LEDGER, monthOf(DAY)))[0];
		const modal = openModal(host, { ...txn });
		confirmBtn(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).not.toContain('[time::');
	});

	it('delete requires a second click and removes the line', async () => {
		const { modal, app } = await openEdit();
		const del = q(modal.modalEl, '[data-cb-delete]');
		expect(del.textContent).toBe('删除');
		const keypad = q(modal.modalEl, '.cb-keypad');
		expect(keypad.hasClass('has-delete')).toBe(true);
		expect(del.parentElement).toBe(keypad);
		expect(q(modal.modalEl, '[data-cb-key="confirm"]').nextElementSibling).toBe(del);
		del.click();
		expect(del.hasAttribute('data-cb-delete-confirm')).toBe(true);
		expect(del.textContent).toBe('确认删除');
		expect(app.vault.files.get(PATH)).toContain('-14.86');
		del.click();
		await flush();
		expect(app.vault.files.get(PATH)).not.toContain('##');
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('offers an undo notice after deleting and restores the line on click', async () => {
		const { modal, app } = await openEdit();
		const del = q(modal.modalEl, '[data-cb-delete]');
		del.click();
		del.click();
		await flush();
		expect(app.vault.files.get(PATH)).toBe('');
		const notice = Notice.shown.at(-1);
		expect(notice?.message).toBe('已删除');
		const undo = q(notice!.noticeEl, '.cb-notice-undo') as HTMLButtonElement;
		expect(undo.textContent).toBe('撤销');
		undo.click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[category:: 餐饮] [amount:: -14.86] 午餐');
	});

	it('any other interaction disarms the delete confirm', () => {
		const { modal } = openFresh({ amount: cents(-1486), loc: { file: PATH, day: DAY, index: 0 } });
		const del = q(modal.modalEl, '[data-cb-delete]');
		del.click();
		expect(del.hasAttribute('data-cb-delete-confirm')).toBe(true);
		press(modal, '1');
		expect(del.hasAttribute('data-cb-delete-confirm')).toBe(false);
		expect(del.textContent).toBe('删除');
	});

	it('shows an unregistered category as a selected tag cell', () => {
		const { modal } = openFresh({ category: '咖啡', amount: cents(-990) });
		const cell = q(modal.modalEl, '[data-cb-category="咖啡"]');
		expect(cell.classList.contains('is-active')).toBe(true);
		expect(q(cell, '.cb-cell-icon').getAttribute('data-icon')).toBe('tag');
	});

	it('first digit replaces the prefilled amount in edit mode', () => {
		const { modal } = openFresh({ amount: cents(-1486), category: '餐饮' });
		expect(amountText(modal)).toBe('14.86');
		press(modal, '2', '0');
		expect(amountText(modal)).toBe('20.00');
	});

	it('backspace still edits the prefilled amount instead of starting over', () => {
		const { modal } = openFresh({ amount: cents(-1486), category: '餐饮' });
		press(modal, 'back');
		expect(amountText(modal)).toBe('14.80');
	});

	it('long-press backspace clears an edit prefill to zero', () => {
		vi.useFakeTimers();
		try {
			const { modal } = openFresh({ amount: cents(-1486), category: '餐饮' });
			expect(amountText(modal)).toBe('14.86');
			const back = q(modal.modalEl, '[data-cb-key="back"]');
			back.dispatchEvent(new Event('pointerdown'));
			vi.advanceTimersByTime(520);
			back.dispatchEvent(new Event('pointerup'));
			back.click();
			expect(amountText(modal)).toBe('0.00');
			expect(confirmBtn(modal).disabled).toBe(true);
			press(modal, '3');
			expect(amountText(modal)).toBe('3.00');
		} finally {
			vi.useRealTimers();
		}
	});
});

describe('AddModal: desktop entry', () => {
	beforeEach(() => {
		Platform.isMobile = false;
	});

	const amountInput = (modal: AddModal): HTMLInputElement => q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement;
	const noteInput = (modal: AddModal): HTMLInputElement => q(modal.modalEl, '[data-cb-note-input]') as HTMLInputElement;
	const confirm = (modal: AddModal): HTMLButtonElement => q(modal.modalEl, '[data-cb-confirm]') as HTMLButtonElement;
	function typeAmount(modal: AddModal, value: string): void {
		const input = amountInput(modal);
		input.value = value;
		input.dispatchEvent(new Event('input'));
	}
	function typeNote(modal: AddModal, value: string): void {
		const input = noteInput(modal);
		input.value = value;
		input.dispatchEvent(new Event('input'));
	}

	it('renders the amount input as the display, an inline note input and a plain confirm', () => {
		const { modal } = openFresh();
		expect(amountInput(modal).getAttribute('inputmode')).toBe('decimal');
		expect(noteInput(modal).getAttribute('maxlength')).toBe('30');
		expect(text(modal, '[data-cb-confirm]')).toBe('确定');
		for (const sel of ['[data-cb-key]', '[data-cb-note-open]', '[data-cb-amount]', '[data-cb-tape]', '[data-cb-expr]']) {
			expect(modal.modalEl.querySelector(sel), sel).toBeNull();
		}
	});

	it('autofocuses the amount input on open', async () => {
		const { modal } = openFresh();
		await flush();
		expect(document.activeElement).toBe(amountInput(modal));
	});

	it('confirm goes disabled -> enabled -> disabled with the typed amount', () => {
		const { modal } = openFresh();
		expect(confirm(modal).disabled).toBe(true);
		typeAmount(modal, '12');
		expect(confirm(modal).disabled).toBe(false);
		typeAmount(modal, '.');
		expect(confirm(modal).disabled).toBe(true);
		typeAmount(modal, '');
		expect(confirm(modal).disabled).toBe(true);
	});

	it('strips letters, symbols and extra dots from the typed amount', () => {
		const { modal } = openFresh();
		const input = amountInput(modal);
		const cases: Array<[string, string]> = [
			['abc', ''],
			['1a2b3', '123'],
			['12.3.4.5', '12.345'],
			['-5+3×2', '532'],
			['￥1,000.5', '1000.5'],
			['12.5', '12.5'],
		];
		for (const [raw, want] of cases) {
			input.value = raw;
			input.dispatchEvent(new Event('input'));
			expect(input.value).toBe(want);
		}
	});

	it('typing an amount enables confirm and saves with the trimmed inline note', async () => {
		const { modal, app } = openFresh();
		typeAmount(modal, '12.5');
		expect(amountInput(modal).value).toBe('12.5');
		expect(confirm(modal).disabled).toBe(false);
		typeNote(modal, ' 午饭 ');
		confirm(modal).click();
		await flush();
		expect(app.vault.files.get(PATH) ?? '').toMatch(/\[category:: 餐饮\] \[amount:: -12\.50\] 午饭/);
		expect(modal.contentEl.childNodes).toHaveLength(0);
		expect(sheets.filter((s) => s.contentEl.querySelector('[data-cb-note]'))).toHaveLength(0);
	});

	it('saves the sanitized amount, not the raw typed text', async () => {
		const { modal, app } = openFresh();
		typeAmount(modal, 'abc12.5xyz');
		expect(amountInput(modal).value).toBe('12.5');
		confirm(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -12.50]');
	});

	it('keeps confirm disabled for an invalid amount and writes nothing', async () => {
		const { modal, app } = openFresh();
		typeAmount(modal, '.');
		expect(confirm(modal).disabled).toBe(true);
		await flush();
		expect(app.vault.files.size).toBe(0);
		expect(modal.contentEl.childNodes.length).toBeGreaterThan(0);
	});

	it('edit mode prefills both inputs and confirm replaces the line', async () => {
		const { modal, app } = await openEdit();
		expect(amountInput(modal).value).toBe('14.86');
		expect(noteInput(modal).value).toBe('午餐');
		typeAmount(modal, '20');
		confirm(modal).click();
		await flush();
		const markdown = app.vault.files.get(PATH) ?? '';
		expect(markdown).toContain('[time:: 12:01] [category:: 餐饮] [amount:: -20.00] 午餐');
		expect(markdown).not.toContain('-14.86');
	});

	it('selects the prefilled amount on open so typing replaces it', async () => {
		const { modal } = await openEdit();
		await flush();
		const input = amountInput(modal);
		expect(document.activeElement).toBe(input);
		expect(input.selectionStart).toBe(0);
		expect(input.selectionEnd).toBe(5);
	});

	it('saves on Enter from the amount or note input', async () => {
		const { modal, app } = openFresh();
		typeAmount(modal, '12.5');
		amountInput(modal).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -12.50]');
		expect(modal.contentEl.childNodes).toHaveLength(0);
		const second = openFresh();
		typeAmount(second.modal, '8');
		typeNote(second.modal, '早餐');
		noteInput(second.modal).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(second.app.vault.files.get(PATH)).toContain('[amount:: -8.00] 早餐');
	});

	it('income toggle saves a positive amount through the same confirm', async () => {
		const { modal, app } = openFresh();
		q(modal.modalEl, '[data-cb-kind="income"]').click();
		typeAmount(modal, '8000');
		confirm(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[category:: 工资] [amount:: 8000.00]');
	});
});

describe('refreshAddModals', () => {
	it('re-renders the grid and colors of open modals when settings change', () => {
		const { modal, settings } = openFresh();
		settings.categories[LEDGER].push({ id: 'custom-1', kind: 'expense', icon: 'coffee', name: '咖啡', nameEn: '', preset: false });
		settings.expenseColor = '#123456';
		refreshAddModals();
		expect(q(modal.modalEl, '[data-cb-category="咖啡"]')).toBeTruthy();
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('餐饮');
		expect(modal.containerEl.style.getPropertyValue('--cb-expense')).toBe('#123456');
	});

	it('re-labels the grid after a locale switch and skips closed modals', () => {
		const { modal } = openFresh();
		setLocale('en');
		refreshAddModals();
		expect(q(modal.modalEl, '[data-cb-category="Food"]')).toBeTruthy();
		expect(text(modal, '[data-cb-date]')).toContain(dayLabel(DAY, 'en'));
		modal.close();
		expect(() => refreshAddModals()).not.toThrow();
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});
});

describe('AddModal: date sheet', () => {
	it('date button opens the calendar on the current month with today selected', () => {
		const { modal } = openFresh();
		q(modal.modalEl, '[data-cb-date]').click();
		const sheet = lastSheet();
		expect(q(sheet.contentEl, '.cb-sheet-title').textContent).toBe('选择日期');
		expect(q(sheet.contentEl, '.cb-cal-day.is-active').getAttribute('data-cb-day-cell')).toBe(DAY);
		expect(q(sheet.contentEl, '[data-cb-day-cell="' + DAY + '"]').hasAttribute('disabled')).toBe(false);
	});

	it('picking a day updates the date button and saves to that day', async () => {
		const { modal, app } = openFresh();
		const target = DAY.slice(0, 8) + '01';
		q(modal.modalEl, '[data-cb-date]').click();
		q(lastSheet().contentEl, '[data-cb-day-cell="' + target + '"]').click();
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(text(modal, '[data-cb-date]')).toContain(dayLabel(target, 'zh'));
		press(modal, '5');
		confirmBtn(modal).click();
		await flush();
		expect(app.vault.files.get('Cashbook/' + LEDGER + '/' + monthOf(target) + '.md')).toContain('## ' + target);
	});

	it('caps navigation at the current month and disables future days', () => {
		const { modal } = openFresh();
		q(modal.modalEl, '[data-cb-date]').click();
		const sheet = lastSheet();
		const next = q(sheet.contentEl, '[data-cb-cal-next]') as HTMLButtonElement;
		expect(next.disabled).toBe(true);
		const future = [...sheet.contentEl.querySelectorAll('[data-cb-day-cell]')].filter(
			(c) => (c.getAttribute('data-cb-day-cell') ?? '') > DAY,
		);
		expect(future.every((c) => (c as HTMLButtonElement).disabled)).toBe(true);
		q(sheet.contentEl, '[data-cb-cal-prev]').click();
		expect(next.disabled).toBe(false);
		const cells = [...sheet.contentEl.querySelectorAll('[data-cb-day-cell]')];
		expect(cells.every((c) => !(c as HTMLButtonElement).disabled)).toBe(true);
		expect(cells[0].getAttribute('data-cb-day-cell')).toBe(shiftMonth(monthOf(DAY), -1) + '-01');
		next.click();
		expect(q(sheet.contentEl, '[data-cb-day-cell="' + DAY + '"]')).toBeTruthy();
		expect(next.disabled).toBe(true);
	});
});

describe('AddModal: note sheet', () => {
	it('note button shows the placeholder, opens the sheet and stores the trimmed note', async () => {
		const { modal, app } = openFresh();
		const btn = q(modal.modalEl, '[data-cb-note-open]');
		expect(btn.textContent).toBe('添加备注');
		expect(btn.classList.contains('is-placeholder')).toBe(true);
		setNote(modal, '  午饭  ');
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(btn.textContent).toBe('午饭');
		expect(btn.classList.contains('is-placeholder')).toBe(false);
		press(modal, '5');
		confirmBtn(modal).click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('] 午饭');
	});

	it('allows clearing an existing note and disables an empty new note', () => {
		const { modal } = openFresh({ amount: cents(-500), category: '餐饮', note: '旧备注' });
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		const confirm = q(sheet.contentEl, '[data-cb-note-confirm]') as HTMLButtonElement;
		expect(input.value).toBe('旧备注');
		input.value = '';
		input.dispatchEvent(new Event('input'));
		expect(confirm.disabled).toBe(false);
		confirm.click();
		expect(text(modal, '[data-cb-note-open]')).toBe('添加备注');
	});

	it('Enter submits the note sheet and reopening prefills the stored note', () => {
		const { modal } = openFresh();
		setNote(modal, '咖啡');
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		expect(input.value).toBe('咖啡');
		input.value = '下午茶';
		input.dispatchEvent(new Event('input'));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(sheet.contentEl.childNodes).toHaveLength(0);
		expect(text(modal, '[data-cb-note-open]')).toBe('下午茶');
	});

	it('shows a 0/30 counter, caps input at 30 chars and disables confirm while empty', () => {
		const { modal } = openFresh();
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		const confirm = q(sheet.contentEl, '[data-cb-note-confirm]') as HTMLButtonElement;
		const count = (): string => q(sheet.contentEl, '[data-cb-note-count]').textContent ?? '';
		expect(input.getAttribute('maxlength')).toBe('30');
		expect(input.placeholder).toBe('输入备注内容');
		expect(count()).toBe('0/30');
		expect(confirm.disabled).toBe(true);
		expect(sheet.modalEl.querySelector('[data-cb-sheet-close]')).toBeNull();
		expect(q(sheet.modalEl, '.modal-close-button')).toBeTruthy();
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(sheet.contentEl.childNodes.length).toBeGreaterThan(0);
		input.value = '午饭';
		input.dispatchEvent(new Event('input'));
		expect(count()).toBe('2/30');
		expect(confirm.disabled).toBe(false);
		input.value = '';
		input.dispatchEvent(new Event('input'));
		expect(count()).toBe('0/30');
		expect(confirm.disabled).toBe(true);
	});
});
