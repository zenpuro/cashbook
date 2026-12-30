// Machine-local overrides for the cashbook skills. Values live in a gitignored
// JSON file at the repo root; every key is optional and falls back to runtime
// probing. Keys: obsidianExe, chromePath, communityProfile, vault.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export function localConfig() {
	const file = path.join(REPO_ROOT, '.cashbook.local.json');
	if (!fs.existsSync(file)) return {};
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch (error) {
		throw new Error(`invalid .cashbook.local.json: ${error.message}`);
	}
}
