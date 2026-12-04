// Fail when a t('…') call site has no English dictionary entry.
// Usage: node scripts/check-i18n.mjs
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve('src');
const keys = new Set();

function walk(dir) {
	for (const name of fs.readdirSync(dir)) {
		const p = path.join(dir, name);
		if (fs.statSync(p).isDirectory()) walk(p);
		else if (name.endsWith('.ts') && name !== 'i18n-en.ts') {
			const text = fs.readFileSync(p, 'utf8');
			for (const m of text.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(m[1]);
			for (const m of text.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) keys.add(m[1]);
		}
	}
}
walk(SRC);

const en = fs.readFileSync(path.join(SRC, 'i18n-en.ts'), 'utf8');
const missing = [...keys].filter((k) => {
	const esc = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	return !new RegExp('(?:^|[\\s{,])\'?' + esc + '\'?:', 'm').test(en);
});
if (missing.length) {
	console.log('Missing EN entries (' + missing.length + '):');
	for (const k of missing) console.log('  ' + k);
	process.exit(1);
}
console.log('i18n complete: ' + keys.size + ' keys covered');
