import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CompletionItem, Diagnostic, TextEdit } from 'vscode-languageserver-types';
import {
	CompletionItemKind,
	DiagnosticSeverity,
	InsertTextFormat,
	Location,
	MarkupKind,
	TextEdit as TextEditNamespace,
} from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { findAttributeValueContext, offsetToPosition, parseTemplateTags } from './templateText';

/** 组件实例上的一个可用字段，来源于 script 的 data / private / props / computed / methods */
interface FieldInfo {
	name: string;
	/** 所属区块，用于提示来源 */
	section: string;
	/** 是否为方法 */
	isMethod: boolean;
	/** 声明名在根 `.ux` 文本中的起始偏移 */
	offset: number;
	/** public / props 字段的枚举候选值 */
	values?: string[];
	/** 能从字段值或函数返回值静态确认的类型 */
	valueType: StaticType;
}

/** 仅记录模板成员检查所需的少量静态类型，未知值始终保持 unknown */
type StaticType =
	| { kind: 'object'; members: MemberInfo[]; open: boolean }
	| { kind: 'array'; element: StaticType }
	| { kind: 'string' }
	| { kind: 'number' }
	| { kind: 'function'; returnType: StaticType }
	| { kind: 'unknown' };

interface MemberInfo {
	name: string;
	isMethod: boolean;
	type: StaticType;
	origin: 'object' | 'array' | 'string';
}

const UNKNOWN_TYPE: StaticType = { kind: 'unknown' };
const STRING_TYPE: StaticType = { kind: 'string' };
const NUMBER_TYPE: StaticType = { kind: 'number' };

/** 顶层函数：既可作为实例方法，也可在 `{{ }}` 中作为过滤器 */
interface FilterInfo {
	name: string;
	/** 声明名在根 `.ux` 文本中的起始偏移 */
	offset: number;
	/** 参数列表文本 */
	params: string;
}

/** 从 `.ux` 解析出的模板可用模型 */
interface TemplateModel {
	fields: FieldInfo[];
	/** 顶层函数（过滤器） */
	filters: FilterInfo[];
	/** 是否存在 script 区块，没有时不做未定义校验 */
	hasScript: boolean;
}

/** 对象/数组条目：名称与偏移 */
interface ObjectEntry {
	name: string;
	offset: number;
	/** 值区间（仅对象属性） */
	valueStart?: number;
	valueEnd?: number;
	/** 方法体区间，用于保守提取返回字面量 */
	bodyStart?: number;
	bodyEnd?: number;
}

/** 模板表达式中允许直接使用的内置标识符 */
const BUILTIN_IDENTIFIERS = new Set([
	'true',
	'false',
	'null',
	'undefined',
	'this',
	'NaN',
	'Infinity',
	'$item',
	'$idx',
	'$event',
	'Math',
	'Date',
	'JSON',
	'Number',
	'String',
	'Boolean',
	'Array',
	'Object',
	'parseInt',
	'parseFloat',
	'isNaN',
	'isFinite',
	'encodeURIComponent',
	'decodeURIComponent',
	'encodeURI',
	'decodeURI',
	'console',
]);

/** 数组方法的返回类型；same 表示保留原数组元素类型 */
const ARRAY_METHODS: Record<string, 'same' | 'element' | 'string' | 'number' | 'boolean' | 'array' | 'unknown'> = {
	concat: 'same',
	copyWithin: 'same',
	filter: 'same',
	reverse: 'same',
	slice: 'same',
	sort: 'same',
	splice: 'same',
	fill: 'same',
	map: 'array',
	pop: 'element',
	shift: 'element',
	find: 'element',
	join: 'string',
	indexOf: 'number',
	lastIndexOf: 'number',
	findIndex: 'number',
	push: 'number',
	unshift: 'number',
	every: 'boolean',
	some: 'boolean',
	includes: 'boolean',
	forEach: 'unknown',
	entries: 'unknown',
	keys: 'unknown',
	values: 'unknown',
	reduce: 'unknown',
	reduceRight: 'unknown',
};

const STRING_METHODS: Record<string, 'string' | 'stringArray' | 'number' | 'boolean' | 'unknown'> = {
	charAt: 'string',
	concat: 'string',
	slice: 'string',
	substring: 'string',
	substr: 'string',
	toLowerCase: 'string',
	toUpperCase: 'string',
	toLocaleLowerCase: 'string',
	toLocaleUpperCase: 'string',
	trim: 'string',
	trimStart: 'string',
	trimEnd: 'string',
	replace: 'string',
	replaceAll: 'string',
	repeat: 'string',
	padStart: 'string',
	padEnd: 'string',
	toString: 'string' as const,
	valueOf: 'string' as const,
	split: 'stringArray',
	match: 'stringArray',
	charCodeAt: 'number',
	indexOf: 'number',
	lastIndexOf: 'number',
	search: 'number',
	includes: 'boolean',
	startsWith: 'boolean',
	endsWith: 'boolean',
	matchAll: 'unknown',
};

/** `{{ }}` 上下文：表达式内文本区间 */
interface ExpressionContext {
	/** `{{` 之后的位置 */
	innerStart: number;
	/** `}}` 的位置，找不到时等于文本末尾 */
	innerEnd: number;
}

interface ChainStep {
	kind: 'property' | 'index' | 'call';
	/** 属性名或字符串下标对应的成员名 */
	name?: string;
	/** 成员名在模板文本中的区间 */
	start: number;
	end: number;
}

interface ExpressionChain {
	start: number;
	end: number;
	rootName?: string;
	rootType?: StaticType;
	steps: ChainStep[];
}

interface ChainIssue {
	step: ChainStep;
	ownerKind: 'object' | 'array' | 'string';
}

interface ChainResolution {
	type: StaticType;
	members: Map<ChainStep, MemberInfo>;
	issues: ChainIssue[];
}

const SECTION_LABELS: Record<string, string> = {
	data: 'data',
	public: 'public',
	protected: 'protected',
	private: 'private',
	props: 'props',
	computed: 'computed',
	methods: '方法',
};

/**
 * 模板表达式补全：`{{ }}` 内补全 script 中定义的 data / props / computed / methods 字段，
 * 事件属性值补全 methods 方法；并支持字段的定义跳转、查找引用与重命名。
 * 仅处理 template 的 html 虚拟文档，脚本字段从根 `.ux` 快照读取。
 */
export function createTemplateExpressionPlugin(): LanguageServicePlugin {
	let cachedKey = '';
	let cachedModel: TemplateModel = { fields: [], filters: [], hasScript: false };

	return {
		name: 'velo-quickapp-template-expression',
		capabilities: {
			completionProvider: { triggerCharacters: ['{', '|', '.', '"', "'"] },
			hoverProvider: true,
			definitionProvider: true,
			referencesProvider: true,
			renameProvider: {},
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embeddedUri = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embeddedUri);
				return decoded ? decoded[0] : embeddedUri;
			};

			const readRootText = (documentUri: string): string | undefined => {
				const script = context.language.scripts.get(resolveRootUri(documentUri));
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			const getModel = (sourceText: string): TemplateModel => {
				if (sourceText === cachedKey) {
					return cachedModel;
				}
				cachedKey = sourceText;
				cachedModel = extractModelFromUx(sourceText);
				return cachedModel;
			};

			/** 光标处字段名：`{{ }}` 内的标识符，或事件属性值里的方法名 */
			const fieldNameAtCursor = (text: string, offset: number): string | undefined => {
				const expression = findExpressionContext(text, offset);
				if (expression) {
					const { name } = wordAt(text, offset);
					return name || undefined;
				}
				const attr = findAttributeValueContext(text, offset);
				if (attr && isEventAttribute(attr.attrName)) {
					const raw = text.slice(attr.valueStart, attr.valueEnd).trim();
					return /^[A-Za-z_$][\w$]*/.exec(raw)?.[0];
				}
				return undefined;
			};

			return {
				// 与 HTML 服务的补全并列返回，避免被主补全锁定后跳过
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const rootText = readRootText(document.uri);
					const model = rootText ? getModel(rootText) : undefined;
					const fields = model?.fields ?? [];
					if (!fields.length && !model?.filters.length) {
						return undefined;
					}

					const expression = findExpressionContext(text, offset);
					if (expression) {
						const filter = filterPrefixAt(text, expression, offset);
						if (filter) {
							return completeFilters(document, filter, model?.filters ?? []);
						}
						const member = memberCompletionContext(text, expression, offset);
						if (member) {
							return completeMembers(document, member, fields, offset);
						}
						return completeExpression(document, text, offset, expression, fields);
					}

					const attr = findAttributeValueContext(text, offset);
					if (attr && isEventAttribute(attr.attrName)) {
						return completeEventHandlers(document, text, offset, attr.valueStart, fields);
					}
					return undefined;
				},

				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const expression = findExpressionContext(text, offset);
					if (!expression) {
						return undefined;
					}
					const { name, start } = wordAt(text, offset);
					if (!name) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					const model = rootText ? getModel(rootText) : undefined;
					const member = memberAt(text, expression, start, model?.fields ?? []);
					if (member) {
						if (!member.info) {
							return undefined;
						}
						const owner = member.info.origin === 'object'
							? `\`${member.chain.rootName ?? 'object'}\` 的对象`
							: member.info.origin === 'array'
								? '数组内建'
								: '字符串内建';
						return {
							contents: {
								kind: MarkupKind.Markdown,
								value: `**${member.info.name}${member.info.isMethod ? '()' : ''}** · ${owner}${member.info.isMethod ? '方法' : '字段'}`,
							},
						};
					}
					const field = model?.fields.find(item => item.name === name);
					if (!field) {
						const filter = filterBefore(text, start, name, model?.filters ?? []);
						if (filter) {
							return {
								contents: {
									kind: MarkupKind.Markdown,
									value: `**${filter.name}(${filter.params})** · 来自组件 \`过滤器\``,
								},
							};
						}
						return undefined;
					}
					const sectionLabel = SECTION_LABELS[field.section] ?? field.section;
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `**${field.name}** · 来自组件 \`${sectionLabel}\``,
						},
					};
				},

				provideDefinition(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					if (!findExpressionContext(text, offset)) {
						return undefined;
					}
					const { name, start } = wordAt(text, offset);
					if (!name) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const model = getModel(rootText);
					const field = model.fields.find(item => item.name === name);
					if (!field) {
						const filter = filterBefore(text, start, name, model.filters);
						if (!filter) {
							return undefined;
						}
						const filterRange = {
							start: offsetToPosition(rootText, filter.offset),
							end: offsetToPosition(rootText, filter.offset + filter.name.length),
						};
						return [
							{
								targetUri: resolveRootUri(document.uri).toString(),
								targetRange: filterRange,
								targetSelectionRange: filterRange,
							},
						];
					}
					const range = {
						start: offsetToPosition(rootText, field.offset),
						end: offsetToPosition(rootText, field.offset + name.length),
					};
					return [
						{
							targetUri: resolveRootUri(document.uri).toString(),
							targetRange: range,
							targetSelectionRange: range,
						},
					];
				},

				provideReferences(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const name = fieldNameAtCursor(text, offset);
					if (!name) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const field = getModel(rootText).fields.find(item => item.name === name);
					if (!field) {
						return undefined;
					}
					const rootUri = resolveRootUri(document.uri).toString();
					return collectFieldOccurrences(rootText, name, field.offset).map(item =>
						Location.create(rootUri, {
							start: offsetToPosition(rootText, item),
							end: offsetToPosition(rootText, item + name.length),
						})
					);
				},

				provideRenameRange(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const name = fieldNameAtCursor(text, offset);
					if (!name) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText || !getModel(rootText).fields.some(item => item.name === name)) {
						return undefined;
					}
					const word = wordAt(text, offset);
					return {
						range: {
							start: document.positionAt(word.start),
							end: document.positionAt(word.end),
						},
						placeholder: name,
					};
				},

				provideRenameEdits(document, position, newName) {
					if (document.languageId !== 'html' || !/^[A-Za-z_$][\w$]*$/.test(newName)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const name = fieldNameAtCursor(text, offset);
					if (!name || name === newName) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const field = getModel(rootText).fields.find(item => item.name === name);
					if (!field) {
						return undefined;
					}
					const rootUri = resolveRootUri(document.uri).toString();
					const edits: TextEdit[] = collectFieldOccurrences(rootText, name, field.offset).map(item =>
						TextEditNamespace.replace(
							{
								start: offsetToPosition(rootText, item),
								end: offsetToPosition(rootText, item + name.length),
							},
							newName
						)
					);
					return { changes: { [rootUri]: edits } };
				},

				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					const model = getModel(rootText);
					// 没有 script 或解析不到字段时不做校验，避免误报
					if (!model.hasScript || (!model.fields.length && !model.filters.length)) {
						return undefined;
					}
					const known = new Set(model.fields.map(item => item.name));
					const filterNames = new Set(model.filters.map(item => item.name));
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					const pattern = /\{\{([\s\S]*?)\}\}/g;
					let match: RegExpExecArray | null;
					while ((match = pattern.exec(text))) {
						const expr = match[1];
						const exprStart = match.index + 2;
						const lead = /^\s*([A-Za-z_$][\w$]*)/.exec(expr);
						if (lead) {
							const identifier = lead[1];
							if (!known.has(identifier) && !BUILTIN_IDENTIFIERS.has(identifier) && !identifier.startsWith('$')) {
								const identifierStart = exprStart + lead[0].indexOf(identifier);
								diagnostics.push({
									range: {
										start: document.positionAt(identifierStart),
										end: document.positionAt(identifierStart + identifier.length),
									},
									message: `'${identifier}' is not defined. Check data / props / computed / methods in <script>.`,
									severity: DiagnosticSeverity.Warning,
									source: 'velo-quickapp',
								});
							}
						}
						for (const chain of expressionChains(expr)) {
						const resolution = resolveChain(chain, model.fields);
						for (const issue of resolution.issues) {
							const name = issue.step.name ?? '';
							const at = exprStart + issue.step.start;
							diagnostics.push({
								range: {
									start: document.positionAt(at),
									end: document.positionAt(at + name.length),
								},
								message: `Property '${name}' is not defined on ${issue.ownerKind} '${chain.rootName ?? 'literal'}'.`,
								severity: DiagnosticSeverity.Warning,
								source: 'velo-quickapp',
							});
						}
					}
					for (const usage of filterUsages(expr)) {
							if (filterNames.has(usage.name)) {
								continue;
							}
							const at = exprStart + usage.index;
							diagnostics.push({
								range: {
									start: document.positionAt(at),
									end: document.positionAt(at + usage.name.length),
								},
								message: `'${usage.name}' is not defined. Check filters defined in <script>.`,
								severity: DiagnosticSeverity.Warning,
								source: 'velo-quickapp',
							});
						}
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

/** `{{ }}` 内字段补全 */
function completeExpression(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	offset: number,
	expression: ExpressionContext,
	fields: FieldInfo[]
) {
	const prefix = text.slice(expression.innerStart, offset);
	// 成员补全已单独处理；调用参数等上下文不补全根字段
	if (/[.(]/.test(prefix)) {
		return undefined;
	}
	const word = /[A-Za-z_$][\w$]*$/.exec(prefix)?.[0] ?? '';
	const wordStart = offset - word.length;

	const items: CompletionItem[] = [];
	for (const field of fields) {
		if (word && !field.name.startsWith(word)) {
			continue;
		}
		const sectionLabel = SECTION_LABELS[field.section] ?? field.section;
		items.push({
			label: field.name,
			kind: field.isMethod ? CompletionItemKind.Method : CompletionItemKind.Property,
			detail: sectionLabel,
			filterText: field.name,
			sortText: (word ? '0_' : '1_') + field.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: `来自组件 \`${sectionLabel}\``,
			},
			textEdit: {
				range: { start: document.positionAt(wordStart), end: document.positionAt(offset) },
				newText: field.name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	if (!items.length) {
		return undefined;
	}
	// 逐字输入时持续刷新
	return { isIncomplete: true, items };
}

/** 识别 `object.`、`array[0].`、`method().` 等成员补全上下文 */
function memberCompletionContext(
	text: string,
	expression: ExpressionContext,
	offset: number
): { chain: ExpressionChain; word: string; wordStart: number } | undefined {
	const prefix = text.slice(expression.innerStart, offset);
	const word = /[A-Za-z_$][\w$]*$/.exec(prefix)?.[0] ?? '';
	const wordStart = offset - word.length;
	let dot = wordStart - 1;
	while (dot >= expression.innerStart && /\s/.test(text[dot])) {
		dot--;
	}
	if (text[dot] !== '.' || text[dot - 1] === '.') {
		return undefined;
	}
	let baseEnd = dot;
	while (baseEnd > expression.innerStart && /\s/.test(text[baseEnd - 1])) {
		baseEnd--;
	}
	const chain = findChainEndingAt(text, expression, baseEnd);
	return chain ? { chain, word, wordStart } : undefined;
}

/** 按已解析的接收者类型提供对象字段或数组/字符串内建成员 */
function completeMembers(
	document: { positionAt(offset: number): { line: number; character: number } },
	context: { chain: ExpressionChain; word: string; wordStart: number },
	fields: FieldInfo[],
	offset: number
) {
	const resolved = resolveChain(context.chain, fields);
	const members = membersForType(resolved.type);
	const items: CompletionItem[] = [];
	for (const member of members) {
		if (context.word && !member.name.startsWith(context.word)) {
			continue;
		}
		const owner = member.origin === 'object'
			? `${context.chain.rootName ?? 'object'} 对象`
			: member.origin === 'array'
				? '数组内建成员'
				: '字符串内建成员';
		items.push({
			label: member.name,
			kind: member.isMethod ? CompletionItemKind.Method : CompletionItemKind.Property,
			detail: owner,
			filterText: member.name,
			sortText: '0_' + member.name,
			documentation: { kind: MarkupKind.Markdown, value: owner },
			textEdit: {
				range: { start: document.positionAt(context.wordStart), end: document.positionAt(offset) },
				newText: member.name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 成员 hover 同时识别点访问与字符串下标访问 */
function memberAt(
	text: string,
	expression: ExpressionContext,
	wordStart: number,
	fields: FieldInfo[]
): { chain: ExpressionChain; step: ChainStep; info?: MemberInfo } | undefined {
	for (let i = expression.innerStart; i <= wordStart; i++) {
		if (!/[A-Za-z_$'"]/.test(text[i]) || /[\w$]/.test(text[i - 1] ?? '')) {
			continue;
		}
		const chain = parseExpressionChain(text, i, expression.innerEnd);
		if (!chain) {
			continue;
		}
		const step = chain.steps.find(item => item.kind === 'property' && item.start === wordStart);
		if (step) {
			const resolved = resolveChain(chain, fields);
			return { chain, step, info: resolved.members.get(step) };
		}
	}
	return undefined;
}

/** 扫描表达式中的成员链；调用参数不额外推断，无法解析时直接跳过 */
function expressionChains(text: string): ExpressionChain[] {
	const chains: ExpressionChain[] = [];
	let i = 0;
	while (i < text.length) {
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		if (text[i] === '`') {
			i = skipString(text, i);
			continue;
		}
		if (!/[A-Za-z_$'"]/.test(text[i]) || /[\w$]/.test(text[i - 1] ?? '')) {
			i++;
			continue;
		}
		const chain = parseExpressionChain(text, i, text.length);
		if (!chain) {
			i++;
			continue;
		}
		if (chain.steps.some(step => step.kind === 'property')) {
			chains.push(chain);
		}
		i = Math.max(chain.end, i + 1);
	}
	return chains;
}

/** 解析标识符/字符串字面量及其属性、下标、调用后缀 */
function parseExpressionChain(text: string, start: number, limit: number): ExpressionChain | undefined {
	let end = start;
	let rootName: string | undefined;
	let rootType: StaticType | undefined;
	if (/[A-Za-z_$]/.test(text[start])) {
		end++;
		while (end < limit && /[\w$]/.test(text[end])) {
			end++;
		}
		rootName = text.slice(start, end);
	} else if (text[start] === '"' || text[start] === "'") {
		end = skipString(text, start);
		if (end > limit || text[end - 1] !== text[start]) {
			return undefined;
		}
		rootType = STRING_TYPE;
	} else {
		return undefined;
	}

	const chain: ExpressionChain = { start, end, rootName, rootType, steps: [] };
	while (end < limit) {
		let next = end;
		while (next < limit && /\s/.test(text[next])) {
			next++;
		}
		if (text[next] === '.') {
			next++;
			while (next < limit && /\s/.test(text[next])) {
				next++;
			}
			if (!/[A-Za-z_$]/.test(text[next] ?? '')) {
				break;
			}
			const nameStart = next;
			while (next < limit && /[\w$]/.test(text[next])) {
				next++;
			}
			chain.steps.push({ kind: 'property', name: text.slice(nameStart, next), start: nameStart, end: next });
			end = next;
			continue;
		}
		if (text[next] === '[' || text[next] === '(') {
			const open = text[next];
			const close = open === '[' ? ']' : ')';
			const closeIndex = findMatching(text, next, open, close);
			if (closeIndex < 0 || closeIndex >= limit) {
				break;
			}
			if (open === '(') {
				chain.steps.push({ kind: 'call', start: next, end: closeIndex + 1 });
			} else {
				let contentStart = next + 1;
				let contentEnd = closeIndex;
				while (contentStart < contentEnd && /\s/.test(text[contentStart])) {
					contentStart++;
				}
				while (contentEnd > contentStart && /\s/.test(text[contentEnd - 1])) {
					contentEnd--;
				}
				const quote = text[contentStart];
				const stringEnd = quote === '"' || quote === "'" ? skipString(text, contentStart) : -1;
				if (stringEnd === contentEnd && stringEnd > contentStart + 1) {
					chain.steps.push({
						kind: 'property',
						name: text.slice(contentStart + 1, stringEnd - 1),
						start: contentStart + 1,
						end: stringEnd - 1,
					});
				} else {
					chain.steps.push({ kind: 'index', start: next, end: closeIndex + 1 });
				}
			}
			end = closeIndex + 1;
			continue;
		}
		break;
	}
	chain.end = end;
	return chain;
}

/** 找到恰好结束于成员访问点之前的完整链 */
function findChainEndingAt(text: string, expression: ExpressionContext, end: number): ExpressionChain | undefined {
	for (let i = expression.innerStart; i < end; i++) {
		if (!/[A-Za-z_$'"]/.test(text[i]) || /[\w$]/.test(text[i - 1] ?? '')) {
			continue;
		}
		const chain = parseExpressionChain(text, i, end);
		if (chain?.end === end) {
			return chain;
		}
	}
	return undefined;
}

/** 沿成员链收窄类型；遇到动态值后立即转为 unknown，不再产生后续诊断 */
function resolveChain(chain: ExpressionChain, fields: FieldInfo[]): ChainResolution {
	let type = chain.rootType ?? fields.find(field => field.name === chain.rootName)?.valueType ?? UNKNOWN_TYPE;
	const resolution: ChainResolution = { type, members: new Map(), issues: [] };
	for (const step of chain.steps) {
		if (step.kind === 'call') {
			type = type.kind === 'function' ? type.returnType : UNKNOWN_TYPE;
			continue;
		}
		if (step.kind === 'index') {
			type = type.kind === 'array' ? type.element : type.kind === 'string' ? STRING_TYPE : UNKNOWN_TYPE;
			continue;
		}
		if (type.kind !== 'object' && type.kind !== 'array' && type.kind !== 'string') {
			type = UNKNOWN_TYPE;
			continue;
		}
		const ownerKind = type.kind;
		const member = membersForType(type).find(item => item.name === step.name);
		if (member) {
			resolution.members.set(step, member);
			type = member.type;
		} else {
			if (type.kind !== 'object' || !type.open) {
				resolution.issues.push({ step, ownerKind });
			}
			type = UNKNOWN_TYPE;
		}
	}
	resolution.type = type;
	return resolution;
}

function membersForType(type: StaticType): MemberInfo[] {
	if (type.kind === 'object') {
		return type.members;
	}
	if (type.kind === 'array') {
		const length: MemberInfo = { name: 'length', isMethod: false, type: NUMBER_TYPE, origin: 'array' };
		return [
			length,
			...Object.entries(ARRAY_METHODS).map(([name, result]): MemberInfo => {
				let returnType: StaticType = UNKNOWN_TYPE;
				if (result === 'same') {
					returnType = { kind: 'array', element: type.element };
				} else if (result === 'element') {
					returnType = type.element;
				} else if (result === 'array') {
					returnType = { kind: 'array', element: UNKNOWN_TYPE };
				} else if (result === 'string') {
					returnType = STRING_TYPE;
				} else if (result === 'number') {
					returnType = NUMBER_TYPE;
				}
				return { name, isMethod: true, type: { kind: 'function', returnType }, origin: 'array' };
			}),
		];
	}
	if (type.kind === 'string') {
		const length: MemberInfo = { name: 'length', isMethod: false, type: NUMBER_TYPE, origin: 'string' };
		return [
			length,
			...Object.entries(STRING_METHODS).map(([name, result]): MemberInfo => {
				const returnType = result === 'string'
					? STRING_TYPE
					: result === 'stringArray'
						? { kind: 'array', element: STRING_TYPE } as StaticType
						: result === 'number'
							? NUMBER_TYPE
							: UNKNOWN_TYPE;
				return { name, isMethod: true, type: { kind: 'function', returnType }, origin: 'string' };
			}),
		];
	}
	return [];
}

/** `{{ ... | word }}` 中的过滤器补全上下文 */
function filterPrefixAt(
	text: string,
	expression: ExpressionContext,
	offset: number
): { word: string; wordStart: number } | undefined {
	const prefix = text.slice(expression.innerStart, offset);
	const pipe = prefix.lastIndexOf('|');
	if (pipe < 0 || prefix[pipe - 1] === '|' || prefix[pipe + 1] === '|') {
		return undefined;
	}
	const after = prefix.slice(pipe + 1);
	if (!/^\s*(?:[A-Za-z_$][\w$]*)?$/.test(after)) {
		return undefined;
	}
	const word = /[A-Za-z_$][\w$]*$/.exec(after)?.[0] ?? '';
	return { word, wordStart: offset - word.length };
}

/** `{{ }}` 中管道符后的过滤器补全 */
function completeFilters(
	document: { positionAt(offset: number): { line: number; character: number } },
	context: { word: string; wordStart: number },
	filters: FilterInfo[]
) {
	const items = filters
		.filter(filter => !context.word || filter.name.startsWith(context.word))
		.map(filter => ({
			label: filter.name,
			kind: CompletionItemKind.Method,
			detail: '过滤器',
			filterText: filter.name,
			sortText: '0_' + filter.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: `过滤器，表达式的值作为第一个参数。\n\n\`${filter.name}(${filter.params})\``,
			},
			textEdit: {
				range: {
					start: document.positionAt(context.wordStart),
					end: document.positionAt(context.wordStart + context.word.length),
				},
				newText: filter.name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 标识符前是单个管道符 `|` 时，按过滤器解析 */
function filterBefore(
	text: string,
	wordStart: number,
	name: string,
	filters: FilterInfo[]
): FilterInfo | undefined {
	const before = text.slice(0, wordStart).replace(/\s+$/, '');
	if (!before.endsWith('|') || before.endsWith('||')) {
		return undefined;
	}
	return filters.find(filter => filter.name === name);
}

/** 表达式中所有过滤器引用（跳过字符串与逻辑或 `||`） */
function filterUsages(expr: string): { name: string; index: number }[] {
	const usages: { name: string; index: number }[] = [];
	let i = 0;
	while (i < expr.length) {
		const char = expr[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(expr, i);
			continue;
		}
		if (char === '|' && expr[i - 1] !== '|' && expr[i + 1] !== '|') {
			let j = i + 1;
			while (j < expr.length && /\s/.test(expr[j])) {
				j++;
			}
			const match = /^[A-Za-z_$][\w$]*/.exec(expr.slice(j));
			if (match) {
				usages.push({ name: match[0], index: j });
				j += match[0].length;
			}
			i = j;
			continue;
		}
		i++;
	}
	return usages;
}

/** 事件属性值（`@click="|"` / `onclick="|"`）补全 methods 方法 */
function completeEventHandlers(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	offset: number,
	valueStart: number,
	fields: FieldInfo[]
) {
	const prefix = text.slice(valueStart, offset);
	if (/[.(]/.test(prefix)) {
		return undefined;
	}
	const word = /[A-Za-z_$][\w$]*$/.exec(prefix)?.[0] ?? '';
	const wordStart = offset - word.length;
	// 已完成一个方法名且后面不是空白的，避免干扰参数输入
	if (word && /[\w$]/.test(text[wordStart - 1] ?? '')) {
		return undefined;
	}

	const items: CompletionItem[] = [];
	for (const field of fields) {
		if (!field.isMethod) {
			continue;
		}
		if (word && !field.name.startsWith(word)) {
			continue;
		}
		items.push({
			label: field.name,
			kind: CompletionItemKind.Method,
			detail: '方法',
			filterText: field.name,
			sortText: '0_' + field.name,
			textEdit: {
				range: { start: document.positionAt(wordStart), end: document.positionAt(offset) },
				newText: field.name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 判断属性是否为事件绑定 */
function isEventAttribute(name: string): boolean {
	return name.startsWith('@') || /^on[a-z]/i.test(name);
}

/** 判断 offset 是否位于 `{{ ... }}` 内 */
function findExpressionContext(text: string, offset: number): ExpressionContext | undefined {
	const open = text.lastIndexOf('{{', offset);
	if (open < 0) {
		return undefined;
	}
	const closedBefore = text.lastIndexOf('}}', offset);
	if (closedBefore > open) {
		return undefined;
	}
	const close = text.indexOf('}}', open);
	return {
		innerStart: open + 2,
		innerEnd: close < 0 ? text.length : close,
	};
}

/** 取光标处的标识符名 */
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

/** 从 `.ux` 源码中解析出组件实例可用的字段 */
function extractModelFromUx(uxText: string): TemplateModel {
	const scriptBlock = parseUxBlocks(uxText).find(block => block.tag === 'script');
	if (!scriptBlock) {
		return { fields: [], filters: [], hasScript: false };
	}
	const code = uxText.slice(scriptBlock.contentStart, scriptBlock.contentEnd);
	const fields = extractFields(code).map(field => ({
		...field,
		offset: field.offset + scriptBlock.contentStart,
	}));
	const filters = extractFilters(code).map(filter => ({
		...filter,
		offset: filter.offset + scriptBlock.contentStart,
	}));
	return { fields, filters, hasScript: true };
}

function extractFields(code: string): FieldInfo[] {
	const exportIndex = code.indexOf('export default');
	if (exportIndex < 0) {
		return [];
	}
	const brace = code.indexOf('{', exportIndex);
	if (brace < 0) {
		return [];
	}
	const end = findMatching(code, brace, '{', '}');
	if (end < 0) {
		return [];
	}

	const fields: FieldInfo[] = [];
	const seen = new Set<string>();
	for (const section of ['data', 'public', 'protected', 'private', 'props', 'computed', 'methods']) {
		const value = findPropertyValue(code, brace, end, section);
		if (!value) {
			continue;
		}
		const exposeEnum = section === 'public' || section === 'props';
		for (const entry of sectionEntries(code, value.start, value.end)) {
			const key = `${section}:${entry.name}`;
			if (seen.has(key)) {
				continue;
			}
			seen.add(key);
			fields.push({
				name: entry.name,
				section,
				isMethod: section === 'methods',
				offset: entry.offset,
				values: exposeEnum ? enumValuesForEntry(code, entry) : undefined,
				valueType: fieldValueType(code, entry, section),
			});
		}
	}
	return fields;
}

/**
 * 取 `export default { ... }` 顶层的带参函数，作为候选过滤器。
 * 过滤器在 `{{ }}` 中以 `|` 使用，声明形式与页面方法一致。
 */
function extractFilters(code: string): FilterInfo[] {
	const exportIndex = code.indexOf('export default');
	if (exportIndex < 0) {
		return [];
	}
	const brace = code.indexOf('{', exportIndex);
	if (brace < 0) {
		return [];
	}
	const end = findMatching(code, brace, '{', '}');
	if (end < 0) {
		return [];
	}

	const filters: FilterInfo[] = [];
	let depth = 0;
	let i = brace + 1;
	while (i < end) {
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i);
			continue;
		}
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
			i++;
			continue;
		}
		if (c === '}' || c === ']' || c === ')') {
			depth--;
			i++;
			continue;
		}
		if (depth === 0 && /[A-Za-z_$]/.test(c)) {
			let j = i;
			while (j < end && /[\w$]/.test(code[j])) {
				j++;
			}
			let k = j;
			while (k < end && /\s/.test(code[k])) {
				k++;
			}
			if (code[k] === '(') {
				const close = findMatching(code, k, '(', ')');
				if (close > 0) {
					const params = code.slice(k + 1, close).trim();
					// 过滤器至少接收表达式值作为第一个参数；无参函数视为生命周期等
					if (params) {
						filters.push({ name: code.slice(i, j), offset: i, params });
					}
					i = close + 1;
					continue;
				}
			}
			i = j;
			continue;
		}
		i++;
	}
	return filters;
}

/** 取某个区块（如 data）对应的条目列表 */
function sectionEntries(code: string, valueStart: number, valueEnd: number): ObjectEntry[] {
	let i = valueStart;
	while (i < valueEnd && /\s/.test(code[i])) {
		i++;
	}
	if (code[i] === '{') {
		return extractObjectEntries(code, i);
	}
	if (code[i] === '[') {
		return stringArrayEntries(code, i);
	}
	// 函数形式：data() { return { ... } }
	const slice = code.slice(i, valueEnd);
	const ret = slice.indexOf('return');
	if (ret >= 0) {
		const brace = code.indexOf('{', i + ret);
		if (brace >= 0 && brace < valueEnd) {
			return extractObjectEntries(code, brace);
		}
	}
	return [];
}

/** 从组件条目提取模板表达式所需的值类型 */
function fieldValueType(code: string, entry: ObjectEntry, section: string): StaticType {
	// props 的描述对象包含 type/default 等元数据，不能当作运行时对象形状
	if (section === 'props') {
		return UNKNOWN_TYPE;
	}
	if (section === 'computed') {
		return entryReturnType(code, entry);
	}
	if (section === 'methods' || entry.bodyStart !== undefined || isFunctionEntry(code, entry)) {
		return { kind: 'function', returnType: entryReturnType(code, entry) };
	}
	return inferLiteralType(code, entry.valueStart, entry.valueEnd);
}

function entryReturnType(code: string, entry: ObjectEntry): StaticType {
	if (entry.bodyStart !== undefined && entry.bodyEnd !== undefined) {
		return inferReturnedType(code, entry.bodyStart, entry.bodyEnd);
	}
	if (entry.valueStart === undefined || entry.valueEnd === undefined) {
		return UNKNOWN_TYPE;
	}
	let start = entry.valueStart;
	while (start < entry.valueEnd && /\s/.test(code[start])) {
		start++;
	}
	const arrow = code.indexOf('=>', start);
	if (arrow >= 0 && arrow < entry.valueEnd) {
		let body = arrow + 2;
		while (body < entry.valueEnd && /\s/.test(code[body])) {
			body++;
		}
		if (code[body] === '{') {
			const end = findMatching(code, body, '{', '}');
			return end > 0 && end <= entry.valueEnd ? inferReturnedType(code, body, end) : UNKNOWN_TYPE;
		}
		return inferLiteralType(code, body, entry.valueEnd);
	}
	if (/^(?:async\s+)?function\b/.test(code.slice(start, entry.valueEnd))) {
		const body = code.indexOf('{', start);
		const end = body >= 0 ? findMatching(code, body, '{', '}') : -1;
		return body >= 0 && end > 0 && end <= entry.valueEnd
			? inferReturnedType(code, body, end)
			: UNKNOWN_TYPE;
	}
	// computed 偶尔直接给出字面量，保留这种简单形式
	return inferLiteralType(code, entry.valueStart, entry.valueEnd);
}

function isFunctionEntry(code: string, entry: ObjectEntry): boolean {
	if (entry.valueStart === undefined || entry.valueEnd === undefined) {
		return false;
	}
	const value = code.slice(entry.valueStart, entry.valueEnd).trimStart();
	return /^(?:async\s+)?function\b/.test(value) || value.includes('=>');
}

/** 只推断字面量；标识符、条件表达式等动态结果一律为 unknown */
function inferLiteralType(code: string, valueStart?: number, valueEnd?: number): StaticType {
	if (valueStart === undefined || valueEnd === undefined) {
		return UNKNOWN_TYPE;
	}
	let start = valueStart;
	let end = valueEnd;
	while (start < end && /\s/.test(code[start])) {
		start++;
	}
	while (end > start && /[\s;]/.test(code[end - 1])) {
		end--;
	}
	// 去掉箭头函数返回字面量外层常见的括号
	if (code[start] === '(') {
		const close = findMatching(code, start, '(', ')');
		if (close === end - 1) {
			return inferLiteralType(code, start + 1, close);
		}
	}
	if (code[start] === '{') {
		return inferObjectLiteral(code, start, end);
	}
	if (code[start] === '[') {
		return inferArrayLiteral(code, start, end);
	}
	if (code[start] === '"' || code[start] === "'") {
		const next = skipString(code, start);
		return next <= end && next > start + 1 ? STRING_TYPE : UNKNOWN_TYPE;
	}
	return /^(?:\d+(?:\.\d+)?|\.\d+)(?:\D|$)/.test(code.slice(start, end)) ? NUMBER_TYPE : UNKNOWN_TYPE;
}

function inferObjectLiteral(code: string, openBrace: number, limit: number): StaticType {
	const close = findMatching(code, openBrace, '{', '}');
	if (close < 0 || close >= limit) {
		return UNKNOWN_TYPE;
	}
	const members = extractObjectEntries(code, openBrace).map((entry): MemberInfo => {
		const isMethod = entry.bodyStart !== undefined || isFunctionEntry(code, entry);
		return {
			name: entry.name,
			isMethod,
			type: isMethod
				? { kind: 'function', returnType: entryReturnType(code, entry) }
				: inferLiteralType(code, entry.valueStart, entry.valueEnd),
			origin: 'object',
		};
	});
	// 展开字段与计算属性名可能提供额外成员，缺失属性不能据此报错
	const body = code.slice(openBrace + 1, close);
	const open = body.includes('...') || /(?:^|,)\s*\[/.test(body);
	return { kind: 'object', members, open };
}

function inferArrayLiteral(code: string, openBracket: number, limit: number): StaticType {
	const close = findMatching(code, openBracket, '[', ']');
	if (close < 0 || close >= limit) {
		return UNKNOWN_TYPE;
	}
	const elements: StaticType[] = [];
	let itemStart = openBracket + 1;
	let depth = 0;
	let i = itemStart;
	while (i <= close) {
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0 && commentEnd <= close) {
			i = commentEnd;
			continue;
		}
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i);
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
		} else if (c === '}' || c === ']' || c === ')') {
			depth--;
		}
		if (i === close || (c === ',' && depth === 0)) {
			const raw = code.slice(itemStart, i).trim();
			if (raw) {
				const leading = itemStart + code.slice(itemStart, i).search(/\S|$/);
				elements.push(raw.startsWith('...') ? UNKNOWN_TYPE : inferLiteralType(code, leading, i));
			}
			itemStart = i + 1;
		}
		i++;
	}
	return { kind: 'array', element: mergeStaticTypes(elements) };
}

/** 数组成员/多个 return 的形状取并集，任何动态分支都会使结果为 unknown */
function mergeStaticTypes(types: StaticType[]): StaticType {
	if (!types.length || types.some(type => type.kind === 'unknown')) {
		return UNKNOWN_TYPE;
	}
	const first = types[0];
	if (types.every(type => type.kind === 'string')) {
		return STRING_TYPE;
	}
	if (types.every(type => type.kind === 'number')) {
		return NUMBER_TYPE;
	}
	if (first.kind === 'object' && types.every(type => type.kind === 'object')) {
		const objects = types as Extract<StaticType, { kind: 'object' }>[];
		const members = new Map<string, MemberInfo>();
		for (const object of objects) {
			for (const member of object.members) {
				const previous = members.get(member.name);
				members.set(member.name, previous
					? { ...member, type: mergeStaticTypes([previous.type, member.type]) }
					: member);
			}
		}
		return { kind: 'object', members: [...members.values()], open: objects.some(item => item.open) };
	}
	if (first.kind === 'array' && types.every(type => type.kind === 'array')) {
		const arrays = types as Extract<StaticType, { kind: 'array' }>[];
		return { kind: 'array', element: mergeStaticTypes(arrays.map(item => item.element)) };
	}
	if (first.kind === 'function' && types.every(type => type.kind === 'function')) {
		const functions = types as Extract<StaticType, { kind: 'function' }>[];
		return { kind: 'function', returnType: mergeStaticTypes(functions.map(item => item.returnType)) };
	}
	return UNKNOWN_TYPE;
}

/** 提取方法体顶层的 return 字面量，嵌套函数不参与推断 */
function inferReturnedType(code: string, bodyStart: number, bodyEnd: number): StaticType {
	const returns: StaticType[] = [];
	let depth = 0;
	let i = bodyStart + 1;
	while (i < bodyEnd) {
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i);
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
			i++;
			continue;
		}
		if (c === '}' || c === ']' || c === ')') {
			depth--;
			i++;
			continue;
		}
		if (depth === 0 && code.startsWith('return', i) && !/[\w$]/.test(code[i - 1] ?? '') && !/[\w$]/.test(code[i + 6] ?? '')) {
			let valueStart = i + 6;
			while (valueStart < bodyEnd && /\s/.test(code[valueStart])) {
				valueStart++;
			}
			returns.push(inferLiteralType(code, valueStart, findValueEnd(code, valueStart, bodyEnd)));
			i = valueStart;
			continue;
		}
		i++;
	}
	return mergeStaticTypes(returns);
}

/** 取对象字面量（`openBrace` 指向 `{`）的顶层属性 */
function extractObjectEntries(code: string, openBrace: number): ObjectEntry[] {
	const end = findMatching(code, openBrace, '{', '}');
	if (end < 0) {
		return [];
	}
	const entries: ObjectEntry[] = [];
	let depth = 0;
	let i = openBrace + 1;
	while (i < end) {
		const c = code[i];
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			const next = skipString(code, i);
			let k = next;
			while (k < end && /\s/.test(code[k])) {
				k++;
			}
			if (depth === 0 && c !== '`' && code[k] === ':') {
				let valueStart = k + 1;
				while (valueStart < end && /\s/.test(code[valueStart])) {
					valueStart++;
				}
				const valueEnd = findValueEnd(code, valueStart, end);
				entries.push({ name: code.slice(i + 1, next - 1), offset: i + 1, valueStart, valueEnd });
				i = valueEnd;
				continue;
			}
			i = next;
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
			i++;
			continue;
		}
		if (c === '}' || c === ']' || c === ')') {
			depth--;
			i++;
			continue;
		}
		if (depth === 0 && /[A-Za-z_$]/.test(c)) {
			let j = i;
			while (j < end && /[\w$]/.test(code[j])) {
				j++;
			}
			const name = code.slice(i, j);
			let k = j;
			while (k < end && /\s/.test(code[k])) {
				k++;
			}
			if (code[k] === ':') {
				let valueStart = k + 1;
				while (valueStart < end && /\s/.test(code[valueStart])) {
					valueStart++;
				}
				const valueEnd = findValueEnd(code, valueStart, end);
				entries.push({ name, offset: i, valueStart, valueEnd });
				// 值里的标识符不是对象的下一项，直接跳到该值末尾
				i = valueEnd;
				continue;
			}
			if (code[k] === '(') {
				const closeParams = findMatching(code, k, '(', ')');
				let bodyStart = closeParams + 1;
				while (bodyStart < end && /\s/.test(code[bodyStart])) {
					bodyStart++;
				}
				if (closeParams > 0 && code[bodyStart] === '{') {
					const bodyEnd = findMatching(code, bodyStart, '{', '}');
					if (bodyEnd > 0 && bodyEnd <= end) {
						entries.push({ name, offset: i, bodyStart, bodyEnd });
						i = bodyEnd + 1;
						continue;
					}
				}
			}
			// 简写属性是已知字段，但其值类型无法从对象字面量本身确定
			if (code[k] === ',' || k >= end) {
				entries.push({ name, offset: i });
			}
			i = j;
			continue;
		}
		i++;
	}
	return entries;
}

/** 取字符串数组（`openBracket` 指向 `[`）里的字符串字面量 */
function stringArrayEntries(code: string, openBracket: number): ObjectEntry[] {
	const end = findMatching(code, openBracket, '[', ']');
	if (end < 0) {
		return [];
	}
	const entries: ObjectEntry[] = [];
	let i = openBracket + 1;
	while (i < end) {
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			const next = skipString(code, i);
			entries.push({ name: code.slice(i + 1, next - 1), offset: i + 1 });
			i = next;
			continue;
		}
		i++;
	}
	return entries;
}

/** 从 public / props 字段的值里提取字符串数组作为枚举候选 */
function enumValuesForEntry(code: string, entry: ObjectEntry): string[] | undefined {
	if (entry.valueStart === undefined || entry.valueEnd === undefined) {
		return undefined;
	}
	const slice = code.slice(entry.valueStart, entry.valueEnd);
	const bracket = slice.indexOf('[');
	if (bracket < 0) {
		return undefined;
	}
	const values = extractStringLiterals(code, entry.valueStart + bracket);
	return values.length ? values : undefined;
}

/** 取 `[` 开头的数组里的字符串字面量 */
function extractStringLiterals(code: string, openBracket: number): string[] {
	const end = findMatching(code, openBracket, '[', ']');
	if (end < 0) {
		return [];
	}
	const values: string[] = [];
	let i = openBracket + 1;
	while (i < end) {
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			const next = skipString(code, i);
			values.push(code.slice(i + 1, next - 1));
			i = next;
			continue;
		}
		i++;
	}
	return values;
}

/** 在组件对象的顶层找到 name 属性的值区间 */
function findPropertyValue(
	code: string,
	openBrace: number,
	closeBrace: number,
	name: string
): { start: number; end: number } | undefined {
	let depth = 0;
	let i = openBrace + 1;
	while (i < closeBrace) {
		const c = code[i];
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i);
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
			i++;
			continue;
		}
		if (c === '}' || c === ']' || c === ')') {
			depth--;
			i++;
			continue;
		}
		if (depth === 0 && /[A-Za-z_$]/.test(c)) {
			let j = i;
			while (j < closeBrace && /[\w$]/.test(code[j])) {
				j++;
			}
			const prop = code.slice(i, j);
			if (prop === name) {
				let k = j;
				while (k < closeBrace && /\s/.test(code[k])) {
					k++;
				}
				if (code[k] === ':') {
					let start = k + 1;
					while (start < closeBrace && /\s/.test(code[start])) {
						start++;
					}
					return { start, end: findValueEnd(code, start, closeBrace) };
				}
			}
			i = j;
			continue;
		}
		i++;
	}
	return undefined;
}

/** 从 start 起找到顶层逗号或对象结束处，作为值结束位置 */
function findValueEnd(code: string, start: number, limit: number): number {
	let depth = 0;
	for (let i = start; i < limit; i++) {
		const c = code[i];
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd - 1;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i) - 1;
			continue;
		}
		if (c === '{' || c === '[' || c === '(') {
			depth++;
			continue;
		}
		if (c === '}' || c === ']' || c === ')') {
			if (depth === 0) {
				return i;
			}
			depth--;
			continue;
		}
		if (depth === 0 && c === ',') {
			return i;
		}
	}
	return limit;
}

/** 找到与 openIndex 处括号匹配的闭合下标 */
function findMatching(code: string, openIndex: number, open: string, close: string): number {
	let depth = 0;
	for (let i = openIndex; i < code.length; i++) {
		const c = code[i];
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd - 1;
			continue;
		}
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i) - 1;
			continue;
		}
		if (c === open) {
			depth++;
		} else if (c === close) {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

/** 跳过注释，返回注释之后的下标；不在注释处返回 -1 */
function skipComment(code: string, i: number): number {
	if (code[i] === '/' && code[i + 1] === '/') {
		const nl = code.indexOf('\n', i);
		return nl < 0 ? code.length : nl + 1;
	}
	if (code[i] === '/' && code[i + 1] === '*') {
		const end = code.indexOf('*/', i + 2);
		return end < 0 ? code.length : end + 2;
	}
	return -1;
}

/** 跳过字符串字面量，返回闭合引号之后的下标（未闭合时在换行处停止） */
function skipString(code: string, i: number): number {
	const quote = code[i];
	i++;
	while (i < code.length) {
		const c = code[i];
		if (c === '\\') {
			i += 2;
			continue;
		}
		if (c === quote) {
			return i + 1;
		}
		// 单行字符串遇到换行视为未闭合，避免吞掉后续代码
		if (c === '\n' && quote !== '`') {
			return i;
		}
		i++;
	}
	return i;
}

/** 提取自定义组件对外暴露的属性名（public / props） */
export function extractPublicFields(uxText: string): string[] {
	return extractModelFromUx(uxText).fields
		.filter(field => field.section === 'public' || field.section === 'props')
		.map(field => field.name);
}

/** 提取 public / props 字段及其枚举候选值，用于自定义组件属性值补全 */
export function extractPublicFieldValues(uxText: string): Map<string, string[]> {
	const result = new Map<string, string[]>();
	for (const field of extractModelFromUx(uxText).fields) {
		if ((field.section === 'public' || field.section === 'props') && field.values?.length) {
			result.set(field.name, field.values);
		}
	}
	return result;
}

/** 供 script 能力复用的组件字段信息 */
export interface ComponentField {
	name: string;
	section: string;
	isMethod: boolean;
	/** 声明名在根 `.ux` 文本中的偏移 */
	offset: number;
}

/** 提取组件实例字段（data/public/private/props/computed/methods） */
export function extractComponentFields(uxText: string): ComponentField[] {
	return extractModelFromUx(uxText).fields.map(field => ({
		name: field.name,
		section: field.section,
		isMethod: field.isMethod,
		offset: field.offset,
	}));
}

/** 收集字段在 `.ux` 全文中的出现位置：声明 + 模板表达式/事件 + script 代码 */
export function collectFieldOccurrences(rootText: string, name: string, declarationOffset: number): number[] {
	const found = new Set<number>([declarationOffset]);
	const blocks = parseUxBlocks(rootText);
	const templateBlock = blocks.find(block => block.tag === 'template');
	const templateStart = templateBlock?.contentStart ?? 0;
	const templateEnd = templateBlock?.contentEnd ?? rootText.length;

	const templateText = rootText.slice(templateStart, templateEnd);
	for (const local of templateIdentifierOffsets(templateText, name)) {
		found.add(templateStart + local);
	}

	const scriptBlock = blocks.find(block => block.tag === 'script');
	if (scriptBlock) {
		const code = rootText.slice(scriptBlock.contentStart, scriptBlock.contentEnd);
		for (const local of scriptIdentifierOffsets(code, name)) {
			found.add(scriptBlock.contentStart + local);
		}
	}

	return [...found].sort((a, b) => a - b);
}

/** 模板文本里 `{{ }}` 与事件属性值中的标识符偏移 */
function templateIdentifierOffsets(text: string, name: string): number[] {
	const offsets: number[] = [];
	const pattern = /\{\{([\s\S]*?)\}\}/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const body = match[1];
		const base = match.index + 2;
		for (const local of findIdentifierOffsets(body, name)) {
			offsets.push(base + local);
		}
	}

	for (const tag of parseTemplateTags(text)) {
		if (tag.closing) {
			continue;
		}
		for (const attr of tag.attributes) {
			if (!isEventAttribute(attr.name) || attr.valueStart === undefined || attr.valueEnd === undefined) {
				continue;
			}
			const raw = text.slice(attr.valueStart, attr.valueEnd);
			if (raw.trim() === name) {
				offsets.push(attr.valueStart + raw.indexOf(name));
			}
		}
	}
	return offsets;
}

/** 代码里（跳过字符串与注释）整词匹配的标识符偏移 */
function scriptIdentifierOffsets(code: string, name: string): number[] {
	const offsets: number[] = [];
	let i = 0;
	while (i < code.length) {
		const commentEnd = skipComment(code, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		const c = code[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipString(code, i);
			continue;
		}
		if (/[A-Za-z_$]/.test(c)) {
			let j = i;
			while (j < code.length && /[\w$]/.test(code[j])) {
				j++;
			}
			if (code.slice(i, j) === name) {
				offsets.push(i);
			}
			i = j;
			continue;
		}
		i++;
	}
	return offsets;
}

/** 在文本中查找整词标识符（排除属性访问 `.name`） */
function findIdentifierOffsets(text: string, name: string): number[] {
	const escaped = escapeRegExp(name);
	const re = new RegExp(`(?<![\\w$.])${escaped}(?![\\w$])`, 'g');
	const offsets: number[] = [];
	let match: RegExpExecArray | null;
	while ((match = re.exec(text))) {
		offsets.push(match.index);
	}
	return offsets;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
