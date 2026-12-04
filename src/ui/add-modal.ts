import { Modal, Notice, setIcon, type App } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { formatAmount } from '../data/amount';
import { isValidDay, nowTimeStr, todayStr } from '../dates';
import { t } from '../i18n';
import { cents, kindOf, type Category, type Kind, type Txn, type TxnLocation } from '../model';
import { evaluateExpression } from './calculator';
import { categoryDisplay } from './detail-page';

export type AddPrefill = Partial<Txn> & { kind?: Kind; loc?: TxnLocation };

function isCashbookHost(x: App | CashbookHost | AddPrefill | undefined): x is CashbookHost {
	return !!x && 'store' in x && 'settings' in x;
}

const OP_SYMBOL: Record<string, string> = { add: '+', sub: '−', mul: '×', div: '÷' };
const OP_TAIL = /[+\-−×÷]$/;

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

export class AddModal extends Modal {
	private host: CashbookHost;
	private prefill?: AddPrefill;
	private refreshGrid: (() => void) | null;

	constructor(app: App, host: CashbookHost, prefill?: AddPrefill);
	/** Legacy shape: main.ts still calls (host, prefill); delete once the operator migrates it. */
	constructor(host: CashbookHost, prefill?: AddPrefill);
	constructor(
		appOrHost: App | CashbookHost,
		hostOrPrefill?: CashbookHost | AddPrefill,
		maybePrefill?: AddPrefill,
	) {
		const legacyHost = isCashbookHost(appOrHost) ? appOrHost : null;
		const host = legacyHost ?? (isCashbookHost(hostOrPrefill) ? hostOrPrefill : null);
		if (!host) throw new Error('AddModal requires a CashbookHost');
		super(host.app);
		this.host = host;
		this.prefill = legacyHost ? (isCashbookHost(hostOrPrefill) ? undefined : hostOrPrefill) : maybePrefill;
		this.refreshGrid = null;
	}

	onOpen(): void {
		const { contentEl, modalEl } = this;
		let kind: Kind = this.prefill?.kind ?? (this.prefill?.amount != null ? kindOf(this.prefill.amount) : 'expense');
		let expr = this.prefill?.amount != null ? formatAmount(this.prefill.amount) : '';
		let category = this.prefill?.category ?? '';
		const time = this.prefill?.time ?? (this.prefill?.loc ? '' : nowTimeStr());
		const loc = this.prefill?.loc;
		let deleteArmed = false;
		let saving = false;

		const kindCategories = (): Category[] =>
			(this.host.settings.categories[this.host.settings.activeLedger] ?? []).filter((c) => c.kind === kind);
		if (!category) category = kindCategories()[0]?.name ?? '';

		modalEl.addClass('cb-modal');
		modalEl.setAttribute('data-cb-modal', 'add');
		contentEl.empty();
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
				this.refreshGrid?.();
				refreshAmount();
				disarm();
			});
			kindBtns.set(k, btn);
		}
		const dateEl = kindRow.createEl('input', {
			cls: 'cb-date',
			type: 'date',
			value: this.prefill?.day ?? todayStr(),
			attr: { 'data-cb-date': '', 'aria-label': t('选择日期') },
		});
		dateEl.addEventListener('input', disarm);

		const amountBox = contentEl.createDiv('cb-amount-box');
		const exprEl = amountBox.createDiv({ cls: 'cb-expr', attr: { 'data-cb-expr': '' } });
		const amountEl = amountBox.createDiv({ cls: 'cb-amount', attr: { 'data-cb-amount': '' } });
		const refreshAmount = (): void => {
			exprEl.textContent = expr;
			const value = evaluateExpression(expr);
			amountEl.textContent = value !== null ? formatAmount(value) : expr === '' ? '0.00' : expr;
			amountEl.toggleClass('cb-expense', kind === 'expense');
			amountEl.toggleClass('cb-income', kind === 'income');
		};

		const gridEl = contentEl.createDiv('cb-grid');
		this.refreshGrid = (): void => {
			gridEl.empty();
			const cats = kindCategories();
			const shown = cats.map((c) => ({ name: c.name, ...categoryDisplay(c.name, cats) }));
			if (category && !shown.some((c) => c.name === category)) {
				shown.unshift({ name: category, ...categoryDisplay(category, cats) });
			}
			for (const c of shown) {
				const cell = gridEl.createEl('button', {
					cls: 'cb-cell' + (c.name === category ? ' is-active' : ''),
					attr: { 'data-cb-category': c.label, type: 'button' },
				});
				setIcon(cell.createDiv('cb-cell-icon'), c.icon);
				cell.createDiv({ cls: 'cb-cell-label', text: c.label });
				cell.addEventListener('click', () => {
					category = c.name;
					this.refreshGrid?.();
					disarm();
				});
			}
		};

		const noteEl = contentEl.createEl('input', {
			cls: 'cb-note',
			type: 'text',
			placeholder: t('添加备注'),
			value: this.prefill?.note ?? '',
			attr: { 'data-cb-note': '', 'aria-label': t('添加备注') },
		});
		noteEl.addEventListener('input', disarm);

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
		const confirmBtn = keypad.createEl('button', {
			cls: 'cb-key-confirm',
			text: t('确定'),
			attr: { 'data-cb-key': 'confirm', type: 'button' },
		});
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
				if (!isValidDay(dateEl.value)) {
					new Notice(t('请选择日期'));
					return;
				}
				const txn: Txn = {
					day: dateEl.value,
					time,
					category,
					amount: kind === 'expense' ? cents(0 - value) : value,
					note: noteEl.value.trim(),
				};
				saving = true;
				confirmBtn.disabled = true;
				try {
					const ledger = this.host.settings.activeLedger;
					if (loc) await this.host.store.updateTxn(ledger, loc, txn);
					else await this.host.store.addTxn(ledger, txn);
					this.close();
				} catch {
					new Notice(t('保存失败'));
					saving = false;
					confirmBtn.disabled = false;
				}
			})();
		});

		const syncKind = (): void => {
			for (const [k, btn] of kindBtns) btn.toggleClass('is-active', k === kind);
			modalEl.toggleClass('cb-modal-income', kind === 'income');
		};
		syncKind();
		refreshAmount();
		this.refresh();
	}

	onClose(): void {
		this.refreshGrid = null;
		this.contentEl.empty();
		this.modalEl.removeClass('cb-modal', 'cb-modal-income');
		this.modalEl.removeAttribute('data-cb-modal');
	}

	/** main.ts refreshAll() calls this so an open modal follows settings changes. */
	refresh(): void {
		this.containerEl.style.setProperty('--cb-expense', this.host.settings.expenseColor);
		this.containerEl.style.setProperty('--cb-income', this.host.settings.incomeColor);
		this.refreshGrid?.();
	}
}
