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

export function q(root: ParentNode, selector: string): HTMLElement {
	const el = root.querySelector<HTMLElement>(selector);
	if (!el) throw new Error('Missing element: ' + selector);
	return el;
}
