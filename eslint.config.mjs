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
