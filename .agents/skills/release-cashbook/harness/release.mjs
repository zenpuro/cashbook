#!/usr/bin/env node
// Deterministic Cashbook release driver. Preflight, bump, tag, push, publish,
// then call the community harness. Safe to rerun after a partial failure.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// vitest imports this module under a non-file URL; only direct runs need real paths.
const isFileUrl = import.meta.url.startsWith('file:');
const HARNESS = isFileUrl ? path.dirname(fileURLToPath(import.meta.url)) : process.cwd();
const REPO = isFileUrl ? path.resolve(HARNESS, '../../../../') : process.cwd();
const GH_REPO = 'zenpuro/cashbook';
const ASSETS = ['main.js', 'manifest.json', 'styles.css'];

let args;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseArgs(argv) {
	const out = { mode: 'release', version: null, notes: null, dryRun: false, skipCommunity: false };
	const rest = argv[0] === 'verify' ? argv.slice(1) : argv;
	if (argv[0] === 'verify') out.mode = 'verify';
	for (let i = 0; i < rest.length; i++) {
		const arg = rest[i];
		if (arg === '--version') out.version = rest[++i];
		else if (arg === '--notes') out.notes = rest[++i];
		else if (arg === '--dry-run') out.dryRun = true;
		else if (arg === '--skip-community') out.skipCommunity = true;
		else throw new Error(`unknown argument: ${arg}`);
	}
	if (!out.version) {
		throw new Error('usage: release.mjs [verify] --version x.y.z [--notes notes.md] [--dry-run] [--skip-community]');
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

function run(cmd, argv, timeoutMs = 120_000) {
	const result = spawnSync(cmd, argv, {
		cwd: REPO,
		stdio: 'inherit',
		shell: shellFor(cmd),
		timeout: timeoutMs,
		killSignal: 'SIGTERM',
	});
	if (result.error) throw result.error;
	if (result.status !== 0) throw new Error(`${cmd} ${argv.join(' ')} exited ${result.status ?? result.signal}`);
}

function capture(cmd, argv, timeoutMs = 60_000) {
	const result = spawnSync(cmd, argv, {
		cwd: REPO,
		encoding: 'utf8',
		shell: shellFor(cmd),
		timeout: timeoutMs,
		killSignal: 'SIGTERM',
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		throw new Error(`${cmd} ${argv.join(' ')} exited ${result.status ?? result.signal}: ${(result.stderr || '').trim()}`);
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
		run('git', ['commit', '-m', `chore(release): ${args.version}`], 300_000);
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
	await retry('push main', () => run('git', ['push', 'origin', 'main']));
	await retry('push tag', () => run('git', ['push', 'origin', args.version]));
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
		run('gh', ['run', 'watch', String(runRecord.databaseId), '--repo', GH_REPO, '--exit-status'], 600_000),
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

export function parseRemoteRefs(raw) {
	const refs = {};
	for (const line of raw.split('\n')) {
		const [sha, ref] = line.split('\t');
		if (sha && ref) refs[ref] = sha;
	}
	return refs;
}

export function checkRemoteRefs({ localMain, localTag, remote, version }) {
	const problems = [];
	const tagRef = `refs/tags/${version}`;
	if (remote['refs/heads/main'] !== localMain) {
		problems.push(`remote main is ${remote['refs/heads/main'] ?? 'absent'}, local main is ${localMain}`);
	}
	const remoteTag = remote[tagRef] ?? remote[`${tagRef}^{}`];
	if (!remoteTag) problems.push(`remote tag ${version} is absent`);
	else if (remoteTag !== localTag) {
		problems.push(`remote tag ${version} points at ${remoteTag}, local tag at ${localTag}`);
	}
	return problems;
}

async function verifyGroundTruth() {
	step('verify remote ground truth');
	const localMain = capture('git', ['rev-parse', 'main']);
	const localTag = capture('git', ['rev-parse', args.version]);
	const remote = parseRemoteRefs(
		await retry('ls-remote', () =>
			capture('git', ['ls-remote', 'origin', 'refs/heads/main', `refs/tags/${args.version}`]),
		),
	);
	const problems = checkRemoteRefs({ localMain, localTag, remote, version: args.version });
	console.log(`remote main ${remote['refs/heads/main'] ?? 'absent'}, local ${localMain}`);
	console.log(`remote tag ${args.version} ${remote[`refs/tags/${args.version}`] ?? 'absent'}, local ${localTag}`);
	const release = await getRelease();
	if (!release) problems.push(`release ${args.version} does not exist`);
	else {
		if (release.isDraft) problems.push(`release ${args.version} is still a draft`);
		try {
			verifyAssets(release);
		} catch (error) {
			problems.push(error.message);
		}
	}
	if (problems.length) throw new Error(`ground truth check failed:\n- ${problems.join('\n- ')}`);
	console.log('ground truth ok: remote refs match local, release published with all three assets');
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
		timeout: 240_000,
		killSignal: 'SIGTERM',
	});
	if (result.error) throw result.error;
	if (result.status !== 0) {
		console.error(`community check exited ${result.status}`);
		process.exit(result.status);
	}
}

async function main() {
	if (args.mode === 'verify') {
		await verifyGroundTruth();
		return;
	}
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

	await verifyGroundTruth();
	if (!args.skipCommunity) await community();
	console.log(`\nreleased ${args.version}: https://github.com/${GH_REPO}/releases/tag/${args.version}`);
}

const invokedDirectly =
	process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (invokedDirectly) {
	args = parseArgs(process.argv.slice(2));
	main().catch((error) => {
		console.error(`\nrelease failed: ${error.message}`);
		process.exit(1);
	});
}