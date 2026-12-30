import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// Agent docs name `data-cb-*` handles as stable CDP selectors. When src drops
// or renames one, every recipe that clicks it silently rots. This test is the
// gate: a handle referenced in any agent-facing doc must exist in src.
// The docs themselves must not restate the handle list — grep src instead.

const ROOT = path.resolve(process.cwd());

function* files(dir: string, ext: string): Generator<string> {
	for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) yield* files(full, ext);
		else if (entry.name.endsWith(ext)) yield full;
	}
}

const docFiles = ['AGENTS.md', 'docs/design.md', ...[...files('.agents', '.md')]];

function read(rel: string): string {
	return readFileSync(path.join(ROOT, rel), 'utf8');
}

function srcCode(): string {
	let out = '';
	for (const f of files('src', '.ts')) out += read(f);
	return out;
}

function pathExistsRef(ref: string): boolean {
	if (!ref.includes('*')) return existsSync(path.join(ROOT, ref));
	const base = ref.slice(0, ref.indexOf('*')).replace(/\/$/, '');
	return existsSync(path.join(ROOT, base));
}

describe('agent doc handle references', () => {
	it('every data-cb-* handle named in agent docs exists in src', () => {
		const code = srcCode();
		const missing = new Set<string>();
		for (const doc of docFiles) {
			for (const m of read(doc).matchAll(/\bdata-cb-[a-z]+(?:-[a-z]+)*/g)) {
				if (!code.includes(m[0])) missing.add(`${doc}: ${m[0]}`);
			}
		}
		expect([...missing], 'stale handles in docs; implement in src or remove the reference').toEqual([]);
	});

	it('docs do not restate the handle inventory', () => {
		// One canonical list would rot beside the code; the design contract may
		// name a handle when it carries behavior, but must not host an inventory.
		const text = read('docs/design.md');
		const names = new Set([...text.matchAll(/\bdata-cb-[a-z]+(?:-[a-z]+)*/g)].map((m) => m[0]));
		expect(names.size).toBeLessThanOrEqual(20);
	});
});

describe('agent doc references', () => {
	it('relative markdown links resolve', () => {
		const broken: string[] = [];
		for (const doc of docFiles) {
			for (const m of read(doc).matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
				const raw = m[1].trim();
				if (/^(?:https?:|#)/.test(raw)) continue;
				const target = path.resolve(path.dirname(path.join(ROOT, doc)), raw.split('#')[0]);
				if (!existsSync(target)) broken.push(`${doc}: ${raw}`);
			}
		}
		expect(broken, 'broken relative links in agent docs').toEqual([]);
	});

	it('npm run scripts named in agent docs exist in package.json', () => {
		const pkg = JSON.parse(read('package.json')) as { scripts?: Record<string, string> };
		const scripts = pkg.scripts ?? {};
		const missing: string[] = [];
		for (const doc of docFiles) {
			for (const m of read(doc).matchAll(/\bnpm run ([a-z][\w:-]*)/g)) {
				if (!(m[1] in scripts)) missing.push(`${doc}: npm run ${m[1]}`);
			}
		}
		expect(missing, 'stale npm scripts in agent docs').toEqual([]);
	});

	it('repo paths named in agent docs exist', () => {
		const missing: string[] = [];
		for (const doc of docFiles) {
			for (const m of read(doc).matchAll(/`((?:src|scripts|tests|\.agents)\/[^`\s]+)`/g)) {
				const ref = m[1].replace(/[.,;:)]+$/, '');
				if (!pathExistsRef(ref)) missing.push(`${doc}: ${ref}`);
			}
		}
		expect(missing, 'stale repo paths in agent docs').toEqual([]);
	});

	it('every feature recipe file is linked from the feature index', () => {
		const dir = '.agents/skills/verify-cashbook/features';
		const index = read(`${dir}/README.md`);
		const names = readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.md') && f !== 'README.md');
		const unlinked = names.filter((f) => !index.includes(`./${f}`));
		expect(unlinked, 'feature recipes missing from features/README.md').toEqual([]);
	});
});
