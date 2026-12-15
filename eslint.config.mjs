// Mirrors the automated review run by the Obsidian community directory.
import obsidianPlugin from 'eslint-plugin-obsidianmd';

export default [
	...obsidianPlugin.configs.recommended,
	{
		ignores: ['.agents/**', 'main.js', 'node_modules/**', 'archive/**', 'temp/**'],
	},
	{
		ignores: ['vitest.config.ts'],
	},
	{
		rules: {
			'eol-last': ['error', 'always'],
		},
	},
	{
		files: ['**/*.ts'],
		languageOptions: {
			parserOptions: {
				projectService: true,
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	{
		// Node-side tooling: Obsidian runtime rules don't apply
		files: ['scripts/**', 'esbuild.config.mjs'],
		languageOptions: {
			globals: {
				process: 'readonly',
				require: 'readonly',
			},
		},
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/rule-custom-message': 'off',
		},
	},
	{
		// minAppVersion 1.7.2 predates getLanguage (1.8.7); keep the legacy read
		// of the global app language (App#loadLocalStorage is vault-scoped).
		files: ['src/main.ts', 'src/ui/settings-tab.ts'],
		rules: {
			'obsidianmd/prefer-get-language': 'off',
			'no-restricted-globals': 'off',
		},
	},
	{
		// Settings are dynamic per ledger/category and minAppVersion 1.7.2 predates
		// the declarative settings API (1.13); display()/setWarning() stay.
		files: ['src/ui/settings-tab.ts'],
		rules: {
			'obsidianmd/settings-tab/prefer-setting-definitions': 'off',
			'@typescript-eslint/no-deprecated': 'off',
		},
	},
	{
		// The mock IS the createEl implementation; prefer-create-el would
		// rewrite its primitive document.createElement into self-recursion.
		files: ['tests/mocks/**'],
		rules: {
			'obsidianmd/prefer-create-el': 'off',
		},
	},
	{
		// Repo style contract (docs/design.md 验收) enforced as lint, not prose.
		// Scoped to source files: the core indent rule crashes on the JSON AST.
		files: ['**/*.ts', '**/*.js', '**/*.mjs'],
		rules: {
			indent: ['error', 'tab', { SwitchCase: 1 }],
			quotes: ['error', 'single', { avoidEscape: true }],
		},
	},
	{
		files: ['tests/**/*.ts', '*.config.ts'],
		languageOptions: {
			globals: {
				process: 'readonly',
				require: 'readonly',
			},
		},
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			// jsdom's localStorage is the stub app-language source in tests.
			'no-restricted-globals': 'off',
			// Tests call the tab's display() render entry (deprecated since 1.13).
			'@typescript-eslint/no-deprecated': 'off',
		},
	},
];
