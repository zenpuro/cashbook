import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../');

export default defineConfig({
	root: here,
	server: {
		fs: {
			allow: ['D:/repo/zenpuro'],
		},
	},
	test: {
		environment: 'jsdom',
		include: ['dump.test.ts'],
		setupFiles: [path.join(repo, 'tests/mocks/obsidian.ts')],
	},
	resolve: {
		alias: [{ find: /^obsidian$/, replacement: path.join(repo, 'tests/mocks/obsidian.ts') }],
	},
});