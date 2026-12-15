import { readdirSync, readFileSync } from 'node:fs';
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

function srcCode(): string {
	let out = '';
	for (const f of files('src', '.ts')) out += readFileSync(path.join(ROOT, f), 'utf8');
	return out;
}

describe('agent doc handle references', () => {
	it('every data-cb-* handle named in agent docs exists in src', () => {
		const code = srcCode();
		const missing = new Set<string>();
		for (const doc of docFiles) {
			const text = readFileSync(path.join(ROOT, doc), 'utf8');
			for (const m of text.matchAll(/\bdata-cb-[a-z]+(?:-[a-z]+)*/g)) {
				if (!code.includes(m[0])) missing.add(`${doc}: ${m[0]}`);
			}
		}
		expect([...missing], 'stale handles in docs; implement in src or remove the reference').toEqual([]);
	});

	it('docs do not restate the handle inventory', () => {
		// One canonical list would rot beside the code; the design contract may
		// name a handle when it carries behavior, but must not host an inventory.
		const text = readFileSync(path.join(ROOT, 'docs/design.md'), 'utf8');
		const names = new Set([...text.matchAll(/\bdata-cb-[a-z]+(?:-[a-z]+)*/g)].map((m) => m[0]));
		expect(names.size).toBeLessThanOrEqual(20);
	});
});
