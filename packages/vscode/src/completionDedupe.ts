/**
 * 补全项中本扩展关心字段的最小子集，便于脱离 vscode 运行时验证去重逻辑。
 */
export interface CompletionLike {
	label: string | { label: string };
	kind?: number;
	sortText?: string;
	insertTextFormat?: number;
}

/** vscode.CompletionItemInsertTextFormat.Snippet */
const SNIPPET_FORMAT = 2;

/** vscode.CompletionItemKind.Text */
const TEXT_KIND = 18;

/** 快应用补全项统一使用 0_/1_/0~ 作为 sortText 前缀，用于和其它语言服务的结果区分 */
function isQuickAppItem(item: CompletionLike): boolean {
	const sortText = item.sortText;
	return typeof sortText === 'string'
		&& (sortText.startsWith('0_') || sortText.startsWith('1_') || sortText.startsWith('0~'));
}

/** 对象参数补全（success/fail 等钩子）使用 0~ 前缀单独标记 */
function isObjectParamItem(item: CompletionLike): boolean {
	return typeof item.sortText === 'string' && item.sortText.startsWith('0~');
}

function labelText(label: CompletionLike['label']): string {
	return typeof label === 'string' ? label : label.label;
}

/**
 * 去掉与快应用片段补全同名的其它服务补全项。
 *
 * TypeScript 会在 `this.` 上返回基于词频的兜底补全（例如文件里已出现过的 `$element`），
 * 与快应用插件的片段补全同名。VS Code 在模糊评分相同时按服务端返回顺序取默认项，
 * TypeScript 的普通项排在前面，导致选中后只插入 `$element`，没有 `('')`。
 */
export function dedupeQuickAppCompletions<T extends CompletionLike>(items: T[]): T[] {
	const snippetLabels = new Set<string>();
	for (const item of items) {
		if (isQuickAppItem(item) && item.insertTextFormat === SNIPPET_FORMAT) {
			snippetLabels.add(labelText(item.label));
		}
	}
	if (snippetLabels.size === 0) {
		return items;
	}
	return items.filter(item => isQuickAppItem(item) || !snippetLabels.has(labelText(item.label)));
}

/**
 * 移除其它语言服务返回的单词兜底补全（abc 图标，CompletionItemKind.Text）。
 *
 * TypeScript 在 JS 中会把文件里出现过的标识符（模板 id、变量名等）作为 kind=Text、
 * sortText 为空的补全返回，空 sortText 会排在快应用 `0_` 前缀项之前，导致 abc 项靠前。
 * 快应用自身的补全不使用 Text 类型，因此直接丢弃这类项。
 */
export function dropWordCompletions<T extends CompletionLike>(items: T[]): T[] {
	return items.filter(item => isQuickAppItem(item) || item.kind !== TEXT_KIND);
}

/**
 * 对象参数（success/fail/complete 等钩子）位置只保留快应用项。
 *
 * 快应用的对象参数补全使用 `0~` 作为 sortText 前缀；该位置 TypeScript 会返回
 * 大量 DOM 全局（Array、AudioContext…）与单词提示，属于噪音，全部隐藏。
 */
export function restrictObjectParamCompletions<T extends CompletionLike>(items: T[]): T[] {
	return items.some(isObjectParamItem) ? items.filter(isObjectParamItem) : items;
}
