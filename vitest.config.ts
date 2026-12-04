import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
	test: {
		environment: 'jsdom',
		include: ['tests/**/*.test.ts'],
		setupFiles: ['./tests/mocks/obsidian.ts'],
	},
	resolve: {
		alias: [{ find: /^obsidian$/, replacement: path.resolve(here, 'tests/mocks/obsidian.ts') }],
	},
});
