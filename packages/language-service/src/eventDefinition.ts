import type { LanguageServicePlugin } from '@volar/language-service';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { findAttributeValueContext, offsetToPosition } from './templateText';

/**
 * 事件跳转：`@click="onTap"` / `onclick="onTap"` 的处理器名跳转到 script 中的方法定义。
 */
export function createEventDefinitionPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-event-definition',
		capabilities: {
			definitionProvider: true,
		},
		create(context) {
			return {
				provideDefinition(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const attr = findAttributeValueContext(text, offset);
					if (!attr) {
						return undefined;
					}
					if (!attr.attrName.startsWith('@') && !/^on[a-z]/i.test(attr.attrName)) {
						return undefined;
					}

					const rawValue = text.slice(attr.valueStart, attr.valueEnd).trim();
					const name = /^[A-Za-z_$][\w$]*/.exec(rawValue)?.[0];
					if (!name) {
						return undefined;
					}

					const embedded = URI.parse(document.uri);
					const decoded = context.decodeEmbeddedDocumentUri(embedded);
					const rootUri = decoded ? decoded[0] : embedded;
					const script = context.language.scripts.get(rootUri);
					if (!script) {
						return undefined;
					}
					const rootText = script.snapshot.getText(0, script.snapshot.getLength());
					const scriptBlock = parseUxBlocks(rootText).find(block => block.tag === 'script');
					if (!scriptBlock) {
						return undefined;
					}
					const code = rootText.slice(scriptBlock.contentStart, scriptBlock.contentEnd);

					// 优先在 methods 区块内查找，找不到时全局兜底
					const methodsIndex = code.search(/\bmethods\b\s*[:{]/);
					const searchStart = methodsIndex >= 0 ? methodsIndex : 0;
					const escaped = escapeRegExp(name);
					const defRe = new RegExp(`(^|[^\\w$.])(${escaped})\\s*[:(]`, 'g');
					let match: RegExpExecArray | null;
					let found = -1;
					while ((match = defRe.exec(code))) {
						const index = match.index + match[0].indexOf(match[2]);
						if (index >= searchStart) {
							found = index;
							break;
						}
					}
					if (found < 0) {
						return undefined;
					}

					const absOffset = scriptBlock.contentStart + found;
					const range = {
						start: offsetToPosition(rootText, absOffset),
						end: offsetToPosition(rootText, absOffset + name.length),
					};
					return [
						{
							targetUri: rootUri.toString(),
							targetRange: range,
							targetSelectionRange: range,
						},
					];
				},
			};
		},
	};
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
