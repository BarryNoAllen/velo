import Module from 'module';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as vscode from 'vscode';
import { normalizeJson } from './jsonc';

interface CompileModule extends Module {
	_compile(code: string, filename: string): void;
}

interface ModuleStatics {
	_nodeModulePaths(dir: string): string[];
}

interface TypeScriptApi {
	transpileModule(source: string, options: unknown): { outputText: string };
	ModuleKind: { CommonJS: number };
	ScriptTarget: { ES2020: number };
}

/** 工作区约定目录：.velo/ 下的各类配置文件 */
const CONVENTION_GLOB = '**/.velo/*.{json,velo,js,cjs,mjs,ts}';
/** 任意位置的 *.velo.json、*.velo，以及直接命名为 `.velo` 的文件 */
const VELO_JSON_GLOB = '**/*.velo.json';
const VELO_FILE_GLOB = '**/*.velo';
const VELO_BARE_GLOB = '**/.velo';
const EXCLUDE_GLOB = '**/node_modules/**';
/** 目录扫描时跳过的目录，避免在大工程上耗时 */
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'unpackage', 'oh_modules']);
/** `.velo/` 目录内允许的配置扩展名 */
const CONFIG_EXTENSIONS = new Set(['.json', '.velo', '.js', '.cjs', '.mjs', '.ts']);

/** 通过 Function 构造动态 import，避免被转译 / 打包改写为 require */
const dynamicImport = new Function('specifier', 'return import(specifier)') as (
	specifier: string
) => Promise<unknown>;

/**
 * 扫描并加载工作区的厂商私有扩展数据。
 * 单个文件失败时提示并跳过，不阻断扩展启动。
 */
export async function loadCustomData(log: (message: string) => void = () => {}): Promise<unknown[]> {
	const files = await collectFiles();
	log(`发现 ${files.length} 个自定义数据文件${files.length ? '：' : ''}`);
	for (const file of files) {
		log(`- ${vscode.workspace.asRelativePath(file)}`);
	}
	const configs: unknown[] = [];
	for (const file of files) {
		try {
			const exported = await loadFile(file);
			const config = normalizeExport(exported);
			if (config) {
				configs.push(config);
				log(`已加载 ${vscode.workspace.asRelativePath(file)}`);
			} else {
				const message = `Velo: 自定义数据 ${vscode.workspace.asRelativePath(file)} 未导出有效配置，已忽略。`;
				log(message);
				void vscode.window.showWarningMessage(message);
			}
		} catch (error) {
			const message = `Velo: 加载自定义数据 ${vscode.workspace.asRelativePath(file)} 失败：${String(error)}`;
			log(message);
			void vscode.window.showWarningMessage(message);
		}
	}
	return configs;
}

/** 读取 `velo.customData` 中配置的 glob（保持原始值） */
export function getConfiguredPatterns(): string[] {
	const configured = vscode.workspace.getConfiguration('velo').get<unknown>('customData');
	if (!Array.isArray(configured)) {
		return [];
	}
	return configured.filter((item): item is string => typeof item === 'string' && !!item.trim());
}

/** 把绝对路径 glob 转为 watcher / findFiles 可用的相对模式 */
export function toWatchPattern(pattern: string): vscode.GlobPattern {
	if (!path.isAbsolute(pattern)) {
		return pattern;
	}
	const wildcard = pattern.search(/[*?[]/);
	const base = wildcard < 0 ? path.dirname(pattern) : pattern.slice(0, wildcard);
	const trimmed = base.replace(/[\\/]+$/, '');
	const root = /^[a-zA-Z]:$/.test(trimmed) ? trimmed + path.sep : trimmed || path.parse(pattern).root;
	const rest = pattern.slice(root.length).replace(/^[\\/]+/, '');
	return new vscode.RelativePattern(vscode.Uri.file(root), rest || path.basename(pattern));
}

/**
 * 定位 TypeScript 的 lib 目录：
 * 1. 用户配置的 `typescript.tsdk`
 * 2. VS Code 内置的 TypeScript（<appRoot>/extensions/node_modules/typescript/lib）
 */
export async function resolveTsdk(): Promise<string | undefined> {
	const configured = vscode.workspace.getConfiguration('typescript').get<string>('tsdk');
	if (configured) {
		return configured;
	}

	const bundled = vscode.Uri.joinPath(
		vscode.Uri.file(vscode.env.appRoot),
		'extensions',
		'node_modules',
		'typescript',
		'lib',
	);
	try {
		await vscode.workspace.fs.stat(vscode.Uri.joinPath(bundled, 'typescript.js'));
		return bundled.fsPath;
	} catch {
		return undefined;
	}
}

/** 收集约定目录、*.velo.json 与设置中的 glob，去重后按路径排序 */
async function collectFiles(): Promise<string[]> {
	const folders = vscode.workspace.workspaceFolders ?? [];
	const found = new Set<string>();
	if (folders.length) {
		const patterns = [
			CONVENTION_GLOB,
			VELO_JSON_GLOB,
			VELO_FILE_GLOB,
			VELO_BARE_GLOB,
			...getConfiguredPatterns(),
		];
		for (const pattern of patterns) {
			const uris = await vscode.workspace.findFiles(toWatchPattern(pattern), EXCLUDE_GLOB);
			for (const uri of uris) {
				found.add(uri.fsPath);
			}
		}
	}
	// findFiles 对隐藏目录/裸扩展名文件的匹配依赖编辑器实现，这里再按目录扫描兜底；
	// 未打开工作区时以当前 .ux 文件所在目录为根，支持单文件调试
	const roots = folders.length
		? folders.map(folder => folder.uri)
		: vscode.workspace.textDocuments
				.filter(document => document.uri.fsPath.toLowerCase().endsWith('.ux'))
				.map(document => vscode.Uri.file(path.dirname(document.uri.fsPath)));
	for (const root of roots) {
		await walkFolder(root, 0, found);
	}
	return [...found].sort();
}

async function walkFolder(uri: vscode.Uri, depth: number, found: Set<string>): Promise<void> {
	if (depth > 4) {
		return;
	}
	let entries: [string, vscode.FileType][];
	try {
		entries = await vscode.workspace.fs.readDirectory(uri);
	} catch {
		return;
	}
	const parentName = path.basename(uri.fsPath);
	for (const [name, type] of entries) {
		const child = vscode.Uri.joinPath(uri, name);
		if ((type & vscode.FileType.Directory) !== 0) {
			if (!SKIP_DIRS.has(name)) {
				await walkFolder(child, depth + 1, found);
			}
			continue;
		}
		if (isCustomDataFile(name, parentName)) {
			found.add(child.fsPath);
		}
	}
}

function isCustomDataFile(name: string, parentName: string): boolean {
	if (name === '.velo' || name.endsWith('.velo') || name.endsWith('.velo.json')) {
		return true;
	}
	return parentName === '.velo' && CONFIG_EXTENSIONS.has(path.extname(name).toLowerCase());
}

async function loadFile(file: string): Promise<unknown> {
	const extension = path.extname(file).toLowerCase();
	// 文件直接命名为 `.velo` 时 extname 为空，按 JSON 处理
	if (path.basename(file) === '.velo') {
		return JSON.parse(normalizeJson(stripBom(await readText(file))));
	}
	if (extension === '.json' || extension === '.velo') {
		return JSON.parse(normalizeJson(stripBom(await readText(file))));
	}
	if (extension === '.ts') {
		return executeCommonJs(file, await transpileTypeScript(file, await readText(file)));
	}
	if (extension === '.mjs') {
		return importEsm(file);
	}
	// .js / .cjs：优先按 CommonJS 执行，失败后再尝试 ESM（package.json 声明 type: module 时）
	const source = await readText(file);
	try {
		return executeCommonJs(file, source);
	} catch {
		return importEsm(file);
	}
}

/** 在当前的 Node 模块上下文中执行 CommonJS 代码，并返回导出对象 */
function executeCommonJs(file: string, source: string): unknown {
	delete require.cache[file];
	const loaded = new Module(file);
	loaded.filename = file;
	loaded.paths = (Module as unknown as ModuleStatics)._nodeModulePaths(path.dirname(file));
	(loaded as unknown as CompileModule)._compile(source, file);
	return loaded.exports;
}

/** 带时间戳参数动态导入，保证热更新能重新执行模块 */
function importEsm(file: string): Promise<unknown> {
	return dynamicImport(`${pathToFileURL(file).href}?t=${Date.now()}`);
}

/** 用 VS Code 自带的 TypeScript 将 .ts 转译为 CommonJS */
async function transpileTypeScript(file: string, source: string): Promise<string> {
	const tsdk = await resolveTsdk();
	if (!tsdk) {
		throw new Error('未找到 TypeScript，无法加载 .ts 格式的自定义数据（可设置 typescript.tsdk）');
	}
	const ts = require(path.join(tsdk, 'typescript.js')) as TypeScriptApi;
	const output = ts.transpileModule(source, {
		fileName: file,
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2020,
			esModuleInterop: true,
		},
	});
	return output.outputText;
}

/** 归一化模块导出：函数调用取返回值，default 优先，数组视为 components */
function normalizeExport(raw: unknown): unknown {
	let value = raw;
	if (typeof value === 'function') {
		value = (value as () => unknown)();
	}
	if (Array.isArray(value)) {
		return { components: value };
	}
	if (!isRecord(value)) {
		return undefined;
	}
	const fallback = value.default;
	if (isRecord(fallback) || Array.isArray(fallback)) {
		return normalizeExport(fallback);
	}
	if (value.common || value.components) {
		return value;
	}
	return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readText(file: string): Promise<string> {
	const data = await vscode.workspace.fs.readFile(vscode.Uri.file(file));
	return new TextDecoder('utf-8').decode(data);
}

function stripBom(text: string): string {
	return text.replace(/^\uFEFF/, '');
}
