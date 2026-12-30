import {
	Notice,
	PluginSettingTab,
	Setting,
	normalizePath,
	setIcon,
	type App,
	type Plugin,
} from 'obsidian';
import type { CashbookHost, DataStore } from '../contracts';
import type { CashbookStore } from '../data/store';
import { getLocale, resolveLocale, setLocale, t } from '../i18n';
import { DEFAULT_ROOT, presetCategories } from '../presets';
import { resolveCategory, type Category, type Kind } from '../model';
import { IconPickerModal } from './icon-picker';
import { categoryColor } from './palette';
import { SheetModal } from './sheet';

/** Ledger lifecycle lives on CashbookStore, not on the DataStore interface;
 * derive the extra surface from the concrete class instead of restating it. */
type LedgerStore = DataStore &
	Pick<
		CashbookStore,
		'ensureLedger' | 'createLedger' | 'renameLedger' | 'deleteLedger' | 'migrateRoot' | 'renameCategory'
	>;

function hasLedgerOps(store: DataStore): store is LedgerStore {
	const ops = store as unknown as Record<string, unknown>;
	return [
		'ensureLedger',
		'createLedger',
		'renameLedger',
		'deleteLedger',
		'migrateRoot',
		'renameCategory',
	].every((key) => typeof ops[key] === 'function');
}

/** zh shows name; en shows nameEn when present (custom categories have none). */
export function categoryName(category: Category): string {
	return getLocale() === 'en' && category.nameEn ? category.nameEn : category.name;
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

/** Brackets in a name would break the `[field:: value]` line format on reparse. */
function hasBrackets(name: string): boolean {
	return name.includes('[') || name.includes(']');
}

export class CashbookSettingTab extends PluginSettingTab {
	private store: LedgerStore;
	private categoryKind: Kind = 'expense';
	private draftName = '';
	private draftIcon = 'tag';
	private rootDraft: string | null = null;
	private ledgerDraft = '';
	private entered = false;

	constructor(
		app: App,
		private host: CashbookHost & Plugin,
	) {
		super(app, host);
		if (!hasLedgerOps(host.store)) {
			throw new Error('Cashbook settings require the ledger lifecycle store');
		}
		this.store = host.store;
	}

	display(): void {
		const { containerEl } = this;
		// Full redraws (kind switch, add/rename) must not throw away the user's
		// scroll position or an in-progress draft in another row.
		const scrolled: Array<{ el: HTMLElement; top: number }> = [];
		// Obsidian's settings tab root is itself .vertical-tab-content (the scroller).
		for (let el: HTMLElement | null = this.containerEl; el; el = el.parentElement) {
			if (el.scrollTop !== 0) scrolled.push({ el, top: el.scrollTop });
		}
		containerEl.empty();
		containerEl.addClass('cb-settings');
		const { settings } = this.host;
		containerEl.style.setProperty('--cb-expense', settings.expenseColor);
		containerEl.style.setProperty('--cb-income', settings.incomeColor);
		this.renderGeneral(this.section(containerEl, 'general'));
		this.renderLedgers(this.section(containerEl, 'ledgers'));
		this.renderColors(this.section(containerEl, 'colors'));
		this.renderCategories(this.section(containerEl, 'categories'));
		if (!this.entered) {
			this.entered = true;
			containerEl.addClass('is-entering');
			window.setTimeout(() => containerEl.removeClass('is-entering'), 520);
		}
		for (const { el, top } of scrolled) el.scrollTop = top;
	}

	private section(parent: HTMLElement, name: string): HTMLElement {
		const el = parent.createDiv();
		el.setAttribute('data-cb-section', name);
		return el;
	}

	private async persist(): Promise<void> {
		await this.host.saveSettings();
		this.host.refreshAll();
		this.display();
	}

	private renderGeneral(el: HTMLElement): void {
		const { settings } = this.host;
		new Setting(el).setName(t('通用')).setHeading();

		new Setting(el).setName(t('语言')).addDropdown((dropdown) => {
			dropdown
				.addOptions({ auto: t('跟随系统'), zh: '中文', en: 'English' })
				.setValue(settings.locale)
				.onChange(async (value) => {
					if (value !== 'auto' && value !== 'zh' && value !== 'en') return;
					settings.locale = value;
					setLocale(resolveLocale(value, localStorage.getItem('language') ?? 'en'));
					await this.host.saveSettings();
					this.host.refreshAll();
					this.display();
				});
		});

		const applyRoot = async (): Promise<void> => {
			const target = normalizePath((this.rootDraft ?? settings.rootDir).trim());
			if (!target || target === '/') {
				new Notice(t('目录不能为空'));
				return;
			}
			try {
				await this.store.migrateRoot(target);
			} catch (err) {
				new Notice(t('数据目录迁移失败') + ': ' + errorMessage(err));
				return;
			}
			settings.rootDir = target;
			this.rootDraft = target;
			await this.host.saveSettings();
			this.host.refreshAll();
			new Notice(t('数据目录已迁移'));
		};
		const root = new Setting(el).setName(t('数据根目录'));
		root.addText((text) => {
			text.inputEl.setAttribute('data-cb-root', '');
			text.inputEl.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void applyRoot();
				}
			});
			text
				.setPlaceholder(DEFAULT_ROOT)
				.setValue(this.rootDraft ?? settings.rootDir)
				.onChange((value) => {
					this.rootDraft = value;
				});
		});
		root.addButton((button) => {
			button.buttonEl.setAttribute('data-cb-root-apply', '');
			button.setButtonText(t('应用')).onClick(applyRoot);
		});
	}

	private renderLedgers(el: HTMLElement): void {
		const { settings } = this.host;
		new Setting(el).setName(t('账本')).setHeading();

		for (const ledger of settings.ledgers) {
			const row = new Setting(el).setName(ledger);
			row.settingEl.setAttribute('data-cb-ledger-row', ledger);
			if (ledger === settings.activeLedger) {
				row.nameEl.createSpan({ cls: 'cb-badge', text: t('活跃') });
			} else {
				row.addButton((button) =>
					button.setButtonText(t('切换')).onClick(async () => {
						await this.store.ensureLedger(ledger);
						settings.activeLedger = ledger;
						await this.persist();
					}),
				);
			}
			row.addButton((button) => {
				button.buttonEl.setAttribute('data-cb-ledger-rename', '');
				button.buttonEl.addClass('cb-icon-btn');
				button.setIcon('pencil').setTooltip(t('改名')).onClick(() => {
					new RenameModal(this.app, t('重命名账本'), ledger, async (name) => {
						if (!name) {
							new Notice(t('账本名称不能为空'));
							return false;
						}
						if (/[\\/]/.test(name) || name === '.' || name === '..') {
							new Notice(t('账本名称不能包含路径分隔符'));
							return false;
						}
						if (name !== ledger && settings.ledgers.includes(name)) {
							new Notice(t('账本名称已存在'));
							return false;
						}
						try {
							await this.store.renameLedger(ledger, name);
						} catch (err) {
							new Notice(t('重命名账本失败') + ': ' + errorMessage(err));
							return false;
						}
						if (name !== ledger) {
							settings.ledgers = settings.ledgers.map((l) => (l === ledger ? name : l));
							settings.categories[name] = settings.categories[ledger];
							delete settings.categories[ledger];
							if (settings.activeLedger === ledger) settings.activeLedger = name;
							await this.persist();
						}
						return true;
					}).open();
				});
			});
			row.addButton((button) => {
				button.buttonEl.setAttribute('data-cb-ledger-delete', '');
				button.buttonEl.addClass('cb-icon-btn', 'cb-icon-danger');
				button.setIcon('trash-2').setTooltip(t('删除')).onClick(() => {
					if (settings.ledgers.length <= 1) {
						new Notice(t('至少保留一个账本'));
						return;
					}
					new ConfirmModal(
						this.app,
						t('删除账本'),
						ledger,
						t('账本内全部记录将一并删除，不可恢复。'),
						async () => {
							try {
								await this.store.deleteLedger(ledger);
							} catch (err) {
								new Notice(t('删除账本失败') + ': ' + errorMessage(err));
								return;
							}
							settings.ledgers = settings.ledgers.filter((l) => l !== ledger);
							delete settings.categories[ledger];
							if (settings.activeLedger === ledger) settings.activeLedger = settings.ledgers[0];
							await this.persist();
						},
					).open();
				});
			});
		}

		const addLedger = async (): Promise<void> => {
			const name = this.ledgerDraft.trim();
			if (!name) {
				new Notice(t('账本名称不能为空'));
				return;
			}
			if (/[\\/]/.test(name) || name === '.' || name === '..') {
				new Notice(t('账本名称不能包含路径分隔符'));
				return;
			}
			if (settings.ledgers.includes(name)) {
				new Notice(t('账本名称已存在'));
				return;
			}
			try {
				const id = await this.store.createLedger(name);
				settings.ledgers.push(id);
				settings.categories[id] = presetCategories();
				// The categories section edits the active ledger; new ledger becomes
				// active so the next thing the user does lands in the right place.
				settings.activeLedger = id;
				this.ledgerDraft = '';
				await this.persist();
			} catch (err) {
				new Notice(t('创建账本失败') + ': ' + errorMessage(err));
			}
		};
		const add = new Setting(el);
		add.addText((text) => {
			text.inputEl.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void addLedger();
				}
			});
			text.setPlaceholder(t('新账本名称')).setValue(this.ledgerDraft).onChange((value) => {
				this.ledgerDraft = value;
			});
		});
		add.addButton((button) => {
			button.buttonEl.setAttribute('data-cb-ledger-add', '');
			button.setButtonText(t('添加账本')).setCta().onClick(addLedger);
		});
	}

	private renderColors(el: HTMLElement): void {
		const { settings } = this.host;
		new Setting(el).setName(t('颜色')).setHeading();
		const colors = [
			{ label: t('支出颜色'), kind: 'expense', key: 'expenseColor' },
			{ label: t('收入颜色'), kind: 'income', key: 'incomeColor' },
		] as const;
		for (const color of colors) {
			const setting = new Setting(el).setName(color.label);
			const hex = setting.controlEl.createSpan({
				cls: 'cb-hex',
				text: settings[color.key].toUpperCase(),
			});
			setting.addColorPicker((picker) => {
				picker.setValue(settings[color.key]).onChange(async (value) => {
					hex.textContent = value.toUpperCase();
					settings[color.key] = value;
					await this.host.saveSettings();
					this.host.refreshAll();
				});
			});
			// ColorComponent hides its input; the control container is public API.
			const input = setting.controlEl.querySelector('input');
			if (input) input.setAttribute('data-cb-color', color.kind);
		}
	}

	private renderCategories(el: HTMLElement): void {
		const { settings } = this.host;
		const categories = settings.categories[settings.activeLedger];
		const heading = new Setting(el).setName(t('分类管理')).setHeading();

		const seg = heading.controlEl.createDiv('cb-seg');
		for (const kind of ['expense', 'income'] as const) {
			const btn = seg.createEl('button', {
				cls: 'cb-seg-' + kind,
				text: kind === 'expense' ? t('支出') : t('收入'),
			});
			btn.setAttribute('data-cb-cat-kind', kind);
			btn.setAttribute('type', 'button');
			btn.setAttribute('aria-pressed', String(kind === this.categoryKind));
			if (kind === this.categoryKind) btn.addClass('is-active');
			btn.addEventListener('click', () => {
				this.categoryKind = kind;
				this.display();
			});
		}

		for (const category of categories.filter((c) => c.kind === this.categoryKind)) {
			this.renderCategoryRow(el, category, categories);
		}

		const addCategory = async (): Promise<void> => {
			const name = this.draftName.trim();
			if (!name) {
				new Notice(t('分类名称不能为空'));
				return;
			}
			if (hasBrackets(name)) {
				new Notice(t('分类名称不能包含 [ 或 ]'));
				return;
			}
			if (resolveCategory(name, categories)) {
				new Notice(t('分类名称已存在'));
				return;
			}
			categories.push({
				id: 'custom-' + Date.now(),
				kind: this.categoryKind,
				icon: this.draftIcon,
				name,
				nameEn: '',
				preset: false,
			});
			this.draftName = '';
			this.draftIcon = 'tag';
			await this.persist();
		};
		const add = new Setting(el);
		add.addText((text) => {
			text.inputEl.addEventListener('keydown', (e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void addCategory();
				}
			});
			text
				.setPlaceholder(t('新分类名称'))
				.setValue(this.draftName)
				.onChange((value) => {
					this.draftName = value;
				});
		});
		add.addButton((button) => {
			button.buttonEl.setAttribute('data-cb-cat-new-icon', '');
			button.setIcon(this.draftIcon).setTooltip(t('选择图标')).onClick(() => {
				new IconPickerModal(
					this.app,
					(icon) => {
						this.draftIcon = icon;
						this.display();
					},
					this.draftIcon,
				).open();
			});
		});
		add.addButton((button) => {
			button.buttonEl.setAttribute('data-cb-category-add', '');
			button.setButtonText(t('添加分类')).setCta().onClick(addCategory);
		});
	}

	private renderCategoryRow(el: HTMLElement, category: Category, categories: Category[]): void {
		const { settings } = this.host;
		const label = categoryName(category);
		const row = new Setting(el).setName(label);
		row.settingEl.setAttribute('data-cb-cat-row', category.id);
		const iconEl = createSpan();
		setIcon(iconEl, category.icon);
		iconEl.setAttribute('data-cb-icon', category.icon);
		iconEl.addClass('cb-cicon');
		iconEl.style.setProperty('--c', categoryColor(category.id, categories));
		row.nameEl.textContent = '';
		row.nameEl.append(iconEl, createSpan({ cls: 'cb-cat-name', text: label }));

		if (!category.preset) {
			row.addButton((button) => {
				button.buttonEl.setAttribute('data-cb-cat-rename', '');
				button.buttonEl.addClass('cb-icon-btn');
				button.setIcon('pencil').setTooltip(t('改名')).onClick(() => {
					new RenameModal(this.app, t('重命名分类'), category.name, async (name) => {
						if (!name) {
							new Notice(t('分类名称不能为空'));
							return false;
						}
						if (hasBrackets(name)) {
							new Notice(t('分类名称不能包含 [ 或 ]'));
							return false;
						}
						const others = categories.filter((c) => c.id !== category.id);
						if (resolveCategory(name, others)) {
							new Notice(t('分类名称已存在'));
							return false;
						}
						if (name === category.name) return true;
						try {
							await this.store.renameCategory(settings.activeLedger, category, name);
						} catch (err) {
							new Notice(t('重命名分类失败') + ': ' + errorMessage(err));
							return false;
						}
						category.name = name;
						await this.persist();
						return true;
					}).open();
				});
			});
		}
		row.addButton((button) => {
			button.buttonEl.setAttribute('data-cb-cat-icon', '');
			button.buttonEl.addClass('cb-icon-btn');
			button.setIcon('image').setTooltip(t('换图标')).onClick(() => {
				new IconPickerModal(
					this.app,
					(icon) => {
						category.icon = icon;
						void this.persist();
					},
					category.icon,
				).open();
			});
		});
		if (!category.preset) {
			row.addButton((button) => {
				button.buttonEl.setAttribute('data-cb-cat-delete', '');
				button.buttonEl.addClass('cb-icon-btn', 'cb-icon-danger');
				button.setIcon('trash-2').setTooltip(t('删除')).onClick(() => {
					new ConfirmModal(
						this.app,
						t('删除分类'),
						categoryName(category),
						t('已有记录不受影响，仍保留原分类名。'),
						async () => {
							const index = categories.indexOf(category);
							if (index >= 0) categories.splice(index, 1);
							await this.persist();
						},
					).open();
				});
			});
		}
	}
}

/** Destructive-action guard: shows the target and consequence; delete runs
 * only after an explicit confirm click. */
class ConfirmModal extends SheetModal {
	constructor(
		app: App,
		title: string,
		private target: string,
		private message: string,
		private onConfirm: () => void | Promise<void>,
	) {
		super(app, title);
	}

	protected renderSheet(el: HTMLElement): void {
		el.createDiv({ cls: 'cb-confirm-target', text: this.target });
		el.createDiv({ cls: 'cb-confirm-message', text: this.message });
		const actions = el.createDiv('cb-sheet-actions');
		actions
			.createEl('button', { cls: 'cb-sheet-btn', text: t('取消'), attr: { type: 'button' } })
			.addEventListener('click', () => this.close());
		actions
			.createEl('button', {
				cls: 'cb-sheet-btn cb-sheet-btn-danger',
				text: t('删除'),
				attr: { 'data-cb-confirm-delete': '', type: 'button' },
			})
			.addEventListener('click', () => {
				this.close();
				void this.onConfirm();
			});
	}
}

/** Returns true when the name was accepted; the modal stays open on rejection. */
class RenameModal extends SheetModal {
	private draft: string;
	private submitting = false;

	constructor(
		app: App,
		title: string,
		initial: string,
		private onSubmit: (name: string) => boolean | Promise<boolean>,
	) {
		super(app, title);
		this.draft = initial;
	}

	protected renderSheet(el: HTMLElement): void {
		const submit = (): void => {
			if (this.submitting) return;
			this.submitting = true;
			void (async () => {
				try {
					if (await this.onSubmit(this.draft.trim())) this.close();
				} finally {
					this.submitting = false;
				}
			})();
		};
		const setting = new Setting(el);
		let inputEl: HTMLInputElement | null = null;
		setting.addText((text) => {
			inputEl = text.inputEl;
			text.setValue(this.draft).onChange((value) => {
				this.draft = value;
			});
		});
		if (inputEl) {
			(inputEl as HTMLInputElement).addEventListener('keydown', (e: KeyboardEvent) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					submit();
				}
			});
			window.setTimeout(() => {
				(inputEl as HTMLInputElement).focus();
				(inputEl as HTMLInputElement).select();
			}, 0);
		}
		setting.addButton((button) => button.setButtonText(t('取消')).onClick(() => this.close()));
		setting.addButton((button) => button.setButtonText(t('保存')).setCta().onClick(submit));
	}
}
