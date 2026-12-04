import esbuild from 'esbuild';
import process from 'node:process';
import { builtinModules } from 'node:module';

const banner = `/*
Cashbook — an Obsidian plugin for frictionless bookkeeping with
human-readable monthly markdown. Built with esbuild; see repository for source.
*/
`;

const production = process.argv[2] === 'production';

const context = await esbuild.context({
	banner: { js: banner },
	entryPoints: ['src/main.ts'],
	bundle: true,
	external: ['obsidian', 'electron', '@codemirror/autocomplete', ...builtinModules],
	format: 'cjs',
	target: 'es2018',
	charset: 'utf8',
	logLevel: 'info',
	outfile: 'main.js',
	sourcemap: production ? false : 'inline',
	treeShaking: true,
	minify: production,
});

if (production) {
	await context.rebuild();
	process.exit(0);
} else {
	await context.watch();
}
