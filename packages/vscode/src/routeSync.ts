/**
 * manifest.json 路由同步：页面 / 卡片目录改名、删除后修正 router 配置。
 *
 * 规则（见 manifest 文档）：
 * - `router.pages` 的 key 是页面目录（相对源码根），`component` 是对应 ux 文件名；
 * - `router.entry` / `errorPage` 必须是已存在的页面 key；
 * - `display.pages` 的 key 与页面 key 保持一致；
 * - 卡片在 `router.widgets` 下，key 为 `cards/<目录名>`。
 *
 * 只处理本项目约定目录（src/pages、src/cards）下的 key，其余自定义 key 原样保留，
 * 避免把其他布局（如页面目录直接放在 src 下）误删。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface RouteRename {
	from: string;
	to: string;
}

export interface RouteSyncResult {
	added: string[];
	removed: string[];
	renamed: RouteRename[];
	updated: string[];
	/** 因草稿后缀被跳过的目录（含子目录） */
	skipped: string[];
	warnings: string[];
}

interface GroupSync {
	entries: Record<string, any>;
	added: string[];
	removed: string[];
	renamed: RouteRename[];
	updated: string[];
	renameMap: Map<string, string>;
}

function isRecord(value: unknown): value is Record<string, any> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 目录名（key 的最后一段） */
function baseName(key: string): string {
	return key.slice(key.lastIndexOf('/') + 1);
}

/** 递归扫描约定目录，返回 key（相对源码根）到 ux 文件名的映射；草稿目录整棵跳过 */
function scanDirectories(
	sourceRoot: string,
	prefix: string,
	draftSuffix: string
): { dirs: Map<string, string[]>; skipped: string[] } {
	const dirs = new Map<string, string[]>();
	const skipped: string[] = [];
	const root = path.join(sourceRoot, ...prefix.split('/'));
	if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
		return { dirs, skipped };
	}
	const walk = (dir: string): void => {
		const entries = fs.readdirSync(dir, { withFileTypes: true });
		const files = entries
			.filter(entry => entry.isFile() && entry.name.endsWith('.ux'))
			.map(entry => entry.name.slice(0, -'.ux'.length));
		if (files.length) {
			dirs.set(path.relative(sourceRoot, dir).split(path.sep).join('/'), files);
		}
		for (const entry of entries) {
			if (!entry.isDirectory()) {
				continue;
			}
			// 草稿目录及其所有子目录都不参与路由
			if (draftSuffix && entry.name.endsWith(draftSuffix)) {
				skipped.push(path.relative(sourceRoot, path.join(dir, entry.name)).split(path.sep).join('/'));
				continue;
			}
			walk(path.join(dir, entry.name));
		}
	};
	walk(root);
	return { dirs, skipped };
}

/** 优先沿用原 component；文件已改名时退到 index.ux 或第一个 ux */
function defaultComponent(files: string[], preferred = ''): string {
	if (preferred && files.includes(preferred)) {
		return preferred;
	}
	return files.includes('index') ? 'index' : files[0];
}

/** 在候选目录中为改名前的 key 找唯一目标：优先同父目录，其次全局唯一 */
function matchRename(
	oldKey: string,
	value: Record<string, any>,
	candidates: string[],
	disk: Map<string, string[]>,
	used: Set<string>
): string | undefined {
	const component = typeof value.component === 'string' ? value.component : 'index';
	const viable = candidates.filter(
		key => !used.has(key) && (disk.get(key)?.includes(component) ?? false)
	);
	if (!viable.length) {
		return undefined;
	}
	const parent = path.posix.dirname(oldKey);
	const rank = (key: string): number => (path.posix.dirname(key) === parent ? 2 : 0);
	const best = Math.max(...viable.map(rank));
	const top = viable.filter(key => rank(key) === best);
	return top.length === 1 ? top[0] : undefined;
}

/** 同步一组条目（pages 或 widgets），只处理 prefix/ 开头的 key */
function syncGroup(
	existing: Record<string, any>,
	disk: Map<string, string[]>,
	prefix: string,
	create: (key: string, files: string[]) => Record<string, any>
): GroupSync {
	const entries: Record<string, any> = {};
	const stale: string[] = [];
	const added: string[] = [];
	const removed: string[] = [];
	const renamed: RouteRename[] = [];
	const updated: string[] = [];
	const renameMap = new Map<string, string>();

	for (const [key, value] of Object.entries(existing)) {
		if (!key.startsWith(`${prefix}/`)) {
			continue;
		}
		const files = disk.get(key);
		if (!files) {
			stale.push(key);
			continue;
		}
		const entry = { ...(isRecord(value) ? value : {}) };
		const component = typeof entry.component === 'string' ? entry.component : '';
		if (!component || !files.includes(component)) {
			entry.component = defaultComponent(files, component);
			updated.push(key);
		}
		entries[key] = entry;
	}

	const candidates = [...disk.keys()].filter(key => !(key in existing));
	const used = new Set<string>();
	for (const oldKey of stale) {
		const target = matchRename(oldKey, isRecord(existing[oldKey]) ? existing[oldKey] : {}, candidates, disk, used);
		if (!target) {
			removed.push(oldKey);
			continue;
		}
		used.add(target);
		const entry = { ...(isRecord(existing[oldKey]) ? existing[oldKey] : {}) };
		const files = disk.get(target)!;
		const component = typeof entry.component === 'string' ? entry.component : '';
		if (!component || !files.includes(component)) {
			entry.component = defaultComponent(files, component);
		}
		entries[target] = entry;
		renamed.push({ from: oldKey, to: target });
		renameMap.set(oldKey, target);
	}

	for (const key of candidates) {
		if (used.has(key) || key in entries) {
			continue;
		}
		entries[key] = create(key, disk.get(key)!);
		added.push(key);
	}

	return { entries, added, removed, renamed, updated, renameMap };
}

/** 保留组外 key 与原顺序，组内 key 用同步结果替换 */
function mergeGroup(original: Record<string, any>, group: Record<string, any>, prefix: string): Record<string, any> {
	const merged: Record<string, any> = {};
	for (const key of Object.keys(original)) {
		if (!key.startsWith(`${prefix}/`)) {
			merged[key] = original[key];
		} else if (key in group) {
			merged[key] = group[key];
		}
	}
	for (const [key, value] of Object.entries(group)) {
		if (!(key in merged)) {
			merged[key] = value;
		}
	}
	return merged;
}

function fixEntry(router: Record<string, any>, group: GroupSync, result: RouteSyncResult): void {
	const pages = isRecord(router.pages) ? router.pages : {};
	const entry = typeof router.entry === 'string' ? router.entry : '';
	if (entry && entry in pages) {
		return;
	}
	const renamed = entry ? group.renameMap.get(entry) : undefined;
	if (renamed && renamed in pages) {
		router.entry = renamed;
		return;
	}
	const first = Object.keys(pages)[0];
	if (!first) {
		delete router.entry;
		if (entry) {
			result.warnings.push(`首页 '${entry}' 不存在，且没有可用页面，已移除 router.entry。`);
		}
		return;
	}
	router.entry = first;
	if (entry) {
		result.warnings.push(`首页 '${entry}' 不存在，已改为 '${first}'。`);
	}
}

function fixErrorPage(router: Record<string, any>, group: GroupSync, result: RouteSyncResult): void {
	const errorPage = typeof router.errorPage === 'string' ? router.errorPage : '';
	if (!errorPage) {
		return;
	}
	const pages = isRecord(router.pages) ? router.pages : {};
	if (errorPage in pages) {
		return;
	}
	const renamed = group.renameMap.get(errorPage);
	if (renamed && renamed in pages) {
		router.errorPage = renamed;
		return;
	}
	delete router.errorPage;
	result.warnings.push(`错误页 '${errorPage}' 不存在，已移除 router.errorPage。`);
}

function fixDisplayPages(manifest: Record<string, any>, group: GroupSync, result: RouteSyncResult): void {
	if (!isRecord(manifest.display) || !isRecord(manifest.display.pages)) {
		return;
	}
	const pages = isRecord(manifest.router?.pages) ? manifest.router.pages : {};
	const next: Record<string, any> = {};
	let dropped = 0;
	for (const [key, value] of Object.entries(manifest.display.pages)) {
		const target = key in pages ? key : group.renameMap.get(key);
		if (target && target in pages) {
			next[target] = value;
		} else {
			dropped++;
		}
	}
	manifest.display.pages = next;
	if (dropped) {
		result.warnings.push(`已移除 ${dropped} 条失效的 display.pages 配置。`);
	}
}

function createWidget(key: string, files: string[]): Record<string, any> {
	const name = baseName(key);
	return {
		name,
		description: `${name} 卡片`,
		component: defaultComponent(files, 'index'),
		minCardPlatformVersion: 2000,
		path: `/${key}`,
		sizes: ['2x2', '4x2'],
		deviceTypeList: ['phone'],
	};
}

/** 就地修正 manifest 的 router 配置，返回变更明细；draftSuffix 为空时不做草稿识别 */
export function syncManifestRouter(
	manifest: Record<string, any>,
	sourceRoot: string,
	draftSuffix = '_'
): RouteSyncResult {
	const result: RouteSyncResult = { added: [], removed: [], renamed: [], updated: [], skipped: [], warnings: [] };
	if (!isRecord(manifest.router)) {
		manifest.router = {};
	}
	const router: Record<string, any> = manifest.router;

	if (fs.existsSync(path.join(sourceRoot, 'pages'))) {
		const original = isRecord(router.pages) ? router.pages : {};
		const scanned = scanDirectories(sourceRoot, 'pages', draftSuffix);
		const group = syncGroup(original, scanned.dirs, 'pages', (key, files) => ({
			component: defaultComponent(files, 'index'),
		}));
		result.skipped.push(...scanned.skipped);
		router.pages = mergeGroup(original, group.entries, 'pages');
		result.added.push(...group.added);
		result.removed.push(...group.removed);
		result.renamed.push(...group.renamed);
		result.updated.push(...group.updated);
		fixEntry(router, group, result);
		fixErrorPage(router, group, result);
		fixDisplayPages(manifest, group, result);
	}

	if (isRecord(router.widgets) && fs.existsSync(path.join(sourceRoot, 'cards'))) {
		const original = router.widgets;
		const scanned = scanDirectories(sourceRoot, 'cards', draftSuffix);
		const group = syncGroup(original, scanned.dirs, 'cards', createWidget);
		result.skipped.push(...scanned.skipped);
		for (const rename of group.renamed) {
			const entry = group.entries[rename.to];
			if (isRecord(entry) && entry.path === `/${rename.from}`) {
				entry.path = `/${rename.to}`;
			}
		}
		router.widgets = mergeGroup(original, group.entries, 'cards');
		result.added.push(...group.added);
		result.removed.push(...group.removed);
		result.renamed.push(...group.renamed);
		result.updated.push(...group.updated);
	}

	return result;
}
