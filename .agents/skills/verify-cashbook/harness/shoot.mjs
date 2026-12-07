#!/usr/bin/env node
// Screenshot every dumped page in headless Chrome (Edge fallback).
// Usage: node shoot.mjs [outDir]   (default outDir: home/temp/cashbook-ui)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? path.resolve(here, '../../../../../home/temp/cashbook-ui');
const pages = path.join(out, 'pages');
const shots = path.join(out, 'shots');
const chrome = [
	'C:/Program Files/Google/Chrome/Application/chrome.exe',
	'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => fs.existsSync(p));
if (!chrome) {
	console.error('no Chrome/Edge found');
	process.exit(1);
}
fs.mkdirSync(shots, { recursive: true });
for (const f of fs.readdirSync(pages).filter((x) => x.endsWith('.html'))) {
	const name = f.replace(/\.html$/, '');
	execFileSync(
		chrome,
		[
			'--headless=new',
			'--disable-gpu',
			'--screenshot=' + path.join(shots, name + '.png'),
			'--window-size=500,900',
			'file:///' + path.join(pages, f),
		],
		{ stdio: 'inherit' },
	);
	console.log('shot', name);
}