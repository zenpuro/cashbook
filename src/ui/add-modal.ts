import { Notice, Platform, setIcon } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { formatAmount, formatAmountGrouped } from '../data/amount';
import { dayLabel, isValidDay, nowTimeStr, todayStr } from '../dates';
import { getLocale, t } from '../i18n';
import { cents, kindOf, type Category, type Kind, type Txn, type TxnLocation } from '../model';
import { evaluateExpression } from './calculator';
import { categoryDisplay } from './detail-page';
import { animate, EASE_OUT, motionOK } from './motion';
import { categoryColor } from './palette';
import { DayPickerSheet, NoteSheet, SheetModal } from './sheet';

export type AddPrefill = Partial<Txn> & { kind?: Kind; loc?: TxnLocation };

const OP_SYMBOL: Record<string, string> = { add: '+', sub: '−', mul: '×', div: '÷' };
const OP_TAIL = /[+\-−×÷]$/;

/** Desktop input boundary: keep digits and at most one decimal point. */
function sanitizeAmount(value: string): string {
	const cleaned = value.replace(/[^\d.]/g, '');
	const dot = cleaned.indexOf('.');
	return dot < 0 ? cleaned : cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, '');
}

/** Keypad reducer over the expression string; guards keep every operand parseable. */
export function pressKey(expr: string, key: string): string {
	if (/^[0-9]$/.test(key)) {
		const seg = expr.split(/[+\-−×÷]/).pop() ?? '';
		const [whole, frac] = seg.split('.');
		if (frac !== undefined ? frac.length >= 2 : whole.length >= 9) return expr;
		return expr + key;
	}
	switch (key) {
		case '.': {
			const seg = expr.split(/[+\-−×÷]/).pop() ?? '';
			if (seg.includes('.')) return expr;
			return expr + (seg === '' ? '0.' : '.');
		}
		case 'back':
			return expr.slice(0, -1);
		case 'add':
		case 'sub':
		case 'mul':
		case 'div': {
			if (expr === '') return expr;
			const base = OP_TAIL.test(expr) ? expr.slice(0, -1) : expr.replace(/\.$/, '');
			return base + OP_SYMBOL[key];
		}
		default:
			return expr;
	}
}

const openModals = new Set<AddModal>();

export class AddModal extends SheetModal {
	private refreshGrid: ((animateSwitch?: boolean) => void) | null = null;
	private syncText: (() => void) | null = null;
	private gridTimer = 0;

	constructor(
		private host: CashbookHost,
		private prefill?: AddPrefill,
	) {
		super(host.app, '');
	}

	onOpen(): void {
		openModals.add(this);
		super.onOpen();
	}

	protected renderSheet(contentEl: HTMLElement): void {
		const { modalEl } = this;
		const mobile = Platform.isMobile;
		let kind: Kind = this.prefill?.kind ?? (this.prefill?.amount != null ? kindOf(this.prefill.amount) : 'expense');
		let expr = this.prefill?.amount != null ? formatAmount(this.prefill.amount) : '';
		let category = this.prefill?.category ?? '';
		let day = this.prefill?.day ?? todayStr();
		let note = this.prefill?.note ?? '';
		const time = this.prefill?.time ?? (this.prefill?.loc ? '' : nowTimeStr());
		const loc = this.prefill?.loc;
		let deleteArmed = false;
		let saving = false;

		const kindCategories = (): Category[] =>
			(this.host.settings.categories[this.host.settings.activeLedger] ?? []).filter((c) => c.kind === kind);
		if (!category) category = kindCategories()[0]?.name ?? '';

		modalEl.addClass('cb-modal');
		modalEl.setAttribute('data-cb-modal', 'add');
		contentEl.addClass('cb-add');

		let deleteBtn: HTMLButtonElement | null = null;
		const disarm = (): void => {
			if (!deleteArmed || !deleteBtn) return;
			deleteArmed = false;
			deleteBtn.removeAttribute('data-cb-delete-confirm');
			deleteBtn.removeClass('is-armed');
			deleteBtn.textContent = t('删除');
		};

		const kindRow = contentEl.createDiv('cb-kind-row');
		const kindBtns = new Map<Kind, HTMLButtonElement>();
		for (const k of ['expense', 'income'] as const) {
			const btn = kindRow.createEl('button', {
				cls: 'cb-kind-btn',
				text: k === 'expense' ? t('支出') : t('收入'),
				attr: { 'data-cb-kind': k, type: 'button' },
			});
			btn.addEventListener('click', () => {
				if (kind === k) return;
				kind = k;
				const cats = kindCategories();
				if (!cats.some((c) => c.name === category)) category = cats[0]?.name ?? '';
				syncKind();
				this.refreshGrid?.(true);
				refreshAmount();
				disarm();
			});
			kindBtns.set(k, btn);
		}
		const dateEl = kindRow.createEl('button', {
			cls: 'cb-date',
			attr: { 'data-cb-date': '', 'aria-label': t('选择日期'), type: 'button' },
		});
		const dateText = dateEl.createSpan('cb-date-text');
		setIcon(dateEl.createSpan('cb-date-chev'), 'chevron-down');
		dateEl.addEventListener('click', () => {
			new DayPickerSheet(this.host.app, day, (picked) => {
				day = picked;
				this.syncText?.();
				disarm();
			}).open();
		});

		const amountBox = contentEl.createDiv('cb-amount-box');
		const amountEl = mobile ? amountBox.createDiv({ cls: 'cb-amount', attr: { 'data-cb-amount': '' } }) : null;
		let confirmBtn: HTMLButtonElement;
		const refreshAmount = (): void => {
			const value = evaluateExpression(expr);
			if (amountEl) {
				const next = value !== null ? formatAmountGrouped(value) : expr === '' ? '0.00' : expr;
				const changed = amountEl.textContent !== next;
				amountEl.textContent = next;
				if (changed && motionOK()) {
					animate(
						amountEl,
						[
							{ opacity: 0.45, transform: 'translateY(-0.05em)' },
							{ opacity: 1, transform: 'none' },
						],
						{ duration: 140, easing: EASE_OUT },
					);
				}
				amountEl.toggleClass('is-zero', expr === '');
				amountEl.toggleClass('cb-expense', kind === 'expense');
				amountEl.toggleClass('cb-income', kind === 'income');
			}
			confirmBtn.disabled = saving || value === null || value <= 0;
		};
		if (!mobile) {
			const input = amountBox.createEl('input', {
				cls: 'cb-amount-input',
				type: 'text',
				value: expr,
				placeholder: '0.00',
				attr: { 'data-cb-amount-input': '', inputmode: 'decimal', 'aria-label': t('请输入有效金额') },
			});
			input.addEventListener('input', () => {
				const clean = sanitizeAmount(input.value);
				if (input.value !== clean) input.value = clean;
				expr = clean;
				refreshAmount();
				disarm();
			});
			// Obsidian moves focus to the modal after onOpen; focus once it settles.
			window.setTimeout(() => input.focus(), 0);
		}

		const gridEl = contentEl.createDiv('cb-grid');
		let cellByName = new Map<string, HTMLButtonElement>();
		this.refreshGrid = (animateSwitch = false): void => {
			gridEl.empty();
			cellByName = new Map();
			const cats = kindCategories();
			const shown = cats.map((c) => ({ name: c.name, ...categoryDisplay(c.name, cats) }));
			if (category && !shown.some((c) => c.name === category)) {
				shown.unshift({ name: category, ...categoryDisplay(category, cats) });
			}
			shown.forEach((c, i) => {
				const cell = gridEl.createEl('button', {
					cls: 'cb-cell' + (c.name === category ? ' is-active' : ''),
					attr: { 'data-cb-category': c.label, type: 'button' },
				});
				cell.style.setProperty('--c', categoryColor(c.name, cats));
				cell.style.setProperty('--i', String(Math.min(i, 8)));
				setIcon(cell.createDiv('cb-cell-icon'), c.icon);
				cell.createDiv({ cls: 'cb-cell-label', text: c.label });
				cell.addEventListener('click', () => {
					disarm();
					if (category === c.name) return;
					category = c.name;
					// Swap selection in place so the ring/background transitions instead of flashing.
					for (const [name, btn] of cellByName) btn.toggleClass('is-active', name === category);
				});
				cellByName.set(c.name, cell);
			});
			if (animateSwitch) {
				gridEl.addClass('is-switch');
				window.clearTimeout(this.gridTimer);
				this.gridTimer = window.setTimeout(() => gridEl.removeClass('is-switch'), 420);
			}
		};

		let noteBtn: HTMLButtonElement | null = null;
		let noteInput: HTMLInputElement | null = null;
		if (mobile) {
			noteBtn = contentEl.createEl('button', {
				cls: 'cb-note-open',
				attr: { 'data-cb-note-open': '', type: 'button' },
			});
			noteBtn.addEventListener('click', () => {
				new NoteSheet(this.host.app, note, (value) => {
					note = value;
					this.syncText?.();
					disarm();
				}).open();
			});
		} else {
			const input = contentEl.createEl('input', {
				cls: 'cb-note-inline',
				type: 'text',
				value: note,
				attr: { 'data-cb-note-input': '', 'aria-label': t('添加备注') },
			});
			noteInput = input;
			input.addEventListener('input', () => {
				note = input.value;
				disarm();
			});
		}
		this.syncText = (): void => {
			dateText.textContent = dayLabel(day, getLocale());
			if (noteBtn) {
				noteBtn.textContent = note || t('添加备注');
				noteBtn.toggleClass('is-placeholder', note === '');
			}
			if (noteInput) noteInput.placeholder = t('添加备注');
		};

		if (loc) {
			const btn = contentEl.createEl('button', {
				cls: 'cb-delete',
				text: t('删除'),
				attr: { 'data-cb-delete': '', type: 'button' },
			});
			deleteBtn = btn;
			btn.addEventListener('click', () => {
				if (!deleteArmed) {
					deleteArmed = true;
					btn.setAttribute('data-cb-delete-confirm', '');
					btn.addClass('is-armed');
					btn.textContent = t('确认删除');
					return;
				}
				void (async () => {
					try {
						await this.host.store.removeTxn(this.host.settings.activeLedger, loc);
						this.close();
					} catch {
						new Notice(t('删除失败'));
					}
				})();
			});
		}

		if (mobile) {
			const keypad = contentEl.createDiv('cb-keypad');
			const keys: Array<[string, string]> = [
				['7', '7'], ['8', '8'], ['9', '9'], ['back', ''],
				['4', '4'], ['5', '5'], ['6', '6'], ['div', '÷'],
				['1', '1'], ['2', '2'], ['3', '3'], ['mul', '×'],
				['.', '.'], ['0', '0'], ['sub', '−'], ['add', '+'],
			];
			for (const [key, label] of keys) {
				const btn = keypad.createEl('button', {
					cls: 'cb-key',
					text: label,
					attr: { 'data-cb-key': key, type: 'button' },
				});
				if (key === 'back') {
					setIcon(btn, 'delete');
					btn.setAttribute('aria-label', t('退格'));
				}
				btn.addEventListener('click', () => {
					expr = pressKey(expr, key);
					refreshAmount();
					disarm();
				});
			}
			// Edit mode: confirm takes the last row's left 3 columns, delete the right cell.
			confirmBtn = keypad.createEl('button', {
				cls: 'cb-key-confirm',
				text: t('确定'),
				attr: { 'data-cb-key': 'confirm', type: 'button' },
			});
			if (deleteBtn) {
				keypad.addClass('has-delete');
				keypad.appendChild(deleteBtn);
			}
		} else {
			const foot = contentEl.createDiv('cb-add-foot');
			if (deleteBtn) foot.appendChild(deleteBtn);
			confirmBtn = foot.createEl('button', {
				cls: 'cb-confirm',
				text: t('确定'),
				attr: { 'data-cb-confirm': '', type: 'button' },
			});
		}
		confirmBtn.addEventListener('click', () => {
			void (async () => {
				if (saving) return;
				const value = evaluateExpression(expr);
				if (value === null || value <= 0) {
					new Notice(t('请输入有效金额'));
					return;
				}
				if (!category) {
					new Notice(t('请选择分类'));
					return;
				}
				if (!isValidDay(day)) {
					new Notice(t('请选择日期'));
					return;
				}
				const txn: Txn = {
					day,
					time,
					category,
					amount: kind === 'expense' ? cents(0 - value) : value,
					note: note.trim(),
				};
				saving = true;
				refreshAmount();
				try {
					const ledger = this.host.settings.activeLedger;
					if (loc) await this.host.store.updateTxn(ledger, loc, txn);
					else await this.host.store.addTxn(ledger, txn);
					this.close();
				} catch {
					new Notice(t('保存失败'));
					saving = false;
					refreshAmount();
				}
			})();
		});

		const syncKind = (): void => {
			for (const [k, btn] of kindBtns) btn.toggleClass('is-active', k === kind);
			modalEl.toggleClass('cb-modal-income', kind === 'income');
		};
		syncKind();
		refreshAmount();
		this.syncText();
		this.refresh();
	}

	onClose(): void {
		openModals.delete(this);
		window.clearTimeout(this.gridTimer);
		this.refreshGrid = null;
		this.syncText = null;
		this.modalEl.removeClass('cb-modal', 'cb-modal-income');
		this.modalEl.removeAttribute('data-cb-modal');
		super.onClose();
	}

	/** refreshAddModals() calls this so an open modal follows settings changes. */
	refresh(): void {
		this.containerEl.style.setProperty('--cb-expense', this.host.settings.expenseColor);
		this.containerEl.style.setProperty('--cb-income', this.host.settings.incomeColor);
		this.refreshGrid?.();
		this.syncText?.();
	}
}

/** main.ts refreshAll() calls this so open modals follow settings changes. */
export function refreshAddModals(): void {
	for (const modal of openModals) modal.refresh();
}
