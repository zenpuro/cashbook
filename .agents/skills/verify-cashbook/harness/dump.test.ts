/** Visual-proof dump: render the real view + modal under jsdom with the
 * repo's obsidian mock, serialize to static pages for headless Chrome.
 * Output: home/temp/cashbook-ui/pages (see SKILL.md). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { it } from 'vitest';
import type { WorkspaceLeaf } from 'obsidian';
import { WorkspaceLeaf as MockLeaf } from '../../../../tests/mocks/obsidian';
import { CashbookStore } from '../../../../src/data/store';
import { cents } from '../../../../src/model';
import { todayStr } from '../../../../src/dates';
import { CashbookView } from '../../../../src/ui/view';
import { AddModal } from '../../../../src/ui/add-modal';
import { flush, LEDGER, makeHost, q } from '../../../../tests/ui/helpers';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../../../');
const OUT = path.resolve(REPO, '../home/temp/cashbook-ui');
const PAGES = path.join(OUT, 'pages');
const DAY = todayStr();

function svg(name: string): string {
	const file = path.join(HERE, 'icons', name + '.svg');
	if (!fs.existsSync(file)) return '<span style="font-size:9px">' + name + '</span>';
	return fs.readFileSync(file, 'utf8').replace(/<!--[\s\S]*?-->/g, '').trim();
}

function iconize(html: string): string {
	return html.replace(/<span class="cb-icon-stub">([\w-]+)<\/span>/g, (_, name: string) => svg(name));
}

const PROBE = `<script>
window.addEventListener('load', () => {
	const icons = [...document.querySelectorAll('.cb-cell-icon')];
	const bad = icons.filter((el) => { const r = el.getBoundingClientRect(); return Math.abs(r.width - r.height) > 0.5; });
	const parts = [];
	if (icons.length) parts.push('icons ' + (icons.length - bad.length) + '/' + icons.length + ' square ' + (icons[0] ? icons[0].getBoundingClientRect().width.toFixed(1) + 'x' + icons[0].getBoundingClientRect().height.toFixed(1) : ''));
	const kp = document.querySelector('.cb-keypad');
	if (kp) { const s = getComputedStyle(kp); parts.push('keypad border ' + [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].join('/') + ' gap ' + s.rowGap); }
	const pop = document.querySelector('.cb-month-popover');
	if (pop) { const r = pop.getBoundingClientRect(); parts.push('popover ' + r.width.toFixed(0) + 'x' + r.height.toFixed(0) + ' right-edge ' + r.right.toFixed(0) + '/' + innerWidth + ' z ' + getComputedStyle(pop).zIndex); }
	const mc = document.querySelector('.modal-container');
	if (mc) { const s = getComputedStyle(mc); const r = mc.getBoundingClientRect(); const m = document.querySelector('.cb-modal').getBoundingClientRect(); const bg = getComputedStyle(document.querySelector('.modal-bg')).backgroundColor; parts.push('mc ' + s.display + ' w' + r.width.toFixed(0) + ' modal L' + m.left.toFixed(0) + ' W' + m.width.toFixed(0) + ' bg ' + bg); }
	if (!parts.length) return;
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;top:0;right:0;z-index:999;font:10px monospace;background:#ffffcc;color:#000;padding:2px 4px';
	probe.textContent = parts.join(' | ');
	document.body.appendChild(probe);
});
</script>`;

function page(name: string, body: string, extraCss = ''): void {
	const html =
		'<!doctype html><html><head><meta charset="utf-8"><title>' + name + '</title>' +
		'<link rel="stylesheet" href="vars.css"><link rel="stylesheet" href="styles.css">' +
		'<style>' + extraCss + '</style></head><body>' + body + PROBE + '</body></html>';
	fs.writeFileSync(path.join(PAGES, name + '.html'), html);
}

async function seed(store: CashbookStore): Promise<void> {
	await store.addTxn(LEDGER, { day: DAY, time: '12:01', category: '餐饮', amount: cents(-1486), note: '小湘厨现炒简餐' });
	await store.addTxn(LEDGER, { day: DAY, time: '08:27', category: '交通', amount: cents(-1880), note: '' });
	await store.addTxn(LEDGER, { day: DAY, time: '09:00', category: '工资', amount: cents(800000), note: '12月工资' });
	await store.addTxn(LEDGER, { day: DAY, time: '', category: '咖啡', amount: cents(-990), note: '' });
}

it('dumps static pages', async () => {
	fs.mkdirSync(PAGES, { recursive: true });
	fs.copyFileSync(path.join(REPO, 'styles.css'), path.join(PAGES, 'styles.css'));
	fs.copyFileSync(path.join(HERE, 'vars.css'), path.join(PAGES, 'vars.css'));
	const { host, store } = makeHost();
	await seed(store);
	const view = new CashbookView(new MockLeaf() as unknown as WorkspaceLeaf, host);
	document.body.appendChild(view.containerEl);
	await view.onOpen();

	page('stats', '<div class="workspace-leaf">' + iconize(view.containerEl.outerHTML) + '</div>');

	q(view.containerEl, '[data-cb-month-pick]').click();
	page('popover', '<div class="workspace-leaf">' + iconize(view.containerEl.outerHTML) + '</div>');
	document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

	q(view.containerEl, '[data-cb-tab="detail"]').click();
	await flush();
	page('detail', '<div class="workspace-leaf">' + iconize(view.containerEl.outerHTML) + '</div>');

	const modal = new AddModal(host);
	modal.open();
	const modalHtml = '<div class="modal-container"><div class="modal-bg"></div>' + iconize(modal.containerEl.outerHTML) + '</div>';
	page('modal', modalHtml);
	page('modal-short', modalHtml, '.cb-modal { max-height: 560px; }');
});