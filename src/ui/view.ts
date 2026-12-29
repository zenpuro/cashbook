import { ItemView, Notice, Platform, setIcon, type App, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from '../contracts';
import { monthLabel, monthOf, todayStr } from '../dates';
import { getLocale, t } from '../i18n';
import { categoryKey, type Kind, type LocatedTxn } from '../model';
import { renderDetailPage } from './detail-page';
import { animate, EASE_OUT, motionOK } from './motion';
import { MonthGridSheet, MonthPickerSheet } from './sheet';
import { renderStatsPage, type ArcState } from './stats-page';

export const VIEW_TYPE_CASHBOOK = 'cashbook-view';

type Tab = 'stats' | 'detail';

/** Obsidian's public typings omit app.setting; the runtime API ships on desktop and mobile. */
function openSettings(app: App): void {
	const setting = (app as App & { setting: { open(): void; openTabById(id: string): void } }).setting;
	setting.open();
	setting.openTabById('cashbook');
}

interface RenderState {
	tab: Tab;
	month: string;
	ledger: string;
	compose: Kind;
	category: string;
}

export class CashbookView extends ItemView {
	private tab: Tab = 'stats';
	private month = monthOf(todayStr());
	private compose: Kind = 'expense';
	/** Selected category key (registry id or raw name); '' = all. */
	private category = '';
	private seq = 0;
	private barObserver: ResizeObserver | null = null;
	private barMutation: MutationObserver | null = null;
	private observedBars = new Set<Element>();
	private unsubscribe: (() => void) | null = null;

	private shell: {
		ledgerEl: HTMLSelectElement;
		ledgerKey: string;
		monthText: HTMLElement;
		tabBtns: Map<Tab, HTMLButtonElement>;
		tabLabels: Map<Tab, HTMLElement>;
		tabIcons: Map<Tab, HTMLElement>;
		indicator: HTMLElement;
	} | null = null;
	private page: HTMLElement | null = null;
	private prevState: RenderState | null = null;
	private ghost: HTMLElement | null = null;
	private pageAnim: Animation | null = null;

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
		this.registerDomEvent(window, 'resize', () => {
			this.syncBottomInset();
			this.syncIndicator(false);
		});
		// The soft keyboard resizes visualViewport without a window resize.
		const viewport = window.visualViewport;
		if (viewport) {
			const sync = (): void => this.syncBottomInset();
			viewport.addEventListener('resize', sync);
			this.register(() => viewport.removeEventListener('resize', sync));
		}
		await this.refresh();
		this.watchMobileBars();
	}

	/** Obsidian's floating bars can mount (or animate in) after the view's first
	 * paint, so observe them rather than relying on a resize event that may never fire. */
	private watchMobileBars(): void {
		if (!Platform.isMobile || typeof MutationObserver === 'undefined') return;
		const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => this.syncBottomInset()) : null;
		this.barObserver = ro;
		const attach = (): void => {
			let foundNavbar = false;
			for (const sel of ['.mobile-navbar', '.mobile-toolbar']) {
				const el = document.querySelector(sel);
				if (!el) continue;
				if (sel === '.mobile-navbar') foundNavbar = true;
				if (this.observedBars.has(el)) continue;
				this.observedBars.add(el);
				ro?.observe(el);
				this.syncBottomInset();
			}
			if (foundNavbar) {
				this.barMutation?.disconnect();
				this.barMutation = null;
			}
		};
		const mo = new MutationObserver(attach);
		this.barMutation = mo;
		mo.observe(document.body, { childList: true, subtree: true });
		attach();
		this.register(() => {
			mo.disconnect();
			ro?.disconnect();
			this.barMutation = null;
			this.barObserver = null;
			this.observedBars.clear();
		});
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
		this.barMutation?.disconnect();
		this.barMutation = null;
		this.barObserver?.disconnect();
		this.barObserver = null;
		this.observedBars.clear();
		this.clearPageTransition();
	}

	/** Full re-render; main.ts refreshAll() calls this on settings changes. */
	async refresh(): Promise<void> {
		const seq = ++this.seq;
		const settings = this.host.settings;
		const txns = await this.host.store.getMonth(settings.activeLedger, this.month);
		if (seq !== this.seq) return;
		// A filter into a category that has no rows this month is a dead end; drop
		// it and show the month's entries instead of an unexplained empty screen.
		if (this.category) {
			const categories = settings.categories[settings.activeLedger] ?? [];
			if (!txns.some((x) => categoryKey(x.category, categories) === this.category)) this.category = '';
		}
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
		content.addClass('cb-view');
		if (!this.shell) this.buildShell(content);
		const shell = this.shell;
		if (!shell) return;

		// Top bar
		const ledgerKey = settings.ledgers.join('\u0000');
		if (shell.ledgerKey !== ledgerKey) {
			shell.ledgerEl.empty();
			for (const ledger of settings.ledgers) {
				shell.ledgerEl.createEl('option', { value: ledger, text: ledger });
			}
			shell.ledgerKey = ledgerKey;
		}
		if (shell.ledgerEl.value !== settings.activeLedger) shell.ledgerEl.value = settings.activeLedger;
		shell.monthText.textContent = monthLabel(this.month, getLocale());

		// Tabs
		for (const tab of ['stats', 'detail'] as const) {
			const btn = shell.tabBtns.get(tab);
			if (!btn) continue;
			btn.toggleClass('is-active', this.tab === tab);
			btn.setAttribute('aria-selected', String(this.tab === tab));
			const label = shell.tabLabels.get(tab);
			if (label) label.textContent = tab === 'stats' ? t('统计') : t('明细');
			const icon = shell.tabIcons.get(tab);
			const iconName = tab === 'stats' ? 'pie-chart' : 'list';
			if (icon && icon.getAttribute('data-icon') !== iconName) setIcon(icon, iconName);
		}

		const prev = this.prevState;
		const tabChanged = !!prev && prev.tab !== this.tab;
		const monthChanged = !!prev && prev.month !== this.month;
		const ledgerChanged = !!prev && prev.ledger !== settings.activeLedger;
		const categoryChanged = !!prev && prev.category !== this.category;
		const composeChanged = !!prev && prev.compose !== this.compose;
		const first = !prev;

		// Snapshot the page before replacing it so values can transition from old to new.
		const oldPage = this.page;
		if (!oldPage) return;
		const prevValues = this.snapshotValues(oldPage);
		const prevArcs = this.snapshotArcs(oldPage);
		const prevBars = this.snapshotBars(oldPage);

		const navDir = tabChanged
			? this.tab === 'detail'
				? 1
				: -1
			: monthChanged
				? this.month > (prev?.month ?? this.month)
					? 1
					: -1
				: 0;
		const slide = motionOK() && (tabChanged || monthChanged || ledgerChanged);
		const pageEnter = motionOK() && (first || tabChanged || monthChanged || ledgerChanged || categoryChanged);

		const renderInto = (page: HTMLElement): void => {
			page.empty();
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
					onAdd: () => this.host.openAddModal(),
					animateFrom:
						motionOK() && (first || composeChanged || tabChanged || monthChanged || ledgerChanged)
							? { arcs: prevArcs, bars: prevBars }
							: undefined,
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
					onAdd: () => this.host.openAddModal(),
				});
			}
		};

		if (slide && oldPage.isConnected) {
			this.transitionPage(oldPage, navDir, renderInto);
		} else {
			this.clearPageTransition();
			const scroll = !first && !monthChanged && !tabChanged && !categoryChanged ? oldPage.scrollTop : 0;
			renderInto(oldPage);
			oldPage.scrollTop = scroll;
			if (pageEnter && motionOK()) {
				const dir = navDir;
				const frames: Keyframe[] =
					dir === 0
						? [{ opacity: 0 }, { opacity: 1 }]
						: [
							{ opacity: 0.35, transform: `translateX(${dir * 22}px)` },
							{ opacity: 1, transform: 'none' },
						];
				this.pageAnim = animate(oldPage, frames, { duration: first ? 240 : 260, easing: EASE_OUT });
			}
		}

		// Changed totals settle with a small beat instead of snapping.
		if (!first && this.page && motionOK()) {
			const next = this.snapshotValues(this.page);
			for (const [key, value] of next) {
				const before = prevValues.get(key);
				if (before === undefined || before === value) continue;
				const selector = key.startsWith('total:')
					? `[data-cb-total="${key.slice(6)}"]`
					: `[data-cb-ds="${key.slice(3)}"]`;
				const el = this.page.querySelector<HTMLElement>(selector);
				if (!el) continue;
				animate(
					el,
					[
						{ opacity: 0.35, transform: 'translateY(-0.14em)' },
						{ opacity: 1, transform: 'none' },
					],
					{ duration: 190, easing: EASE_OUT },
				);
			}
		}

		this.prevState = {
			tab: this.tab,
			month: this.month,
			ledger: settings.activeLedger,
			compose: this.compose,
			category: this.category,
		};
		this.syncIndicator(!!prev && tabChanged);
	}

	private buildShell(content: HTMLElement): void {
		content.empty();
		const settings = this.host.settings;

		const top = content.createDiv('cb-topbar');
		const ledgerEl = top.createEl('select', {
			cls: 'cb-ledger',
			attr: { 'data-cb-ledger': '', 'aria-label': t('选择账本') },
		});
		ledgerEl.addEventListener('change', () => {
			void this.switchLedger(ledgerEl.value);
		});
		const label = top.createEl('button', {
			cls: 'cb-month-label',
			attr: { 'data-cb-month': '', 'data-cb-month-pick': '', 'aria-label': t('选择月份'), type: 'button' },
		});
		const monthText = label.createSpan({ cls: 'cb-month-text', text: monthLabel(this.month, getLocale()) });
		setIcon(label.createSpan('cb-month-chev'), 'chevron-down');
		label.addEventListener('click', () => {
			const pick = (month: string): void => {
				this.month = month;
				void this.refresh();
			};
			if (Platform.isMobile) {
				new MonthPickerSheet(this.host.app, this.month, pick).open();
			} else {
				new MonthGridSheet(this.host.app, this.month, pick).open();
			}
		});
		const gear = top.createEl('button', {
			cls: 'cb-gear',
			attr: { 'data-cb-settings': '', 'aria-label': t('设置'), type: 'button' },
		});
		setIcon(gear, 'settings');
		gear.addEventListener('click', () => openSettings(this.host.app));

		if (!Platform.isMobile) {
			const addTop = top.createEl('button', {
				cls: 'cb-add-top',
				attr: { 'data-cb-add': '', type: 'button' },
			});
			setIcon(addTop.createSpan('cb-fab-icon'), 'plus');
			addTop.createSpan({ text: t('记一笔') });
			addTop.addEventListener('click', () => this.host.openAddModal());
		}

		const tabs = content.createDiv('cb-tabbar');
		tabs.setAttribute('role', 'tablist');
		const tabBtns = new Map<Tab, HTMLButtonElement>();
		const tabLabels = new Map<Tab, HTMLElement>();
		const tabIcons = new Map<Tab, HTMLElement>();
		for (const tab of ['stats', 'detail'] as const) {
			const btn = tabs.createEl('button', {
				cls: 'cb-tab' + (this.tab === tab ? ' is-active' : ''),
				attr: { 'data-cb-tab': tab, role: 'tab', type: 'button' },
			});
			const icon = btn.createSpan('cb-tab-icon');
			setIcon(icon, tab === 'stats' ? 'pie-chart' : 'list');
			const text = btn.createSpan({ cls: 'cb-tab-label', text: tab === 'stats' ? t('统计') : t('明细') });
			btn.addEventListener('click', () => {
				if (this.tab !== tab) {
					this.tab = tab;
					void this.refresh();
				}
			});
			tabBtns.set(tab, btn);
			tabLabels.set(tab, text);
			tabIcons.set(tab, icon);
		}
		const indicator = tabs.createDiv('cb-tab-indicator');
		indicator.setAttribute('aria-hidden', 'true');

		const page = content.createDiv('cb-page');
		this.page = page;

		if (Platform.isMobile) {
			const fab = content.createEl('button', {
				cls: 'cb-fab',
				attr: { 'data-cb-add': '', type: 'button', 'aria-label': t('记一笔') },
			});
			setIcon(fab.createSpan('cb-fab-icon'), 'plus');
			fab.createSpan({ text: t('记一笔') });
			fab.addEventListener('click', () => this.host.openAddModal());
		}

		this.shell = {
			ledgerEl,
			ledgerKey: settings.ledgers.join('\u0000'),
			monthText,
			tabBtns,
			tabLabels,
			tabIcons,
			indicator,
		};
		// Populate the ledger options once; later draws only update when the list changed.
		ledgerEl.empty();
		for (const ledger of settings.ledgers) ledgerEl.createEl('option', { value: ledger, text: ledger });
		ledgerEl.value = settings.activeLedger;
	}

	private transitionPage(page: HTMLElement, dir: number, renderInto: (page: HTMLElement) => void): void {
		this.clearPageTransition();
		const inner = this.contentEl;
		const hostRect = inner.getBoundingClientRect();
		const rect = page.getBoundingClientRect();
		const scroll = page.scrollTop;

		const next = createDiv('cb-page');
		this.page = next;
		inner.insertBefore(next, page);
		renderInto(next);

		// Old page floats over the layout as a composited ghost while it leaves.
		page.addClass('cb-page-ghost');
		page.setCssStyles({
			top: rect.top - hostRect.top + 'px',
			left: rect.left - hostRect.left + 'px',
			width: rect.width + 'px',
			height: rect.height + 'px',
		});
		page.scrollTop = scroll;
		this.ghost = page;

		const out = animate(
			page,
			[
				{ opacity: 1, transform: 'none' },
				{ opacity: 0, transform: `translateX(${-dir * 16}px)` },
			],
			{ duration: 160, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' },
		);
		if (out) {
			const ghost = page;
			out.finished.then(
				() => {
					if (this.ghost === ghost) this.ghost = null;
					ghost.remove();
				},
				() => ghost.remove(),
			);
		} else {
			page.remove();
			this.ghost = null;
		}

		this.pageAnim = animate(
			next,
			[
				{ opacity: 0.35, transform: `translateX(${dir * 24}px)` },
				{ opacity: 1, transform: 'none' },
			],
			{ duration: 280, easing: EASE_OUT },
		);
	}

	private clearPageTransition(): void {
		if (this.pageAnim) {
			this.pageAnim.cancel();
			this.pageAnim = null;
		}
		if (this.ghost) {
			this.ghost.remove();
			this.ghost = null;
		}
		if (this.page) this.page.setCssStyles({ transform: '', opacity: '' });
	}

	private snapshotValues(root: HTMLElement): Map<string, string> {
		const values = new Map<string, string>();
		for (const el of root.querySelectorAll<HTMLElement>('[data-cb-total],[data-cb-ds]')) {
			const total = el.getAttribute('data-cb-total');
			const ds = el.getAttribute('data-cb-ds');
			const key = total !== null ? 'total:' + total : ds !== null ? 'ds:' + ds : '';
			if (key) values.set(key, el.textContent ?? '');
		}
		return values;
	}

	private snapshotArcs(root: HTMLElement): Map<string, ArcState> {
		const arcs = new Map<string, ArcState>();
		for (const el of root.querySelectorAll<SVGCircleElement>('[data-cb-arc]')) {
			const name = el.getAttribute('data-cb-arc') ?? '';
			arcs.set(name, {
				dash: el.getAttribute('stroke-dasharray') ?? '0 100',
				offset: el.getAttribute('stroke-dashoffset') ?? '25',
			});
		}
		return arcs;
	}

	private snapshotBars(root: HTMLElement): Map<string, string> {
		const bars = new Map<string, string>();
		for (const row of root.querySelectorAll<HTMLElement>('[data-cb-bar]')) {
			const name = row.getAttribute('data-cb-bar') ?? '';
			const fill = row.querySelector<HTMLElement>('.cb-bar-fill');
			if (name && fill?.style.width) bars.set(name, fill.style.width);
		}
		return bars;
	}

	private syncIndicator(animateMove: boolean): void {
		if (!this.shell) return;
		const active = this.shell.tabBtns.get(this.tab);
		const indicator = this.shell.indicator;
		if (!active || !indicator || !active.isConnected) return;
		const width = active.offsetWidth;
		const x = active.offsetLeft;
		if (width <= 0) return;
		if (!animateMove || !motionOK()) {
			indicator.addClass('is-static');
			indicator.setCssStyles({ width: width + 'px', transform: `translateX(${x}px)` });
			// Force style flush so the next move transitions from here.
			void indicator.offsetWidth;
			indicator.removeClass('is-static');
		} else {
			indicator.setCssStyles({ width: width + 'px', transform: `translateX(${x}px)` });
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
