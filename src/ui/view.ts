import { ItemView, Notice, setIcon, type App, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { monthName, monthOf, shiftMonth, todayStr } from '../dates';
import { getLocale, t } from '../i18n';
import type { Kind, LocatedTxn } from '../model';
import { renderDetailPage } from './detail-page';
import { renderStatsPage } from './stats-page';

export const VIEW_TYPE_CASHBOOK = 'cashbook-view';

type Tab = 'stats' | 'detail';

/** Obsidian's public typings omit app.setting; the runtime API ships on desktop and mobile. */
function openSettings(app: App): void {
	const setting = (app as App & { setting: { open(): void; openTabById(id: string): void } }).setting;
	setting.open();
	setting.openTabById('cashbook');
}

export class CashbookView extends ItemView {
	private tab: Tab = 'stats';
	private month = monthOf(todayStr());
	private compose: Kind = 'expense';
	/** Selected category key (registry id or raw name); '' = all. */
	private category = '';
	private seq = 0;
	private unsubscribe: (() => void) | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private host: CashbookHost,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_CASHBOOK;
	}

	getDisplayText(): string {
		return t('记账本');
	}

	getIcon(): string {
		return 'wallet';
	}

	async onOpen(): Promise<void> {
		this.unsubscribe = this.host.store.subscribe(() => {
			void this.refresh();
		});
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.unsubscribe?.();
		this.unsubscribe = null;
	}

	/** Full re-render; main.ts refreshAll() calls this on settings changes. */
	async refresh(): Promise<void> {
		const seq = ++this.seq;
		const settings = this.host.settings;
		const txns = await this.host.store.getMonth(settings.activeLedger, this.month);
		if (seq !== this.seq) return;
		this.draw(txns);
	}

	private draw(txns: LocatedTxn[]): void {
		const settings = this.host.settings;
		const categories = settings.categories[settings.activeLedger] ?? [];
		this.containerEl.setAttribute('data-cb-view', '');
		this.containerEl.style.setProperty('--cb-expense', settings.expenseColor);
		this.containerEl.style.setProperty('--cb-income', settings.incomeColor);

		const content = this.contentEl;
		content.empty();
		content.addClass('cb-view');

		const top = content.createDiv('cb-topbar');
		const ledgerEl = top.createEl('select', {
			cls: 'cb-ledger',
			attr: { 'data-cb-ledger': '', 'aria-label': t('选择账本') },
		});
		for (const ledger of settings.ledgers) ledgerEl.createEl('option', { value: ledger, text: ledger });
		ledgerEl.value = settings.activeLedger;
		ledgerEl.addEventListener('change', () => {
			void this.switchLedger(ledgerEl.value);
		});
		// iOS Safari renders input[type=month] as a plain text box; chevrons work everywhere.
		const monthNav = top.createDiv({ cls: 'cb-month', attr: { role: 'group', 'aria-label': t('选择月份') } });
		const prevMonth = shiftMonth(this.month, -1);
		const nextMonth = shiftMonth(this.month, 1);
		// aria-labels are the target months: data, not copy, so no new i18n keys.
		const prev = monthNav.createEl('button', {
			cls: 'cb-month-btn',
			attr: { 'data-cb-month-prev': '', 'aria-label': prevMonth, type: 'button' },
		});
		setIcon(prev, 'chevron-left');
		const label = monthNav.createEl('button', {
			cls: 'cb-month-label',
			text: this.month,
			attr: { 'data-cb-month': '', 'data-cb-month-pick': '', type: 'button' },
		});
		const next = monthNav.createEl('button', {
			cls: 'cb-month-btn',
			attr: { 'data-cb-month-next': '', 'aria-label': nextMonth, type: 'button' },
		});
		setIcon(next, 'chevron-right');
		prev.addEventListener('click', () => {
			this.month = shiftMonth(this.month, -1);
			void this.refresh();
		});
		next.addEventListener('click', () => {
			this.month = shiftMonth(this.month, 1);
			void this.refresh();
		});
		// Picker state is local to this draw(): this.month stays the single source of truth.
		let pickerYear = Number(this.month.slice(0, 4));
		let popover: HTMLElement | null = null;
		const closePicker = (): void => {
			popover?.remove();
			popover = null;
			document.removeEventListener('click', onPickerDocEvent);
			document.removeEventListener('keydown', onPickerDocEvent);
		};
		// draw() empties the DOM on every refresh, so the listeners also self-remove
		// once the popover is detached.
		const onPickerDocEvent = (e: Event): void => {
			if (!popover?.isConnected) {
				closePicker();
				return;
			}
			// composedPath: the target may already be detached by a picker re-render.
			if (e.type === 'keydown' ? (e as KeyboardEvent).key === 'Escape' : !e.composedPath().includes(monthNav)) {
				closePicker();
			}
		};
		const renderPicker = (): void => {
			if (!popover) return;
			popover.empty();
			const yearRow = popover.createDiv('cb-picker-year');
			// aria-labels are the target years: data, not copy, so no new i18n keys.
			const prevYear = yearRow.createEl('button', {
				cls: 'cb-month-btn',
				attr: { 'data-cb-picker-prev-year': '', 'aria-label': String(pickerYear - 1), type: 'button' },
			});
			setIcon(prevYear, 'chevron-left');
			yearRow.createSpan({ cls: 'cb-picker-year-num', text: String(pickerYear) });
			const nextYear = yearRow.createEl('button', {
				cls: 'cb-month-btn',
				attr: { 'data-cb-picker-next-year': '', 'aria-label': String(pickerYear + 1), type: 'button' },
			});
			setIcon(nextYear, 'chevron-right');
			prevYear.addEventListener('click', () => {
				pickerYear--;
				renderPicker();
			});
			nextYear.addEventListener('click', () => {
				pickerYear++;
				renderPicker();
			});
			const grid = popover.createDiv('cb-picker-grid');
			for (let m = 1; m <= 12; m++) {
				const value = pickerYear + '-' + String(m).padStart(2, '0');
				const cell = grid.createEl('button', {
					cls: 'cb-picker-month' + (value === this.month ? ' is-active' : ''),
					text: monthName(m, getLocale()),
					attr: { 'data-cb-picker-month': String(m), type: 'button' },
				});
				cell.addEventListener('click', () => {
					this.month = value;
					closePicker();
					void this.refresh();
				});
			}
		};
		label.addEventListener('click', () => {
			if (popover) {
				closePicker();
				return;
			}
			pickerYear = Number(this.month.slice(0, 4));
			popover = monthNav.createDiv({ cls: 'cb-month-popover', attr: { 'data-cb-month-popover': '' } });
			renderPicker();
			document.addEventListener('click', onPickerDocEvent);
			document.addEventListener('keydown', onPickerDocEvent);
		});
		const gear = top.createEl('button', {
			cls: 'cb-gear',
			attr: { 'data-cb-settings': '', 'aria-label': t('设置'), type: 'button' },
		});
		setIcon(gear, 'settings');
		gear.addEventListener('click', () => openSettings(this.host.app));

		const page = content.createDiv('cb-page');
		if (this.tab === 'stats') {
			renderStatsPage(page, {
				txns,
				categories,
				compose: this.compose,
				onCompose: (kind) => {
					this.compose = kind;
					void this.refresh();
				},
				onPickCategory: (key) => {
					this.tab = 'detail';
					this.category = key;
					void this.refresh();
				},
			});
		} else {
			renderDetailPage(page, {
				txns,
				categories,
				filter: this.category,
				onFilter: (key) => {
					this.category = key;
					void this.refresh();
				},
				onOpenTxn: (txn) => this.host.openAddModal({ ...txn }),
			});
		}

		const fab = content.createEl('button', { cls: 'cb-fab', attr: { 'data-cb-add': '', type: 'button' } });
		setIcon(fab.createSpan('cb-fab-icon'), 'plus');
		fab.createSpan({ text: t('记一笔') });
		fab.addEventListener('click', () => this.host.openAddModal());

		const tabs = content.createDiv('cb-tabbar');
		for (const tab of ['stats', 'detail'] as const) {
			const btn = tabs.createEl('button', {
				cls: 'cb-tab' + (this.tab === tab ? ' is-active' : ''),
				attr: { 'data-cb-tab': tab, type: 'button' },
			});
			setIcon(btn.createSpan('cb-tab-icon'), tab === 'stats' ? 'pie-chart' : 'list');
			btn.createSpan({ cls: 'cb-tab-label', text: tab === 'stats' ? t('统计') : t('明细') });
			btn.addEventListener('click', () => {
				if (this.tab !== tab) {
					this.tab = tab;
					void this.refresh();
				}
			});
		}
	}

	private async switchLedger(ledger: string): Promise<void> {
		// The change event payload is external input; a value outside the registry
		// would persist activeLedger='' and crash the settings tab.
		if (!this.host.settings.ledgers.includes(ledger)) return;
		const prev = this.host.settings.activeLedger;
		this.host.settings.activeLedger = ledger;
		this.category = '';
		try {
			await this.host.saveSettings();
		} catch {
			this.host.settings.activeLedger = prev;
			new Notice(t('保存失败'));
		}
		this.host.refreshAll();
	}
}
