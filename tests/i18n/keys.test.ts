import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { EN } from '../../src/i18n-en';
import { resolveLocale, setLocale, t } from '../../src/i18n';

// jsdom gives import.meta.url an http scheme; vitest runs from the project root.
const SRC = path.resolve(process.cwd(), 'src');

function* tsFiles(dir: string): Generator<string> {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) yield* tsFiles(full);
		else if (entry.name.endsWith('.ts')) yield full;
	}
}

/** Extract literal t('…') keys; comments are stripped so doc examples don't count. */
function keysIn(source: string): string[] {
	const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
	const keys: string[] = [];
	for (const quote of ["'", '"']) {
		const call = new RegExp('\\bt\\(\\s*' + quote + '((?:[^' + quote + '\\\\]|\\\\.)*)' + quote, 'g');
		for (const match of code.matchAll(call)) {
			keys.push(match[1].replace(/\\(.)/g, '$1'));
		}
	}
	return keys;
}

afterEach(() => setLocale('zh'));

describe('EN dictionary coverage', () => {
	it('has an entry for every t() key in src at test time', () => {
		const missing: string[] = [];
		for (const file of tsFiles(SRC)) {
			for (const key of keysIn(readFileSync(file, 'utf8'))) {
				if (!(key in EN)) missing.push(`${key} (${path.relative(SRC, file)})`);
			}
		}
		expect(missing).toEqual([]);
	});

	it('has non-empty English values', () => {
		for (const [key, value] of Object.entries(EN)) {
			expect(typeof value, key).toBe('string');
			expect(value.trim().length, key).toBeGreaterThan(0);
		}
	});

	it('extracts keys from real call sites, not comments', () => {
		expect(keysIn("t('支出')")).toEqual(['支出']);
		expect(keysIn("// t('注释')\n/* t('块注释') */\nsplit('x')")).toEqual([]);
	});
});

describe('resolveLocale', () => {
	it('honors an explicit choice regardless of app language', () => {
		expect(resolveLocale('zh', 'en')).toBe('zh');
		expect(resolveLocale('en', 'zh-CN')).toBe('en');
	});

	it('maps auto by app language prefix, case-insensitively', () => {
		expect(resolveLocale('auto', 'zh')).toBe('zh');
		expect(resolveLocale('auto', 'zh-CN')).toBe('zh');
		expect(resolveLocale('auto', 'ZH-TW')).toBe('zh');
		expect(resolveLocale('auto', 'en')).toBe('en');
		expect(resolveLocale('auto', 'fr')).toBe('en');
		expect(resolveLocale('auto', '')).toBe('en');
	});
});

describe('t', () => {
	it('translates in en and falls back to the zh key when missing', () => {
		setLocale('en');
		expect(t('支出')).toBe('Expense');
		expect(t('不存在的词条')).toBe('不存在的词条');
	});

	it('returns the zh key in zh', () => {
		setLocale('zh');
		expect(t('支出')).toBe('支出');
	});
});
