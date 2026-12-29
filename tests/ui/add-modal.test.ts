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

function amountText(modal: AddModal): string {
	return q(modal.modalEl, '[data-cb-amount]').textContent ?? '';
}

function tapeText(modal: AddModal): string {
	return q(modal.modalEl, '[data-cb-tape] .cb-tape-text').textContent ?? '';
}

function caret(modal: AddModal): HTMLElement {
	return q(modal.modalEl, '.cb-tape-caret');
}

function pendingKeys(modal: AddModal): string[] {
	return [...modal.modalEl.querySelectorAll('[data-cb-key].is-pending')].map(
		(el) => el.getAttribute('data-cb-key') ?? '',
	);
}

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
		const { host } = makeHost();
		const modal = openModal(host);
		expect(modal.modalEl.getAttribute('data-cb-modal')).toBe('add');
		expect(q(modal.modalEl, '[data-cb-kind="expense"]').classList.contains('is-active')).toBe(true);
		expect(q(modal.modalEl, '[data-cb-date]').textContent).toContain(dayLabel(DAY, 'zh'));
		expect(amountText(modal)).toBe('0.00');
		expect(q(modal.modalEl, '[data-cb-amount]').classList.contains('is-zero')).toBe(true);
		expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(false);
		expect(tapeText(modal)).toBe('');
		expect(caret(modal).hidden).toBe(true);
		expect(modal.modalEl.querySelector('[data-cb-expr]')).toBeNull();
		const active = q(modal.modalEl, '.cb-cell.is-active');
		expect(active.getAttribute('data-cb-category')).toBe('餐饮');
		expect(modal.modalEl.querySelectorAll('[data-cb-category]')).toHaveLength(12);
	});

	it('keypad builds the expression and confirm writes markdown through the store', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		press(modal, '1', '2', '.', '5');
		expect(amountText(modal)).toBe('12.50');
		setNote(modal, '午饭');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();

		const text = app.vault.files.get(PATH) ?? '';
		expect(text).toContain('## ' + DAY);
		expect(text).toMatch(/\[time:: \d{2}:\d{2}\] \[category:: 餐饮\] \[amount:: -12\.50\] 午饭/);
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('evaluates 0.1+0.2 to exactly 0.30 on save', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		press(modal, '0', '.', '1', 'add', '0', '.', '2');
		expect(amountText(modal)).toBe('0.30');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -0.30]');
	});

	it('income toggle switches the grid and saves a positive amount', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		q(modal.modalEl, '[data-cb-kind="income"]').click();
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('工资');
		expect(modal.modalEl.querySelectorAll('[data-cb-category]')).toHaveLength(5);
		press(modal, '8', '0', '0', '0');
		expect(q(modal.modalEl, '[data-cb-amount]').classList.contains('cb-income')).toBe(true);
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[category:: 工资] [amount:: 8000.00]');
	});

	it('keeps confirm disabled until a valid amount is entered', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		const confirm = q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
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
		const { host, app } = makeHost();
		const modal = openModal(host, { day: 'not-a-day' });
		press(modal, '5');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		expect(Notice.shown.at(-1)?.message).toBe('请选择日期');
		expect(app.vault.files.size).toBe(0);
	});

	it('backspace and operator replacement edit the expression', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		press(modal, '1', '2', 'back');
		expect(amountText(modal)).toBe('1.00');
		press(modal, 'add', 'sub', 'mul', 'div');
		expect(amountText(modal)).toBe('1.00');
		expect(tapeText(modal)).toBe('1 ÷');
		press(modal, '3');
		expect(amountText(modal)).toBe('0.33');
	});

	it('shows the two-line readout with tape and running result', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		press(modal, '3', '5', '.', '5', 'add', '1', '8');
		expect(amountText(modal)).toBe('53.50');
		expect(tapeText(modal)).toBe('35.5 + 18');
		expect(q(modal.modalEl, '[data-cb-tape]').classList.contains('is-on')).toBe(true);
		expect(caret(modal).hidden).toBe(true);
		expect(pendingKeys(modal)).toEqual([]);
		const confirm = q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
		expect(confirm.disabled).toBe(false);
	});

	it('highlights the pending operator key and caret while trailing', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		const confirm = q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
		press(modal, '1', '2', 'add');
		expect(amountText(modal)).toBe('12.00');
		expect(tapeText(modal)).toBe('12 +');
		expect(pendingKeys(modal)).toEqual(['add']);
		expect(caret(modal).hidden).toBe(false);
		expect(confirm.disabled).toBe(true);

		press(modal, 'mul');
		expect(tapeText(modal)).toBe('12 ×');
		expect(pendingKeys(modal)).toEqual(['mul']);

		press(modal, 'sub');
		expect(pendingKeys(modal)).toEqual(['sub']);
		press(modal, 'div');
		expect(pendingKeys(modal)).toEqual(['div']);

		press(modal, '4');
		expect(pendingKeys(modal)).toEqual([]);
		expect(caret(modal).hidden).toBe(true);
		expect(tapeText(modal)).toBe('12 ÷ 4');
		expect(amountText(modal)).toBe('3.00');
		expect(confirm.disabled).toBe(false);
	});

	it('shows a dash with error state for divide by zero and recovers on backspace', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		const confirm = q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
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
			const { host } = makeHost();
			const modal = openModal(host);
			const back = q(modal.modalEl, '[data-cb-key="back"]');
			const confirm = q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement;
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
		const { host, app } = makeHost();
		const txn = await seededTxn(host);
		const modal = openModal(host, { ...txn });
		expect(q(modal.modalEl, '[data-cb-date]').textContent).toContain(dayLabel(DAY, 'zh'));
		expect(amountText(modal)).toBe('14.86');
		expect(q(modal.modalEl, '[data-cb-note-open]').textContent).toBe('午餐');
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('餐饮');

		press(modal, 'back', 'back', 'back', 'back', 'back', '2', '0');
		expect(amountText(modal)).toBe('20.00');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		const text = app.vault.files.get(PATH) ?? '';
		expect(text).toContain('[time:: 12:01] [category:: 餐饮] [amount:: -20.00] 午餐');
		expect(text).not.toContain('-14.86');
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('keeps a time-less line time-less on save', async () => {
		const { host, app } = makeHost();
		await host.store.addTxn(LEDGER, { day: DAY, time: '', category: '餐饮', amount: cents(-1486), note: '' });
		const txn = (await host.store.getMonth(LEDGER, monthOf(DAY)))[0];
		const modal = openModal(host, { ...txn });
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		expect(app.vault.files.get(PATH)).not.toContain('[time::');
	});

	it('delete requires a second click and removes the line', async () => {
		const { host, app } = makeHost();
		const txn = await seededTxn(host);
		const modal = openModal(host, { ...txn });
		const del = q(modal.modalEl, '[data-cb-delete]');
		expect(del.textContent).toBe('删除');
		// Delete shares the keypad's last row, immediately right of confirm.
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
		const { host, app } = makeHost();
		const txn = await seededTxn(host);
		const modal = openModal(host, { ...txn });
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
		const { host } = makeHost();
		const modal = openModal(host, { amount: cents(-1486), loc: { file: PATH, day: DAY, index: 0 } });
		const del = q(modal.modalEl, '[data-cb-delete]');
		del.click();
		expect(del.hasAttribute('data-cb-delete-confirm')).toBe(true);
		press(modal, '1');
		expect(del.hasAttribute('data-cb-delete-confirm')).toBe(false);
		expect(del.textContent).toBe('删除');
	});

	it('shows an unregistered category as a selected tag cell', () => {
		const { host } = makeHost();
		const modal = openModal(host, { category: '咖啡', amount: cents(-990) });
		const cell = q(modal.modalEl, '[data-cb-category="咖啡"]');
		expect(cell.classList.contains('is-active')).toBe(true);
		expect(q(cell, '.cb-cell-icon').getAttribute('data-icon')).toBe('tag');
	});

	it('first digit replaces the prefilled amount in edit mode', () => {
		const { host } = makeHost();
		const modal = openModal(host, { amount: cents(-1486), category: '餐饮' });
		expect(amountText(modal)).toBe('14.86');
		press(modal, '2', '0');
		expect(amountText(modal)).toBe('20.00');
	});

	it('backspace still edits the prefilled amount instead of starting over', () => {
		const { host } = makeHost();
		const modal = openModal(host, { amount: cents(-1486), category: '餐饮' });
		press(modal, 'back');
		expect(amountText(modal)).toBe('14.80');
	});

	it('long-press backspace clears an edit prefill to zero', () => {
		vi.useFakeTimers();
		try {
			const { host } = makeHost();
			const modal = openModal(host, { amount: cents(-1486), category: '餐饮' });
			expect(amountText(modal)).toBe('14.86');
			const back = q(modal.modalEl, '[data-cb-key="back"]');
			back.dispatchEvent(new Event('pointerdown'));
			vi.advanceTimersByTime(520);
			back.dispatchEvent(new Event('pointerup'));
			back.click();
			expect(amountText(modal)).toBe('0.00');
			expect((q(modal.modalEl, '[data-cb-key="confirm"]') as HTMLButtonElement).disabled).toBe(true);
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

	function typeAmount(modal: AddModal, value: string): void {
		const input = q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement;
		input.value = value;
		input.dispatchEvent(new Event('input'));
	}

	function typeNote(modal: AddModal, value: string): void {
		const input = q(modal.modalEl, '[data-cb-note-input]') as HTMLInputElement;
		input.value = value;
		input.dispatchEvent(new Event('input'));
	}

	it('renders the amount input as the display, an inline note input and a plain confirm', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		expect(q(modal.modalEl, '[data-cb-amount-input]').getAttribute('inputmode')).toBe('decimal');
		expect(q(modal.modalEl, '[data-cb-note-input]')).toBeTruthy();
		expect(q(modal.modalEl, '[data-cb-note-input]').getAttribute('maxlength')).toBe('30');
		expect(q(modal.modalEl, '[data-cb-confirm]').textContent).toBe('确定');
		expect(modal.modalEl.querySelector('[data-cb-key]')).toBeNull();
		expect(modal.modalEl.querySelector('[data-cb-note-open]')).toBeNull();
		expect(modal.modalEl.querySelector('[data-cb-amount]')).toBeNull();
		expect(modal.modalEl.querySelector('[data-cb-tape]')).toBeNull();
		expect(modal.modalEl.querySelector('[data-cb-expr]')).toBeNull();
	});

	it('autofocuses the amount input on open', async () => {
		const { host } = makeHost();
		const modal = openModal(host);
		await flush();
		expect(document.activeElement).toBe(q(modal.modalEl, '[data-cb-amount-input]'));
	});

	it('confirm goes disabled -> enabled -> disabled with the typed amount', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		const confirm = q(modal.modalEl, '[data-cb-confirm]') as HTMLButtonElement;
		expect(confirm.disabled).toBe(true);
		typeAmount(modal, '12');
		expect(confirm.disabled).toBe(false);
		typeAmount(modal, '.');
		expect(confirm.disabled).toBe(true);
		typeAmount(modal, '');
		expect(confirm.disabled).toBe(true);
	});

	it('strips letters, symbols and extra dots from the typed amount', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		const input = q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement;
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
		const { host, app } = makeHost();
		const modal = openModal(host);
		typeAmount(modal, '12.5');
		expect((q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement).value).toBe('12.5');
		expect((q(modal.modalEl, '[data-cb-confirm]') as HTMLButtonElement).disabled).toBe(false);
		typeNote(modal, ' 午饭 ');
		q(modal.modalEl, '[data-cb-confirm]').click();
		await flush();
		const text = app.vault.files.get(PATH) ?? '';
		expect(text).toMatch(/\[category:: 餐饮\] \[amount:: -12\.50\] 午饭/);
		expect(modal.contentEl.childNodes).toHaveLength(0);
		expect(sheets.filter((s) => s.contentEl.querySelector('[data-cb-note]'))).toHaveLength(0);
	});

	it('saves the sanitized amount, not the raw typed text', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		typeAmount(modal, 'abc12.5xyz');
		expect((q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement).value).toBe('12.5');
		q(modal.modalEl, '[data-cb-confirm]').click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -12.50]');
	});

	it('keeps confirm disabled for an invalid amount and writes nothing', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		typeAmount(modal, '.');
		expect((q(modal.modalEl, '[data-cb-confirm]') as HTMLButtonElement).disabled).toBe(true);
		await flush();
		expect(app.vault.files.size).toBe(0);
		expect(modal.contentEl.childNodes.length).toBeGreaterThan(0);
	});

	it('edit mode prefills both inputs and confirm replaces the line', async () => {
		const { host, app } = makeHost();
		const txn = await seededTxn(host);
		const modal = openModal(host, { ...txn });
		expect((q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement).value).toBe('14.86');
		expect((q(modal.modalEl, '[data-cb-note-input]') as HTMLInputElement).value).toBe('午餐');
		typeAmount(modal, '20');
		q(modal.modalEl, '[data-cb-confirm]').click();
		await flush();
		const text = app.vault.files.get(PATH) ?? '';
		expect(text).toContain('[time:: 12:01] [category:: 餐饮] [amount:: -20.00] 午餐');
		expect(text).not.toContain('-14.86');
	});

	it('selects the prefilled amount on open so typing replaces it', async () => {
		const { host } = makeHost();
		const txn = await seededTxn(host);
		const modal = openModal(host, { ...txn });
		await flush();
		const input = q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement;
		expect(document.activeElement).toBe(input);
		expect(input.selectionStart).toBe(0);
		expect(input.selectionEnd).toBe(5);
	});

	it('saves on Enter from the amount or note input', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		const input = q(modal.modalEl, '[data-cb-amount-input]') as HTMLInputElement;
		typeAmount(modal, '12.5');
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -12.50]');
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});

	it('saves with Enter from the inline note input', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		typeAmount(modal, '8');
		const note = q(modal.modalEl, '[data-cb-note-input]') as HTMLInputElement;
		typeNote(modal, '早餐');
		note.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[amount:: -8.00] 早餐');
	});

	it('income toggle saves a positive amount through the same confirm', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		q(modal.modalEl, '[data-cb-kind="income"]').click();
		typeAmount(modal, '8000');
		q(modal.modalEl, '[data-cb-confirm]').click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('[category:: 工资] [amount:: 8000.00]');
	});
});

describe('refreshAddModals', () => {
	it('re-renders the grid and colors of open modals when settings change', () => {
		const { host, settings } = makeHost();
		const modal = openModal(host);
		settings.categories[LEDGER].push({ id: 'custom-1', kind: 'expense', icon: 'coffee', name: '咖啡', nameEn: '', preset: false });
		settings.expenseColor = '#123456';
		refreshAddModals();
		expect(q(modal.modalEl, '[data-cb-category="咖啡"]')).toBeTruthy();
		expect(q(modal.modalEl, '.cb-cell.is-active').getAttribute('data-cb-category')).toBe('餐饮');
		expect(modal.containerEl.style.getPropertyValue('--cb-expense')).toBe('#123456');
	});

	it('re-labels the grid after a locale switch and skips closed modals', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		setLocale('en');
		refreshAddModals();
		expect(q(modal.modalEl, '[data-cb-category="Food"]')).toBeTruthy();
		expect(q(modal.modalEl, '[data-cb-date]').textContent).toContain(dayLabel(DAY, 'en'));
		modal.close();
		expect(() => refreshAddModals()).not.toThrow();
		expect(modal.contentEl.childNodes).toHaveLength(0);
	});
});

describe('AddModal: date sheet', () => {
	it('date button opens the calendar on the current month with today selected', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		q(modal.modalEl, '[data-cb-date]').click();
		const sheet = lastSheet();
		expect(q(sheet.contentEl, '.cb-sheet-title').textContent).toBe('选择日期');
		expect(q(sheet.contentEl, '.cb-cal-day.is-active').getAttribute('data-cb-day-cell')).toBe(DAY);
		expect(q(sheet.contentEl, '[data-cb-day-cell="' + DAY + '"]').hasAttribute('disabled')).toBe(false);
	});

	it('picking a day updates the date button and saves to that day', async () => {
		const { host, app } = makeHost();
		const modal = openModal(host);
		const target = DAY.slice(0, 8) + '01';
		q(modal.modalEl, '[data-cb-date]').click();
		q(lastSheet().contentEl, '[data-cb-day-cell="' + target + '"]').click();
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(q(modal.modalEl, '[data-cb-date]').textContent).toContain(dayLabel(target, 'zh'));
		press(modal, '5');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		const path = 'Cashbook/' + LEDGER + '/' + monthOf(target) + '.md';
		expect(app.vault.files.get(path)).toContain('## ' + target);
	});

	it('caps navigation at the current month and disables future days', () => {
		const { host } = makeHost();
		const modal = openModal(host);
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
		const { host, app } = makeHost();
		const modal = openModal(host);
		const btn = q(modal.modalEl, '[data-cb-note-open]');
		expect(btn.textContent).toBe('添加备注');
		expect(btn.classList.contains('is-placeholder')).toBe(true);
		setNote(modal, '  午饭  ');
		expect(lastSheet().contentEl.childNodes).toHaveLength(0);
		expect(btn.textContent).toBe('午饭');
		expect(btn.classList.contains('is-placeholder')).toBe(false);
		press(modal, '5');
		q(modal.modalEl, '[data-cb-key="confirm"]').click();
		await flush();
		expect(app.vault.files.get(PATH)).toContain('] 午饭');
	});

	it('allows clearing an existing note and disables an empty new note', () => {
		const { host } = makeHost();
		const modal = openModal(host, { amount: cents(-500), category: '餐饮', note: '旧备注' });
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		const confirm = q(sheet.contentEl, '[data-cb-note-confirm]') as HTMLButtonElement;
		expect(input.value).toBe('旧备注');
		input.value = '';
		input.dispatchEvent(new Event('input'));
		expect(confirm.disabled).toBe(false);
		confirm.click();
		expect(q(modal.modalEl, '[data-cb-note-open]').textContent).toBe('添加备注');
	});

	it('Enter submits the note sheet and reopening prefills the stored note', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		setNote(modal, '咖啡');
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		expect(input.value).toBe('咖啡');
		input.value = '下午茶';
		input.dispatchEvent(new Event('input'));
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(sheet.contentEl.childNodes).toHaveLength(0);
		expect(q(modal.modalEl, '[data-cb-note-open]').textContent).toBe('下午茶');
	});

	it('shows a 0/30 counter, caps input at 30 chars and disables confirm while empty', () => {
		const { host } = makeHost();
		const modal = openModal(host);
		q(modal.modalEl, '[data-cb-note-open]').click();
		const sheet = lastSheet();
		const input = q(sheet.contentEl, '[data-cb-note]') as HTMLInputElement;
		const confirm = q(sheet.contentEl, '[data-cb-note-confirm]') as HTMLButtonElement;
		expect(input.getAttribute('maxlength')).toBe('30');
		expect(input.placeholder).toBe('输入备注内容');
		expect(q(sheet.contentEl, '[data-cb-note-count]').textContent).toBe('0/30');
		expect(confirm.disabled).toBe(true);
		expect(sheet.modalEl.querySelector('[data-cb-sheet-close]')).toBeNull();
		expect(q(sheet.modalEl, '.modal-close-button')).toBeTruthy();

		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		expect(sheet.contentEl.childNodes.length).toBeGreaterThan(0);

		input.value = '午饭';
		input.dispatchEvent(new Event('input'));
		expect(q(sheet.contentEl, '[data-cb-note-count]').textContent).toBe('2/30');
		expect(confirm.disabled).toBe(false);

		input.value = '';
		input.dispatchEvent(new Event('input'));
		expect(q(sheet.contentEl, '[data-cb-note-count]').textContent).toBe('0/30');
		expect(confirm.disabled).toBe(true);
	});
});
