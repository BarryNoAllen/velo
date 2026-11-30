import type { LanguageServicePlugin } from '@volar/language-service';
import type { CodeAction, Diagnostic } from 'vscode-languageserver-types';
import { CodeActionKind, DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as path from 'node:path';
import { parseUxBlocks } from '@velo/language-core';
import { commonData, componentMap } from './data';
import { parseTemplateTags } from './templateText';
import { offsetToPosition } from './templateText';
import { getImportedComponentFields } from './customComponent';
import { extractComponentFields } from './templateExpression';
import { findMatching, splitEntries } from './propsDiagnostic';
import { isDiagnosticEnabled } from './config';

/** 结构化标签不参与事件处理器校验 */
const STRUCTURAL_TAGS = new Set(['block', 'slot', 'import', 'template', 'script', 'style']);

/** 事件属性值只接受裸方法名 */
const HANDLER_NAME = /^[A-Za-z_$][\w$]*$/;

/** 以 on 开头但并非事件的属性，避免事件名校验误报 */
const NON_EVENT_ON_ATTRIBUTES = new Set(['once', 'only-child', 'on']);

/**
 * 模板事件处理器诊断：`@click="foo"` / `onclick="foo"` 的值
 * 必须是当前组件中已声明的方法，否则提示并可快速修复创建方法。
 * 动态表达式、调用表达式与事件修饰符不做静态校验。
 */
export function createEventHandlerPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-event-handler',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
			codeActionProvider: {
				codeActionKinds: [CodeActionKind.QuickFix],
			},
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embedded = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				return decoded ? decoded[0] : embedded;
			};

			const readRootText = (documentUri: string): string | undefined => {
				const script = context.language.scripts.get(resolveRootUri(documentUri));
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			/** 导入组件：标签名 -> 已知事件属性名（小写） */
			const getImportedEvents = (documentUri: string): Map<string, Set<string>> => {
				const result = new Map<string, Set<string>>();
				const rootText = readRootText(documentUri);
				if (!rootText) {
					return result;
				}
				const baseDir = path.dirname(resolveRootUri(documentUri).fsPath);
				for (const [name, fields] of getImportedComponentFields(rootText, baseDir)) {
					const events = new Set<string>();
					for (const field of fields) {
						if (field.startsWith('@')) {
							events.add(field.slice(1).toLowerCase());
						} else if (/^on/i.test(field)) {
							events.add(field.slice(2).toLowerCase());
						}
					}
					result.set(name, events);
					result.set(name.toLowerCase(), events);
				}
				return result;
			};

			const knownEventsFor = (
				tagName: string,
				importedEvents: Map<string, Set<string>>
			): Set<string> => {
				const events = new Set(commonData.events.map(event => event.name.toLowerCase()));
				const component = componentMap.get(tagName.toLowerCase());
				for (const event of component?.events ?? []) {
					events.add(event.name.toLowerCase());
				}
				for (const name of importedEvents.get(tagName) ?? importedEvents.get(tagName.toLowerCase()) ?? []) {
					events.add(name);
				}
				return events;
			};

			/** 标签已知属性名（用于区分 on* 属性与事件） */
			const knownAttributesFor = (tagName: string): Set<string> => {
				const names = new Set(commonData.attributes.map(attr => attr.name.toLowerCase()));
				const component = componentMap.get(tagName.toLowerCase());
				for (const attr of component?.attributes ?? []) {
					names.add(attr.name.toLowerCase());
				}
				return names;
			};

			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const tags = parseTemplateTags(text);
					if (!tags.length) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const handlers = collectHandlerNames(rootText);
					// 没有 script 时无法判断处理器是否存在，跳过以免误报
					if (!handlers) {
						return undefined;
					}
					const importedEvents = getImportedEvents(document.uri);
					const diagnostics: Diagnostic[] = [];
					for (const tag of tags) {
						if (tag.closing || STRUCTURAL_TAGS.has(tag.name.toLowerCase())) {
							continue;
						}
						const known = knownEventsFor(tag.name, importedEvents);
						const knownAttributes = knownAttributesFor(tag.name);
						for (const attr of tag.attributes) {
							if (attr.valueStart === undefined) {
								continue;
							}
							const rawEventValue = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart);
							const eventName = eventNameOf(attr.name, knownAttributes);
							if (eventName && !rawEventValue.includes('{{') && !known.has(eventName)) {
								diagnostics.push({
									range: {
										start: document.positionAt(attr.start),
										end: document.positionAt(attr.end),
									},
									message: `Event '${eventName}' is not supported by <${tag.name}>.`,
									severity: DiagnosticSeverity.Warning,
									source: 'velo-quickapp',
								});
							}
							if (!isEventAttribute(attr.name, known)) {
								continue;
							}
							const raw = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart);
							const name = raw.trim();
							if (!HANDLER_NAME.test(name) || handlers.has(name)) {
								continue;
							}
							const leading = raw.length - raw.trimStart().length;
							const start = attr.valueStart + leading;
							diagnostics.push({
								range: {
									start: document.positionAt(start),
									end: document.positionAt(start + name.length),
								},
								message: `Event handler '${name}' is not defined in 'methods'.`,
								severity: DiagnosticSeverity.Error,
								source: 'velo-quickapp',
							});
						}
					}
					return diagnostics.length ? diagnostics : undefined;
				},

				provideCodeActions(document, range) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const startOffset = document.offsetAt(range.start);
					const endOffset = document.offsetAt(range.end);
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const handlers = collectHandlerNames(rootText);
					if (!handlers) {
						return undefined;
					}
					const importedEvents = getImportedEvents(document.uri);
					for (const tag of parseTemplateTags(text)) {
						if (tag.closing || STRUCTURAL_TAGS.has(tag.name.toLowerCase())) {
							continue;
						}
						const known = knownEventsFor(tag.name, importedEvents);
						for (const attr of tag.attributes) {
							if (attr.valueStart === undefined) {
								continue;
							}
							const valueEnd = attr.valueEnd ?? attr.valueStart;
							if (endOffset < attr.valueStart || startOffset > valueEnd) {
								continue;
							}
							if (!isEventAttribute(attr.name, known)) {
								continue;
							}
							const raw = text.slice(attr.valueStart, valueEnd);
							const name = raw.trim();
							if (!HANDLER_NAME.test(name) || handlers.has(name)) {
								continue;
							}
							const insertion = findMethodsInsertion(rootText, name);
							if (!insertion) {
								return undefined;
							}
							const position = offsetToPosition(rootText, insertion.offset);
							return [
								{
									title: `Declare method '${name}'`,
									kind: CodeActionKind.QuickFix,
									edit: {
										changes: {
											[resolveRootUri(document.uri).toString()]: [
												{
													range: { start: position, end: position },
													newText: insertion.text,
												},
											],
										},
									},
								},
							] as CodeAction[];
						}
					}
					return undefined;
				},
			};
		},
	};
}

/**
 * 提取事件属性中的事件名：
 * `@x` 始终视为事件；`onx` 仅在不是已知属性时视为事件（避免 once 等误判）。
 */
function eventNameOf(name: string, knownAttributes: Set<string>): string | undefined {
	const base = name.toLowerCase().split('.')[0];
	if (base.startsWith('@')) {
		return base.length > 1 ? base.slice(1) : undefined;
	}
	if (base.startsWith('on') && base.length > 2 && !knownAttributes.has(base) && !NON_EVENT_ON_ATTRIBUTES.has(base)) {
		return base.slice(2);
	}
	return undefined;
}

/** 事件属性名：返回事件名，非事件属性返回 undefined */
function isEventAttribute(name: string, known: Set<string>): boolean {
	// 去掉 `.stop` 等修饰符后再判断
	const base = name.toLowerCase().split('.')[0];
	if (base.startsWith('@')) {
		return base.length > 1;
	}
	if (base.startsWith('on') && base.length > 2) {
		return known.has(base.slice(2));
	}
	return false;
}

/**
 * 收集可作为事件处理器的名称：
 * `methods` 等区块字段 + `export default` 顶层成员（生命周期方法等）。
 * 没有 script 区块时返回 undefined。
 */
function collectHandlerNames(rootText: string): Set<string> | undefined {
	const scriptBlock = parseUxBlocks(rootText).find(block => block.tag === 'script');
	if (!scriptBlock) {
		return undefined;
	}
	const code = rootText.slice(scriptBlock.contentStart, scriptBlock.contentEnd);
	const exportIndex = code.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const open = code.indexOf('{', exportIndex);
	if (open < 0) {
		return undefined;
	}
	const close = findMatching(code, open);
	if (close < 0) {
		return undefined;
	}
	const names = new Set(extractComponentFields(rootText).map(field => field.name));
	for (const entry of splitEntries(code, open, close)) {
		if (entry.key) {
			names.add(entry.key);
		}
	}
	return names;
}

/** 计算在 methods 区块中插入方法声明的偏移与文本 */
function findMethodsInsertion(rootText: string, name: string): { offset: number; text: string } | undefined {
	const scriptBlock = parseUxBlocks(rootText).find(block => block.tag === 'script');
	if (!scriptBlock) {
		return undefined;
	}
	const code = rootText.slice(scriptBlock.contentStart, scriptBlock.contentEnd);
	const exportIndex = code.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const componentOpen = code.indexOf('{', exportIndex);
	if (componentOpen < 0) {
		return undefined;
	}

	const pattern = /\bmethods\s*:\s*\{/g;
	pattern.lastIndex = exportIndex;
	const match = pattern.exec(code);
	if (match) {
		const open = match.index + match[0].length - 1;
		return {
			offset: scriptBlock.contentStart + open + 1,
			text: `\n    ${name}() {}\n`,
		};
	}
	return {
		offset: scriptBlock.contentStart + componentOpen + 1,
		text: `\n  methods: {\n    ${name}() {}\n  },\n`,
	};
}
