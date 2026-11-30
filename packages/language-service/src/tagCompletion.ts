import type { LanguageServicePlugin } from '@volar/language-service';
import { CompletionItemKind, InsertTextFormat } from 'vscode-languageserver-types';
import { componentMap } from './data';

/**
 * 给 HTML 服务的标签补全补上闭合并插入闭合标签。
 * 上游只插入标签名（如 `div`），这里改为 `div>$0</div>`，
 * 使 `<d` 补全后得到 `<div>|</div>`。
 */
export function withTagAutoClose(plugin: LanguageServicePlugin): LanguageServicePlugin {
	const create = plugin.create;
	plugin.create = context => {
		const service = create(context);
		const provideCompletionItems = service.provideCompletionItems;
		if (!provideCompletionItems) {
			return service;
		}

		service.provideCompletionItems = async (...args) => {
			const result = await provideCompletionItems(...args);
			const items = Array.isArray(result) ? result : result?.items;
			if (items) {
				for (const item of items) {
					const edit = item.textEdit;
					if (!edit || !('newText' in edit)) {
						continue;
					}
					// 标签补全的特征：纯属性类型 + 替换文本恰好是标签名
					if (item.kind !== CompletionItemKind.Property || edit.newText !== item.label) {
						continue;
					}
					if (!componentMap.has(item.label)) {
						continue;
					}
					edit.newText = `${item.label}>$0</${item.label}>`;
					item.insertTextFormat = InsertTextFormat.Snippet;
				}
			}
			return result;
		};

		return service;
	};
	return plugin;
}
