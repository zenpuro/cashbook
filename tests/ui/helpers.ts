import { readFileSync } from 'node:fs';
import path from 'node:path';
import { vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp } from '../mocks/obsidian';
import type { CashbookHost } from '../../src/contracts';
import { CashbookStore } from '../../src/data/store';
import type { CashbookSettings } from '../../src/model';
import { defaultSettings } from '../../src/presets';

export const LEDGER = '默认账本';

export function makeHost(overrides: Partial<CashbookSettings> = {}) {
	const app = new MockApp();
	const settings: CashbookSettings = { ...defaultSettings(), ...overrides };
	// The mock App is a partial stand-in for obsidian's App; runtime alias makes them the same class.
	const store = new CashbookStore(app as unknown as App, () => settings);
	store.attach();
	const saveSettings = vi.fn(async () => {});
	const openAddModal = vi.fn();
	const refreshAll = vi.fn();
	const host: CashbookHost = {
		app: app as unknown as App,
		settings,
		store,
		saveSettings,
		openAddModal,
		refreshAll,
	};
	return { app, settings, store, host, saveSettings, openAddModal, refreshAll };
}

/** Let pending promise chains (store IO, re-renders) settle. */
export function flush(): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, 0));
}

/** Close captured modals so keyboard-sync intervals stop before jsdom is torn down. */
export function closeSheets(sheets: Array<{ close(): void }>): void {
	for (const sheet of sheets) sheet.close();
}

export function q(root: ParentNode, selector: string): HTMLElement {
	const el = root.querySelector<HTMLElement>(selector);
	if (!el) throw new Error('Missing element: ' + selector);
	return el;
}

/** Inject the shipped styles.css so computed-style assertions test the real CSS. */
export function loadStyles(): void {
	if (document.getElementById('cb-styles')) return;
	// jsdom has no Obsidian CSS loader; parse the shipped styles.css (a trusted
	// local fixture, never user input) in an inert document and adopt the node.
	const css = readFileSync(path.resolve(process.cwd(), 'styles.css'), 'utf8');
	const parsed = new DOMParser().parseFromString('<style id="cb-styles">' + css + '</style>', 'text/html');
	document.head.appendChild(parsed.head.firstChild as Node);
}
