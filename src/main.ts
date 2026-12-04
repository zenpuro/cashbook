import { Plugin, type WorkspaceLeaf } from 'obsidian';
import type { CashbookHost } from './contracts';
import { CashbookStore } from './data/store';
import { resolveLocale, setLocale, t } from './i18n';
import type { CashbookSettings, Txn } from './model';
import { defaultSettings, presetCategories } from './presets';
import { AddModal, type AddPrefill } from './ui/add-modal';
import { CashbookSettingTab } from './ui/settings-tab';
import { CashbookView, VIEW_TYPE_CASHBOOK } from './ui/view';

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
		const loaded = (await this.loadData()) as Partial<CashbookSettings> | null;
		this.settings = { ...defaultSettings(), ...loaded };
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
