import { Plugin, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from './contracts';
import { CashbookStore } from './data/store';
import { resolveLocale, setLocale, t } from './i18n';
import type { CashbookSettings, Category } from './model';
import { defaultSettings, presetCategories } from './presets';
import { AddModal, refreshAddModals, type AddPrefill } from './ui/add-modal';
import { CashbookSettingTab } from './ui/settings-tab';
import { CashbookView, VIEW_TYPE_CASHBOOK } from './ui/view';

function isCategory(x: unknown): x is Category {
	if (x === null || typeof x !== 'object') return false;
	const c = x as Record<string, unknown>;
	return (
		typeof c.id === 'string' &&
		typeof c.name === 'string' &&
		typeof c.icon === 'string' &&
		typeof c.nameEn === 'string' &&
		typeof c.preset === 'boolean' &&
		(c.kind === 'expense' || c.kind === 'income')
	);
}

/** A ledger registry with no usable entry is corruption, not a choice: presets
 * are undeletable in the UI, so an empty parsed array falls back to presets. */
function parseCategories(raw: unknown): Record<string, Category[]> {
	const out: Record<string, Category[]> = {};
	if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
	for (const [ledger, value] of Object.entries(raw)) {
		if (!Array.isArray(value)) continue;
		const valid = value.filter(isCategory);
		if (valid.length > 0) out[ledger] = valid;
	}
	return out;
}

export default class CashbookPlugin extends Plugin implements CashbookHost {
	settings: CashbookSettings = defaultSettings();
	store!: CashbookStore;

	async onload(): Promise<void> {
		await this.loadSettings();
		setLocale(resolveLocale(this.settings.locale, window.localStorage.getItem('language') ?? 'en'));
		this.store = new CashbookStore(this.app, () => this.settings);
		this.store.attach();
		for (const ref of this.store.eventRefs) this.registerEvent(ref);
		this.registerView(VIEW_TYPE_CASHBOOK, (leaf: WorkspaceLeaf) => new CashbookView(leaf, this));
		this.addRibbonIcon('wallet', t('记账本'), () => void this.activateView());
		this.addCommand({
			id: 'open-cashbook',
			name: t('打开记账本'),
			callback: () => void this.activateView(),
		});
		this.addCommand({
			id: 'add-transaction',
			name: t('记一笔'),
			icon: 'plus',
			callback: () => this.openAddModal(),
		});
		this.addSettingTab(new CashbookSettingTab(this.app, this));
	}

	async loadSettings(): Promise<void> {
		// data.json is an external boundary: a sync-conflicted copy must degrade
		// to defaults field by field, never crash onload.
		let loaded: unknown = null;
		try {
			loaded = await this.loadData();
		} catch {
			loaded = null;
		}
		const raw = (loaded !== null && typeof loaded === 'object' && !Array.isArray(loaded)
			? loaded
			: {}) as Record<string, unknown>;
		const defaults = defaultSettings();
		const ledgers = Array.isArray(raw.ledgers)
			? raw.ledgers.filter((l): l is string => typeof l === 'string' && l.trim() !== '')
			: [];
		this.settings = {
			rootDir: typeof raw.rootDir === 'string' && raw.rootDir.trim() !== '' ? raw.rootDir : defaults.rootDir,
			ledgers: ledgers.length > 0 ? ledgers : defaults.ledgers,
			activeLedger: typeof raw.activeLedger === 'string' ? raw.activeLedger : '',
			categories: parseCategories(raw.categories),
			expenseColor:
				typeof raw.expenseColor === 'string' && raw.expenseColor !== '' ? raw.expenseColor : defaults.expenseColor,
			incomeColor:
				typeof raw.incomeColor === 'string' && raw.incomeColor !== '' ? raw.incomeColor : defaults.incomeColor,
			locale: raw.locale === 'auto' || raw.locale === 'zh' || raw.locale === 'en' ? raw.locale : defaults.locale,
		};
		for (const ledger of this.settings.ledgers) {
			if (!this.settings.categories[ledger]) this.settings.categories[ledger] = presetCategories();
		}
		if (!this.settings.ledgers.includes(this.settings.activeLedger)) {
			this.settings.activeLedger = this.settings.ledgers[0];
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	refreshAll(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_CASHBOOK)) {
			void (leaf.view as CashbookView).refresh();
		}
		refreshAddModals();
	}

	openAddModal(prefill?: AddPrefill): void {
		new AddModal(this, prefill).open();
	}

	async activateView(): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(VIEW_TYPE_CASHBOOK)[0];
		if (!leaf) {
			leaf = workspace.getLeaf(true);
			await leaf.setViewState({ type: VIEW_TYPE_CASHBOOK, active: true });
		}
		void workspace.revealLeaf(leaf);
	}
}
