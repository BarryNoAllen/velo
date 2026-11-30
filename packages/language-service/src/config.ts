/** 诊断开关：由语言服务读取客户端配置后写入，供各诊断插件查询 */

export interface DiagnosticSettings {
	/** 脚本诊断（script 区块 / TypeScript 虚拟文档） */
	script: boolean;
	/** 模板诊断（template 区块 / HTML 虚拟文档） */
	template: boolean;
	/** 样式诊断（style 区块 / CSS 虚拟文档） */
	style: boolean;
}

const DEFAULT_SETTINGS: DiagnosticSettings = {
	script: true,
	template: true,
	style: true,
};

let current: DiagnosticSettings = { ...DEFAULT_SETTINGS };

/**
 * 更新诊断开关。配置缺失或格式不正确时恢复默认全开，
 * 单项只认显式 `false` 关闭，避免客户端未返回该字段时误关。
 */
export function updateDiagnosticSettings(value: unknown): void {
	if (!value || typeof value !== 'object') {
		current = { ...DEFAULT_SETTINGS };
		return;
	}
	const settings = value as Record<string, unknown>;
	current = {
		script: settings.script !== false,
		template: settings.template !== false,
		style: settings.style !== false,
	};
}

export function isDiagnosticEnabled(kind: keyof DiagnosticSettings): boolean {
	return current[kind];
}
