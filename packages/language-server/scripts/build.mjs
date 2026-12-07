import { build, context } from 'esbuild';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageDir, '../..');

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

/** 比较 x.y.z 版本号 */
function compareVersion(a, b) {
	const left = a.split('.').map(Number);
	const right = b.split('.').map(Number);
	for (let i = 0; i < 3; i++) {
		if (left[i] !== right[i]) {
			return left[i] - right[i];
		}
	}
	return 0;
}

/** 在 pnpm 的虚拟存储目录中定位某个包的最高版本目录 */
function findPackageDir(name) {
	const storeDir = join(repoRoot, 'node_modules', '.pnpm');
	let entries;
	try {
		entries = readdirSync(storeDir);
	} catch {
		return undefined;
	}
	const prefix = `${name}@`;
	const candidates = entries
		.filter((entry) => entry.startsWith(prefix))
		.map((entry) => ({ entry, version: entry.slice(prefix.length).split('_')[0] }))
		.filter((item) => /^\d+\.\d+\.\d+$/.test(item.version));
	if (!candidates.length) {
		return undefined;
	}
	candidates.sort((a, b) => compareVersion(b.version, a.version));
	const dir = join(storeDir, candidates[0].entry, 'node_modules', name);
	return existsSync(dir) ? dir : undefined;
}

/** LSP 基础包在各自包内的入口 */
const LSP_ENTRY = {
	'vscode-languageserver-types': 'lib/esm/main.js',
	'vscode-languageserver-protocol': 'lib/common/api.js',
	'vscode-jsonrpc': 'lib/common/api.js',
};

/**
 * LSP 基础库去重：
 * `@volar/language-server` 依赖 protocol 3.18.x，而 `vscode-languageserver@9` 仍依赖 3.17.x，
 * pnpm 会同时安装两套 protocol / jsonrpc / types，打包时各带一份（约 120KB）。
 * 这里统一指向最高版本（即 Volar 使用的那套），二者 API 兼容。
 */
export function dedupeLspPlugin() {
	const dirs = new Map();
	for (const name of Object.keys(LSP_ENTRY)) {
		const dir = findPackageDir(name);
		if (dir) {
			dirs.set(name, dir);
		}
	}

	/** 把 `包名/子路径` 映射到规范包内的实际文件 */
	const resolveSubpath = (name, subpath) => {
		const dir = dirs.get(name);
		if (!dir) {
			return undefined;
		}
		let relative;
		if (!subpath) {
			relative = LSP_ENTRY[name];
		} else if (subpath === 'node') {
			relative = 'lib/node/main.js';
		} else if (subpath === 'browser') {
			relative = 'lib/browser/main.js';
		} else {
			relative = subpath;
		}
		const candidates = relative.endsWith('.js') ? [relative] : [`${relative}.js`, relative];
		for (const candidate of candidates) {
			const target = join(dir, candidate);
			if (existsSync(target)) {
				return target;
			}
		}
		return undefined;
	};

	return {
		name: 'dedupe-lsp-packages',
		setup(build) {
			build.onResolve(
				{ filter: /^(vscode-languageserver-types|vscode-languageserver-protocol|vscode-jsonrpc)(\/.*)?$/ },
				(args) => {
					const [name, ...rest] = args.path.split('/');
					const target = resolveSubpath(name, rest.join('/'));
					return target ? { path: target } : undefined;
				}
			);
		},
	};
}

/**
 * `request-light` 只被 Volar 的 http 文件系统（读取远程 schema）使用，
 * 快应用用不到远程 schema，替换为空实现避免打包整个 HTTP 客户端。
 */
export const stubRequestLightPlugin = {
	name: 'stub-request-light',
	setup(build) {
		build.onResolve({ filter: /^request-light$/ }, () => ({
			path: 'request-light',
			namespace: 'stub-request-light',
		}));
		build.onLoad({ filter: /.*/, namespace: 'stub-request-light' }, () => ({
			contents:
				'module.exports = { xhr: () => Promise.reject(new Error("request-light is unavailable in the quickapp language server")), configure: () => {}, getErrorStatusDescription: () => undefined };',
			loader: 'js',
		}));
	},
};

/**
 * vscode-html-languageservice 自带一份与 vscode-css-languageservice 完全相同的
 * beautify-css（约 20KB），打包时复用 CSS 服务里的那份。
 */
export function dedupeBeautifyCssPlugin() {
	const cssBeautify = join(
		findPackageDir('vscode-css-languageservice') ?? '',
		'lib/esm/beautify/beautify-css.js'
	);
	if (!existsSync(cssBeautify)) {
		return { name: 'dedupe-beautify-css', setup() {} };
	}
	return {
		name: 'dedupe-beautify-css',
		setup(build) {
			build.onResolve({ filter: /[\\/]beautify-css(\.js)?$/ }, (args) =>
				args.importer.includes('vscode-html-languageservice') ? { path: cssBeautify } : undefined
			);
		},
	};
}

export async function buildServer({ outfile, minify = false, watch = false }) {
	const options = {
		entryPoints: [resolve(packageDir, 'src/index.ts')],
		bundle: true,
		platform: 'node',
		format: 'cjs',
		target: 'node18',
		// 优先使用 ESM 构建，避免同一依赖同时打入 UMD 与 ESM 两份
		mainFields: ['module', 'main'],
		conditions: ['module', 'import'],
		external: ['typescript'],
		outfile,
		sourcemap: true,
		minify,
		legalComments: minify ? 'none' : 'inline',
		plugins: [
			stripWebDataPlugin,
			dedupeLspPlugin(),
			stubRequestLightPlugin,
			dedupeBeautifyCssPlugin(),
		],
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
