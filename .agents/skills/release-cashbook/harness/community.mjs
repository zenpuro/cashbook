#!/usr/bin/env node
// Drive the Obsidian community account page through a persistent Chrome profile.
// The profile keeps the Obsidian account session. The harness never reads or
// prints cookies, and it exits with code 2 when the session is gone so the
// caller can stop and ask the user to log in.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.OBSIDIAN_COMMUNITY_PORT || 9223);
const PROFILE =
	process.env.OBSIDIAN_COMMUNITY_PROFILE ||
	path.join(process.env.LOCALAPPDATA || process.env.HOME || '.', 'obsidian-community-profile');
const ACCOUNT_URL = 'https://community.obsidian.md/account/plugins/cashbook';

const CHROME_CANDIDATES = [
	process.env.CHROME_PATH,
	'C:/Program Files/Google/Chrome/Application/chrome.exe',
	'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
	'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
	'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
	const found = CHROME_CANDIDATES.find((p) => fs.existsSync(p));
	if (!found) throw new Error('Chrome not found. Set CHROME_PATH.');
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
		// The account page is the only proof that the Obsidian session is live.
		// The login and auth pages both mean the user still has to sign in.
		const loggedIn = state.url.startsWith('https://community.obsidian.md/account/');
		return { ...state, loggedIn };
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
	if (before.loggedIn && !before.url.startsWith(ACCOUNT_URL)) before = await openAccount();
	if (!before.loggedIn) return { ...before, action: 'login-required' };
	if (/refreshed in the last few minutes|please wait before trying again/i.test(before.body)) {
		return { ...before, action: 'rate-limited' };
	}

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
			const onCheckPage = after.url.includes('/check-release');
			const reading = /checking for releases/i.test(after.body);
			const empty = after.body.trim() === '';
			stable = onCheckPage && !reading && !empty ? stable + 1 : 0;
			if (stable >= 2) break;
		}

		const unfinished = after.body.trim() === '' || /checking for releases/i.test(after.body);
		const rateLimited = /refreshed in the last few minutes|please wait before trying again/i.test(after.body);
		const versionSeen = expectedVersion ? after.body.includes(expectedVersion) : undefined;
		const action = rateLimited ? 'rate-limited' : unfinished ? 'check-timeout' : 'clicked';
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
	if (command === 'check' && result.action === 'login-required') process.exit(2);
	if (command === 'check' && result.action === 'button-not-found') process.exit(3);
	if (command === 'check' && result.action === 'check-timeout') process.exit(4);
	if (command === 'check' && result.action === 'rate-limited') process.exit(6);
	if (command === 'check' && result.expectedVersion && !result.versionSeen) process.exit(5);
} catch (error) {
	console.error(`community harness failed: ${error.message}`);
	process.exit(1);
}