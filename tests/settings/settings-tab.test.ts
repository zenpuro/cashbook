import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, setLocale } from '../../src/i18n';
import { presetCategories } from '../../src/presets';
import { button, fireChange, fireText, flush, makeTab, notices, q } from './helpers';

afterEach(() => {
	setLocale('zh');
	localStorage.clear();
});

describe('section markers', () => {
	it('renders all four sections with the contract data attributes', () => {
		const { container } = makeTab();
		for (const section of ['general', 'ledgers', 'colors', 'categories']) {
			expect(container.querySelector(`[data-cb-section="${section}"]`)).not.toBeNull();
		}
		expect(container.querySelector('[data-cb-root]')).not.toBeNull();
		expect(container.querySelector('[data-cb-root-apply]')).not.toBeNull();
		expect(container.querySelector('[data-cb-ledger-add]')).not.toBeNull();
		expect(container.querySelector('[data-cb-color="expense"]')).not.toBeNull();
		expect(container.querySelector('[data-cb-color="income"]')).not.toBeNull();
	});
});

describe('data root migration', () => {
	it('moves the vault folder and updates settings on success', async () => {
		const { vault, settings, host, container } = makeTab();
		await vault.create('Cashbook/默认账本/2026-12.md', '## 2026-12-04\n');
		fireText(q<HTMLInputElement>(container, '[data-cb-root]'), 'NewRoot');
		q(container, '[data-cb-root-apply]').click();
		await flush();
		expect(settings.rootDir).toBe('NewRoot');
		expect(vault.files.has('NewRoot/默认账本/2026-12.md')).toBe(true);
		expect(vault.files.has('Cashbook/默认账本/2026-12.md')).toBe(false);
		expect(host.saveSettings).toHaveBeenCalled();
	});

	it('keeps the old setting and warns when the target folder exists', async () => {
		const { vault, settings, host, container } = makeTab();
		await vault.create('Cashbook/默认账本/2026-12.md', 'x');
		await vault.create('Taken/note.md', 'y');
		fireText(q<HTMLInputElement>(container, '[data-cb-root]'), 'Taken');
		q(container, '[data-cb-root-apply]').click();
		await flush();
		expect(settings.rootDir).toBe('Cashbook');
		expect(vault.files.has('Cashbook/默认账本/2026-12.md')).toBe(true);
		expect(notices().some((m) => m.includes('数据目录迁移失败'))).toBe(true);
		expect(host.saveSettings).not.toHaveBeenCalled();
	});

	it('rejects an empty path without touching settings', async () => {
		const { settings, container } = makeTab();
		fireText(q<HTMLInputElement>(container, '[data-cb-root]'), '   ');
		q(container, '[data-cb-root-apply]').click();
		await flush();
		expect(settings.rootDir).toBe('Cashbook');
		expect(notices()).toContain('目录不能为空');
	});
});

describe('ledger management', () => {
	it('adds a ledger with preset categories and keeps the active one', async () => {
		const { settings, host, container } = makeTab();
		const input = q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input');
		fireText(input, '旅行');
		q(container, '[data-cb-ledger-add]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		expect(settings.categories['旅行']).toEqual(presetCategories());
		expect(settings.activeLedger).toBe('默认账本');
		expect(host.saveSettings).toHaveBeenCalled();
	});

	it.each([
		['', '账本名称不能为空'],
		['a/b', '账本名称不能包含路径分隔符'],
		['a\\b', '账本名称不能包含路径分隔符'],
		['默认账本', '账本名称已存在'],
	])('rejects invalid ledger name %j', async (name, notice) => {
		const { settings, container } = makeTab();
		const input = q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input');
		fireText(input, name);
		q(container, '[data-cb-ledger-add]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(notices()).toContain(notice);
	});

	it('switches the active ledger', async () => {
		const { settings, host, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		button(container, '切换').click();
		await flush();
		expect(settings.activeLedger).toBe('旅行');
		expect(host.saveSettings).toHaveBeenCalled();
		expect(host.refreshAll).toHaveBeenCalled();
	});

	it('deletes a ledger only after a confirming second click', async () => {
		const { vault, settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		await vault.create('Cashbook/旅行/2026-12.md', 'x');
		const remove = button(q(container, '[data-cb-ledger-row="旅行"]'), '删除');
		remove.click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		expect(remove.textContent).toBe('确认删除');
		remove.click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(settings.categories['旅行']).toBeUndefined();
		expect(vault.files.has('Cashbook/旅行/2026-12.md')).toBe(false);
	});

	it('falls back to a remaining ledger when the active one is deleted', async () => {
		const { settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
			activeLedger: '旅行',
		});
		const remove = button(q(container, '[data-cb-ledger-row="旅行"]'), '删除');
		remove.click();
		remove.click();
		await flush();
		expect(settings.activeLedger).toBe('默认账本');
	});

	it('refuses to delete the last ledger', async () => {
		const { settings, container } = makeTab();
		const remove = button(container, '删除');
		remove.click();
		remove.click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(notices()).toContain('至少保留一个账本');
	});
});

describe('colors', () => {
	it('saves and refreshes when a color changes', async () => {
		const { settings, host, container } = makeTab();
		expect(settings.expenseColor).toBe('#F2994A');
		expect(settings.incomeColor).toBe('#3EAF6E');
		fireChange(q<HTMLInputElement>(container, '[data-cb-color="expense"]'), '#123456');
		await flush();
		expect(settings.expenseColor).toBe('#123456');
		fireChange(q<HTMLInputElement>(container, '[data-cb-color="income"]'), '#654321');
		await flush();
		expect(settings.incomeColor).toBe('#654321');
		expect(host.saveSettings).toHaveBeenCalledTimes(2);
		expect(host.refreshAll).toHaveBeenCalledTimes(2);
	});
});

describe('locale', () => {
	it('switches to English, persists, and re-renders the tab', async () => {
		const { settings, host, container } = makeTab();
		const select = q<HTMLSelectElement>(container, '[data-cb-section="general"] select');
		fireChange(select, 'en');
		await flush();
		expect(settings.locale).toBe('en');
		expect(getLocale()).toBe('en');
		expect(host.refreshAll).toHaveBeenCalled();
		expect(container.textContent).toContain('General');
		expect(container.textContent).not.toContain('通用');
	});

	it('resolves auto against the app language', async () => {
		localStorage.setItem('language', 'zh-CN');
		const { container } = makeTab({ locale: 'en' });
		setLocale('en');
		const select = q<HTMLSelectElement>(container, '[data-cb-section="general"] select');
		fireChange(select, 'auto');
		await flush();
		expect(getLocale()).toBe('zh');
	});

	it('resolves auto to English for a non-zh app language', async () => {
		localStorage.setItem('language', 'en');
		const { container } = makeTab();
		const select = q<HTMLSelectElement>(container, '[data-cb-section="general"] select');
		fireChange(select, 'auto');
		await flush();
		expect(getLocale()).toBe('en');
	});
});
