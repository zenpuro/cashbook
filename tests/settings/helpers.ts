import { vi } from 'vitest';
import type { App, Plugin } from 'obsidian';
import {
	App as MockApp,
	Modal as MockModal,
	Notice,
	Plugin as MockPlugin,
	textComponents,
} from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { CashbookStore } from '../../src/data/store';
import type { CashbookSettings } from '../../src/model';
import { defaultSettings } from '../../src/presets';
import { CashbookSettingTab } from '../../src/ui/settings-tab';

// The mock Modal never mounts to document; capture instances so tests can drive their DOM.
export const openedModals: MockModal[] = [];
vi.spyOn(MockModal.prototype, 'open').mockImplementation(function (this: MockModal) {
	openedModals.push(this);
	this.onOpen();
});

export function makeTab(overrides: Partial<CashbookSettings> = {}) {
	Notice.shown.length = 0;
	openedModals.length = 0;
	const app = new MockApp();
	const settings: CashbookSettings = { ...defaultSettings(), ...overrides };
	// The mock App is a partial stand-in for obsidian's App; runtime alias makes them the same class.
	const store = new CashbookStore(app as unknown as App, () => settings);
	const host = Object.assign(new MockPlugin(app), {
		settings,
		store,
		saveSettings: vi.fn(async () => {}),
		openAddModal: vi.fn(),
		refreshAll: vi.fn(),
	});
	const tab = new CashbookSettingTab(
		app as unknown as App,
		host as unknown as CashbookHost & Plugin,
	);
	tab.display();
	return { app, vault: app.vault, settings, store, host, tab, container: tab.containerEl };
}

/** Store ops are microtasks; one macrotask turn drains them all. */
export function flush(): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, 0));
}

export function q<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
	const el = root.querySelector<T>(selector);
	if (!el) throw new Error('missing element: ' + selector);
	return el;
}

export function button(root: ParentNode, text: string): HTMLButtonElement {
	const el = [...root.querySelectorAll('button')].find((b) => b.textContent === text);
	if (!el) throw new Error('missing button: ' + text);
	return el;
}

/** The mock addText has no DOM change listener; drive it through the registry. */
export function fireText(input: HTMLInputElement, value: string): void {
	const component = textComponents.find((c) => c.inputEl === input);
	if (!component) throw new Error('no mock text component for this input');
	component.fireChange(value);
}

export function fireChange(input: HTMLInputElement | HTMLSelectElement, value: string): void {
	input.value = value;
	input.dispatchEvent(new Event('change'));
}

export function notices(): string[] {
	return Notice.shown.map((n) => n.message);
}

export function lastModal(): MockModal {
	const modal = openedModals[openedModals.length - 1];
	if (!modal) throw new Error('no modal was opened');
	return modal;
}
