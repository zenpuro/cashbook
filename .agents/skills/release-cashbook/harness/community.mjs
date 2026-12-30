#!/usr/bin/env node
// Drive the Obsidian community account page through a persistent Chrome profile.
// The profile keeps the Obsidian account session. The harness never reads or
// prints cookies, and it exits with code 2 when the session is gone so the
// caller can stop and ask the user to log in.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { localConfig } from '../../../../scripts/local-config.mjs';

const config = localConfig();
const PORT = Number(process.env.OBSIDIAN_COMMUNITY_PORT || 9223);
const PROFILE =
	process.env.OBSIDIAN_COMMUNITY_PROFILE ||
	config.communityProfile ||
	path.join(process.env.LOCALAPPDATA || os.homedir(), 'obsidian-community-profile');
const ACCOUNT_URL = 'https://community.obsidian.md/account/plugins/cashbook';

function chromeCandidates() {
	const home = os.homedir();
	const platformDefaults =
		process.platform === 'win32'
			? [
					path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
					path.join(process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
					process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
					path.join(
						process.env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)',
						'Microsoft/Edge/Application/msedge.exe',
					),
					path.join(process.env.ProgramFiles ?? 'C:/Program Files', 'Microsoft/Edge/Application/msedge.exe'),
				]
			: process.platform === 'darwin'
				? [
						'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
						path.join(home, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
						'/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
						'/Applications/Chromium.app/Contents/MacOS/Chromium',
					]
				: [];
	const pathNames =
		process.platform === 'win32'
			? []
			: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
	const pathDirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
	return [
		process.env.CHROME_PATH,
		config.chromePath,
		...platformDefaults,
		...pathDirs.flatMap((dir) => pathNames.map((name) => path.join(dir, name))),
	].filter(Boolean);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Pure page-state classification so the harness and its tests share one rule set.
export function classifyPage({ url = '', body = '' }) {
	const onCommunity = url.startsWith('https://community.obsidian.md/');
	const onAccount = url.startsWith('https://community.obsidian.md/account/');
	const onCheck = url.includes('/check-release');
	const authPage = /\/auth\/login|obsidian\.md\/auth/i.test(url);
	const blank = !url || url === 'about:blank';
	const rateLimited = /refreshed in the last few minutes|please wait before trying again/i.test(body);
	const checking = /checking for releases/i.test(body);
	const empty = body.trim() === '';

	let state;
	if (rateLimited) state = 'rate-limited';
	else if (checking) state = 'checking';
	else if (onCheck && !empty) state = 'check-complete';
	else if (onAccount) state = 'account';
	else if (blank) state = 'unknown';
	else if (authPage || !onCommunity) state = 'login';
	else state = 'unknown';

	return {
		loggedIn: onAccount,
		state,
		hasCheckButton: state === 'account' && /check for new releases/i.test(body),
	};
}

async function jsonList() {
	const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
	if (!res.ok) throw new Error(`CDP list failed: ${res.status}`);
	return res.json();
}

async function communityTarget() {
	const targets = await jsonList();
	return targets.find((t) => t.type === 'page' && t.url.includes('community.obsidian.md'));
}

function chromePath() {
	const found = chromeCandidates().find((p) => {
		try {
			return fs.statSync(p).isFile();
		} catch {
			return false;
		}
	});
	if (!found) throw new Error('Chrome/Edge not found. Set CHROME_PATH or "chromePath" in .cashbook.local.json.');
	return found;
}

async function ensureChrome() {
	try {
		const target = await communityTarget();
		if (target) return target;
	} catch {
		// Not running yet.
	}
	fs.mkdirSync(PROFILE, { recursive: true });
	const child = spawn(
		chromePath(),
		[
			`--remote-debugging-port=${PORT}`,
			`--user-data-dir=${PROFILE}`,
			'--no-first-run',
			'--no-default-browser-check',
			ACCOUNT_URL,
		],
		{ detached: true, stdio: 'ignore' },
	);
	child.unref();
	for (let i = 0; i < 40; i++) {
		await sleep(500);
		try {
			const target = await communityTarget();
			if (target) return target;
		} catch {
			// Keep polling.
		}
	}
	throw new Error(`Chrome did not expose a community page on port ${PORT}`);
}

class Cdp {
	constructor(wsUrl) {
		this.wsUrl = wsUrl;
		this.id = 0;
		this.pending = new Map();
	}

	async connect() {
		this.ws = new WebSocket(this.wsUrl);
		await new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('CDP WebSocket timeout')), 10000);
			this.ws.addEventListener(
				'open',
				() => {
					clearTimeout(timer);
					resolve();
				},
				{ once: true },
			);
			this.ws.addEventListener(
				'error',
				() => {
					clearTimeout(timer);
					reject(new Error('CDP WebSocket error'));
				},
				{ once: true },
			);
		});
		this.ws.addEventListener('message', (event) => {
			const msg = JSON.parse(event.data);
			const pending = this.pending.get(msg.id);
			if (!pending) return;
			this.pending.delete(msg.id);
			if (msg.error) pending.reject(new Error(msg.error.message));
			else pending.resolve(msg.result);
		});
	}

	send(method, params = {}) {
		const id = ++this.id;
		return new Promise((resolve, reject) => {
			this.pending.set(id, { resolve, reject });
			this.ws.send(JSON.stringify({ id, method, params }));
			setTimeout(() => {
				if (!this.pending.has(id)) return;
				this.pending.delete(id);
				reject(new Error(`CDP timeout: ${method}`));
			}, 30000);
		});
	}

	async eval(expression) {
		const result = await this.send('Runtime.evaluate', {
			expression,
			awaitPromise: true,
			returnByValue: true,
		});
		if (result.exceptionDetails) {
			throw new Error(result.exceptionDetails.exception?.description || 'Runtime.evaluate failed');
		}
		return result.result?.value;
	}

	close() {
		this.ws.close();
	}
}

async function pageState() {
	const target = await ensureChrome();
	const cdp = new Cdp(target.webSocketDebuggerUrl);
	await cdp.connect();
	try {
		for (let i = 0; i < 20; i++) {
			if ((await cdp.eval('document.readyState')) === 'complete') break;
			await sleep(500);
		}
		await sleep(500);
		const state = await cdp.eval(`(() => ({
			url: location.href,
			title: document.title,
			body: document.body ? document.body.innerText.slice(0, 8000) : '',
		}))()`);
		// The account URL is the only proof that the Obsidian session is live.
		// The login and auth pages both mean the user still has to sign in.
		return { ...state, ...classifyPage(state) };
	} finally {
		cdp.close();
	}
}

async function openAccount() {
	const target = await ensureChrome();
	const cdp = new Cdp(target.webSocketDebuggerUrl);
	await cdp.connect();
	try {
		await cdp.send('Page.enable');
		await cdp.send('Page.navigate', { url: ACCOUNT_URL });
		await sleep(3000);
	} finally {
		cdp.close();
	}
	return pageState();
}

async function check(expectedVersion) {
	let before = await pageState();
	const onAccountPage = before.url === ACCOUNT_URL || before.url === ACCOUNT_URL + '/';
	if (!onAccountPage) before = await openAccount();
	if (!before.loggedIn) return { ...before, action: 'login-required' };
	if (before.state === 'rate-limited') return { ...before, action: 'rate-limited' };

	const target = await ensureChrome();
	const cdp = new Cdp(target.webSocketDebuggerUrl);
	await cdp.connect();
	try {
		let clicked = { clicked: false };
		for (let i = 0; i < 15; i++) {
			clicked = await cdp.eval(`(() => {
				const nodes = [...document.querySelectorAll('button, a, [role="button"]')];
				const el = nodes.find((n) => /check for new releases/i.test((n.textContent || '').trim()));
				if (!el) return { clicked: false };
				el.scrollIntoView({ block: 'center' });
				el.click();
				return { clicked: true, label: (el.textContent || '').trim() };
			})()`);
			if (clicked.clicked) break;
			await sleep(1000);
		}
		if (!clicked.clicked) return { ...before, action: 'button-not-found', clicked };

		const deadline = Date.now() + 90000;
		let after = { url: before.url, body: before.body };
		let stable = 0;
		while (Date.now() < deadline) {
			await sleep(2000);
			after = await cdp.eval(`(() => ({
				url: location.href,
				body: document.body ? document.body.innerText.slice(0, 8000) : '',
			}))()`);
			const state = classifyPage(after).state;
			stable = state === 'check-complete' || state === 'rate-limited' ? stable + 1 : 0;
			if (stable >= 2) break;
		}

		const finalState = classifyPage(after).state;
		const versionSeen = expectedVersion ? after.body.includes(expectedVersion) : undefined;
		const action =
			finalState === 'rate-limited' ? 'rate-limited' : finalState === 'check-complete' ? 'clicked' : 'check-timeout';
		return { ...before, action, clicked, expectedVersion, versionSeen, after };
	} finally {
		cdp.close();
	}
}

async function closeBrowser() {
	const target = await communityTarget();
	if (!target) return { closed: false, reason: 'not-running' };
	const cdp = new Cdp(target.webSocketDebuggerUrl);
	await cdp.connect();
	try {
		await cdp.send('Browser.close');
	} finally {
		cdp.close();
	}
	return { closed: true };
}

// Exit-code contract with release.mjs (passthrough) and the release skill.
// Each nonzero check exit carries its next action; SKILL.md defers to this.
const CHECK_EXITS = {
	'login-required': 2,
	'button-not-found': 3,
	'check-timeout': 4,
	'version-missing': 5,
	'rate-limited': 6,
};

export function guidanceFor(code) {
	/** @type {Record<number, string | undefined>} */
	const map = {
		2: 'session expired: Chrome is on the sign-in page. Ask the user to sign in there, then rerun the same command. Never type credentials.',
		3: 'page has no Check for new releases button. Read the page; a fresh submission can be under review.',
		4: 'check still running after 90 seconds. The scan is server-side; rerun later with status.',
		5: 'page did not contain the expected version. Verify the release published, then rerun check.',
		6: 'site rate-limited the check. Wait at least 10 minutes (observed up to ~25), then rerun once.',
	};
	return map[code];
}

const invokedDirectly =
	process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
	const command = process.argv[2] || 'status';
	try {
		let result;
		if (command === 'up' || command === 'open') result = await openAccount();
		else if (command === 'status') result = await pageState();
		else if (command === 'check') result = await check(process.argv[3]);
		else if (command === 'down') result = await closeBrowser();
		else {
			console.error('usage: community.mjs up|open|status|check [version]|down');
			process.exit(64);
		}

		console.log(JSON.stringify({ profile: PROFILE, port: PORT, ...result }, null, 2));
		if (command === 'check') {
			const code = CHECK_EXITS[result.action] ?? (result.expectedVersion && !result.versionSeen ? 5 : 0);
			if (code) {
				console.error(`exit ${code} — ${guidanceFor(code)}`);
				process.exit(code);
			}
		}
	} catch (error) {
		console.error(`community harness failed: ${error.message}`);
		process.exit(1);
	}
}