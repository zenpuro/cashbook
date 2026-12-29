/**
 * Runtime stub for the `obsidian` package (typings only, no JS entry).
 * Provides the DOM helpers Obsidian injects at runtime, base classes the
 * plugin extends, and an in-memory Vault so data-layer tests run under jsdom.
 */

/* ---- jsdom globals ---- */

// Node >= 22 ships localStorage/sessionStorage globals that read undefined
// without --experimental-webstorage. vitest's jsdom populateGlobal skips keys
// already present on the Node global, so re-point them at jsdom's storage.
declare global {
	var jsdom: { window: Window } | undefined;
}
for (const key of ['localStorage', 'sessionStorage'] as const) {
	if (typeof window[key] === 'undefined' && typeof window.jsdom !== 'undefined') {
		Object.defineProperty(window, key, { value: window.jsdom.window[key], configurable: true });
	}
}

/* ---- events ---- */

export class Events {
	private handlers = new Map<string, Array<(...args: unknown[]) => unknown>>();

	on(name: string, cb: (...args: unknown[]) => unknown): { name: string; cb: typeof cb } {
		const list = this.handlers.get(name) ?? [];
		list.push(cb);
		this.handlers.set(name, list);
		return { name, cb };
	}

	offref(ref: { name: string; cb: (...args: unknown[]) => unknown }): void {
		const list = this.handlers.get(ref.name) ?? [];
		const i = list.indexOf(ref.cb);
		if (i >= 0) list.splice(i, 1);
	}

	trigger(name: string, ...args: unknown[]): void {
		for (const cb of this.handlers.get(name) ?? []) cb(...args);
	}
}

/* ---- vault model ---- */

export class TFile {
	path = '';
	name = '';
	basename = '';
	extension = 'md';
	parent: TFolder | null = null;
	stat = { mtime: 0, ctime: 0, size: 0 };
}

export class TFolder {
	path = '';
	name = '';
	children: Array<TFile | TFolder> = [];
	parent: TFolder | null = null;

	isRoot(): boolean {
		return this.path === '/';
	}
}

export function normalizePath(path: string): string {
	return path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\/|\/$/g, '') || '/';
}

/** In-memory vault: enough of the real API for the data layer. */
export class MockVault extends Events {
	files = new Map<string, string>();
	private mtime = 0;

	private folders(): Set<string> {
		const set = new Set<string>(this.extraFolders);
		for (const p of this.files.keys()) {
			const parts = p.split('/');
			for (let i = 1; i < parts.length; i++) set.add(parts.slice(0, i).join('/'));
		}
		return set;
	}

	getAbstractFileByPath(path: string): TFile | TFolder | null {
		const p = normalizePath(path);
		if (this.files.has(p)) return this.fileAt(p);
		if (this.folders().has(p)) {
			const f = new TFolder();
			f.path = p;
			f.name = p.split('/').pop() ?? '';
			return f;
		}
		return null;
	}

	private fileAt(path: string): TFile {
		const f = new TFile();
		f.path = path;
		f.name = path.split('/').pop() ?? '';
		f.basename = f.name.replace(/\.[^.]+$/, '');
		f.extension = f.name.includes('.') ? f.name.split('.').pop() ?? '' : '';
		f.stat = { mtime: this.mtime, ctime: 0, size: (this.files.get(path) ?? '').length };
		return f;
	}

	getMarkdownFiles(): TFile[] {
		return [...this.files.keys()].filter((p) => p.endsWith('.md')).map((p) => this.fileAt(p));
	}

	folderPaths(): string[] {
		return [...this.folders()];
	}

	async create(path: string, data: string): Promise<TFile> {
		const p = normalizePath(path);
		if (this.files.has(p)) throw new Error('File already exists: ' + p);
		this.mtime++;
		this.files.set(p, data);
		const f = this.fileAt(p);
		this.trigger('create', f);
		return f;
	}

	async read(file: TFile): Promise<string> {
		return this.files.get(file.path) ?? '';
	}

	async cachedRead(file: TFile): Promise<string> {
		return this.read(file);
	}

	async modify(file: TFile, data: string): Promise<void> {
		this.mtime++;
		this.files.set(file.path, data);
		this.trigger('modify', file);
	}

	async process(file: TFile, fn: (data: string) => string): Promise<string> {
		const next = fn(this.files.get(file.path) ?? '');
		await this.modify(file, next);
		return next;
	}

	async delete(file: TFile): Promise<void> {
		this.files.delete(file.path);
		this.trigger('delete', file);
	}

	async trash(file: TFile | TFolder, _system: boolean): Promise<void> {
		if (file instanceof TFolder) {
			for (const p of [...this.files.keys()]) {
				if (p === file.path || p.startsWith(file.path + '/')) this.files.delete(p);
			}
		} else {
			this.files.delete(file.path);
		}
		this.trigger('delete', file);
	}

	async createFolder(path: string): Promise<TFolder> {
		const p = normalizePath(path);
		// real vault materializes folders lazily; create an anchor-free marker
		const f = new TFolder();
		f.path = p;
		f.name = p.split('/').pop() ?? '';
		this.extraFolders.add(p);
		return f;
	}

	private extraFolders = new Set<string>();

	async rename(file: TFile | TFolder, newPath: string): Promise<void> {
		const target = normalizePath(newPath);
		if (this.getAbstractFileByPath(target)) throw new Error('Destination exists: ' + target);
		if (file instanceof TFolder) {
			for (const p of [...this.files.keys()]) {
				if (p.startsWith(file.path + '/')) {
					const moved = target + p.slice(file.path.length);
					this.files.set(moved, this.files.get(p) ?? '');
					this.files.delete(p);
				}
			}
		} else {
			const data = this.files.get(file.path) ?? '';
			this.files.delete(file.path);
			this.files.set(target, data);
		}
		this.mtime++;
		this.trigger('rename', file, file.path);
	}
}

/** Real fileManager.trashFile honors the user's trash preference; the mock
 * routes to the vault's trash and records nothing else. */
export class FileManager {
	constructor(private vault: MockVault) {}

	async trashFile(file: TFile | TFolder): Promise<boolean> {
		await this.vault.trash(file, true);
		return true;
	}
}

export class App {
	vault: MockVault = new MockVault();
	fileManager: FileManager = new FileManager(this.vault);
	workspace: Workspace = new Workspace();
	setting = {
		open(): void {},
		openTabById(_id: string): void {},
	};
}

export class Workspace extends Events {
	openLeafCount = 0;

	getLeaf(_newLeaf?: unknown): WorkspaceLeaf {
		this.openLeafCount++;
		return new WorkspaceLeaf();
	}

	getLeavesOfType(_type: string): WorkspaceLeaf[] {
		return [];
	}

	revealLeaf(_leaf: WorkspaceLeaf): void {}
}

export class WorkspaceLeaf {
	view: unknown = null;

	async setViewState(_state: unknown): Promise<void> {}
}

/* ---- plugin & UI bases ---- */

export class Component {
	registerEvent(_ref: unknown): void {}
	registerDomEvent(el: EventTarget, type: string, cb: EventListener): void {
		el.addEventListener(type, cb);
		this.register(() => el.removeEventListener(type, cb));
	}
	register(cb: () => void): void {
		this.cleanups.push(cb);
	}
	private cleanups: Array<() => void> = [];
	load(): void {}
	unload(): void {
		for (const cb of this.cleanups) cb();
	}
}

export interface Command {
	id: string;
	name: string;
	callback?: () => unknown;
	icon?: string;
}

export class Plugin extends Component {
	app: App;
	manifest = { id: 'cashbook', name: 'Cashbook', version: '0.1.0' };
	commands: Command[] = [];
	ribbonIcons: string[] = [];
	settingTabs: unknown[] = [];
	registeredViews: string[] = [];
	private data: unknown = null;

	constructor(app?: App) {
		super();
		this.app = app ?? new App();
	}

	addCommand(command: Command): Command {
		this.commands.push(command);
		return command;
	}

	addRibbonIcon(icon: string, _title: string, _cb: () => unknown): HTMLElement {
		this.ribbonIcons.push(icon);
		return createDiv();
	}

	addSettingTab(tab: unknown): void {
		this.settingTabs.push(tab);
	}

	registerView(type: string, _factory: unknown): void {
		this.registeredViews.push(type);
	}

	async loadData(): Promise<unknown> {
		return this.data;
	}

	async saveData(data: unknown): Promise<void> {
		this.data = data;
	}

	async onload(): Promise<void> {}
	onunload(): void {}
}

export class ItemView extends Component {
	app: App;
	leaf: WorkspaceLeaf;
	containerEl: HTMLElement = createDiv();
	contentEl: HTMLElement = createDiv();
	icon = '';

	constructor(leaf: WorkspaceLeaf) {
		super();
		this.leaf = leaf;
		this.app = new App();
		this.containerEl.appendChild(this.contentEl);
	}

	getViewType(): string {
		return '';
	}

	getDisplayText(): string {
		return '';
	}

	async onOpen(): Promise<void> {}
	async onClose(): Promise<void> {}
}

export class Modal {
	app: App;
	containerEl: HTMLElement = createDiv();
	modalEl: HTMLElement = createDiv();
	contentEl: HTMLElement = createDiv();

	constructor(app?: App) {
		this.app = app ?? new App();
		this.modalEl.appendChild(this.contentEl);
		this.containerEl.appendChild(this.modalEl);
		// Real Obsidian renders its own close affordance on every Modal; cashbook
		// sheets rely on it as the only close button.
		const close = createDiv();
		close.className = 'modal-close-button';
		close.setAttribute('aria-label', 'Close');
		close.addEventListener('click', () => this.close());
		this.modalEl.appendChild(close);
	}

	open(): void {
		this.onOpen();
	}

	close(): void {
		this.onClose();
	}

	onOpen(): void {}
	onClose(): void {}
}

export class PluginSettingTab {
	containerEl: HTMLElement = createDiv();
	constructor(
		public app: App,
		public plugin: unknown,
	) {}
	display(): void {}
	hide(): void {}
}

export class Notice {
	static readonly shown: Notice[] = [];
	containerEl: HTMLElement = createDiv('notice');
	noticeEl: HTMLElement = createDiv('notice-message');
	messageEl: HTMLElement;
	hidden = false;
	constructor(
		public message: string,
		public timeout?: number,
	) {
		this.noticeEl.textContent = message;
		this.messageEl = this.noticeEl;
		this.containerEl.appendChild(this.noticeEl);
		Notice.shown.push(this);
	}
	hide(): void {
		this.hidden = true;
	}
}

export class Menu {
	items: Array<{ title: string; cb?: () => unknown }> = [];

	addItem(cb: (item: MenuItem) => unknown): this {
		const item = new MenuItem();
		cb(item);
		this.items.push({ title: item.title, cb: item.cb });
		return this;
	}

	showAtMouseEvent(_e: unknown): this {
		return this;
	}

	showAtPosition(_pos: unknown): this {
		return this;
	}
}

export class MenuItem {
	title = '';
	cb?: () => unknown;

	setTitle(title: string): this {
		this.title = title;
		return this;
	}

	setIcon(_icon: string): this {
		return this;
	}

	onClick(cb: () => unknown): this {
		this.cb = cb;
		return this;
	}
}

export const Platform = { isMobile: false };

export function setIcon(el: HTMLElement, icon: string): void {
	el.setAttribute('data-icon', icon);
	el.empty();
	const span = createSpan();
	span.className = 'cb-icon-stub';
	span.textContent = icon;
	el.appendChild(span);
}

export function getIcon(icon: string): HTMLElement | null {
	const el = createSpan();
	el.setAttribute('data-icon', icon);
	return el;
}

/* ---- Setting ---- */

export interface MockTextComponent {
	inputEl: HTMLInputElement;
	fireChange(value: string): void;
}
export const textComponents: MockTextComponent[] = [];

function baseComponent(extra: Record<string, unknown>): Record<string, unknown> {
	const component: Record<string, unknown> = { ...extra };
	component.then = (cb: (c: unknown) => unknown) => {
		cb(component);
		return component;
	};
	return component;
}

export class Setting {
	settingEl: HTMLElement = createDiv();
	controlEl: HTMLElement = createDiv();
	nameEl: HTMLElement = createDiv();
	descEl: HTMLElement = createDiv();

	constructor(public containerEl: HTMLElement) {
		// Mirror the real DOM: .setting-item > .setting-item-info(name+desc) + .setting-item-control.
		this.settingEl.addClass('setting-item');
		this.nameEl.addClass('setting-item-name');
		this.descEl.addClass('setting-item-description');
		this.controlEl.addClass('setting-item-control');
		const info = createDiv('setting-item-info');
		info.appendChild(this.nameEl);
		info.appendChild(this.descEl);
		this.settingEl.appendChild(info);
		this.settingEl.appendChild(this.controlEl);
		this.containerEl.appendChild(this.settingEl);
	}

	setName(name: string): this {
		this.nameEl.textContent = name;
		return this;
	}

	setDesc(desc: string): this {
		this.descEl.textContent = desc;
		return this;
	}

	setHeading(): this {
		this.settingEl.addClass('setting-item-heading');
		return this;
	}

	setClass(cls: string): this {
		this.settingEl.addClass(cls);
		return this;
	}

	addText(cb: (component: never) => unknown): this {
		const inputEl = createEl('input');
		inputEl.type = 'text';
		let changeCb: ((value: string) => unknown) | null = null;
		const component = baseComponent({
			inputEl,
			setPlaceholder: () => component,
			setValue: (value: string) => {
				inputEl.value = value;
				return component;
			},
			onChange: (fn: (value: string) => unknown) => {
				changeCb = fn;
				return component;
			},
		});
		textComponents.push({ inputEl, fireChange: (v) => changeCb?.(v) });
		this.controlEl.appendChild(inputEl);
		cb(component as never);
		return this;
	}

	addDropdown(cb: (component: never) => unknown): this {
		const selectEl = createEl('select');
		selectEl.addClass('dropdown');
		let changeCb: ((value: string) => unknown) | null = null;
		const component = baseComponent({
			selectEl,
			addOption: (value: string, label: string) => {
				const opt = createEl('option');
				opt.value = value;
				opt.textContent = label;
				selectEl.appendChild(opt);
				return component;
			},
			addOptions: (options: Record<string, string>) => {
				for (const [value, label] of Object.entries(options)) {
					const opt = createEl('option');
					opt.value = value;
					opt.textContent = label;
					selectEl.appendChild(opt);
				}
				return component;
			},
			setValue: (value: string) => {
				selectEl.value = value;
				return component;
			},
			onChange: (fn: (value: string) => unknown) => {
				changeCb = fn;
				return component;
			},
		});
		selectEl.addEventListener('change', () => changeCb?.(selectEl.value));
		this.controlEl.appendChild(selectEl);
		cb(component as never);
		return this;
	}

	addToggle(cb: (component: never) => unknown): this {
		const inputEl = createEl('input');
		inputEl.type = 'checkbox';
		let changeCb: ((value: boolean) => unknown) | null = null;
		const component = baseComponent({
			toggleEl: inputEl,
			setValue: (value: boolean) => {
				inputEl.checked = value;
				return component;
			},
			onChange: (fn: (value: boolean) => unknown) => {
				changeCb = fn;
				return component;
			},
		});
		inputEl.addEventListener('change', () => changeCb?.(inputEl.checked));
		this.controlEl.appendChild(inputEl);
		cb(component as never);
		return this;
	}

	addButton(cb: (component: never) => unknown): this {
		const buttonEl = createEl('button');
		let clickCb: (() => unknown) | null = null;
		const component = baseComponent({
			buttonEl,
			setButtonText: (text: string) => {
				buttonEl.textContent = text;
				return component;
			},
			setIcon: (icon: string) => {
				setIcon(buttonEl, icon);
				return component;
			},
			setCta: () => {
				buttonEl.addClass('mod-cta');
				return component;
			},
			setWarning: () => {
				buttonEl.addClass('mod-warning');
				return component;
			},
			setTooltip: (tooltip: string) => {
				buttonEl.setAttribute('aria-label', tooltip);
				return component;
			},
			onClick: (fn: () => unknown) => {
				clickCb = fn;
				return component;
			},
		});
		buttonEl.addEventListener('click', () => clickCb?.());
		this.controlEl.appendChild(buttonEl);
		cb(component as never);
		return this;
	}

	addColorPicker(cb: (component: never) => unknown): this {
		const inputEl = createEl('input');
		inputEl.type = 'color';
		let changeCb: ((value: string) => unknown) | null = null;
		const component = baseComponent({
			inputEl,
			setValue: (value: string) => {
				inputEl.value = value;
				return component;
			},
			onChange: (fn: (value: string) => unknown) => {
				changeCb = fn;
				return component;
			},
		});
		inputEl.addEventListener('change', () => changeCb?.(inputEl.value));
		this.controlEl.appendChild(inputEl);
		cb(component as never);
		return this;
	}
}

/* ---- DOM helpers (Obsidian injects these at runtime) ---- */

type DomElementInfo = {
	cls?: string;
	text?: string;
	attr?: Record<string, string>;
	type?: string;
	value?: string;
	placeholder?: string;
	href?: string;
	title?: string;
};

function applyInfo<T extends HTMLElement>(el: T, o?: DomElementInfo | string): T {
	if (typeof o === 'string') el.className = o;
	else if (o) {
		if (o.cls) el.className = o.cls;
		if (o.text !== undefined) el.textContent = o.text;
		if (o.type) el.setAttribute('type', o.type);
		if (o.value !== undefined) (el as unknown as HTMLInputElement).value = o.value;
		if (o.placeholder) el.setAttribute('placeholder', o.placeholder);
		if (o.title) el.setAttribute('title', o.title);
		if (o.attr) for (const [k, v] of Object.entries(o.attr)) el.setAttribute(k, v);
	}
	return el;
}

function makeEl(
	tag: string,
	o?: DomElementInfo | string,
): HTMLElement {
	// Primitive DOM call on purpose: the global createEl IS makeEl, so calling
	// it here would recurse. eslint obsidianmd/prefer-create-el is off for mocks.
	return applyInfo(document.createElement(tag), o);
}

const g = window as unknown as Record<string, unknown>;

g.createEl ??= (tag: string, o?: DomElementInfo | string) => makeEl(tag, o);
g.createDiv ??= (o?: DomElementInfo | string) => makeEl('div', o);
g.createSpan ??= (o?: DomElementInfo | string) => makeEl('span', o);
g.createFragment ??= () => document.createDocumentFragment();

const proto = HTMLElement.prototype as unknown as Record<string, unknown>;

proto.createEl ??= function (this: HTMLElement, tag: string, o?: DomElementInfo | string) {
	const el = makeEl(tag, o);
	this.append(el);
	return el;
};
proto.createDiv ??= function (this: HTMLElement, o?: DomElementInfo | string) {
	const el = makeEl('div', o);
	this.append(el);
	return el;
};
proto.createSpan ??= function (this: HTMLElement, o?: DomElementInfo | string) {
	const el = makeEl('span', o);
	this.append(el);
	return el;
};
proto.setCssStyles ??= function (this: HTMLElement, styles: Partial<CSSStyleDeclaration>) {
	Object.assign(this.style, styles);
};
proto.empty ??= function (this: HTMLElement) {
	this.textContent = '';
};
proto.addClass ??= function (this: HTMLElement, ...classes: string[]) {
	this.classList.add(...classes);
};
proto.removeClass ??= function (this: HTMLElement, ...classes: string[]) {
	this.classList.remove(...classes);
};
proto.toggleClass ??= function (this: HTMLElement, cls: string, value: boolean) {
	this.classList.toggle(cls, value);
};
proto.hasClass ??= function (this: HTMLElement, cls: string) {
	return this.classList.contains(cls);
};
proto.show ??= function (this: HTMLElement) {
	this.style.removeProperty('display');
};
proto.hide ??= function (this: HTMLElement) {
	Object.assign(this.style, { display: 'none' });
};
