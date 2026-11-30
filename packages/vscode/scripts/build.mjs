import { build, context } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildServer } from '../../language-server/scripts/build.mjs';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const minify = args.includes('--minify');
const watch = args.includes('--watch');

const clientOptions = {
	entryPoints: [resolve(packageDir, 'src/extension.ts')],
	bundle: true,
	platform: 'node',
	format: 'cjs',
	external: ['vscode'],
	outfile: resolve(packageDir, 'dist/extension.js'),
	sourcemap: true,
	minify,
	legalComments: minify ? 'none' : 'inline',
};

await buildServer({ outfile: resolve(packageDir, 'dist/server.js'), minify, watch });

if (watch) {
	const ctx = await context(clientOptions);
	await ctx.watch();
	console.log('[client] watching...');
} else {
	await build(clientOptions);
}
