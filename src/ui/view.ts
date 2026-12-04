import { ItemView, Notice, setIcon, type App, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { isValidMonth, monthOf, todayStr } from '../dates';
import { t } from '../i18n';
import type { Kind, LocatedTxn } from '../model';
import { renderDetailPage } from './detail-page';
import { renderStatsPage } from './stats-page';

export const VIEW_TYPE = 'cashbook-view';
/** Legacy alias: main.ts still imports this name; delete once the operator migrates it. */
export const VIEW_TYPE_CASHBOOK = VIEW_TYPE;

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
		return VIEW_TYPE;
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

	/** Pinned by design.md: sync redraw of the current tab, for refreshAll. */
	render(): void {
		void this.refresh();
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
		const monthEl = top.createEl('input', {
			cls: 'cb-month',
			type: 'month',
			value: this.month,
			attr: { 'data-cb-month': '', 'aria-label': t('选择月份') },
		});
		monthEl.addEventListener('change', () => {
			if (isValidMonth(monthEl.value)) {
				this.month = monthEl.value;
				void this.refresh();
			} else {
				monthEl.value = this.month;
			}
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
				onPickCategory: (name) => {
					this.tab = 'detail';
					this.category = name;
					void this.refresh();
				},
			});
		} else {
			renderDetailPage(page, {
				txns,
				categories,
				filter: this.category,
				onFilter: (name) => {
					this.category = name;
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
