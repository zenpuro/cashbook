import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../src/i18n';
import { cents, type Category } from '../../src/model';
import { categoryName } from '../../src/ui/settings-tab';
import { button, fireText, flush, lastModal, makeTab, notices, q } from './helpers';

afterEach(() => setLocale('zh'));

function categories(settings: { categories: Record<string, Category[]> }): Category[] {
	return settings.categories['默认账本'];
}

function addInput(container: HTMLElement): HTMLInputElement {
	return q<HTMLInputElement>(container, '[data-cb-section="categories"] input');
}

function addCategory(container: HTMLElement, name: string): void {
	fireText(addInput(container), name);
	q(container, '[data-cb-category-add]').click();
}

describe('category add', () => {
	it('adds a custom expense category with the default icon and a timestamp id', async () => {
		const { settings, host, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		expect(added).toMatchObject({ kind: 'expense', icon: 'tag', nameEn: '', preset: false });
		expect(added?.id).toMatch(/^custom-\d+$/);
		expect(host.saveSettings).toHaveBeenCalled();
		expect(host.refreshAll).toHaveBeenCalled();
	});

	it('keeps the typed name when an icon is picked before adding', async () => {
		const { settings, container } = makeTab();
		fireText(addInput(container), '咖啡');
		q(container, '[data-cb-cat-new-icon]').click();
		q(lastModal().contentEl, '[data-cb-icon="coffee"]').click();
		await flush();
		q(container, '[data-cb-category-add]').click();
		await flush();
		const added = categories(settings).find((c) => c.name === '咖啡');
		expect(added?.icon).toBe('coffee');
	});

	it('adds under the income kind after switching the toggle', async () => {
		const { settings, container } = makeTab();
		q(container, '[data-cb-cat-kind="income"]').click();
		expect(container.querySelector('[data-cb-cat-row="salary"]')).not.toBeNull();
		expect(container.querySelector('[data-cb-cat-row="food"]')).toBeNull();
		addCategory(container, '奖金');
		await flush();
		expect(categories(settings).find((c) => c.name === '奖金')?.kind).toBe('income');
	});

	it('submits a new category on Enter', async () => {
		const { settings, container } = makeTab();
		const input = addInput(container);
		fireText(input, '奖金');
		input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
		await flush();
		expect(categories(settings).find((c) => c.name === '奖金')?.kind).toBe('expense');
	});

	it.each([
		['', '分类名称不能为空'],
		['餐饮', '分类名称已存在'],
		['工资', '分类名称已存在'],
		['X] [amount:: 999', '分类名称不能包含 [ 或 ]'],
		['[宠物', '分类名称不能包含 [ 或 ]'],
		['宠物]', '分类名称不能包含 [ 或 ]'],
	])('rejects invalid category name %j', async (name, notice) => {
		const { settings, container } = makeTab();
		const before = categories(settings).length;
		addCategory(container, name);
		await flush();
		expect(categories(settings).length).toBe(before);
		expect(notices()).toContain(notice);
	});
});

describe('category rename', () => {
	it('renames a custom category through the modal', async () => {
		const { settings, host, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		const row = q(container, `[data-cb-cat-row="${added?.id}"]`);
		q(row, '[data-cb-cat-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '猫咪');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(added?.name).toBe('猫咪');
		expect(modal.contentEl.childElementCount).toBe(0);
		expect(host.saveSettings).toHaveBeenCalled();
	});

	it('rejects a duplicate name and keeps the modal open', async () => {
		const { settings, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		const row = q(container, `[data-cb-cat-row="${added?.id}"]`);
		q(row, '[data-cb-cat-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '餐饮');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(added?.name).toBe('宠物');
		expect(notices()).toContain('分类名称已存在');
		expect(modal.contentEl.childElementCount).toBeGreaterThan(0);
	});

	it('rejects bracket characters in a rename and keeps the modal open', async () => {
		const { settings, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		const row = q(container, `[data-cb-cat-row="${added?.id}"]`);
		q(row, '[data-cb-cat-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), 'X] [amount:: 999');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(added?.name).toBe('宠物');
		expect(notices()).toContain('分类名称不能包含 [ 或 ]');
		expect(modal.contentEl.childElementCount).toBeGreaterThan(0);
	});

	it('offers no rename or delete on preset rows', () => {
		const { container } = makeTab();
		const row = q(container, '[data-cb-cat-row="food"]');
		expect(row.querySelector('[data-cb-cat-icon]')).toBeTruthy();
		expect(row.querySelector('[data-cb-cat-icon]')?.getAttribute('aria-label')).toBe('换图标');
		expect(row.querySelector('[data-cb-cat-rename]')).toBeNull();
		expect(row.querySelector('[data-cb-cat-delete]')).toBeNull();
	});

	it('migrates existing transaction lines when a custom category is renamed', async () => {
		const { settings, vault, store, host, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		await store.addTxn('默认账本', {
			day: '2026-12-04',
			time: '12:00',
			category: '宠物',
			amount: cents(-1200),
			note: '猫粮',
		});
		const added = categories(settings).find((c) => c.name === '宠物');
		const row = q(container, `[data-cb-cat-row="${added?.id}"]`);
		q(row, '[data-cb-cat-rename]').click();
		const modal = lastModal();
		fireText(q<HTMLInputElement>(modal.contentEl, 'input'), '猫咪');
		button(modal.contentEl, '保存').click();
		await flush();
		expect(added?.name).toBe('猫咪');
		expect(vault.files.get('Cashbook/默认账本/2026-12.md')).toBe(
			'## 2026-12-04\n- [time:: 12:00] [category:: 猫咪] [amount:: -12.00] 猫粮\n',
		);
		expect(host.saveSettings).toHaveBeenCalled();
	});
});

describe('category icon change', () => {
	it('changes a preset icon while keeping it a preset', async () => {
		const { settings, container } = makeTab();
		q(q(container, '[data-cb-cat-row="food"]'), '[data-cb-cat-icon]').click();
		q(lastModal().contentEl, '[data-cb-icon="coffee"]').click();
		await flush();
		const food = categories(settings).find((c) => c.id === 'food');
		expect(food?.icon).toBe('coffee');
		expect(food?.preset).toBe(true);
		expect(q(container, '[data-cb-cat-row="food"] [data-cb-icon]').getAttribute('data-cb-icon')).toBe(
			'coffee',
		);
	});
});

describe('category delete', () => {
	it('deletes a custom category after confirming in the dialog', async () => {
		const { settings, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		q(q(container, `[data-cb-cat-row="${added?.id}"]`), '[data-cb-cat-delete]').click();
		await flush();
		expect(categories(settings).some((c) => c.name === '宠物')).toBe(true);
		const modal = lastModal();
		expect(modal.contentEl.textContent).toContain('宠物');
		q(modal.contentEl, '[data-cb-confirm-delete]').click();
		await flush();
		expect(categories(settings).some((c) => c.name === '宠物')).toBe(false);
	});

	it('keeps the custom category when the confirm dialog is cancelled', async () => {
		const { settings, container } = makeTab();
		addCategory(container, '宠物');
		await flush();
		const added = categories(settings).find((c) => c.name === '宠物');
		q(q(container, `[data-cb-cat-row="${added?.id}"]`), '[data-cb-cat-delete]').click();
		await flush();
		button(lastModal().contentEl, '取消').click();
		await flush();
		expect(categories(settings).some((c) => c.name === '宠物')).toBe(true);
	});
});

describe('categoryName', () => {
	const preset: Category = {
		id: 'food',
		kind: 'expense',
		icon: 'utensils',
		name: '餐饮',
		nameEn: 'Food',
		preset: true,
	};
	const custom: Category = { ...preset, id: 'custom-1', name: '宠物', nameEn: '', preset: false };

	it('uses name in zh and nameEn in en, falling back to name', () => {
		setLocale('zh');
		expect(categoryName(preset)).toBe('餐饮');
		setLocale('en');
		expect(categoryName(preset)).toBe('Food');
		expect(categoryName(custom)).toBe('宠物');
	});

	it('renders English preset names in the settings rows', () => {
		const { tab, container } = makeTab();
		setLocale('en');
		tab.display();
		expect(q(container, '[data-cb-cat-row="food"]').textContent).toContain('Food');
	});
});
