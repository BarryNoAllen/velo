import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem, LocationLink } from 'vscode-languageserver-types';
import { CompletionItemKind, InsertTextFormat, Location, MarkupKind, TextEdit } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { componentMap, commonData } from './data';
import type { MethodData, MethodParamData } from './data';
import type { ComponentField } from './templateExpression';
import { extractComponentFields, collectFieldOccurrences } from './templateExpression';
import { offsetToPosition, parseTemplateTags } from './templateText';
import { findMatchingBrace, findMatchingParen, skipString } from './scan';
import { APP_APIS, EVENT_OBJECT_APIS, PAGE_APIS, PAGE_METHOD_PARAMS } from './scriptData';
import type { ScriptEntry } from './scriptData';
import { getInstanceApis, getLifecycleMethods } from './customData';

/** 当前光标所处的成员访问上下文 */
interface MemberContext {
	owner: 'this' | 'app' | 'page' | 'element';
	prefix: string;
	prefixStart: number;
	elementId?: string;
}

/** 当前光标所处的方法调用上下文 */
interface CallContext {
	owner: 'this' | 'app' | 'page' | 'element';
	methodName: string;
	openParen: number;
	elementId?: string;
}

const SECTION_LABELS: Record<string, string> = {
	data: 'data',
	public: 'public',
	private: 'private',
	props: 'props',
	computed: 'computed',
	methods: '方法',
};

/** 不能作为事件处理函数声明的关键字 */
const CONTROL_KEYWORDS = new Set([
	'if',
	'for',
	'while',
	'switch',
	'catch',
	'function',
	'return',
	'typeof',
	'new',
	'do',
	'else',
	'try',
	'with',
]);

/**
 * `<script>` 能力：
 * - `this.` 后补全组件字段与快应用实例 API；
 * - `this.$app.` / `this.$page.` 补全对应成员；
 * - `this.$element('id').` 补全组件方法；`$element('` 补全模板中的 id；
 * - `this.$element(...)` / `this.$page.xxx(...)` 等调用给出签名提示；
 * - `export default {` 顶层补全页面生命周期方法；
 * - 支持字段的 hover 与定义跳转。
 * 仅在 `.ux` 内嵌的 javascript / typescript 虚拟文档中生效。
 */
export function createScriptApiPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-script-api',
		capabilities: {
			completionProvider: {
				// 触发字符必须声明，否则 Volar 在输入 . " ' ( 时会跳过本插件
				triggerCharacters: ['.', '"', "'", '('],
			},
			hoverProvider: true,
			definitionProvider: true,
			referencesProvider: true,
			renameProvider: {},
			signatureHelpProvider: {
				triggerCharacters: ['('],
				retriggerCharacters: [','],
			},
		},
		create(context) {
			const resolveScriptDocument = (document: { languageId: string; uri: string }) => {
				if (document.languageId !== 'javascript' && document.languageId !== 'typescript') {
					return undefined;
				}
				const embedded = URI.parse(document.uri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				if (!decoded) {
					return undefined;
				}
				const rootUri = decoded[0];
				const script = context.language.scripts.get(rootUri);
				if (!script) {
					return undefined;
				}
				const rootText = script.snapshot.getText(0, script.snapshot.getLength());
				return { rootUri, rootText };
			};

			return {
				// 必须标记为 additional：否则 Volar 会把它当成当前文档的主补全插件，
				// 后续 TypeScript 插件的同名请求会被跳过，导致丢失 TS 补全。
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);

					const elementArgument = elementArgumentContext(text, offset);
					if (elementArgument) {
						return completeElementIds(
							document,
							text,
							resolved.rootText,
							offset,
							elementArgument.prefixStart,
							elementArgument.prefix,
							elementArgument.quote
						);
					}

					const member = memberContext(text, offset);
					if (member) {
						return completeMember(document, resolved.rootText, offset, member);
					}

					const objectArgument = objectArgumentContext(text, offset);
					if (objectArgument) {
						return completeObjectArgument(document, resolved.rootText, offset, objectArgument);
					}

					const eventAccess = eventObjectAccess(text, offset, resolved.rootText);
					if (eventAccess) {
						return completeEventObject(document, offset, eventAccess.prefixStart, eventAccess.prefix);
					}

					if (inComponentObjectTopLevel(text, offset)) {
						return completeComponentTopLevel(document, text, offset, resolved.rootUri);
					}
					return undefined;
				},

				provideSignatureHelp(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const call = callContext(text, offset);
					if (!call) {
						return undefined;
					}
					const info = signatureInfo(resolved.rootText, call);
					if (!info) {
						return undefined;
					}
					return {
						signatures: [
							{
								label: info.label,
								documentation: {
									kind: MarkupKind.Markdown,
									value: info.markdown,
								},
								parameters: info.params.map(label => ({ label })),
							},
						],
						activeSignature: 0,
						activeParameter: info.params.length
							? Math.min(activeParameterIndex(text, call.openParen, offset), info.params.length - 1)
							: undefined,
					};
				},

				provideHover(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const word = wordAt(text, offset);
					if (!word.name) {
						return undefined;
					}
					const before = text.slice(0, word.start).replace(/\s+$/, '');

					if (/this\s*\.\s*$/.test(before)) {
						const field = extractComponentFields(resolved.rootText).find(item => item.name === word.name);
						if (field) {
							const sectionLabel = SECTION_LABELS[field.section] ?? field.section;
							return hoverMarkdown(`**${field.name}** · 来自组件 \`${sectionLabel}\``);
						}
						const api = getInstanceApis().find(item => item.name === word.name);
						if (api) {
							return hoverMarkdown(apiMarkdown(api));
						}
					}
					if (/this\s*\.\s*\$app\s*\.\s*$/.test(before)) {
						const entry = APP_APIS.find(item => item.name === word.name);
						if (entry) {
							return hoverMarkdown(apiMarkdown(entry));
						}
					}
					if (/this\s*\.\s*\$page\s*\.\s*$/.test(before)) {
						const entry = PAGE_APIS.find(item => item.name === word.name);
						if (entry) {
							return hoverMarkdown(apiMarkdown(entry));
						}
					}
					const elementCall = /this\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*$/.exec(before);
					if (elementCall) {
						const method = elementMethods(resolved.rootText, elementCall[2]).find(item => item.name === word.name);
						if (method) {
							return hoverMarkdown(methodMarkdown(method));
						}
					}
					const eventReceiver = /([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(before);
					if (eventReceiver) {
						const eventParam = eventParamAt(text, word.start, resolved.rootText);
						if (eventParam === eventReceiver[1]) {
							const entry = EVENT_OBJECT_APIS.find(item => item.name === word.name);
							if (entry) {
								return hoverMarkdown(apiMarkdown(entry));
							}
						}
					}
					const lifecycle = lifecycleMethodsFor(resolved.rootUri).find(item => item.name === word.name);
					if (lifecycle && inComponentObjectTopLevel(text, word.start)) {
						return hoverMarkdown(apiMarkdown(lifecycle));
					}
					return undefined;
				},

				provideDefinition(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const word = wordAt(text, offset);
					if (!word.name) {
						return undefined;
					}
					const before = text.slice(0, word.start).replace(/\s+$/, '');
					// `this.$element('id').method` 跳转到模板中的 id
					const elementCall = /this\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*$/.exec(before);
					if (elementCall) {
						const method = elementMethods(resolved.rootText, elementCall[2]).find(item => item.name === word.name);
						const idOffset = templateIdOffset(resolved.rootText, elementCall[2]);
						if (!method || idOffset === undefined) {
							return undefined;
						}
						const range = {
							start: offsetToPosition(resolved.rootText, idOffset),
							end: offsetToPosition(resolved.rootText, idOffset + elementCall[2].length),
						};
						return [
							{
								targetUri: resolved.rootUri.toString(),
								targetRange: range,
								targetSelectionRange: range,
							} satisfies LocationLink,
						];
					}
					if (!/this\s*\.\s*$/.test(before)) {
						return undefined;
					}
					const field = extractComponentFields(resolved.rootText).find(item => item.name === word.name);
					if (!field) {
						return undefined;
					}
					const range = {
						start: offsetToPosition(resolved.rootText, field.offset),
						end: offsetToPosition(resolved.rootText, field.offset + word.name.length),
					};
					return [
						{
							targetUri: resolved.rootUri.toString(),
							targetRange: range,
							targetSelectionRange: range,
						} satisfies LocationLink,
					];
				},

				provideReferences(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved || document.languageId !== 'javascript') {
						return undefined;
					}
					const name = scriptThisFieldName(document.getText(), document.offsetAt(position));
					const field = name
						? extractComponentFields(resolved.rootText).find(item => item.name === name)
						: undefined;
					if (!name || !field) {
						return undefined;
					}
					const rootUri = resolved.rootUri.toString();
					return collectFieldOccurrences(resolved.rootText, name, field.offset).map(offset =>
						Location.create(rootUri, {
							start: offsetToPosition(resolved.rootText, offset),
							end: offsetToPosition(resolved.rootText, offset + name.length),
						})
					);
				},

				provideRenameRange(document, position) {
					const resolved = resolveScriptDocument(document);
					if (!resolved || document.languageId !== 'javascript') {
						return undefined;
					}
					const text = document.getText();
					const name = scriptThisFieldName(text, document.offsetAt(position));
					if (!name || !extractComponentFields(resolved.rootText).some(item => item.name === name)) {
						return undefined;
					}
					const word = wordAt(text, document.offsetAt(position));
					return {
						range: {
							start: document.positionAt(word.start),
							end: document.positionAt(word.end),
						},
						placeholder: name,
					};
				},

				provideRenameEdits(document, position, newName) {
					const resolved = resolveScriptDocument(document);
					if (!resolved || document.languageId !== 'javascript' || !/^[A-Za-z_$][\w$]*$/.test(newName)) {
						return undefined;
					}
					const name = scriptThisFieldName(document.getText(), document.offsetAt(position));
					const field = name
						? extractComponentFields(resolved.rootText).find(item => item.name === name)
						: undefined;
					if (!name || !field || name === newName) {
						return undefined;
					}
					const edits = collectFieldOccurrences(resolved.rootText, name, field.offset).map(offset =>
						TextEdit.replace(
							{
								start: offsetToPosition(resolved.rootText, offset),
								end: offsetToPosition(resolved.rootText, offset + name.length),
							},
							newName
						)
					);
					return { changes: { [resolved.rootUri.toString()]: edits } };
				},
			};
		},
	};
}

/** script 中 `this.name` 的字段名 */
function scriptThisFieldName(text: string, offset: number): string | undefined {
	const word = wordAt(text, offset);
	if (!word.name) {
		return undefined;
	}
	const before = text.slice(0, word.start).replace(/\s+$/, '');
	return /this\s*\.\s*$/.test(before) ? word.name : undefined;
}

/** `this.` / `this.$app.` / `this.$page.` / `this.$element('id').` 上下文 */
function memberContext(text: string, offset: number): MemberContext | undefined {
	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const before = text.slice(0, prefixStart).replace(/\s+$/, '');
	if (/this\s*\.\s*\$app\s*\.\s*$/.test(before)) {
		return { owner: 'app', prefix, prefixStart };
	}
	if (/this\s*\.\s*\$page\s*\.\s*$/.test(before)) {
		return { owner: 'page', prefix, prefixStart };
	}
	const elementCall = /this\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*$/.exec(before);
	if (elementCall) {
		return { owner: 'element', prefix, prefixStart, elementId: elementCall[2] };
	}
	if (/this\s*\.\s*$/.test(before)) {
		return { owner: 'this', prefix, prefixStart };
	}
	return undefined;
}

/** `this.$element('` 的参数补全上下文 */
function elementArgumentContext(
	text: string,
	offset: number
): { prefix: string; prefixStart: number; quote: string } | undefined {
	const before = text.slice(0, offset);
	const match = /this\s*\.\s*\$element\s*\(\s*(['"]?)([\w-]*)$/.exec(before);
	if (!match) {
		return undefined;
	}
	return { prefix: match[2], prefixStart: offset - match[2].length, quote: match[1] };
}

/** 光标所在方法调用的上下文：`this.$page.setTitleBar(`、`this.$element('id').scrollTo(` 等 */
function callContext(text: string, offset: number): CallContext | undefined {
	const openParen = findOpenParen(text, offset);
	if (openParen < 0) {
		return undefined;
	}
	return callContextAt(text, openParen);
}

/** 光标位于某个调用参数的对象字面量内，如 `this.$element('id').getBoundingClientRect({ | })` */
interface ObjectArgumentContext {
	call: CallContext;
	prefix: string;
	prefixStart: number;
}

function objectArgumentContext(text: string, offset: number): ObjectArgumentContext | undefined {
	const brace = findOpenBrace(text, offset);
	if (brace < 0) {
		return undefined;
	}
	let paren = brace - 1;
	while (paren >= 0 && /\s/.test(text[paren])) {
		paren--;
	}
	// 只处理直接作为调用参数的 `{ ... }`
	if (paren < 0 || text[paren] !== '(') {
		return undefined;
	}
	const call = callContextAt(text, paren);
	if (!call) {
		return undefined;
	}
	// 只在属性名位置补全：`{`、`,` 之后，或上一个属性结束后（容错缺少逗号）
	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	let prev = prefixStart - 1;
	while (prev >= 0 && /\s/.test(text[prev])) {
		prev--;
	}
	if (prev >= 0 && text[prev] !== '{' && text[prev] !== ',' && text[prev] !== '}') {
		return undefined;
	}
	return { call, prefix, prefixStart };
}

/** 从光标向前找到未闭合的 `{` */
function findOpenBrace(text: string, offset: number): number {
	let depth = 0;
	for (let i = offset - 1; i >= 0; i--) {
		const c = text[i];
		if (c === '}') {
			depth++;
		} else if (c === '{') {
			if (depth === 0) {
				return i;
			}
			depth--;
		}
	}
	return -1;
}

/** 根据给定 `(` 解析调用上下文 */
function callContextAt(text: string, openParen: number): CallContext | undefined {
	let end = openParen;
	while (end > 0 && /\s/.test(text[end - 1])) {
		end--;
	}
	let start = end;
	while (start > 0 && /[\w$]/.test(text[start - 1])) {
		start--;
	}
	const methodName = text.slice(start, end);
	if (!methodName) {
		return undefined;
	}
	const before = text.slice(0, start).replace(/\s+$/, '');
	if (/this\s*\.\s*\$app\s*\.\s*$/.test(before)) {
		return { owner: 'app', methodName, openParen };
	}
	if (/this\s*\.\s*\$page\s*\.\s*$/.test(before)) {
		return { owner: 'page', methodName, openParen };
	}
	const elementCall = /this\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*$/.exec(before);
	if (elementCall) {
		return { owner: 'element', methodName, openParen, elementId: elementCall[2] };
	}
	if (/this\s*\.\s*$/.test(before)) {
		return { owner: 'this', methodName, openParen };
	}
	return undefined;
}

/** 从光标向前找到当前调用的 `(` */
function findOpenParen(text: string, offset: number): number {
	let depth = 0;
	for (let i = offset - 1; i >= 0; i--) {
		const c = text[i];
		if (c === ')') {
			depth++;
		} else if (c === '(') {
			if (depth === 0) {
				return i;
			}
			depth--;
		} else if (depth === 0 && (c === ';' || c === '{' || c === '}')) {
			return -1;
		}
	}
	return -1;
}

/** 当前处于第几个参数（按调用括号内的逗号计数） */
function activeParameterIndex(text: string, openParen: number, offset: number): number {
	let depth = 0;
	let index = 0;
	for (let i = openParen + 1; i < offset; i++) {
		const c = text[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (c === '(' || c === '[' || c === '{') {
			depth++;
		} else if (c === ')' || c === ']' || c === '}') {
			depth = Math.max(0, depth - 1);
		} else if (c === ',' && depth === 0) {
			index++;
		}
	}
	return index;
}

/** 调用的签名信息，用于签名提示 */
interface SignatureInfo {
	label: string;
	params: string[];
	markdown: string;
}

function signatureInfo(rootText: string, call: CallContext): SignatureInfo | undefined {
	if (call.owner === 'element') {
		const method = elementMethods(rootText, call.elementId ?? '').find(item => item.name === call.methodName);
		if (!method) {
			return undefined;
		}
		const params = (method.params ?? []).map(
			param => `${param.name}${param.optional ? '?' : ''}${param.type ? `: ${param.type}` : ''}`
		);
		return {
			label: `${method.name}(${params.join(', ')})`,
			params,
			markdown: methodMarkdown(method),
		};
	}
	const entries = call.owner === 'this' ? getInstanceApis() : call.owner === 'app' ? APP_APIS : PAGE_APIS;
	const entry = entries.find(item => item.name === call.methodName && item.kind === 'method');
	if (!entry) {
		if (call.owner === 'this') {
			const method = extractComponentFields(rootText).find(
				field => field.isMethod && field.name === call.methodName
			);
			if (method) {
				const label = userMethodSignature(rootText, method);
				return {
					label,
					params: splitParams(label),
					markdown: `**${label}** · 来自组件 \`方法\``,
				};
			}
		}
		return undefined;
	}
	const label = entry.signature ?? `${entry.name}()`;
	return { label, params: splitParams(label), markdown: apiMarkdown(entry) };
}

/** 从组件方法声明中提取签名文本，用于用户方法调用提示 */
function userMethodSignature(rootText: string, method: ComponentField): string {
	const open = rootText.indexOf('(', method.offset + method.name.length);
	if (open < 0) {
		return `${method.name}()`;
	}
	const close = findMatchingParen(rootText, open);
	if (close < 0) {
		return `${method.name}()`;
	}
	return `${method.name}(${splitParamList(rootText.slice(open + 1, close)).join(', ')})`;
}

/** 按顶层逗号拆分参数列表，忽略默认值中的逗号 */
function splitParamList(text: string): string[] {
	const params: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipQuoted(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			depth--;
		} else if (char === ',' && depth === 0) {
			params.push(text.slice(start, i).trim());
			start = i + 1;
		}
	}
	const tail = text.slice(start).trim();
	if (tail) {
		params.push(tail);
	}
	return params.filter(Boolean);
}

/** 跳过字符串字面量，返回结束位置 */
function skipQuoted(text: string, start: number): number {
	const quote = text[start];
	let i = start + 1;
	while (i < text.length) {
		if (text[i] === '\\') {
			i += 2;
			continue;
		}
		if (text[i] === quote) {
			return i + 1;
		}
		i++;
	}
	return text.length;
}

/** app.ux 使用应用生命周期，其它页面使用页面生命周期（均包含厂商自定义生命周期） */
function lifecycleMethodsFor(rootUri: { path: string }): ScriptEntry[] {
	return getLifecycleMethods(/(?:^|[\\/])app\.ux$/i.test(rootUri.path));
}

/** 从签名中拆出参数片段，用于高亮当前参数 */
function splitParams(signature: string): string[] {
	const open = signature.indexOf('(');
	const close = signature.lastIndexOf(')');
	if (open < 0 || close <= open) {
		return [];
	}
	return signature
		.slice(open + 1, close)
		.split(',')
		.map(part => part.trim())
		.filter(Boolean);
}

function completeMember(
	document: { positionAt(offset: number): { line: number; character: number } },
	rootText: string,
	offset: number,
	member: MemberContext
) {
	let entries: ScriptEntry[] = [];
	if (member.owner === 'this') {
		const fieldItems = extractComponentFields(rootText)
			.filter(field => !member.prefix || field.name.startsWith(member.prefix))
			.map(field => fieldItem(document, field, offset - member.prefix.length, offset));
		const apiItems = getInstanceApis()
			.filter(item => !member.prefix || item.name.startsWith(member.prefix))
			.map(item => apiItem(document, item, offset - member.prefix.length, offset));
		const items = [...fieldItems, ...apiItems];
		return items.length ? { isIncomplete: true, items } : undefined;
	}
	if (member.owner === 'app') {
		entries = APP_APIS;
	} else if (member.owner === 'page') {
		entries = PAGE_APIS;
	} else {
		return completeElementMethods(document, rootText, offset, member);
	}
	const items = entries
		.filter(entry => !member.prefix || entry.name.startsWith(member.prefix))
		.map(entry => apiItem(document, entry, offset - member.prefix.length, offset));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 异步钩子参数名，按快应用约定固定回调形参 */
const HOOK_PARAMS: Record<string, string> = {
	success: 'res',
	fail: 'errorCode, errorData',
	complete: '',
};

/** `$element('id').` 后补全组件方法，并按参数形态生成调用片段 */
function completeElementMethods(
	document: { positionAt(offset: number): { line: number; character: number } },
	rootText: string,
	offset: number,
	member: MemberContext
) {
	const items = elementMethods(rootText, member.elementId ?? '')
		.filter(method => !member.prefix || method.name.startsWith(member.prefix))
		.map(method => {
			const params = method.params ?? [];
			const hooks = params.filter(param => HOOK_PARAMS[param.name] !== undefined);
			let newText: string;
			if (hooks.length) {
				// 带异步钩子的对象参数：直接展开箭头函数钩子，光标落在第一个回调体内
				const lines = hooks.map((hook, index) => {
					const body = index === 0 ? '\t\t$0\n' : '';
					return `\t${hook.name}: (${HOOK_PARAMS[hook.name]}) => {\n${body}\t},`;
				});
				newText = `${method.name}({\n${lines.join('\n')}\n})`;
			} else if (params.length) {
				// 只有普通参数：补全括号，光标停在括号内
				newText = `${method.name}($0)`;
			} else {
				newText = `${method.name}()`;
			}
			return {
				label: method.name,
				kind: CompletionItemKind.Method,
				detail: '组件方法',
				filterText: method.name,
				sortText: '0_' + method.name,
				documentation: {
					kind: MarkupKind.Markdown,
					value: methodMarkdown(method),
				},
				textEdit: {
					range: {
						start: document.positionAt(offset - member.prefix.length),
						end: document.positionAt(offset),
					},
					newText,
				},
				insertTextFormat: InsertTextFormat.Snippet,
			};
		});
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** `$element('id').method({ | })` 对象参数内的属性补全 */
function completeObjectArgument(
	document: { positionAt(offset: number): { line: number; character: number } },
	rootText: string,
	offset: number,
	context: ObjectArgumentContext
) {
	const { call } = context;
	let params: MethodParamData[];
	if (call.owner === 'element') {
		const method = elementMethods(rootText, call.elementId ?? '').find(item => item.name === call.methodName);
		params = method?.params ?? [];
	} else if (call.owner === 'page') {
		params = PAGE_METHOD_PARAMS[call.methodName] ?? [];
	} else {
		return undefined;
	}
	if (params.length === 0) {
		return undefined;
	}
	const range = {
		start: document.positionAt(context.prefixStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = [];
	for (const param of params) {
		if (context.prefix && !param.name.startsWith(context.prefix)) {
			continue;
		}
		const type = param.type ?? '';
		let newText: string;
		let kind: CompletionItemKind = CompletionItemKind.Property;
		if (/function/i.test(type)) {
			// 统一使用箭头函数写法；回调参数按快应用约定：success(res)、fail(errorCode, errorData)、complete()
			const args = param.name === 'fail' ? 'errorCode, errorData' : param.name === 'success' ? 'res' : '';
			newText = `${param.name}: (${args}) => {\n\t$0\n},`;
		} else if (/string/i.test(type)) {
			newText = `${param.name}: '$0'`;
		} else {
			newText = `${param.name}: $0`;
		}
		items.push({
			label: param.name,
			kind,
			detail: type ? `参数：${type}` : '参数',
			filterText: param.name,
			// `0~` 前缀标记对象参数补全（Volar 会丢弃 data 等自定义字段），客户端据此隐藏其它服务的噪音
			sortText: '0~' + param.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: `\`${call.methodName}\` 的参数。`,
			},
			textEdit: { range, newText },
			insertTextFormat: InsertTextFormat.Snippet,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** `$element('` 后补全模板中的 id；未输入引号时自动补一对单引号，选中后光标停在调用末尾 */
function completeElementIds(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string,
	offset: number,
	prefixStart: number,
	prefix: string,
	quote: string
) {
	const importedNames = importedComponentNames(rootText);
	// 一并吃掉收尾引号与右括号再补回，让光标落在 `this.$element('id')` 末尾，方便继续输入 `.`
	const rest = text.slice(offset);
	const lineEnd = rest.search(/\r?\n/);
	const segment = lineEnd < 0 ? rest : rest.slice(0, lineEnd);
	let endOffset = offset;
	let suffix = quote ? `${quote})` : "')";
	if (quote) {
		const closeQuote = segment.indexOf(quote);
		if (closeQuote >= 0) {
			const closeParen = /^\s*\)/.exec(segment.slice(closeQuote + 1));
			endOffset = offset + closeQuote + 1 + (closeParen ? closeParen[0].length : 0);
			suffix = `${quote}${closeParen ? ')' : ''}`;
		}
	} else {
		const closeParen = /^[^)]*\)/.exec(segment);
		if (closeParen) {
			endOffset = offset + closeParen[0].length;
		}
	}
	const items = templateIds(rootText)
		.filter(item => !importedNames.has(item.tag.toLowerCase()) && (!prefix || item.id.startsWith(prefix)))
		.map(item => ({
			label: item.id,
			kind: CompletionItemKind.Value,
			detail: `<${item.tag}>`,
			filterText: item.id,
			sortText: '0_' + item.id,
			documentation: {
				kind: MarkupKind.Markdown,
				value: `模板中 \`<${item.tag} id="${item.id}">\` 的组件 id。`,
			},
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(endOffset),
				},
				newText: quote ? `${item.id}${suffix}` : `'${item.id}${suffix}`,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 光标前的 `receiver.` 且 receiver 是当前事件回调的 evt 参数时，返回补全前缀 */
function eventObjectAccess(
	text: string,
	offset: number,
	rootText: string
): { prefix: string; prefixStart: number } | undefined {
	const access = /([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)?$/.exec(text.slice(0, offset));
	if (!access) {
		return undefined;
	}
	if (eventParamAt(text, offset, rootText) !== access[1]) {
		return undefined;
	}
	const prefix = access[2] ?? '';
	return { prefix, prefixStart: offset - prefix.length };
}

/** 当前所在事件回调的 evt 参数名 */
function eventParamAt(text: string, offset: number, rootText: string): string | undefined {
	return enclosingHandler(text, offset, rootText)?.eventParam;
}

/** 找到包含 offset 的最近的事件处理函数声明 */
function enclosingHandler(
	text: string,
	offset: number,
	rootText: string
): { name: string; eventParam: string } | undefined {
	const handlers = eventHandlerMethods(rootText);
	const before = text.slice(0, offset);
	const pattern = /([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*\{/g;
	const candidates: { name: string; params: string[]; brace: number }[] = [];
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(before))) {
		if (CONTROL_KEYWORDS.has(match[1])) {
			continue;
		}
		candidates.push({
			name: match[1],
			params: splitFunctionParams(match[2]),
			brace: match.index + match[0].length - 1,
		});
	}
	for (let i = candidates.length - 1; i >= 0; i--) {
		const candidate = candidates[i];
		const close = findMatchingBrace(text, candidate.brace);
		if (close >= 0 && offset > close) {
			continue;
		}
		if (!handlers.has(candidate.name)) {
			return undefined;
		}
		// 快应用模板绑定的额外参数排列在 evt 之前，evt 始终是最后一个参数
		const last = candidate.params[candidate.params.length - 1];
		if (!last || last.includes('{') || last.includes('[')) {
			return undefined;
		}
		const eventParam = last.replace(/^\s*\.\.\./, '').split(/[:=]/)[0].trim();
		return eventParam ? { name: candidate.name, eventParam } : undefined;
	}
	return undefined;
}

function splitFunctionParams(params: string): string[] {
	return params
		.split(',')
		.map(param => param.trim())
		.filter(Boolean);
}

/** 模板事件属性与 `$on` 中绑定的处理函数名 */
function eventHandlerMethods(rootText: string): Set<string> {
	const names = new Set<string>();
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (template) {
		const text = rootText.slice(template.contentStart, template.contentEnd);
		for (const tag of parseTemplateTags(text)) {
			if (tag.closing) {
				continue;
			}
			for (const attr of tag.attributes) {
				const lower = attr.name.toLowerCase();
				if (!lower.startsWith('on') && !lower.startsWith('@')) {
					continue;
				}
				if (attr.valueStart === undefined) {
					continue;
				}
				const value = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
				const handler = /^([A-Za-z_$][\w$]*)/.exec(value);
				if (handler) {
					names.add(handler[1]);
				}
			}
		}
	}
	for (const match of rootText.matchAll(/\$on\s*\(\s*(['"])[^'"]*\1\s*,\s*(?:this\s*\.\s*)?([A-Za-z_$][\w$]*)/g)) {
		names.add(match[2]);
	}
	return names;
}

/** 事件回调中 `evt.` 的成员补全 */
function completeEventObject(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	prefixStart: number,
	prefix: string
) {
	const items = EVENT_OBJECT_APIS.filter(entry => !prefix || entry.name.startsWith(prefix)).map(entry => ({
		...apiItem(document, entry, prefixStart, offset),
		detail: '事件对象',
		sortText: '0_' + entry.name,
	}));
	return items.length ? { isIncomplete: false, items } : undefined;
}

/** `export default {` 顶层补全生命周期 */
interface ComponentSection {
	name: string;
	detail: string;
	description: string;
	/** 代码片段，$0 为光标位置 */
	body: string;
}

/** `export default {}` 顶层可声明的配置段 */
const COMPONENT_SECTIONS: ComponentSection[] = [
	{
		name: 'data',
		detail: '数据',
		description: '声明页面或组件的数据模型，模板可直接使用其中字段。',
		body: 'data: {\n\t$0\n},',
	},
	{
		name: 'public',
		detail: '公开数据',
		description: '声明公开数据，父组件可通过 this.$child 访问。',
		body: 'public: {\n\t$0\n},',
	},
	{
		name: 'protected',
		detail: '保护数据',
		description: '声明保护数据，仅当前组件及其子组件可访问。',
		body: 'protected: {\n\t$0\n},',
	},
	{
		name: 'private',
		detail: '私有数据',
		description: '声明私有数据，仅当前组件内部可访问。',
		body: 'private: {\n\t$0\n},',
	},
	{
		name: 'props',
		detail: '组件属性',
		description: '声明组件对外暴露的属性，可使用数组或带类型校验的对象形式。',
		body: 'props: {\n\t$0\n},',
	},
	{
		name: 'computed',
		detail: '计算属性',
		description: '声明计算属性，支持 getter 函数或 `{ get, set }` 配置对象。',
		body: 'computed: {\n\t$0\n},',
	},
	{
		name: 'directives',
		detail: '自定义指令',
		description: '声明自定义指令（1100+），模板中通过 `dir:name` 使用。',
		body: 'directives: {\n\t$0\n},',
	},
	{
		name: 'externalClasses',
		detail: '外部样式类',
		description: '声明组件外部样式类，模板中通过 `class` 传入。',
		body: "externalClasses: ['$0'],",
	},
];

/** `export default {}` 顶层的配置段 + 生命周期方法补全 */
function completeComponentTopLevel(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	offset: number,
	rootUri: { path: string }
) {
	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const range = {
		start: document.positionAt(prefixStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = [];
	for (const section of COMPONENT_SECTIONS) {
		if (prefix && !section.name.startsWith(prefix)) {
			continue;
		}
		items.push({
			label: section.name,
			kind: CompletionItemKind.Property,
			detail: section.detail,
			filterText: section.name,
			sortText: '0_' + section.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: section.description,
			},
			textEdit: { range, newText: section.body },
			insertTextFormat: InsertTextFormat.Snippet,
		});
	}
	const lifecycle = completeLifecycle(document, text, offset, rootUri);
	const lifecycleItems = Array.isArray(lifecycle) ? lifecycle : (lifecycle?.items ?? []);
	items.push(...lifecycleItems);
	return items.length ? { isIncomplete: true, items } : undefined;
}

function completeLifecycle(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	offset: number,
	rootUri: { path: string }
) {	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const items: CompletionItem[] = [];
	for (const entry of lifecycleMethodsFor(rootUri)) {
		if (prefix && !entry.name.startsWith(prefix)) {
			continue;
		}
		const params = extractParams(entry.signature ?? `${entry.name}()`);
		items.push({
			label: entry.name,
			kind: CompletionItemKind.Method,
			detail: '生命周期',
			filterText: entry.name,
			sortText: '0_' + entry.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: apiMarkdown(entry),
			},
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: `${entry.name}(${params}) {\n\t$0\n},`,
			},
			insertTextFormat: InsertTextFormat.Snippet,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

function fieldItem(
	document: { positionAt(offset: number): { line: number; character: number } },
	field: ComponentField,
	prefixStart: number,
	offset: number
): CompletionItem {
	const sectionLabel = SECTION_LABELS[field.section] ?? field.section;
	return {
		label: field.name,
		kind: field.isMethod ? CompletionItemKind.Method : CompletionItemKind.Property,
		detail: sectionLabel,
		filterText: field.name,
		sortText: '0_' + field.name,
		documentation: {
			kind: MarkupKind.Markdown,
			value: `来自组件 \`${sectionLabel}\``,
		},
		textEdit: {
			range: {
				start: document.positionAt(prefixStart),
				end: document.positionAt(offset),
			},
			newText: field.name,
		},
		insertTextFormat: InsertTextFormat.PlainText,
	};
}

function apiItem(
	document: { positionAt(offset: number): { line: number; character: number } },
	entry: ScriptEntry,
	prefixStart: number,
	offset: number
): CompletionItem {
	// `$element` 补全时自动补齐引号，并把光标放在引号内，便于继续补全模板 id
	const isElement = entry.name === '$element';
	return {
		label: entry.name,
		kind: entry.kind === 'method' ? CompletionItemKind.Method : CompletionItemKind.Property,
		detail: entry.since ? `快应用 API (${entry.since})` : '快应用 API',
		filterText: entry.name,
		// TypeScript 兜底结果（如 this.$page. 时的全局标识符）sortText 为 "15"，
		// 这里必须用更小的值，否则快应用 API 会被淹没在数百个无关项之后
		sortText: '0_' + entry.name,
		documentation: {
			kind: MarkupKind.Markdown,
			value: apiMarkdown(entry),
		},
		textEdit: {
			range: {
				start: document.positionAt(prefixStart),
				end: document.positionAt(offset),
			},
			// 代码片段中的 $ 需转义，否则 $element 会被当成未知片段变量而插入空字符串
			newText: isElement ? "\\$element('$0')" : entry.name,
		},
		insertTextFormat: isElement ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
		// 插入 `$element('')` 后光标虽在引号内，但 VS Code 不会自动重新打开补全列表，
		// 通过 command 主动触发一次，弹出当前模板中的 id 候选
		...(isElement ? { command: { title: 'Trigger Suggest', command: 'editor.action.triggerSuggest' } } : {}),
	};
}

function apiMarkdown(entry: ScriptEntry): string {
	const lines = [`**${entry.signature ?? entry.name}**`];
	if (entry.since) {
		lines.push(`\n快应用 ${entry.since}`);
	}
	lines.push(`\n${entry.description}`);
	return lines.join('');
}

function methodMarkdown(method: MethodData): string {
	const params = (method.params ?? []).map(param => `${param.name}${param.optional ? '?' : ''}${param.type ? `: ${param.type}` : ''}`);
	const signature = `${method.name}(${params.join(', ')})`;
	const lines = [`**${signature}**`, '', method.description ?? '组件方法。'];
	if (method.returns) {
		lines.push('', `返回：\`${method.returns}\``);
	}
	return lines.join('\n');
}

function hoverMarkdown(value: string) {
	return {
		contents: {
			kind: MarkupKind.Markdown,
			value,
		},
	};
}

/** 从签名里取参数列表 */
function extractParams(signature: string): string {
	const open = signature.indexOf('(');
	const close = signature.lastIndexOf(')');
	if (open < 0 || close <= open) {
		return '';
	}
	return signature
		.slice(open + 1, close)
		.split(',')
		.map(part => part.trim().split(':')[0].replace(/\?$/, ''))
		.filter(Boolean)
		.join(', ');
}

/** 当前文件中 import 的自定义组件名，不需要读取组件文件 */
function importedComponentNames(rootText: string): Set<string> {
	const names = new Set<string>();
	const pattern = /<import\b([^>]*)>/gi;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(rootText))) {
		const name = /(?:^|\s)name\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(match[1]);
		const value = name?.[1] ?? name?.[2];
		if (value) {
			names.add(value.toLowerCase());
		}
	}
	return names;
}

/** 模板中带 id 的标签（offset 为 id 值在根文本中的绝对偏移） */
function templateIds(rootText: string): { id: string; tag: string; offset: number }[] {
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return [];
	}
	const text = rootText.slice(template.contentStart, template.contentEnd);
	const result: { id: string; tag: string; offset: number }[] = [];
	const seen = new Set<string>();
	for (const tag of parseTemplateTags(text)) {
		if (tag.closing) {
			continue;
		}
		const idAttr = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		if (!idAttr || idAttr.valueStart === undefined) {
			continue;
		}
		const raw = text.slice(idAttr.valueStart, idAttr.valueEnd ?? idAttr.valueStart);
		const id = raw.trim();
		if (!id || id.includes('{{') || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const leading = raw.length - raw.trimStart().length;
		result.push({ id, tag: tag.name, offset: template.contentStart + idAttr.valueStart + leading });
	}
	return result;
}

/** 模板中指定 id 值的位置 */
function templateIdOffset(rootText: string, id: string): number | undefined {
	return templateIds(rootText).find(item => item.id === id)?.offset;
}

/** 组件的公共方法 + 私有方法 */
export function elementMethods(rootText: string, id: string): MethodData[] {
	const found = id ? templateIds(rootText).find(item => item.id === id) : undefined;
	if (found && importedComponentNames(rootText).has(found.tag.toLowerCase())) {
		return [];
	}
	const component = found ? componentMap.get(found.tag.toLowerCase()) : undefined;
	const methods = [...commonData.methods, ...(component?.methods ?? [])];
	const seen = new Set<string>();
	return methods.filter(method => {
		if (seen.has(method.name)) {
			return false;
		}
		seen.add(method.name);
		return true;
	});
}

/** 光标是否位于 `export default { ... }` 的顶层 */
function inComponentObjectTopLevel(text: string, offset: number): boolean {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return false;
	}
	const brace = text.indexOf('{', exportIndex);
	if (brace < 0 || offset <= brace) {
		return false;
	}
	const close = findMatchingBrace(text, brace);
	if (close >= 0 && offset >= close) {
		return false;
	}
	return braceDepth(text, brace, offset) === 1;
}

/** 从 open 到 offset 的 `{` 层数（跳过字符串与注释） */
function braceDepth(text: string, open: number, offset: number): number {
	let depth = 0;
	for (let i = open; i < offset; i++) {
		const c = text[i];
		if (c === '/' && text[i + 1] === '/') {
			const nl = text.indexOf('\n', i);
			i = nl < 0 ? offset : nl;
			continue;
		}
		if (c === '/' && text[i + 1] === '*') {
			const end = text.indexOf('*/', i + 2);
			i = end < 0 ? offset : end + 1;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (c === '{') {
			depth++;
		} else if (c === '}') {
			depth--;
		}
	}
	return depth;
}

/** 取光标处的标识符 */
function wordAt(text: string, offset: number): { name: string; start: number; end: number } {
	let start = offset;
	while (start > 0 && /[\w$]/.test(text[start - 1])) {
		start--;
	}
	let end = offset;
	while (end < text.length && /[\w$]/.test(text[end])) {
		end++;
	}
	return { name: text.slice(start, end), start, end };
}
