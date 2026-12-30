import {
	Notice,
	PluginSettingTab,
	Setting,
	normalizePath,
	setIcon,
	type App,
	type Plugin,
} from 'obsidian';
import type { CashbookHost, LedgerStore } from '../contracts';
import { getLocale, resolveLocale, setLocale, t } from '../i18n';
import { DEFAULT_ROOT, presetCategories } from '../presets';
import { ledgerNameProblem, resolveCategory, type Category, type Kind } from '../model';
import { IconPickerModal } from './icon-picker';
import { categoryColor } from './palette';
import { SheetModal } from './sheet';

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

function ledgerProblem(name: string, others: string[]): string | null {
	const id = name.trim();
	const problem = ledgerNameProblem(id);
	if (problem === 'empty') return '账本名称不能为空';
	if (problem === 'path') return '账本名称不能包含路径分隔符';
	if (others.includes(id)) return '账本名称已存在';
	return null;
}

function categoryProblem(name: string, others: Category[]): string | null {
	if (!name) return '分类名称不能为空';
	if (hasBrackets(name)) return '分类名称不能包含 [ 或 ]';
	if (resolveCategory(name, others)) return '分类名称已存在';
	return null;
}

function textRow(
	el: HTMLElement,
	opts: { attr?: string; placeholder: string; value: string; onChange: (value: string) => void; onEnter: () => void },
): Setting {
	const row = new Setting(el);
	row.addText((text) => {
		if (opts.attr) text.inputEl.setAttribute(opts.attr, '');
		text.inputEl.addEventListener('keydown', (e) => {
			if (e.key === 'Enter') {
				e.preventDefault();
				opts.onEnter();
			}
		});
		text.setPlaceholder(opts.placeholder).setValue(opts.value).onChange(opts.onChange);
	});
	return row;
}

function iconButton(
	row: Setting,
	attr: string,
	icon: string,
	tooltip: string,
	onClick: () => void,
	danger = false,
): void {
	row.addButton((button) => {
		button.buttonEl.setAttribute(attr, '');
		button.buttonEl.addClass('cb-icon-btn');
		if (danger) button.buttonEl.addClass('cb-icon-danger');
		button.setIcon(icon).setTooltip(tooltip).onClick(onClick);
	});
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
		const root = textRow(el, {
			attr: 'data-cb-root',
			placeholder: DEFAULT_ROOT,
			value: this.rootDraft ?? settings.rootDir,
			onChange: (value) => {
				this.rootDraft = value;
			},
			onEnter: () => void applyRoot(),
		}).setName(t('数据根目录'));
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
			iconButton(row, 'data-cb-ledger-rename', 'pencil', t('改名'), () => {
				new RenameModal(this.app, t('重命名账本'), ledger, async (name) => {
					const problem = ledgerProblem(name, settings.ledgers.filter((l) => l !== ledger));
					if (problem) {
						new Notice(t(problem));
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
			iconButton(row, 'data-cb-ledger-delete', 'trash-2', t('删除'), () => {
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
			}, true);
		}

		const addLedger = async (): Promise<void> => {
			const name = this.ledgerDraft.trim();
			const problem = ledgerProblem(name, settings.ledgers);
			if (problem) {
				new Notice(t(problem));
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
		const add = textRow(el, {
			placeholder: t('新账本名称'),
			value: this.ledgerDraft,
			onChange: (value) => {
				this.ledgerDraft = value;
			},
			onEnter: () => void addLedger(),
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
			const problem = categoryProblem(name, categories);
			if (problem) {
				new Notice(t(problem));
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
		const add = textRow(el, {
			placeholder: t('新分类名称'),
			value: this.draftName,
			onChange: (value) => {
				this.draftName = value;
			},
			onEnter: () => void addCategory(),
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
			iconButton(row, 'data-cb-cat-rename', 'pencil', t('改名'), () => {
				new RenameModal(this.app, t('重命名分类'), category.name, async (name) => {
					const problem = categoryProblem(
						name,
						categories.filter((c) => c.id !== category.id),
					);
					if (problem) {
						new Notice(t(problem));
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
		}
		iconButton(row, 'data-cb-cat-icon', 'image', t('换图标'), () => {
			new IconPickerModal(
				this.app,
				(icon) => {
					category.icon = icon;
					void this.persist();
				},
				category.icon,
			).open();
		});
		if (!category.preset) {
			iconButton(row, 'data-cb-cat-delete', 'trash-2', t('删除'), () => {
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
			}, true);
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
