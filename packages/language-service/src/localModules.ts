import * as fs from 'node:fs';
import * as path from 'node:path';
import { resolveResourceRoot } from './resourcePaths';

/** 本地脚本的一个导出项 */
export interface LocalScriptExport {
	name: string;
	isDefault: boolean;
}

/** 本地脚本文件及其导出项 */
export interface LocalScriptModule {
	/** 可直接写入 import 的路径，例如 `./utils/format` */
	specifier: string;
	/** 相对 `.ux` 所在目录的层级：同目录为 0 */
	depth: number;
	exports: LocalScriptExport[];
}

const SCRIPT_EXTENSIONS = new Set(['.js', '.ts', '.mjs', '.cjs']);

/** 不参与导入补全的目录 */
const SKIP_DIRS = new Set([
	'node_modules',
	'dist',
	'build',
	'out',
	'coverage',
	'public',
	'vendor',
]);

const MAX_DEPTH = 3;
const MAX_FILES = 200;
const MAX_FILE_SIZE = 64 * 1024;

/** 是否是可导入的本地脚本文件 */
export function isScriptFile(name: string): boolean {
	if (name.endsWith('.d.ts')) {
		return false;
	}
	return SCRIPT_EXTENSIONS.has(path.extname(name).toLowerCase());
}

/** 相对路径的导入路径：去掉扩展名与 `/index`，统一使用 `./` 前缀 */
export function specifierFor(baseDir: string, file: string): string {
	let relative = path.relative(baseDir, file).replace(/\\/g, '/');
	relative = relative.replace(/\.(?:m?[jt]s|cjs)$/i, '');
	if (relative === 'index') {
		relative = '';
	} else if (relative.endsWith('/index')) {
		relative = relative.slice(0, -'/index'.length);
	}
	if (!relative.startsWith('.')) {
		relative = `./${relative}`;
	}
	return relative || '.';
}

interface CachedExports {
	mtimeMs: number;
	exports: LocalScriptExport[];
}

const exportCache = new Map<string, CachedExports>();

/** 收集项目 `src` 根（找不到时退回 `.ux` 所在目录）中的本地脚本导出项（带 mtime 缓存） */
export function collectLocalScriptModules(uxPath: string): LocalScriptModule[] {
	const uxDir = path.dirname(uxPath);
	const baseDir = resolveResourceRoot(uxPath);
	const files: { file: string; depth: number }[] = [];
	walk(baseDir, 0, files);
	const modules: LocalScriptModule[] = [];
	for (const entry of files) {
		const exports = readExports(entry.file);
		if (!exports.length) {
			continue;
		}
		modules.push({
			specifier: specifierFor(uxDir, entry.file),
			depth: depthFrom(uxDir, entry.file),
			exports,
		});
	}
	return modules;
}

/** 相对 `.ux` 所在目录的层级，用于同目录优先排序 */
function depthFrom(uxDir: string, file: string): number {
	const relative = path.relative(uxDir, path.dirname(file));
	return relative ? relative.split(/[\\/]/).filter(Boolean).length : 0;
}

function walk(dir: string, depth: number, out: { file: string; depth: number }[]): void {
	if (depth > MAX_DEPTH || out.length >= MAX_FILES) {
		return;
	}
	let entries: fs.Dirent[];
	try {
		entries = fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return;
	}
	entries.sort((a, b) => a.name.localeCompare(b.name));
	for (const entry of entries) {
		if (out.length >= MAX_FILES) {
			return;
		}
		if (entry.isDirectory()) {
			if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name.toLowerCase())) {
				continue;
			}
			walk(path.join(dir, entry.name), depth + 1, out);
			continue;
		}
		if (isScriptFile(entry.name)) {
			out.push({ file: path.join(dir, entry.name), depth });
		}
	}
}

function readExports(file: string): LocalScriptExport[] {
	let stat: fs.Stats;
	try {
		stat = fs.statSync(file);
	} catch {
		return [];
	}
	if (stat.size > MAX_FILE_SIZE) {
		return [];
	}
	const cached = exportCache.get(file);
	if (cached && cached.mtimeMs === stat.mtimeMs) {
		return cached.exports;
	}
	let text: string;
	try {
		text = fs.readFileSync(file, 'utf8');
	} catch {
		return [];
	}
	const exports = parseExports(text, path.basename(file, path.extname(file)));
	exportCache.set(file, { mtimeMs: stat.mtimeMs, exports });
	return exports;
}

/** 解析 ES 模块导出；无法解析具名导出时按文件名生成 default 别名 */
export function parseExports(text: string, fileBase: string): LocalScriptExport[] {
	const found = new Map<string, LocalScriptExport>();
	const fallback = identifierFromFileName(fileBase);
	if (/\bexport\s+default\b/.test(text)) {
		const named = /\bexport\s+default\s+(?:async\s+)?(?:function\s*\*?|class)\s+([A-Za-z_$][\w$]*)/.exec(text);
		const name = named?.[1] ?? fallback;
		found.set(name, { name, isDefault: true });
	}
	for (const match of text.matchAll(
		/\bexport\s+(?:async\s+)?(?:function\s*\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g
	)) {
		found.set(match[1], { name: match[1], isDefault: false });
	}
	for (const match of text.matchAll(/\bexport\s*\{([^}]*)\}/g)) {
		for (const part of match[1].split(',')) {
			const trimmed = part.trim();
			const alias = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(trimmed)?.[1] ?? trimmed;
			if (/^[A-Za-z_$][\w$]*$/.test(alias)) {
				found.set(alias, { name: alias, isDefault: false });
			}
		}
	}
	return [...found.values()];
}

/** 文件名转可用的默认导入名：`format-date` → `formatDate` */
function identifierFromFileName(base: string): string {
	const parts = base.split(/[^A-Za-z0-9_$]+/).filter(Boolean);
	const name = parts
		.map((part, index) => (index === 0 ? part : part[0].toUpperCase() + part.slice(1)))
		.join('');
	return /^[A-Za-z_$]/.test(name) ? name : 'module';
}
