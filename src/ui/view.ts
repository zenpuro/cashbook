import { ItemView, Notice, Platform, setIcon, type App, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { monthLabel, monthName, monthOf, todayStr } from '../dates';
import { getLocale, t } from '../i18n';
import type { Kind, LocatedTxn } from '../model';
import { renderDetailPage } from './detail-page';
import { MonthPickerSheet, pickerYears } from './sheet';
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
		this.registerDomEvent(window, 'resize', () => this.syncBottomInset());
		// The soft keyboard resizes visualViewport without a window resize.
		const viewport = window.visualViewport;
		if (viewport) {
			const sync = (): void => this.syncBottomInset();
			viewport.addEventListener('resize', sync);
			this.register(() => viewport.removeEventListener('resize', sync));
		}
		await this.refresh();
	}

	/** Obsidian mobile floats .mobile-navbar (and .mobile-toolbar while the
	 * keyboard is open) over the view bottom; measure the visible ones so the
	 * FAB clears them. Hidden bars report a zero rect and must not count. */
	private syncBottomInset(): void {
		let inset = 0;
		for (const sel of ['.mobile-navbar', '.mobile-toolbar']) {
			const rect = document.querySelector(sel)?.getBoundingClientRect();
			if (rect && rect.height > 0) inset = Math.max(inset, window.innerHeight - rect.top);
		}
		this.containerEl.style.setProperty('--cb-bottom-inset', Math.max(0, inset) + 'px');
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
		this.syncBottomInset();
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
		if (Platform.isMobile) {
			const label = top.createEl('button', {
				cls: 'cb-month-label',
				attr: { 'data-cb-month': '', 'data-cb-month-pick': '', 'aria-label': t('选择月份'), type: 'button' },
			});
			label.createSpan({ cls: 'cb-month-text', text: monthLabel(this.month, getLocale()) });
			setIcon(label.createSpan('cb-month-chev'), 'chevron-down');
			label.addEventListener('click', () => {
				new MonthPickerSheet(this.host.app, this.month, (month) => {
					this.month = month;
					void this.refresh();
				}).open();
			});
		} else {
			const locale = getLocale();
			const select = top.createEl('select', {
				cls: 'cb-month-select',
				attr: { 'data-cb-month-select': '', 'aria-label': t('选择月份') },
			});
			for (const y of pickerYears()) {
				const group = select.createEl('optgroup', { attr: { label: locale === 'zh' ? y + '年' : String(y) } });
				for (let m = 1; m <= 12; m++) {
					group.createEl('option', { value: y + '-' + String(m).padStart(2, '0'), text: monthName(m, locale) });
				}
			}
			select.value = this.month;
			select.addEventListener('change', () => {
				this.month = select.value;
				void this.refresh();
			});
		}
		const gear = top.createEl('button', {
			cls: 'cb-gear',
			attr: { 'data-cb-settings': '', 'aria-label': t('设置'), type: 'button' },
		});
		setIcon(gear, 'settings');
		gear.addEventListener('click', () => openSettings(this.host.app));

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
				app: this.host.app,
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
