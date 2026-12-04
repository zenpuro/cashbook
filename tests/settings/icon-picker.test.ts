import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { App as MockApp } from '../mocks/obsidian';
import { ICONS } from '../../src/icons';
import { presetCategories } from '../../src/presets';
import { IconPickerModal } from '../../src/ui/icon-picker';

function openPicker(onPick: (icon: string) => void, current = '') {
	// The mock App stands in for obsidian's App; runtime alias makes them the same class.
	const modal = new IconPickerModal(new MockApp() as unknown as App, onPick, current);
	modal.open();
	return modal;
}

describe('curated icon list', () => {
	it('has at least 48 unique icons', () => {
		expect(ICONS.length).toBeGreaterThanOrEqual(48);
		expect(new Set(ICONS).size).toBe(ICONS.length);
	});

	it('covers every preset category icon', () => {
		for (const category of presetCategories()) {
			expect(ICONS).toContain(category.icon);
		}
	});
});

describe('IconPickerModal', () => {
	it('renders one cell per icon and reports the picked one', () => {
		const onPick = vi.fn();
		const modal = openPicker(onPick);
		expect(modal.contentEl.querySelectorAll('[data-cb-icon]').length).toBe(ICONS.length);
		const cell = modal.contentEl.querySelector<HTMLButtonElement>('[data-cb-icon="coffee"]');
		expect(cell).not.toBeNull();
		cell?.click();
		expect(onPick).toHaveBeenCalledWith('coffee');
		expect(onPick).toHaveBeenCalledTimes(1);
		expect(modal.contentEl.childElementCount).toBe(0);
	});

	it('highlights the current icon', () => {
		const modal = openPicker(vi.fn(), 'coffee');
		const cell = modal.contentEl.querySelector('[data-cb-icon="coffee"]');
		expect(cell?.classList.contains('mod-cta')).toBe(true);
	});
});
