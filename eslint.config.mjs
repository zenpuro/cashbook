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
		files: ['scripts/**'],
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/rule-custom-message': 'off',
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
		files: ['tests/**/*.ts', '*.config.ts'],
		languageOptions: {
			globals: {
				process: 'readonly',
				require: 'readonly',
			},
		},
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
		},
	},
];
