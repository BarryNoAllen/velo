import { build, context } from 'esbuild';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * 去掉 vscode-html/css-languageservice 内置的 MDN 全量数据（约 1.9MB）。
 * 快应用模板/样式的补全数据由插件自行提供，打包时用空数据替换该模块。
 */
export const stripWebDataPlugin = {
	name: 'strip-web-data',
	setup(build) {
		build.onResolve({ filter: /[\\/]webCustomData(\.js)?$/ }, (args) => ({
			path: args.importer,
			namespace: 'strip-web-data',
		}));
		build.onLoad({ filter: /.*/, namespace: 'strip-web-data' }, (args) => ({
			contents: args.path.includes('vscode-css-languageservice')
				? 'export const cssData = { version: 1.1, properties: [], atDirectives: [], pseudoClasses: [], pseudoElements: [] };'
				: 'export const htmlData = { version: 1.1, tags: [], globalAttributes: [], valueSets: [] };',
			loader: 'js',
		}));
	},
};

export async function buildServer({ outfile, minify = false, watch = false }) {
	const options = {
		entryPoints: [resolve(packageDir, 'src/index.ts')],
		bundle: true,
		platform: 'node',
		format: 'cjs',
		target: 'node18',
		mainFields: ['module', 'main'],
		external: ['typescript'],
		outfile,
		sourcemap: true,
		minify,
		legalComments: minify ? 'none' : 'inline',
		plugins: [stripWebDataPlugin],
	};

	if (!watch) {
		await build(options);
		return;
	}
	const ctx = await context(options);
	await ctx.watch();
	console.log('[server] watching...');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await buildServer({
		outfile: resolve(packageDir, 'dist/index.js'),
		minify: process.argv.includes('--minify'),
		watch: process.argv.includes('--watch'),
	});
}
