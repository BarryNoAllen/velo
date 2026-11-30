import { forEachEmbeddedCode, type LanguagePlugin, type VirtualCode } from '@volar/language-core';
import type * as ts from 'typescript';
import type { URI } from 'vscode-uri';
import { LANGUAGE_ID, UxVirtualCode } from './virtualCode';

// 引入 @volar/typescript 的类型增强（LanguagePlugin.typescript）
import type {} from '@volar/typescript';

export * from './parse';
export * from './scriptTypeInjection';
export * from './virtualCode';

const UX_EXTENSION = '.ux';

/** 与 ts.ScriptKind 一致的数值常量，避免运行时依赖 TypeScript */
const SCRIPT_KIND_JS = 1 as ts.ScriptKind;
const SCRIPT_KIND_TS = 3 as ts.ScriptKind;
const SCRIPT_KIND_DEFERRED = 7 as ts.ScriptKind;

/**
 * 创建快应用 `.ux` 语言插件。
 *
 * 与 Vue 的 `createVueLanguagePlugin` 一致，插件负责：
 * - 声明 `.ux` 对应的 languageId
 * - 生成虚拟代码（template / style / script）
 * - 告诉 TypeScript 如何找到可类型检查的服务脚本
 */
export function createUxLanguagePlugin(): LanguagePlugin<URI> {
	return {
		getLanguageId(scriptId) {
			return isUxFile(scriptId) ? LANGUAGE_ID : undefined;
		},
		createVirtualCode(_scriptId, languageId, snapshot) {
			if (languageId !== LANGUAGE_ID) {
				return undefined;
			}
			return new UxVirtualCode(snapshot);
		},
		updateVirtualCode(_scriptId, _virtualCode, snapshot) {
			// 基础实现：整体重建虚拟代码。后续可按区块做增量更新。
			return new UxVirtualCode(snapshot);
		},
		typescript: {
			extraFileExtensions: [
				{
					extension: UX_EXTENSION.slice(1),
					isMixedContent: true,
					scriptKind: SCRIPT_KIND_DEFERRED,
				},
			],
			getServiceScript(root: VirtualCode) {
				for (const code of forEachEmbeddedCode(root)) {
					if (code.languageId === 'javascript' || code.languageId === 'typescript') {
						const isTs = code.languageId === 'typescript';
						return {
							code,
							extension: isTs ? '.ts' : '.js',
							scriptKind: isTs ? SCRIPT_KIND_TS : SCRIPT_KIND_JS,
						};
					}
				}
				return undefined;
			},
		},
	};
}

function isUxFile(scriptId: URI): boolean {
	return scriptId.path.toLowerCase().endsWith(UX_EXTENSION);
}
