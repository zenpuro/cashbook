#!/usr/bin/env node
// Deterministic Cashbook release driver. Preflight, bump, tag, push, publish,
// then call the community harness. Safe to rerun after a partial failure.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(fileURLToPath(new URL('../../../../', import.meta.url)));
const HARNESS = path.dirname(fileURLToPath(import.meta.url));
const GH_REPO = 'zenpuro/cashbook';
const ASSETS = ['main.js', 'manifest.json', 'styles.css'];

const args = parseArgs(process.argv.slice(2));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(argv) {
	const out = { version: null, notes: null, dryRun: false, skipCommunity: false };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === '--version') out.version = argv[++i];
		else if (arg === '--notes') out.notes = argv[++i];
		else if (arg === '--dry-run') out.dryRun = true;
		else if (arg === '--skip-community') out.skipCommunity = true;
		else throw new Error(`unknown argument: ${arg}`);
	}
	if (!out.version) {
		throw new Error('usage: release.mjs --version x.y.z --notes notes.md [--dry-run] [--skip-community]');
	}
	if (!/^\d+\.\d+\.\d+$/.test(out.version)) throw new Error('version must look like x.y.z');
	return out;
}

function step(title) {
	console.log(`\n== ${title}`);
}

function shellFor(cmd) {
	return process.platform === 'win32' && cmd === 'npm';
}

function run(cmd, argv) {
	const result = spawnSync(cmd, argv, { cwd: REPO, stdio: 'inherit', shell: shellFor(cmd) });
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`${cmd} ${argv.join(' ')} exited ${result.status}`);
}

function capture(cmd, argv) {
	const result = spawnSync(cmd, argv, { cwd: REPO, encoding: 'utf8', shell: shellFor(cmd) });
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(`${cmd} ${argv.join(' ')} exited ${result.status}: ${(result.stderr || '').trim()}`);
	}
	return (result.stdout || '').trim();
}

async function retry(label, fn, attempts = 3, delayMs = 4000) {
	for (let i = 1; i <= attempts; i++) {
		try {
			return fn();
		} catch (error) {
			if (i === attempts) throw error;
			console.log(`${label} failed (${error.message}); retrying in ${delayMs / 1000}s`);
			await sleep(delayMs);
		}
	}
}

function readJson(file) {
	return JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8'));
}

function compareVersions(a, b) {
	const A = a.split('.').map(Number);
	const B = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) if (A[i] !== B[i]) return A[i] - B[i];
	return 0;
}

async function preflight() {
	step('preflight');
	const branch = capture('git', ['branch', '--show-current']);
	if (branch !== 'main') throw new Error(`run on main, current branch is ${branch}`);
	const dirty = capture('git', ['status', '--porcelain']);
	if (dirty) throw new Error(`working tree is not clean:\n${dirty}`);
	const manifest = readJson('manifest.json');
	const pkg = readJson('package.json');
	const versions = readJson('versions.json');
	if (manifest.version !== pkg.version) throw new Error('manifest.json and package.json versions differ');
	if (!(manifest.version in versions)) throw new Error('versions.json is missing the current version');
	const login = await retry('gh auth', () => capture('gh', ['api', 'user', '--jq', '.login']));
	if (login !== 'zenpuro') {
		throw new Error(`gh account is ${login}, expected zenpuro. Run: gh auth switch -u zenpuro`);
	}
	const tagExists = capture('git', ['tag', '--list', args.version]) === args.version;
	if (tagExists && manifest.version !== args.version) {
		throw new Error(`tag ${args.version} exists but manifest.json is ${manifest.version}`);
	}
	if (!tagExists && compareVersions(args.version, manifest.version) <= 0) {
		throw new Error(`version ${args.version} must be greater than ${manifest.version}`);
	}
	console.log(`current ${manifest.version}, target ${args.version}, tag ${tagExists ? 'exists' : 'absent'}`);
	return { current: manifest.version, tagExists };
}

function bumpVersion() {
	step('bump version files');
	const current = readJson('manifest.json').version;
	for (const file of ['manifest.json', 'package.json']) {
		const full = path.join(REPO, file);
		const raw = fs.readFileSync(full, 'utf8');
		const pattern = new RegExp(`("version"\\s*:\\s*")${current.replace(/\./g, '\\.')}(")`);
		const next = raw.replace(pattern, `$1${args.version}$2`);
		if (next === raw) throw new Error(`could not bump ${file}`);
		fs.writeFileSync(full, next);
	}
	const versions = readJson('versions.json');
	versions[args.version] = readJson('manifest.json').minAppVersion;
	fs.writeFileSync(path.join(REPO, 'versions.json'), JSON.stringify(versions, null, '\t') + '\n');
	console.log(`${current} -> ${args.version}`);
}

function rollbackBump() {
	try {
		run('git', ['checkout', '--', 'manifest.json', 'package.json', 'versions.json']);
	} catch {
		// Leave the working tree for the user to inspect.
	}
}

function commitRelease() {
	step('commit and tag');
	run('git', ['add', 'manifest.json', 'package.json', 'versions.json']);
	try {
		run('git', ['commit', '-m', `chore(release): ${args.version}`]);
	} catch (error) {
		rollbackBump();
		throw error;
	}
	if (!capture('git', ['tag', '--list', args.version])) {
		run('git', ['tag', '-a', args.version, '-m', args.version]);
	}
}

async function push() {
	step('push main and tag');
	await retry('push main', () =>
		run('git', ['-c', 'http.proxy=', '-c', 'https.proxy=', 'push', 'origin', 'main']),
	);
	await retry('push tag', () =>
		run('git', ['-c', 'http.proxy=', '-c', 'https.proxy=', 'push', 'origin', args.version]),
	);
}

async function getRelease() {
	try {
		const raw = await retry('gh release view', () =>
			capture('gh', ['release', 'view', args.version, '--repo', GH_REPO, '--json', 'isDraft,assets']),
		);
		return JSON.parse(raw);
	} catch (error) {
		if (/not found|HTTP 404/i.test(error.message)) return null;
		throw error;
	}
}

async function watchWorkflow() {
	step('wait for release workflow');
	let runRecord = null;
	for (let i = 0; i < 12; i++) {
		const raw = await retry('gh run list', () =>
			capture('gh', [
				'run',
				'list',
				'--repo',
				GH_REPO,
				'--workflow',
				'release.yml',
				'--limit',
				'10',
				'--json',
				'databaseId,headBranch,event',
			]),
		);
		const runs = JSON.parse(raw);
		runRecord = runs.find((item) => item.headBranch === args.version && item.event === 'push');
		if (runRecord) break;
		await sleep(5000);
	}
	if (!runRecord) throw new Error(`no release workflow run found for ${args.version}`);
	console.log(`watching run ${runRecord.databaseId}`);
	await retry('gh run watch', () =>
		run('gh', ['run', 'watch', String(runRecord.databaseId), '--repo', GH_REPO, '--exit-status']),
	);
}

async function waitForRelease() {
	for (let i = 0; i < 24; i++) {
		const release = await getRelease();
		if (release) return release;
		await sleep(5000);
	}
	throw new Error(`release ${args.version} was not created`);
}

function verifyAssets(release) {
	const names = (release.assets || []).map((asset) => asset.name).sort();
	const expected = [...ASSETS].sort();
	if (JSON.stringify(names) !== JSON.stringify(expected)) {
		throw new Error(`release assets are ${names.join(', ')}, expected ${expected.join(', ')}`);
	}
	console.log(`assets ok: ${names.join(', ')}`);
}

async function publish() {
	if (!args.notes) throw new Error('--notes <file> is required to publish the draft release');
	step('publish release');
	await retry('gh release edit', () =>
		run('gh', [
			'release',
			'edit',
			args.version,
			'--repo',
			GH_REPO,
			'--notes-file',
			path.resolve(args.notes),
			'--draft=false',
		]),
	);
}

async function community() {
	step('community check');
	const result = spawnSync(process.execPath, [path.join(HARNESS, 'community.mjs'), 'check', args.version], {
		cwd: REPO,
		stdio: 'inherit',
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		console.error(`community check exited ${result.status}`);
		process.exit(result.status);
	}
}

async function main() {
	const { current, tagExists } = await preflight();

	if (args.dryRun) {
		console.log(`\n[dry run] ${current === args.version ? 'resume at tag/push' : `bump ${current} -> ${args.version}`}`);
		console.log('[dry run] no files, commits, tags, or releases changed');
		return;
	}

	if (current !== args.version) {
		bumpVersion();
		commitRelease();
	} else if (!tagExists) {
		const subject = capture('git', ['log', '-1', '--format=%s']);
		if (subject !== `chore(release): ${args.version}`) {
			throw new Error(`version is ${args.version} but the last commit is "${subject}"`);
		}
		run('git', ['tag', '-a', args.version, '-m', args.version]);
	}

	await push();

	let release = await getRelease();
	if (!release) {
		await watchWorkflow();
		release = await waitForRelease();
	}
	verifyAssets(release);

	if (release.isDraft) await publish();
	release = await getRelease();
	verifyAssets(release);
	if (release.isDraft) throw new Error('release is still a draft');

	if (!args.skipCommunity) await community();
	console.log(`\nreleased ${args.version}: https://github.com/${GH_REPO}/releases/tag/${args.version}`);
}

main().catch((error) => {
	console.error(`\nrelease failed: ${error.message}`);
	process.exit(1);
});