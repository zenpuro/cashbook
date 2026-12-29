import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, setLocale } from '../../src/i18n';
import { presetCategories } from '../../src/presets';
import { button, fireChange, fireText, flush, lastModal, makeTab, notices, q } from './helpers';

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

describe('settings chrome', () => {
	it('marks the active ledger with a badge instead of description text', () => {
		const { container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		const active = q(container, '[data-cb-ledger-row="默认账本"]');
		expect(q(active, '.cb-badge').textContent).toBe('活跃');
		expect(q(active, '.setting-item-description').textContent).toBe('');
		const other = q(container, '[data-cb-ledger-row="旅行"]');
		expect(other.querySelector('.cb-badge')).toBeNull();
	});

	it('renders the kind toggle inside the categories heading, without description text', () => {
		const { container } = makeTab();
		const heading = q(container, '[data-cb-section="categories"] .setting-item-heading');
		expect(q(heading, '.setting-item-description').textContent).toBe('');
		expect(q(heading, '.cb-seg [data-cb-cat-kind="expense"]').hasClass('is-active')).toBe(true);
		q(heading, '[data-cb-cat-kind="income"]').click();
		const rerendered = q(container, '[data-cb-section="categories"] .setting-item-heading');
		expect(q(rerendered, '.cb-seg [data-cb-cat-kind="income"]').hasClass('is-active')).toBe(true);
		expect(q(rerendered, '.cb-seg [data-cb-cat-kind="expense"]').hasClass('is-active')).toBe(false);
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
	it('adds a ledger with preset categories and makes it active', async () => {
		const { settings, host, container } = makeTab();
		const input = q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input');
		fireText(input, '旅行');
		q(container, '[data-cb-ledger-add]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		expect(settings.categories['旅行']).toEqual(presetCategories());
		expect(settings.activeLedger).toBe('旅行');
		expect(host.saveSettings).toHaveBeenCalled();
	});

	it('submits a new ledger on Enter', async () => {
		const { settings, container } = makeTab();
		const input = q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input');
		fireText(input, '出差');
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '出差']);
		expect(settings.activeLedger).toBe('出差');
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

	it('deletes a ledger after confirming in the dialog', async () => {
		const { vault, settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		await vault.create('Cashbook/旅行/2026-12.md', 'x');
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-delete]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		const modal = lastModal();
		expect(modal.contentEl.textContent).toContain('旅行');
		q(modal.contentEl, '[data-cb-confirm-delete]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(settings.categories['旅行']).toBeUndefined();
		expect(vault.files.has('Cashbook/旅行/2026-12.md')).toBe(false);
	});

	it('keeps the ledger when the confirm dialog is cancelled', async () => {
		const { settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-delete]').click();
		await flush();
		button(lastModal().contentEl, '取消').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
	});

	it('falls back to a remaining ledger when the active one is deleted', async () => {
		const { settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
			activeLedger: '旅行',
		});
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-delete]').click();
		q(lastModal().contentEl, '[data-cb-confirm-delete]').click();
		await flush();
		expect(settings.activeLedger).toBe('默认账本');
	});

	it('refuses to delete the last ledger', async () => {
		const { settings, container } = makeTab();
		q(container, '[data-cb-ledger-delete]').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(notices()).toContain('至少保留一个账本');
	});
});

describe('ledger rename', () => {
	it('renames the default ledger, moving its folder and migrating settings', async () => {
		const { vault, settings, host, container } = makeTab();
		await vault.create('Cashbook/默认账本/2026-12.md', 'x');
		q(container, '[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '家用');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['家用']);
		expect(settings.activeLedger).toBe('家用');
		expect(settings.categories['家用']).toEqual(presetCategories());
		expect(settings.categories['默认账本']).toBeUndefined();
		expect(vault.files.has('Cashbook/家用/2026-12.md')).toBe(true);
		expect(vault.files.has('Cashbook/默认账本/2026-12.md')).toBe(false);
		expect(host.saveSettings).toHaveBeenCalled();
		expect(modal.contentEl.childElementCount).toBe(0);
	});

	it('saves a rename on Enter', async () => {
		const { settings, container } = makeTab();
		q(container, '[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		const input = q<HTMLInputElement>(modal.contentEl, 'input');
		fireText(input, '家用');
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(settings.ledgers).toEqual(['家用']);
		expect(modal.contentEl.childElementCount).toBe(0);
	});

	it('keeps the active ledger when a non-active one is renamed', async () => {
		const { settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '出差');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '出差']);
		expect(settings.activeLedger).toBe('默认账本');
		expect(settings.categories['出差']).toEqual(presetCategories());
		expect(settings.categories['旅行']).toBeUndefined();
	});

	it.each([
		['', '账本名称不能为空'],
		['a/b', '账本名称不能包含路径分隔符'],
		['a\\b', '账本名称不能包含路径分隔符'],
	])('rejects invalid ledger name %j and keeps the modal open', async (name, notice) => {
		const { settings, container } = makeTab({ ledgers: ['默认账本', '旅行'] });
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), name);
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		expect(notices()).toContain(notice);
		expect(modal.contentEl.childElementCount).toBeGreaterThan(0);
	});

	it('rejects a name already registered and keeps the modal open', async () => {
		const { settings, container } = makeTab({
			ledgers: ['默认账本', '旅行'],
			categories: { 默认账本: presetCategories(), 旅行: presetCategories() },
		});
		q(container, '[data-cb-ledger-row="旅行"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '默认账本');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本', '旅行']);
		expect(notices()).toContain('账本名称已存在');
		expect(modal.contentEl.childElementCount).toBeGreaterThan(0);
	});

	it('warns and keeps the modal open when the target folder exists in the vault', async () => {
		const { vault, settings, container } = makeTab();
		await vault.create('Cashbook/旧账/note.md', 'x');
		q(container, '[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '旧账');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(notices().some((m) => m.includes('重命名账本失败'))).toBe(true);
		expect(vault.files.has('Cashbook/旧账/note.md')).toBe(true);
		expect(modal.contentEl.childElementCount).toBeGreaterThan(0);
	});

	it('saving the same name closes without persisting', async () => {
		const { settings, host, container } = makeTab();
		q(container, '[data-cb-ledger-row="默认账本"] [data-cb-ledger-rename]').click();
		const modal = lastModal();
		button(modal.contentEl, '保存').click();
		await flush();
		expect(settings.ledgers).toEqual(['默认账本']);
		expect(host.saveSettings).not.toHaveBeenCalled();
		expect(modal.contentEl.childElementCount).toBe(0);
	});
});

describe('colors', () => {
	it('saves and refreshes when a color changes', async () => {
		const { settings, host, container } = makeTab();
		expect(settings.expenseColor).toBe('#F2994A');
		expect(settings.incomeColor).toBe('#3EAF6E');
		const expenseRow = q(container, '[data-cb-color="expense"]').closest('.setting-item');
		if (!expenseRow) throw new Error('missing expense color row');
		expect(q(expenseRow, '.cb-hex').textContent).toBe('#F2994A');
		fireChange(q<HTMLInputElement>(container, '[data-cb-color="expense"]'), '#123456');
		await flush();
		expect(settings.expenseColor).toBe('#123456');
		expect(q(expenseRow, '.cb-hex').textContent).toBe('#123456');
		fireChange(q<HTMLInputElement>(container, '[data-cb-color="income"]'), '#654321');
		await flush();
		expect(settings.incomeColor).toBe('#654321');
		expect(host.saveSettings).toHaveBeenCalledTimes(2);
		expect(host.refreshAll).toHaveBeenCalledTimes(2);
	});
});

describe('redraw continuity', () => {
	it('keeps scroll position and in-progress drafts across a display() rebuild', () => {
		const { tab, container } = makeTab();
		const scroller = document.body.createDiv('vertical-tab-content');
		scroller.appendChild(container);
		let scroll = 180;
		Object.defineProperty(scroller, 'scrollTop', {
			configurable: true,
			get: () => scroll,
			set: (value: number) => {
				scroll = value;
			},
		});
		const empty = container.empty.bind(container);
		container.empty = () => {
			scroll = 0;
			empty();
		};
		Object.defineProperty(container, 'scrollTop', {
			configurable: true,
			get: () => scroll,
			set: (value: number) => {
				scroll = value;
			},
		});

		const rootInput = q<HTMLInputElement>(container, '[data-cb-root]');
		const ledgerInput = q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input');
		fireText(rootInput, 'NewRoot');
		fireText(ledgerInput, '旅行');
		q(container, '[data-cb-cat-kind="income"]').click();

		expect(scroll).toBe(180);
		expect(q<HTMLInputElement>(container, '[data-cb-root]').value).toBe('NewRoot');
		expect(q<HTMLInputElement>(container, '[data-cb-section="ledgers"] input').value).toBe('旅行');
		scroller.remove();
		tab.display();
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
