#!/usr/bin/env node
// Drive real Obsidian (Electron) over CDP against a disposable test vault.
// Isolation: dedicated --user-data-dir profile + pre-registered vault, so the
// user's running Obsidian and real vaults are never touched.
// Usage: node live.mjs <up [--desktop]|doctor|mode <mobile|desktop>|eval <js>|eval-settings <js>|shot <name> [--settings]|prove|down|clean>
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localConfig } from '../../../../scripts/local-config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../..');
const out = path.join(repo, 'temp');
const vault = path.join(out, 'vault');
const profile = path.join(out, 'profile');
const shots = path.join(out, 'shots');
const stateFile = path.join(out, 'state.json');
const vaultId = 'cb00000000000001';

const isFile = (p) => {
	try {
		return fs.statSync(p).isFile();
	} catch {
		return false;
	}
};

function findObsidian() {
	const home = os.homedir();
	const onPath = (process.env.PATH ?? '')
		.split(path.delimiter)
		.filter(Boolean)
		.map((dir) => path.join(dir, process.platform === 'win32' ? 'Obsidian.exe' : 'obsidian'));
	const candidates = [
		process.env.OBSIDIAN_EXE,
		localConfig().obsidianExe,
		...(process.platform === 'win32'
			? [
				process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Obsidian/Obsidian.exe'),
				process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs/Obsidian/Obsidian.exe'),
				path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Obsidian/Obsidian.exe'),
				path.join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Obsidian/Obsidian.exe'),
			]
			: process.platform === 'darwin'
				? [
					'/Applications/Obsidian.app/Contents/MacOS/Obsidian',
					path.join(home, 'Applications/Obsidian.app/Contents/MacOS/Obsidian'),
				]
				: [
					'/usr/bin/obsidian',
					'/usr/local/bin/obsidian',
					'/opt/Obsidian/obsidian',
					path.join(home, '.local/bin/obsidian'),
				]),
		...onPath,
	];
	return candidates.filter(Boolean).find(isFile);
}

const exe = findObsidian();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const metrics = (mode) => mode === 'mobile'
	? { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }
	: { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false };
const today = () => {
	const d = new Date();
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const monthFile = () => path.join(vault, 'Cashbook', '默认账本', today().slice(0, 7) + '.md');

function readState() {
	if (!fs.existsSync(stateFile)) return null;
	const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
	try {
		process.kill(s.pid, 0);
		return s;
	} catch {
		return null;
	}
}

// --- CDP client -------------------------------------------------------------

async function connect(port, want = 'main') {
	const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
	const pages = targets.filter((t) => t.type === 'page');
	const target = want === 'settings'
		? pages.find((t) => !t.url.includes('obsidian'))
		: pages.find((t) => t.url.includes('obsidian')) ?? pages[0];
	if (!target) throw new Error(want === 'settings' ? 'no settings window target (open settings first)' : 'no page target on port ' + port);
	const ws = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((resolve, reject) => {
		ws.onopen = resolve;
		ws.onerror = reject;
	});
	let nextId = 1;
	const pending = new Map();
	ws.onmessage = (ev) => {
		const msg = JSON.parse(ev.data);
		if (msg.id && pending.has(msg.id)) {
			pending.get(msg.id)(msg);
			pending.delete(msg.id);
		}
	};
	const send = (method, params = {}) =>
		new Promise((resolve, reject) => {
			const id = nextId++;
			pending.set(id, (msg) => (msg.error ? reject(new Error(method + ': ' + msg.error.message)) : resolve(msg.result)));
			ws.send(JSON.stringify({ id, method, params }));
		});
	// Evaluate a snippet with q/wait/click/sleep helpers in scope. Retries
	// across window reloads (the trust click reloads the app).
	const evaluate = async (code) => {
		const expression = `(async () => {
			const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
			const q = (s) => document.querySelector(s);
			const wait = async (s, ms = 8000) => {
				for (let i = 0; i < ms / 100; i++) { const el = q(s); if (el) return el; await sleep(100); }
				throw new Error('timeout waiting for ' + s);
			};
			const click = async (s) => { (await wait(s)).click(); };
			// Set an input's value and fire input (host onChange listens for the
			// event; assigning .value alone leaves a stale draft). Query is scoped
			// to the TOPMOST modal first so sheet inputs never hit the settings
			// page underneath, then falls back to the document.
			const set = (s, v) => {
				const top = [...document.querySelectorAll('.modal-container')].pop();
				const el = (top && top.querySelector(s)) || document.querySelector(s);
				if (!el) throw new Error('no element for ' + s);
				el.value = v;
				el.dispatchEvent(new Event('input'));
				return el.value;
			};
			// Topmost modal only: q('.modal-close-button') hits the bottom modal (first in DOM).
			const qTop = (s) => [...document.querySelectorAll('.modal-container')].pop()?.querySelector(s) ?? null;
			// Obsidian's onChange listens on 'input'; assigning .value alone is a silent noop.
			const type = async (el, v) => { el.value = v; el.dispatchEvent(new Event('input')); await sleep(50); };
			// Close the topmost modal: q('.modal-close-button') would hit the bottom
			// modal (first in DOM); the close button is .modal-close-button on mobile
			// sheets but .modal-header-button on desktop/settings windows.
			const close = async (ms = 350) => {
				const c = [...document.querySelectorAll('.modal-container')].pop();
				if (!c) throw new Error('no modal open to close');
				(c.querySelector('.modal-close-button, .modal-header-button') ?? c).click();
				await sleep(ms);
			};
			return await (async () => { ${code} })();
		})()`;
		for (let i = 0; ; i++) {
			try {
				const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
				if (res.exceptionDetails) {
					throw new Error(res.exceptionDetails.exception?.description ?? JSON.stringify(res.exceptionDetails));
				}
				return res.result.value;
			} catch (err) {
				if (i < 10 && /context was destroyed|Cannot find context/i.test(String(err))) {
					await sleep(300);
					continue;
				}
				throw err;
			}
		}
	};
	return { ws, send, evaluate };
}

async function withClient(fn, want = 'main') {
	const s = readState();
	if (!s) throw new Error('not up; run: node live.mjs up');
	const c = await connect(s.port, want);
	try {
		if (want === 'main') await c.send('Emulation.setDeviceMetricsOverride', metrics(s.mode));
		// An occluded window throttles CSS transitions/animations, so the host
		// modal-close animation never fires animationend and the sheet stalls
		// half-dismissed. Treat the page as focused for deterministic geometry
		// and close behavior.
		await c.send('Page.bringToFront');
		await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
		return await fn(c, s);
	} finally {
		c.ws.close();
	}
}

// --- Launch -----------------------------------------------------------------

function seedVault() {
	const pluginDir = path.join(vault, '.obsidian', 'plugins', 'cashbook');
	fs.mkdirSync(pluginDir, { recursive: true });
	for (const f of ['main.js', 'manifest.json', 'styles.css']) {
		fs.copyFileSync(path.join(repo, f), path.join(pluginDir, f));
	}
	fs.writeFileSync(path.join(vault, '.obsidian', 'community-plugins.json'), '["cashbook"]');
	const dataJson = path.join(pluginDir, 'data.json');
	if (!fs.existsSync(dataJson)) fs.writeFileSync(dataJson, JSON.stringify({ locale: 'zh' }));
	const mf = monthFile();
	if (!fs.existsSync(mf)) {
		fs.mkdirSync(path.dirname(mf), { recursive: true });
		fs.writeFileSync(mf, [
			`## ${today()}`,
			'- [time:: 09:12] [category:: 餐饮] [amount:: -14.86]',
			'- [time:: 12:30] [category:: 交通] [amount:: -18.80]',
			'- [time:: 10:00] [category:: 工资] [amount:: +8000.00]',
			'- [time:: 15:20] [category:: 咖啡] [amount:: -9.90]',
			'',
		].join('\n'));
	}
	fs.mkdirSync(profile, { recursive: true });
	const oj = path.join(profile, 'obsidian.json');
	// Re-register on every up: the profile can outlive a moved temp root.
	fs.writeFileSync(oj, JSON.stringify({ vaults: { [vaultId]: { path: vault, ts: Date.now(), open: true } } }));
}

async function up(desktop) {
	const existing = readState();
	if (existing) {
		const sha = (p) => fs.existsSync(p) ? createHash('sha256').update(fs.readFileSync(p)).digest('hex') : '-';
		const pluginDir = path.join(vault, '.obsidian', 'plugins', 'cashbook');
		const stale = ['main.js', 'manifest.json', 'styles.css'].filter((f) => sha(path.join(repo, f)) !== sha(path.join(pluginDir, f)));
		if (stale.length && !process.argv.includes('--force')) {
			console.error(`stale instance: ${stale.join(', ')} changed since launch. The running Obsidian still loads the old build; run: down && up`);
			process.exit(1);
		}
		console.log('already up', JSON.stringify(existing));
		return existing;
	}
	if (!exe) throw new Error('Obsidian not found; set OBSIDIAN_EXE or "obsidianExe" in .cashbook.local.json');
	if (!fs.existsSync(path.join(repo, 'main.js'))) throw new Error('main.js missing; run npm run build first');
	seedVault();
	fs.mkdirSync(shots, { recursive: true });
	const portFile = path.join(profile, 'DevToolsActivePort');
	fs.rmSync(portFile, { force: true });
	// Launch detached from this shell: agent harnesses often kill their process
	// tree when a command ends, which would take the instance down between `up`
	// and `eval`/`shot`.
	let pid = 0;
	if (process.platform === 'win32') {
		// WMI launcher on Windows, where detached spawn still lands in the shell's job.
		const cmdline = `"${path.win32.resolve(exe)}" --user-data-dir="${path.win32.resolve(profile)}" --remote-debugging-port=0`;
		const ps = `(Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{CommandLine='${cmdline.replace(/'/g, "''")}'}).ProcessId`;
		pid = Number(execFileSync('powershell', ['-NoProfile', '-Command', ps]).toString().trim());
		if (!pid) throw new Error('WMI launch failed');
	} else {
		const child = spawn(
			exe,
			[`--user-data-dir=${path.resolve(profile)}`, '--remote-debugging-port=0'],
			{ detached: true, stdio: 'ignore' },
		);
		child.unref();
		pid = child.pid;
	}
	const proc = { pid };
	const kill = () => {
		try {
			if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(proc.pid)]);
			else process.kill(-proc.pid, 'SIGTERM');
		} catch { /* already gone */ }
	};
	try {
		let port = 0;
		for (let i = 0; i < 300 && !port; i++) {
			if (fs.existsSync(portFile)) {
				const p = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
				const alive = await fetch(`http://127.0.0.1:${p}/json/version`).then(() => true, () => false);
				if (alive) port = p;
			}
			if (!port) await sleep(100);
		}
		if (!port) throw new Error('Obsidian did not open a debugging port');
		// Isolation guard + trust. The trust click reloads the app and may
		// recreate the page target, so reconnect on every poll.
		let c = null;
		let loaded = false;
		for (let i = 0; i < 150 && !loaded; i++) {
			try {
				c?.ws.close();
				c = await connect(port);
				const base = await c.evaluate('return window.app?.vault?.adapter?.basePath ?? ""');
				if (base && path.resolve(base) !== path.resolve(vault)) {
					throw new Error(`wrong vault: ${base}; expected ${vault}`);
				}
				loaded = await c.evaluate('return !!window.app?.plugins?.plugins?.cashbook');
				if (!loaded) {
					await c.evaluate(`
						const btn = [...document.querySelectorAll('.modal-container button')]
							.find((b) => /trust author|信任.*作者/i.test(b.textContent));
						if (btn) btn.click();
						return !!btn;
					`);
				}
			} catch (err) {
				if (/wrong vault/.test(String(err))) throw err;
				loaded = false;
			}
			if (!loaded) await sleep(500);
		}
		if (!loaded) throw new Error('cashbook plugin did not load');
		c?.ws.close();
		// Open the view the way a user does (wallet ribbon icon), then switch
		// to mobile emulation. Fresh connection per attempt: enabling plugins
		// can reload the window once more.
		let mode = 'desktop';
		let opened = null;
		for (let i = 0; i < 15; i++) {
			try {
				const c2 = await connect(port);
				opened = await c2.evaluate(`
					if (!q('[data-cb-view]')) {
						const icon = q('.side-dock-ribbon [aria-label="记账本"]') ?? q('[aria-label="记账本"]');
						if (icon) icon.click(); else app.commands.executeCommandById('cashbook:open');
						await wait('[data-cb-view]');
					}
					let mode = 'desktop';
					if (${!desktop} && typeof app.emulateMobile === 'function' && !document.body.classList.contains('is-mobile')) {
						app.emulateMobile(true);
						await sleep(800);
					}
					if (document.body.classList.contains('is-mobile')) mode = 'mobile';
					return { view: !!q('[data-cb-view]'), mode };
				`);
				c2.ws.close();
				if (opened.view) { mode = opened.mode; break; }
			} catch { /* reload in flight; retry */ }
			await sleep(700);
		}
		if (!opened?.view) throw new Error('view did not mount: ' + JSON.stringify(opened));
		if (!desktop && mode === 'desktop') console.log('warn: mobile emulation unavailable; staying desktop');
		const s = { pid: proc.pid, port, mode, vault, profile };
		fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
		console.log('ready', JSON.stringify(s));
		return s;
	} catch (err) {
		kill();
		throw err;
	}
}

// --- Commands ---------------------------------------------------------------

async function doctor() {
	const s = readState();
	if (!s) throw new Error('state: no live instance (run up)');
	console.log('ok state: pid', s.pid, 'port', s.port, 'mode', s.mode);
	await fetch(`http://127.0.0.1:${s.port}/json/version`).then((r) => r.json());
	console.log('ok cdp responds');
	const checks = await withClient((c) =>
		c.evaluate(`
			return {
				vault: app.vault.adapter.basePath,
				plugin: !!app.plugins.plugins.cashbook,
				view: !!q('[data-cb-view]'),
			};
		`));
	if (path.resolve(checks.vault) !== path.resolve(vault)) throw new Error('wrong vault: ' + checks.vault);
	if (!checks.plugin || !checks.view) throw new Error('plugin/view missing: ' + JSON.stringify(checks));
	console.log('ok vault isolated, plugin enabled, view mounted');
}

async function ensureSettingsWindow() {
	await withClient(async (c) => {
		await c.evaluate(`
			const w = window.electron?.remote?.BrowserWindow?.getAllWindows?.()
				.find((w) => w.getTitle().startsWith('设置') || w.getTitle().startsWith('Settings'));
			if (w) { if (!w.isVisible()) w.show(); }
			return !!w;
		`);
	});
}

async function shot(name, want = 'main') {
	if (want === 'settings') {
		await withClient(async (c) => {
			await c.evaluate(`
				const w = window.electron?.remote?.BrowserWindow?.getAllWindows?.()
					.find((w) => w.getTitle().startsWith('设置') || w.getTitle().startsWith('Settings'));
				if (!w) throw new Error('settings window not open');
				w.setBounds(w.getBounds());
				w.show();
				return true;
			`);
		});
		await sleep(300);
	}
	await withClient(async (c, s) => {
		const { data } = await c.send('Page.captureScreenshot', { format: 'png' });
		const file = path.join(shots, s.mode, name + '.png');
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, Buffer.from(data, 'base64'));
		console.log('shot', file);
	}, want);
}

// Hot-switch surfaces on the live instance. emulateMobile can reload the
// window (recreating the page target), so verify on fresh connections; the
// metrics change then fires window resize, which re-measures the bottom inset.
async function setMode(want) {
	if (want !== 'mobile' && want !== 'desktop') throw new Error('mode must be mobile|desktop');
	const s = readState();
	if (!s) throw new Error('not up; run: node live.mjs up');
	const c0 = await connect(s.port);
	const cur = await c0.evaluate('return document.body.classList.contains("is-mobile")').catch(() => null);
	c0.ws.close();
	if (cur === (want === 'mobile')) {
		const c1 = await connect(s.port);
		await c1.send('Emulation.setDeviceMetricsOverride', metrics(want));
		c1.ws.close();
		s.mode = want;
		fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
		console.log('mode', want);
		return s;
	}
	const c = await connect(s.port);
	await c.evaluate(`app.emulateMobile(${want === 'mobile'}); return true;`).catch(() => { /* reload in flight */ });
	c.ws.close();
	for (let i = 0; i < 30; i++) {
		await sleep(500);
		try {
			const c2 = await connect(s.port);
			const isMobile = await c2.evaluate('return document.body.classList.contains("is-mobile")');
			if (isMobile === (want === 'mobile')) {
				await c2.send('Emulation.setDeviceMetricsOverride', metrics(want));
				await sleep(400);
				c2.ws.close();
				s.mode = want;
				fs.writeFileSync(stateFile, JSON.stringify(s, null, 2));
				console.log('mode', want);
				return s;
			}
			c2.ws.close();
		} catch { /* reload in flight; retry */ }
	}
	throw new Error('mode switch did not take: ' + want);
}

async function prove() {
	await up(false);
	for (const mode of ['mobile', 'desktop']) {
		await setMode(mode);
		const [W, H] = mode === 'mobile' ? [390, 844] : [1280, 800];
		const before = (fs.readFileSync(monthFile(), 'utf8').match(/\[amount:: -12\.50\]/g) ?? []).length;
		await shot('prove-01-view');
		const sheet = await withClient((c) => c.evaluate(`
			await click('[data-cb-add]');
			await wait('[data-cb-modal="add"]');
			// The mobile sheet slides in; poll until the rect settles instead of a
			// fixed sleep that can catch it mid-transition.
			let prev = null;
			for (let i = 0; i < 40; i++) {
				await sleep(100);
				const b = q('[data-cb-modal="add"]').getBoundingClientRect();
				const cur = { left: b.left, width: b.width, top: b.top, bottom: b.bottom };
				if (prev && Math.abs(prev.bottom - cur.bottom) < 0.5 && Math.abs(prev.top - cur.top) < 0.5) { prev = cur; break; }
				prev = cur;
			}
			return prev;
		`));
		if (mode === 'mobile') {
			if (Math.abs(sheet.width - W) > 1 || sheet.left > 1 || Math.abs(sheet.bottom - H) > 1) {
				throw new Error('mobile sheet is not a bottom sheet: ' + JSON.stringify(sheet));
			}
		} else if (!(sheet.width < W && sheet.left > 0 && sheet.bottom < H
			&& Math.abs(sheet.left - (W - sheet.width) / 2) <= 2)) {
			throw new Error('desktop modal is not centered: ' + JSON.stringify(sheet));
		}
		await shot('prove-02-sheet');
		const amount = mode === 'mobile'
			? await withClient((c) => c.evaluate(`
				await click('[data-cb-category="餐饮"]');
				for (const k of ['1', '2', '.', '5']) await click('[data-cb-key="' + k + '"]');
				return q('[data-cb-amount]').textContent;
			`))
			: await withClient((c) => c.evaluate(`
				await click('[data-cb-category="餐饮"]');
				const a = q('[data-cb-amount-input]'); a.value = '12.5'; a.dispatchEvent(new Event('input'));
				const n = q('[data-cb-note-input]'); n.value = 'prove'; n.dispatchEvent(new Event('input'));
				return q('[data-cb-amount-input]').value;
			`));
		if (amount !== (mode === 'mobile' ? '12.50' : '12.5')) throw new Error('amount display: ' + amount);
		await shot('prove-03-keypad');
		await withClient((c) => c.evaluate(`
			await click('${mode === 'mobile' ? '[data-cb-key="confirm"]' : '[data-cb-confirm]'}');
			for (let i = 0; i < 50 && q('[data-cb-modal="add"]'); i++) await sleep(100);
			if (q('[data-cb-modal="add"]')) throw new Error('sheet did not close');
			return true;
		`));
		let text = '';
		for (let i = 0; i < 50; i++) {
			text = fs.readFileSync(monthFile(), 'utf8');
			if ((text.match(/\[amount:: -12\.50\]/g) ?? []).length === before + 1) break;
			await sleep(100);
		}
		const lines = text.split('\n').filter((l) => l.includes('[amount:: -12.50]'));
		if (lines.length !== before + 1) throw new Error(`expected ${before + 1} written lines, got ${lines.length}`);
		for (const seed of ['-14.86', '-18.80', '+8000.00', '-9.90']) {
			if (!text.includes(seed)) throw new Error('seed line lost: ' + seed);
		}
		if (mode === 'mobile') {
			const clear = await withClient((c) => c.evaluate(`
				await click('[data-cb-tab="stats"]');
				await sleep(300);
				const t = q('.cb-tabbar').getBoundingClientRect();
				const cards = q('.cb-cards').getBoundingClientRect();
				const n = q('.mobile-navbar')?.getBoundingClientRect();
				const f = q('[data-cb-add]').getBoundingClientRect();
				return { tabTop: t.top, tabBottom: t.bottom, cardsTop: cards.top, navTop: n?.top ?? null, fabBottom: f.bottom };
			`));
			// Tab bar moved to the top: it must sit above the summary cards, and the
			// FAB (still bottom-anchored) must clear the floating navbar.
			if (clear.tabBottom > clear.cardsTop + 1) {
				throw new Error('tab bar is not above the summary cards: ' + JSON.stringify(clear));
			}
			if (clear.navTop == null || clear.fabBottom > clear.navTop + 1) {
				throw new Error('FAB not clear of navbar: ' + JSON.stringify(clear));
			}
			console.log('navbar clearance', JSON.stringify(clear));
		}
		await shot('prove-04-after');
		fs.copyFileSync(monthFile(), path.join(shots, mode, 'prove-written-month.md'));
		console.log('PASS add-transaction', mode, '| line:', lines[lines.length - 1]);
	}
	console.log('file:', monthFile());
	console.log('shots:', shots);
}

function down() {
	const s = readState();
	if (s) {
		if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(s.pid)]);
		else process.kill(-s.pid, 'SIGTERM');
		console.log('killed pid', s.pid);
	}
	fs.rmSync(stateFile, { force: true });
}

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
	case 'up': await up(rest.includes('--desktop')); break;
	case 'doctor': await doctor(); break;
	case 'eval': console.log(JSON.stringify(await withClient((c) => c.evaluate(rest.join(' '))))); break;
	case 'eval-settings':
		await ensureSettingsWindow();
		console.log(JSON.stringify(await withClient((c) => c.evaluate(rest.join(' ')), 'settings')));
		break;
	case 'shot': {
		const settings = rest.includes('--settings');
		const name = rest.filter((a) => a !== '--settings')[0] ?? 'shot';
		await shot(name, settings ? 'settings' : 'main');
		break;
	}
	case 'mode': await setMode(rest[0]); break;
	case 'prove': await prove(); break;
	case 'down': down(); break;
	case 'clean':
		down();
		fs.rmSync(profile, { recursive: true, force: true });
		fs.rmSync(vault, { recursive: true, force: true });
		console.log('cleaned profile+vault; shots kept at', shots);
		break;
	default:
		console.error('usage: node live.mjs <up [--desktop]|doctor|mode <mobile|desktop>|eval <js>|eval-settings <js>|shot <name> [--settings]|prove|down|clean>');
		process.exit(1);
}
