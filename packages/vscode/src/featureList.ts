import * as nodePath from 'node:path';

/** 接口声明选项：名称与官方 moduleData 对齐（features 中去掉 @ 前缀） */
export interface FeatureOption {
	name: string;
	description: string;
}

export const FEATURE_OPTIONS: FeatureOption[] = [
	{ name: 'system.router', description: '页面路由。' },
	{ name: 'system.prompt', description: 'Toast、对话框和上下文菜单。' },
	{ name: 'system.fetch', description: '获取网络数据。' },
	{ name: 'system.storage', description: '数据存储。' },
	{ name: 'system.clipboard', description: '读写剪贴板内容。' },
	{ name: 'system.file', description: '文件与目录操作。' },
	{ name: 'system.uploader', description: '上传文件。' },
	{ name: 'system.downloader', description: '下载文件。' },
	{ name: 'system.request', description: '上传与下载任务。' },
	{ name: 'system.websocket', description: 'WebSocket 长连接。' },
	{ name: 'system.crypto', description: '加解密与摘要。' },
	{ name: 'system.sensor', description: '传感器数据。' },
	{ name: 'system.geolocation', description: '地理位置。' },
	{ name: 'system.network', description: '网络状态。' },
	{ name: 'system.device', description: '设备信息。' },
	{ name: 'system.battery', description: '电池状态。' },
	{ name: 'system.brightness', description: '屏幕亮度。' },
	{ name: 'system.volume', description: '媒体音量。' },
	{ name: 'system.vibrator', description: '振动。' },
	{ name: 'system.audio', description: '音频播放。' },
	{ name: 'system.record', description: '录音。' },
	{ name: 'system.image', description: '图片信息与压缩。' },
	{ name: 'system.contact', description: '联系人。' },
	{ name: 'system.sms', description: '短信。' },
	{ name: 'system.calendar', description: '日历事件。' },
	{ name: 'system.notification', description: '系统通知。' },
	{ name: 'system.shortcut', description: '桌面快捷方式。' },
	{ name: 'system.package', description: '应用包管理。' },
	{ name: 'system.configuration', description: '系统配置。' },
	{ name: 'system.barcode', description: '条码扫描。' },
	{ name: 'system.alarm', description: '系统闹钟。' },
	{ name: 'service.account', description: '厂商账号服务。' },
	{ name: 'service.pay', description: '支付服务。' },
];

/** 读取条目已声明的接口名，兼容字符串与 `{ name }` 两种写法，统一去掉 @ 前缀 */
export function declaredFeatures(entry: Record<string, any> | undefined): string[] {
	if (!entry || !Array.isArray(entry.features)) {
		return [];
	}
	const names: string[] = [];
	for (const item of entry.features) {
		const raw = typeof item === 'string' ? item : item && typeof item === 'object' ? item.name : '';
		if (typeof raw !== 'string' || !raw) {
			continue;
		}
		names.push(raw.startsWith('@') ? raw.slice(1) : raw);
	}
	return [...new Set(names)];
}

/** 按选择结果写回 features；空选择时移除字段 */
export function applyEntryFeatures(entry: Record<string, any>, selected: string[]): void {
	if (!selected.length) {
		delete entry.features;
		return;
	}
	entry.features = selected.map(name => ({ name }));
}

export interface FeatureScope {
	/** widget：卡片目录；global：快应用页面或工程目录；unmatched：位于卡片根目录但未声明 */
	kind: 'widget' | 'global' | 'unmatched';
	key?: string;
	/** widgets 容器，写回时按 key 取值 */
	container?: Record<string, any>;
}

/**
 * 判断右键目录管理哪份接口声明：
 * - 命中 router.widgets 的 key（或点击其子目录）→ 该卡片的 features；
 * - 位于卡片根目录下但未声明 → unmatched，提示先修复路由；
 * - 其余（页面目录、pages 根、工程根）→ 顶层 features。
 */
export function resolveFeatureScope(
	manifest: Record<string, any>,
	sourceRoot: string,
	folder: string
): FeatureScope {
	const relative = nodePath.relative(sourceRoot, folder).split(nodePath.sep).join('/');
	const router = manifest.router;
	const widgets = router && typeof router === 'object' ? (router as Record<string, any>).widgets : undefined;
	if (!widgets || typeof widgets !== 'object') {
		return { kind: 'global' };
	}
	let matched = '';
	for (const key of Object.keys(widgets)) {
		if ((relative === key || relative.startsWith(`${key}/`)) && key.length > matched.length) {
			matched = key;
		}
	}
	if (matched) {
		return { kind: 'widget', key: matched, container: widgets };
	}
	// 卡片根目录（key 的第一段）下但未声明的目录，不能误当成快应用页面
	const roots = new Set(Object.keys(widgets).map(key => key.split('/')[0]).filter(Boolean));
	const first = relative.split('/')[0];
	if (relative && roots.has(first)) {
		return { kind: 'unmatched', container: widgets };
	}
	return { kind: 'global' };
}

export function isRecord(value: unknown): value is Record<string, any> {
	return !!value && typeof value === 'object' && !Array.isArray(value);
}
