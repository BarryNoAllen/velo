import type { LanguageServicePlugin } from '@volar/language-service';
import type { InlayHint } from 'vscode-languageserver-types';
import { InlayHintKind } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { findComponentObject, inferValueType } from '@velo/language-core';
import { findMatching, splitEntries } from './propsDiagnostic';

/** 需要展示类型提示的状态区块 */
const STATE_SECTIONS = new Set(['data', 'public', 'protected', 'private']);

/**
 * 状态字段值后的类型内联提示：
 * `title: 'hello'` 后展示 `: string`，便于观察推断结果。
 * 仅处理 javascript 虚拟文档，typescript 由 TypeScript 自身提供类型信息。
 */
export function createInlayHintsPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-inlay-hints',
		capabilities: {
			inlayHintProvider: {
				resolveProvider: false,
			},
		},
		create(context) {
			const isVirtualScript = (document: { languageId: string; uri: string }) => {
				if (document.languageId !== 'javascript' && document.languageId !== 'typescript') {
					return false;
				}
				return context.decodeEmbeddedDocumentUri(URI.parse(document.uri)) !== undefined;
			};

			return {
				provideInlayHints(document, range) {
					if (document.languageId !== 'javascript' || !isVirtualScript(document)) {
						return undefined;
					}
					const text = document.getText();
					const root = findComponentObject(text);
					if (!root) {
						return undefined;
					}
					const startOffset = document.offsetAt(range.start);
					const endOffset = document.offsetAt(range.end);
					const hints: InlayHint[] = [];
					for (const section of splitEntries(text, root.open, root.close)) {
						if (!STATE_SECTIONS.has(section.key) || section.valueStart === undefined) {
							continue;
						}
						if (text[section.valueStart] !== '{') {
							continue;
						}
						const close = findMatching(text, section.valueStart);
						if (close < 0) {
							continue;
						}
						for (const entry of splitEntries(text, section.valueStart, close)) {
							if (!entry.key || entry.method || entry.valueStart === undefined) {
								continue;
							}
							const valueEnd = entry.valueEnd ?? entry.valueStart;
							if (valueEnd < startOffset || valueEnd > endOffset) {
								continue;
							}
							const type = inferValueType(text.slice(entry.valueStart, valueEnd));
							if (!type || type === 'any') {
								continue;
							}
							hints.push({
								position: document.positionAt(valueEnd),
								label: `: ${type}`,
								kind: InlayHintKind.Type,
								paddingLeft: false,
							});
						}
					}
					return hints.length ? hints : undefined;
				},
			};
		},
	};
}
