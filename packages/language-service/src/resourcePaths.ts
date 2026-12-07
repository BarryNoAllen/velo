import * as fs from 'node:fs';
import * as path from 'node:path';

/** 需要资源路径的标签属性：标签 -> 属性 -> 允许的扩展名（空数组表示不限） */
export const RESOURCE_RULES: Record<string, Record<string, string[]>> = {
	image: {
		src: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.heic', '.bmp'],
	},
	lottie: { source: ['.json'] },
	video: { src: ['.mp4', '.webm', '.m3u8', '.mkv', '.mov', '.ts'] },
	web: { src: ['.html', '.htm'] },
	import: { src: ['.ux'] },
	'share-button': { icon: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'] },
};

/** 标签属性对应的允许扩展名；不是资源属性时返回 undefined */
export function resourceExtensions(tagName: string, attrName: string): string[] | undefined {
	return RESOURCE_RULES[tagName.toLowerCase()]?.[attrName.toLowerCase()];
}

/** 是否为远程 / 内联资源，无需本地补全与校验 */
export function isRemoteResource(value: string): boolean {
	return /^(?:[a-z][\w+.-]*:)?\/\//i.test(value) || /^data:/i.test(value);
}

/**
 * 资源根目录：向上查找名为 `src` 的目录（快应用工程资源根），找不到时退回 `.ux` 所在目录。
 */
export function resolveResourceRoot(uxPath: string): string {
	const start = path.dirname(uxPath);
	let current = start;
	for (;;) {
		if (path.basename(current).toLowerCase() === 'src') {
			return current;
		}
		const parent = path.dirname(current);
		if (parent === current) {
			return start;
		}
		current = parent;
	}
}

/**
 * 把资源地址解析为本地绝对路径：
 * - 以 `/` 开头时相对项目 `src` 目录（如 `/images/a.png` → `<项目>/src/images/a.png`）；
 * - 其它相对当前 `.ux` 文件所在目录。
 */
export function resolveResourcePath(uxPath: string, value: string): string {
	const normalized = value.replace(/\\/g, '/');
	if (normalized.startsWith('/')) {
		return path.join(resolveResourceRoot(uxPath), normalized.replace(/^\/+/, ''));
	}
	return path.resolve(path.dirname(uxPath), normalized);
}

export interface ResourceCompletionTarget {
	/** 需要列举的本地目录 */
	dir: string;
	/** 光标前的文件名前缀 */
	prefix: string;
	/** 是否以 `/` 开头（相对项目 src） */
	fromRoot: boolean;
}

/**
 * 根据已输入内容定位补全目标目录。
 * `typed` 为属性值（或 `url(...)`）从起点到光标的内容。
 */
export function resolveCompletionTarget(uxPath: string, typed: string): ResourceCompletionTarget {
	const slash = typed.lastIndexOf('/');
	const dirPart = slash >= 0 ? typed.slice(0, slash) : '';
	const prefix = slash >= 0 ? typed.slice(slash + 1) : typed;
	const fromRoot = typed.startsWith('/');
	const base = fromRoot ? resolveResourceRoot(uxPath) : path.dirname(uxPath);
	const relative = dirPart.replace(/^\/+/, '');
	return {
		dir: relative ? path.join(base, relative) : base,
		prefix,
		fromRoot,
	};
}

export interface ResourceEntry {
	name: string;
	directory: boolean;
}

/** 读取目录项（失败时返回 undefined，如目录不存在） */
export function readResourceDirectory(dir: string): ResourceEntry[] | undefined {
	try {
		return fs.readdirSync(dir, { withFileTypes: true }).map(entry => ({
			name: entry.name,
			directory: entry.isDirectory(),
		}));
	} catch {
		return undefined;
	}
}
