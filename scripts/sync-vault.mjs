import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localConfig } from '../.agents/skills/local-config.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vault = process.env.CASHBOOK_VERIFY_VAULT ?? localConfig().vault;
if (!vault) {
	console.error('set CASHBOOK_VERIFY_VAULT or "vault" in .cashbook.local.json to the Obsidian vault to sync into');
	process.exit(1);
}
const dest = readdirSync(vault)
	.map((d) => path.join(vault, d, 'plugins', 'cashbook'))
	.find((p) => existsSync(p));
if (!dest) {
	console.error('no plugins/cashbook dir under ' + vault);
	process.exit(1);
}
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
let bad = 0;
for (const f of ['main.js', 'styles.css']) {
	const src = path.join(repo, f);
	copyFileSync(src, path.join(dest, f));
	const a = sha(src);
	const b = sha(path.join(dest, f));
	console.log(f + ' ' + a + ' ' + (a === b ? 'ok' : 'MISMATCH'));
	if (a !== b) bad = 1;
}
console.log('vault ' + dest);
process.exit(bad);
