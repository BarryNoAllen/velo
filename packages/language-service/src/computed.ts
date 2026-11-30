import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { CompletionItemKind, DiagnosticSeverity, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';
import { findMatching, splitEntries, skipString } from './propsDiagnostic';

/** computed 配置对象的范围 */
interface ComputedBlock {
	/** `{` 或 `[` 的偏移 */
	start: number;
	/** 配对结束符偏移 */
	end: number;
	isObject: boolean;
}

/**
 * 计算属性书写格式：
 * - `computed` 必须是对象；
 * - 每个计算属性可以写成 getter 方法，或 `{ get() {}, set(value) {} }` 配置对象；
 * - 配置对象只支持 get / set，且都必须是函数；
 * - 在 `name: {` 内提供 get / set 补全。
 */
export function createComputedPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-computed',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
			completionProvider: {},
		},
		create() {
			return {
				// 与 HTML / TS 服务的补全并列返回
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					if (!isScript(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const computed = findComputed(text);
					if (!computed || !computed.isObject) {
						return undefined;
					}
					const offset = document.offsetAt(position);
					const config = configObjectAt(text, computed, offset);
					if (!config) {
						return undefined;
					}
					const inner = text.slice(config.start + 1, offset);
					if (braceDepth(inner) > 0) {
						return undefined;
					}
					const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
					const linePrefix = text.slice(lineStart, offset);
					if (linePrefix.includes(':') || linePrefix.includes(';')) {
						return undefined;
					}
					const prefix = /[A-Za-z]*$/.exec(linePrefix)?.[0] ?? '';
					const prefixStart = offset - prefix.length;
					const items = [
						{ name: 'get', snippet: 'get() {\n\t$0\n}' },
						{ name: 'set', snippet: 'set(value) {\n\t$0\n}' },
					]
						.filter(item => !prefix || item.name.startsWith(prefix))
						.map(item => ({
							label: item.name,
							kind: CompletionItemKind.Method,
							detail: '计算属性',
							filterText: item.name,
							sortText: '0_' + item.name,
							documentation: {
								kind: MarkupKind.Markdown,
								value:
									item.name === 'get'
										? '计算属性的 getter，返回计算后的值。'
										: '计算属性的 setter，参数为新值。',
							},
							textEdit: {
								range: {
									start: document.positionAt(prefixStart),
									end: document.positionAt(offset),
								},
								newText: item.snippet,
							},
							insertTextFormat: InsertTextFormat.Snippet,
						}));
					return items.length ? { isIncomplete: false, items } : undefined;
				},

				provideDiagnostics(document) {
					if (!isScript(document.languageId) || !isDiagnosticEnabled('script')) {
						return undefined;
					}
					const text = document.getText();
					const computed = findComputed(text);
					if (!computed) {
						return undefined;
					}
					const diagnostics: Diagnostic[] = [];
					if (!computed.isObject) {
						diagnostics.push(
							diagnostic(document, computed.start, computed.end + 1, 'computed must be an object.')
						);
						return diagnostics;
					}
					for (const entry of splitEntries(text, computed.start, computed.end)) {
						if (!entry.key) {
							continue;
						}
						const value = text.slice(entry.valueStart, entry.valueEnd).trim();
						if (entry.method) {
							continue;
						}
						if (value.startsWith('{')) {
							const close = findMatching(text, entry.valueStart);
							if (close < 0) {
								continue;
							}
							for (const item of splitEntries(text, entry.valueStart, close)) {
								if (!item.key) {
									continue;
								}
								if (item.key !== 'get' && item.key !== 'set') {
									diagnostics.push(
										diagnostic(
											document,
											item.keyStart,
											item.keyStart + item.key.length,
											`Computed config of '${entry.key}' only supports get and set.`
										)
									);
									continue;
								}
								if (!isFunctionValue(text, item)) {
									diagnostics.push(
										diagnostic(
											document,
											item.valueStart,
											item.valueEnd,
											`Computed '${entry.key}'.${item.key} must be a function.`
										)
									);
								}
							}
							continue;
						}
						if (/^(function\b|async\b)/.test(value) || value.includes('=>')) {
							continue;
						}
						diagnostics.push(
							diagnostic(
								document,
								entry.valueStart,
								entry.valueEnd,
								`Computed property '${entry.key}' must be a function or an object with get/set.`
							)
						);
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

function isScript(languageId: string): boolean {
	return languageId === 'javascript' || languageId === 'typescript';
}

function isFunctionValue(text: string, entry: { valueStart: number; valueEnd: number; method: boolean }): boolean {
	if (entry.method) {
		return true;
	}
	const value = text.slice(entry.valueStart, entry.valueEnd).trim();
	return /^(function\b|async\b)/.test(value) || value.includes('=>');
}

/** 定位 `export default` 里的 computed 区块 */
function findComputed(text: string): ComputedBlock | undefined {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const pattern = /\bcomputed\s*:\s*/g;
	pattern.lastIndex = exportIndex;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const start = match.index + match[0].length;
		const char = text[start];
		if (char !== '{' && char !== '[') {
			continue;
		}
		const end = findMatching(text, start);
		if (end < 0) {
			continue;
		}
		return { start, end, isObject: char === '{' };
	}
	return undefined;
}

/** 光标所在的 `name: { ... }` 配置对象 */
function configObjectAt(
	text: string,
	computed: ComputedBlock,
	offset: number
): { start: number; end: number } | undefined {
	for (const entry of splitEntries(text, computed.start, computed.end)) {
		if (text[entry.valueStart] !== '{') {
			continue;
		}
		const end = findMatching(text, entry.valueStart);
		if (end >= 0 && offset > entry.valueStart && offset <= end) {
			return { start: entry.valueStart, end };
		}
	}
	return undefined;
}

/** 统计 `{` 深度，用于判断光标是否仍在配置对象顶层 */
function braceDepth(text: string): number {
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '{') {
			depth++;
		} else if (char === '}') {
			depth--;
		}
	}
	return depth;
}

function diagnostic(
	document: { positionAt(offset: number): { line: number; character: number } },
	start: number,
	end: number,
	message: string
): Diagnostic {
	return {
		range: { start: document.positionAt(start), end: document.positionAt(end) },
		message,
		severity: DiagnosticSeverity.Warning,
		source: 'velo-quickapp',
	};
}
