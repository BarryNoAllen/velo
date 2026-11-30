import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CompletionItem, Diagnostic, LocationLink } from 'vscode-languageserver-types';
import {
	CompletionItemKind,
	DiagnosticSeverity,
	InsertTextFormat,
	MarkupKind,
} from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { extractComponentFields, extractPublicFieldValues } from './templateExpression';
import type { ComponentField } from './templateExpression';
import { findAttributeValueContext, isInsideExpression, offsetToPosition, parseTemplateTags } from './templateText';
import type { AttributeValueContext } from './templateText';
import { componentMap, components } from './data';

/** 由 `<import name="x" src="./x.ux">` 解析出的自定义组件 */
interface ImportedComponent {
	/** 标签名 */
	name: string;
	/** 原始 src，用于提示 */
	srcRaw: string;
	/** 解析后的绝对路径 */
	srcPath: string;
	/** 引入文件内容，用于定位属性定义 */
	srcText: string;
	/** public / props 暴露的属性名 */
	fields: string[];
	/** 属性名 -> 枚举候选值（用于属性值补全） */
	fieldValues: Map<string, string[]>;
	/** script 中通过 this.$emit / $dispatch / $broadcast 触发的事件 */
	events: ComponentEvent[];
	/** props 中标记了 required: true 的属性 */
	requiredProps: string[];
	/** this.$child('id'). 可访问的 methods / public / protected 成员 */
	childMembers: ComponentField[];
}

interface ComponentEvent {
	name: string;
	/** 事件名字符串内容在引入文件中的起始偏移 */
	offset: number;
	/** $emit / $dispatch / $broadcast */
	trigger: string;
}

const STRUCTURAL_TAGS = new Set(['block', 'slot', 'import', 'template', 'script', 'style']);

/** 光标所在的开/闭标签上下文 */
interface TagContext {
	/** 是否为 `</tag` */
	closing: boolean;
	tagName: string;
	/** `<` 的偏移 */
	tagStart: number;
	/** 标签名起始偏移 */
	nameStart: number;
	/** 标签名结束偏移 */
	nameEnd: number;
	/** 标签是否已有 `>` */
	hasGt: boolean;
	/** 光标是否位于标签名内 */
	inName: boolean;
}

/**
 * 自定义组件：解析 `<import>` 声明，提供标签名与属性的补全、hover，
 * 并支持从标签/属性/import.src 跳转到被引入的 `.ux` 文件。
 */
export function createCustomComponentPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-custom-component',
		capabilities: {
			// 标签名由 `<` 或 `/` 触发补全；`.` 同时用于 $child 成员补全
			completionProvider: { triggerCharacters: ['<', '/', '@', ':', '.', '"', "'", '('] },
			hoverProvider: true,
			definitionProvider: true,
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embedded = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				return decoded ? decoded[0] : embedded;
			};

			const readRootText = (documentUri: string): string | undefined => {
				const rootUri = resolveRootUri(documentUri);
				const script = context.language.scripts.get(rootUri);
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			const getImports = (documentUri: string, knownRootText?: string): ImportedComponent[] => {
				const rootText = knownRootText ?? readRootText(documentUri);
				if (!rootText) {
					return [];
				}
				const baseDir = path.dirname(resolveRootUri(documentUri).fsPath);
				return parseImports(rootText, baseDir);
			};

			return {
				// 与 HTML 服务的补全并列返回，避免被主补全锁定后跳过
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					const text = document.getText();
					const offset = document.offsetAt(position);
					if (document.languageId === 'javascript' || document.languageId === 'typescript') {
						const rootText = readRootText(document.uri);
						if (!rootText) {
							return undefined;
						}
						const imports = getImports(document.uri, rootText);
						return completeChildIds(document, rootText, imports, offset) ??
							completeChildMembers(document, rootText, imports, offset);
					}
					if (document.languageId !== 'html') {
						return undefined;
					}
					const imports = getImports(document.uri);
					const tag = tagContextAt(text, offset);
					if (!tag) {
						return undefined;
					}

					if (tag.inName) {
						return completeTagNames(document, imports, tag, offset);
					}
					const value = findAttributeValueContext(text, offset);
					if (value && value.tagName && !isInsideExpression(text, offset)) {
						if (value.tagName.toLowerCase() === 'component' && value.attrName.toLowerCase() === 'is') {
							return completeDynamicComponents(document, imports, value, offset);
						}
						const comp = findImport(imports, value.tagName);
						return comp ? completeAttributeValues(document, comp, value, offset) : undefined;
					}
					if (!tag.closing && !value) {
						return completeAttributes(document, imports, tag, offset);
					}
					return undefined;
				},

				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const imports = getImports(document.uri);
					if (!imports.length) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const tag = tagContextAt(text, offset);
					if (!tag) {
						return undefined;
					}

					if (tag.inName) {
						const comp = findImport(imports, text.slice(tag.nameStart, tag.nameEnd));
						if (!comp) {
							return undefined;
						}
						return {
							contents: {
								kind: MarkupKind.Markdown,
								value: `**${comp.name}** · 自定义组件\n\n来源：\`${comp.srcRaw}\``,
							},
						};
					}
					if (tag.closing || findAttributeValueContext(text, offset)) {
						return undefined;
					}
					const comp = findImport(imports, tag.tagName);
					const attr = attributeNameAt(text, offset, tag);
					if (!comp || !attr) {
						return undefined;
					}
					if (comp.fields.includes(attr)) {
						return {
							contents: {
								kind: MarkupKind.Markdown,
								value: `**${attr}** · 自定义组件属性\n\n来源：\`${comp.srcRaw}\``,
							},
						};
					}
					const events = eventsForAttribute(comp, attr);
					if (!events.length) {
						return undefined;
					}
					const triggers = [...new Set(events.map(event => event.trigger))].join(' / ');
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `**${attr}** · 自定义组件事件\n\n触发方式：\`${triggers}\`\n\n来源：\`${comp.srcRaw}\``,
						},
					};
				},

				provideDefinition(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);

					// `<import src="./x.ux">` 直接跳转到文件
					const value = findAttributeValueContext(text, offset);
					if (value?.tagName === 'import' && value.attrName === 'src') {
						const src = text.slice(value.valueStart, value.valueEnd).trim();
						const abs = src && !src.includes('{{') ? resolveLocal(src, path.dirname(resolveRootUri(document.uri).fsPath)) : undefined;
						return abs && fs.existsSync(abs) ? [fileLink(abs)] : undefined;
					}

					const imports = getImports(document.uri);
					if (!imports.length) {
						return undefined;
					}
					const tag = tagContextAt(text, offset);
					if (!tag) {
						return undefined;
					}

					if (tag.inName) {
						const comp = findImport(imports, text.slice(tag.nameStart, tag.nameEnd));
						return comp ? [fileLink(comp.srcPath)] : undefined;
					}
					if (tag.closing) {
						return undefined;
					}
					const comp = findImport(imports, tag.tagName);
					const attr = attributeNameAt(text, offset, tag);
					if (!comp || !attr) {
						return undefined;
					}
					if (comp.fields.includes(attr)) {
						return [fileLink(comp.srcPath, comp.srcText, findFieldOffset(comp.srcText, attr))];
					}
					const events = eventsForAttribute(comp, attr);
					return events.length
						? events.map(event => fileLink(comp.srcPath, comp.srcText, event.offset))
						: undefined;
				},

				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const imports = getImports(document.uri);
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					for (const tag of parseTemplateTags(text)) {
						const lower = tag.name.toLowerCase();
						if (tag.closing || STRUCTURAL_TAGS.has(lower)) {
							continue;
						}
						if (lower === 'component') {
							const isAttribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'is');
							if (isAttribute?.valueStart === undefined) {
								continue;
							}
							const value = text.slice(isAttribute.valueStart, isAttribute.valueEnd ?? isAttribute.valueStart).trim();
							if (!value || value.includes('{{') || findImport(imports, value) || isBuiltInDynamicComponent(value)) {
								continue;
							}
							const leadingSpace = text.slice(isAttribute.valueStart, isAttribute.valueEnd).search(/\S/);
							const valueStart = isAttribute.valueStart + Math.max(0, leadingSpace);
							diagnostics.push({
								range: {
									start: document.positionAt(valueStart),
									end: document.positionAt(valueStart + value.length),
								},
								message: `Unknown component '${value}' in 'is'. Expected an imported or built-in component.`,
								severity: DiagnosticSeverity.Warning,
								source: 'velo-quickapp',
							});
							continue;
						}
						const comp = findImport(imports, tag.name);
						if (!comp) {
							continue;
						}
						for (const required of comp.requiredProps) {
							const present = tag.attributes.some(attr => attr.name.toLowerCase() === required.toLowerCase());
							if (present) {
								continue;
							}
							diagnostics.push({
								range: {
									start: document.positionAt(tag.start + 1),
									end: document.positionAt(tag.start + 1 + tag.name.length),
								},
								message: `Missing required prop '${required}' on <${tag.name}>.`,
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

/** `<component is="...">` 的静态组件名补全；动态表达式由脚本能力处理 */
function completeDynamicComponents(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	imports: ImportedComponent[],
	value: AttributeValueContext,
	offset: number
) {
	const text = document.getText();
	const prefix = /[\w-]*$/.exec(text.slice(value.valueStart, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const items: CompletionItem[] = [];
	const addItem = (name: string, detail: string, documentation: string) => {
		if (prefix && !name.startsWith(prefix)) {
			return;
		}
		items.push({
			label: name,
			kind: CompletionItemKind.Class,
			detail,
			filterText: name,
			sortText: '0_' + name,
			documentation: { kind: MarkupKind.Markdown, value: documentation },
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	};
	for (const comp of imports) {
		addItem(comp.name, '动态自定义组件', `来源：\`${comp.srcRaw}\``);
	}
	for (const component of components) {
		if (findImport(imports, component.name) || !isBuiltInDynamicComponent(component.name)) {
			continue;
		}
		addItem(component.name, '动态内置组件', component.description ?? `内置组件 \`<${component.name}>\``);
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

function isBuiltInDynamicComponent(name: string): boolean {
	const lower = name.toLowerCase();
	return lower !== 'component' && !STRUCTURAL_TAGS.has(lower) && componentMap.has(lower);
}

function completeTagNames(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	imports: ImportedComponent[],
	tag: TagContext,
	offset: number
) {
	const text = document.getText();
	const prefix = text.slice(tag.nameStart, offset);
	const items: CompletionItem[] = [];
	for (const comp of imports) {
		if (prefix && !comp.name.startsWith(prefix)) {
			continue;
		}
		// 已有闭合 `>` 或闭标签时只替换名称，否则补上闭合标签
		const autoClose = !tag.closing && !tag.hasGt;
		items.push({
			label: comp.name,
			kind: CompletionItemKind.Class,
			detail: '自定义组件',
			filterText: comp.name,
			sortText: '0_' + comp.name,
			documentation: { kind: MarkupKind.Markdown, value: `来源：\`${comp.srcRaw}\`` },
			textEdit: {
				range: {
					start: document.positionAt(tag.nameStart),
					end: document.positionAt(tag.nameEnd),
				},
				newText: autoClose ? `${comp.name}>$0</${comp.name}>` : comp.name,
			},
			insertTextFormat: autoClose ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

function completeAttributes(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	imports: ImportedComponent[],
	tag: TagContext,
	offset: number
) {
	const comp = findImport(imports, tag.tagName);
	if (!comp || (!comp.fields.length && !comp.events.length)) {
		return undefined;
	}
	const text = document.getText();
	const prefix = /[\w@:.-]*$/.exec(text.slice(tag.nameEnd, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const items: CompletionItem[] = [];
	for (const field of comp.fields) {
		if (prefix && !field.startsWith(prefix)) {
			continue;
		}
		items.push({
			label: field,
			kind: CompletionItemKind.Property,
			detail: '自定义组件属性',
			filterText: field,
			sortText: '0_' + field,
			documentation: { kind: MarkupKind.Markdown, value: `来源：\`${comp.srcRaw}\`` },
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: field,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	const eventNames = [...new Set(comp.events.map(event => event.name))];
	for (const eventName of eventNames) {
		for (const attribute of [`@${eventName}`, `on${eventName}`]) {
			if (prefix && !attribute.startsWith(prefix)) {
				continue;
			}
			items.push({
				label: attribute,
				kind: CompletionItemKind.Event,
				detail: '自定义组件事件',
				filterText: attribute,
				sortText: '0_' + attribute,
				documentation: { kind: MarkupKind.Markdown, value: `来源：\`${comp.srcRaw}\`` },
				textEdit: {
					range: {
						start: document.positionAt(prefixStart),
						end: document.positionAt(offset),
					},
					newText: attribute,
				},
				insertTextFormat: InsertTextFormat.PlainText,
			});
		}
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** `this.$child('` 后仅补全自定义组件的静态 id */
function completeChildIds(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	rootText: string,
	imports: ImportedComponent[],
	offset: number
) {
	const before = document.getText().slice(0, offset);
	const match = /this\s*\.\s*\$child\s*\(\s*(['"]?)([\w-]*)$/.exec(before);
	if (!match) {
		return undefined;
	}
	const quote = match[1];
	const prefix = match[2];
	const prefixStart = offset - prefix.length;
	const items: CompletionItem[] = [];
	const seen = new Set<string>();
	for (const tag of parseTemplateTags(rootText)) {
		if (tag.closing) {
			continue;
		}
		const comp = findImport(imports, tag.name);
		const idAttribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		if (!comp || idAttribute?.valueStart === undefined) {
			continue;
		}
		const id = rootText.slice(idAttribute.valueStart, idAttribute.valueEnd ?? idAttribute.valueStart).trim();
		if (!id || id.includes('{{') || seen.has(id) || (prefix && !id.startsWith(prefix))) {
			continue;
		}
		seen.add(id);
		items.push({
			label: id,
			kind: CompletionItemKind.Value,
			detail: `<${tag.name}> · 自定义组件`,
			filterText: id,
			sortText: '0_' + id,
			documentation: { kind: MarkupKind.Markdown, value: `来源：\`${comp.srcRaw}\`` },
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: quote ? id : `'${id}'`,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** this.$child('id'). 后补全对应自定义组件的公开成员 */
function completeChildMembers(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	rootText: string,
	imports: ImportedComponent[],
	offset: number
) {
	const before = document.getText().slice(0, offset);
	const match = /this\s*\.\s*\$child\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*([A-Za-z_$][\w$]*)?$/.exec(before);
	if (!match) {
		return undefined;
	}
	const id = match[2];
	const prefix = match[3] ?? '';
	let comp: ImportedComponent | undefined;
	for (const tag of parseTemplateTags(rootText)) {
		if (tag.closing) {
			continue;
		}
		const idAttribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		if (
			idAttribute?.valueStart === undefined ||
			rootText.slice(idAttribute.valueStart, idAttribute.valueEnd ?? idAttribute.valueStart) !== id
		) {
			continue;
		}
		comp = findImport(imports, tag.name);
		if (comp) {
			break;
		}
	}
	if (!comp) {
		return undefined;
	}
	const component = comp;
	const prefixStart = offset - prefix.length;
	const items = component.childMembers
		.filter(member => !prefix || member.name.startsWith(prefix))
		.map(member => ({
			label: member.name,
			kind: member.isMethod ? CompletionItemKind.Method : CompletionItemKind.Property,
			detail: member.isMethod ? '自定义组件方法' : `自定义组件 ${member.section} 字段`,
			filterText: member.name,
			sortText: '0_' + member.name,
			documentation: { kind: MarkupKind.Markdown, value: `来源：\`${component.srcRaw}\`` },
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: member.name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 自定义组件属性值补全：public / props 字段的枚举候选 */
function completeAttributeValues(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	comp: ImportedComponent,
	value: AttributeValueContext,
	offset: number
) {
	const values =
		comp.fieldValues.get(value.attrName) ??
		comp.fieldValues.get(value.attrName.toLowerCase()) ??
		[...comp.fieldValues].find(([name]) => name.toLowerCase() === value.attrName.toLowerCase())?.[1];
	if (!values?.length) {
		return undefined;
	}
	const text = document.getText();
	const typed = text.slice(value.valueStart, offset);
	if (typed.includes('{{')) {
		return undefined;
	}
	const word = /[\w-]*$/.exec(typed)?.[0] ?? '';
	const wordStart = offset - word.length;
	const items: CompletionItem[] = [];
	for (const candidate of values) {
		if (word && !candidate.toLowerCase().startsWith(word.toLowerCase())) {
			continue;
		}
		items.push({
			label: candidate,
			kind: CompletionItemKind.Value,
			detail: '自定义组件属性值',
			filterText: candidate,
			sortText: '0_' + candidate,
			documentation: { kind: MarkupKind.Markdown, value: `来源：\`${comp.srcRaw}\`` },
			textEdit: {
				range: {
					start: document.positionAt(wordStart),
					end: document.positionAt(offset),
				},
				newText: candidate,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 解析 `<import>` 声明；仅处理本地相对路径 */
function parseImports(rootText: string, baseDir: string): ImportedComponent[] {
	const result: ImportedComponent[] = [];
	const seen = new Set<string>();
	const pattern = /<import\b([^>]*)>/gi;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(rootText))) {
		const name = getAttributeValue(match[1], 'name');
		const src = getAttributeValue(match[1], 'src');
		if (!name || !src || seen.has(name) || /^[a-z]+:\/\//i.test(src)) {
			continue;
		}
		seen.add(name);
		const srcPath = resolveLocal(src, baseDir);
		let srcText = '';
		let fields: string[] = [];
		let fieldValues = new Map<string, string[]>();
		let events: ComponentEvent[] = [];
		let requiredProps: string[] = [];
		let childMembers: ComponentField[] = [];
		if (fs.existsSync(srcPath)) {
			try {
				srcText = fs.readFileSync(srcPath, 'utf8');
				const componentFields = extractComponentFields(srcText);
				fields = componentFields
					.filter(field => field.section === 'public' || field.section === 'props')
					.map(field => field.name);
				fieldValues = extractPublicFieldValues(srcText);
				events = extractComponentEvents(srcText);
				requiredProps = extractRequiredProps(srcText, componentFields);
				childMembers = componentFields.filter(
					field => field.section === 'methods' || field.section === 'public' || field.section === 'protected'
				);
			} catch {
				// 文件读取失败时仍保留组件名，保证标签补全可用
			}
		}
		result.push({ name, srcRaw: src, srcPath, srcText, fields, fieldValues, events, requiredProps, childMembers });
	}
	return result;
}

/** 从引入组件的 script 中提取静态事件名及其触发位置 */
function extractComponentEvents(uxText: string): ComponentEvent[] {
	const events: ComponentEvent[] = [];
	const scriptPattern = /<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi;
	let match: RegExpExecArray | null;
	while ((match = scriptPattern.exec(uxText))) {
		const openEnd = match[0].indexOf('>');
		if (openEnd < 0) {
			continue;
		}
		const contentStart = match.index + openEnd + 1;
		collectScriptEvents(uxText, contentStart, contentStart + match[1].length, events);
	}
	return events;
}

function collectScriptEvents(text: string, start: number, end: number, events: ComponentEvent[]): void {
	let i = start;
	while (i < end) {
		const commentEnd = skipScriptComment(text, i, end);
		if (commentEnd > i) {
			i = commentEnd;
			continue;
		}
		const c = text[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipScriptString(text, i, end);
			continue;
		}
		if (text.startsWith('this', i) && (i === start || !/[\w$]/.test(text[i - 1]))) {
			const call = /^this\s*\.\s*\$(emit|dispatch|broadcast)\s*\(\s*/.exec(text.slice(i, end));
			if (call) {
				const quoteOffset = i + call[0].length;
				const quote = text[quoteOffset];
				if (quote === '"' || quote === "'") {
					const afterString = skipScriptString(text, quoteOffset, end);
					const closeQuote = afterString - 1;
					if (text[closeQuote] === quote) {
						const nameStart = quoteOffset + 1;
						const name = text.slice(nameStart, closeQuote);
						if (name) {
							events.push({ name, offset: nameStart, trigger: `$${call[1]}` });
						}
						i = afterString;
						continue;
					}
				}
			}
		}
		i++;
	}
}

/** props 描述对象自身的 required: true；不读取嵌套对象或动态值 */
function extractRequiredProps(uxText: string, fields: ComponentField[]): string[] {
	return fields
		.filter(field => field.section === 'props' && isRequiredProp(uxText, field))
		.map(field => field.name);
}

function isRequiredProp(text: string, field: ComponentField): boolean {
	let i = field.offset + field.name.length;
	while (/\s/.test(text[i] ?? '')) {
		i++;
	}
	if (text[i] !== ':') {
		return false;
	}
	i++;
	while (/\s/.test(text[i] ?? '')) {
		i++;
	}
	if (text[i] !== '{') {
		return false;
	}
	return hasTopLevelRequiredTrue(text, i);
}

function hasTopLevelRequiredTrue(text: string, openBrace: number): boolean {
	const end = findMatchingBrace(text, openBrace);
	if (end < 0) {
		return false;
	}
	let depth = 0;
	let i = openBrace + 1;
	while (i < end) {
		const commentEnd = skipScriptComment(text, i, end);
		if (commentEnd > i) {
			i = commentEnd;
			continue;
		}
		const c = text[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipScriptString(text, i, end);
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
		if (depth === 0 && text.startsWith('required', i) && !/[\w$]/.test(text[i - 1] ?? '')) {
			let j = i + 'required'.length;
			if (/[\w$]/.test(text[j] ?? '')) {
				i = j;
				continue;
			}
			while (/\s/.test(text[j] ?? '')) {
				j++;
			}
			if (text[j] === ':') {
				j++;
				while (/\s/.test(text[j] ?? '')) {
					j++;
				}
				if (text.startsWith('true', j) && !/[\w$]/.test(text[j + 4] ?? '')) {
					return true;
				}
			}
			i = j;
			continue;
		}
		i++;
	}
	return false;
}

function findMatchingBrace(text: string, openBrace: number): number {
	let depth = 0;
	for (let i = openBrace; i < text.length; i++) {
		const commentEnd = skipScriptComment(text, i, text.length);
		if (commentEnd > i) {
			i = commentEnd - 1;
			continue;
		}
		const c = text[i];
		if (c === '"' || c === "'" || c === '`') {
			i = skipScriptString(text, i, text.length) - 1;
			continue;
		}
		if (c === '{') {
			depth++;
		} else if (c === '}') {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

/** 返回注释结束偏移；不是注释时返回原偏移 */
function skipScriptComment(text: string, index: number, end: number): number {
	if (text[index] === '/' && text[index + 1] === '/') {
		const newline = text.indexOf('\n', index + 2);
		return newline < 0 || newline >= end ? end : newline + 1;
	}
	if (text[index] === '/' && text[index + 1] === '*') {
		const close = text.indexOf('*/', index + 2);
		return close < 0 || close + 2 > end ? end : close + 2;
	}
	return index;
}

/** 返回字符串结束后的偏移；支持转义，模板字符串按整体跳过 */
function skipScriptString(text: string, start: number, end: number): number {
	const quote = text[start];
	let i = start + 1;
	while (i < end) {
		const c = text[i];
		if (c === '\\') {
			i += 2;
			continue;
		}
		if (c === quote) {
			return i + 1;
		}
		if (quote !== '`' && (c === '\n' || c === '\r')) {
			return i;
		}
		i++;
	}
	return end;
}

function getAttributeValue(attributes: string, name: string): string | undefined {
	const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
	const match = re.exec(attributes);
	return match ? (match[1] ?? match[2] ?? '') : undefined;
}

/** 相对当前 `.ux` 所在目录解析本地路径；`/x` 视为相对当前目录 */
function resolveLocal(src: string, baseDir: string): string {
	return path.resolve(baseDir, src.replace(/^\/+/, ''));
}

function findImport(imports: ImportedComponent[], name: string): ImportedComponent | undefined {
	return imports.find(item => item.name === name);
}

function eventsForAttribute(comp: ImportedComponent, attribute: string): ComponentEvent[] {
	const eventName = attribute.startsWith('@')
		? attribute.slice(1)
		: /^on./i.test(attribute)
			? attribute.slice(2)
			: '';
	if (!eventName) {
		return [];
	}
	const exact = comp.events.filter(event => event.name === eventName);
	return exact.length
		? exact
		: comp.events.filter(event => event.name.toLowerCase() === eventName.toLowerCase());
}

/** 取光标处的属性名（不跨越空白与引号） */
function attributeNameAt(text: string, offset: number, tag: TagContext): string | undefined {
	if (offset <= tag.nameEnd) {
		return undefined;
	}
	let start = offset;
	while (start > tag.nameEnd && /[\w@:.-]/.test(text[start - 1])) {
		start--;
	}
	let end = offset;
	while (end < text.length && /[\w@:.-]/.test(text[end])) {
		end++;
	}
	if (start === end) {
		return undefined;
	}
	return text.slice(start, end);
}

/** 定位开/闭标签；光标需位于标签内 */
function tagContextAt(text: string, offset: number): TagContext | undefined {
	const lt = text.lastIndexOf('<', offset);
	if (lt < 0) {
		return undefined;
	}
	// 表达式（如 `{{ a < b }}`）里的 `<` 不是标签起始
	if (isInsideExpression(text, lt)) {
		return undefined;
	}
	let i = lt + 1;
	let closing = false;
	if (text[i] === '/') {
		closing = true;
		i++;
	} else if (text[i] === '!' || text[i] === '?') {
		return undefined;
	}

	const nameStart = i;
	let nameEnd = nameStart;
	while (nameEnd < text.length && /[\w-]/.test(text[nameEnd])) {
		nameEnd++;
	}

	// 只有 `>` 前没有新的 `<` 时才算同一个标签的结束，
	// 避免刚输入 `<` 时把后面的闭标签误当作当前标签结束
	const nextLt = text.indexOf('<', lt + 1);
	const gt = findTagEnd(text, lt);
	const tagEnd = gt >= 0 && (nextLt < 0 || gt < nextLt) ? gt : -1;
	if (tagEnd >= 0 && tagEnd < offset) {
		return undefined;
	}

	return {
		closing,
		tagName: text.slice(nameStart, nameEnd),
		tagStart: lt,
		nameStart,
		nameEnd,
		hasGt: tagEnd >= 0,
		inName: offset >= nameStart && offset <= nameEnd,
	};
}

/** 引号感知地查找标签结束 `>` */
function findTagEnd(text: string, lt: number): number {
	let quote = '';
	for (let i = lt + 1; i < text.length; i++) {
		const c = text[i];
		if (quote) {
			if (c === quote) {
				quote = '';
			}
		} else if (c === '"' || c === "'") {
			quote = c;
		} else if (c === '>') {
			return i;
		}
	}
	return -1;
}

/** 在引入文件中查找属性定义所在偏移 */
function findFieldOffset(text: string, field: string): number {
	const re = new RegExp(`\\b${escapeRegExp(field)}\\s*:`, 'g');
	const match = re.exec(text);
	return match ? match.index : 0;
}

function fileLink(filePath: string, fileText = '', index = 0): LocationLink {
	const targetUri = URI.file(filePath).toString();
	const range =
		index > 0
			? { start: offsetToPosition(fileText, index), end: offsetToPosition(fileText, index) }
			: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } };
	return { targetUri, targetRange: range, targetSelectionRange: range };
}

/** 读取 `<import>` 组件的对外属性与事件，供标签诊断复用 */
export function getImportedComponentFields(rootText: string, baseDir: string): Map<string, string[]> {
	return new Map(
		parseImports(rootText, baseDir).map(item => {
			const attributes = new Set(item.fields);
			for (const event of item.events) {
				for (const attribute of [`@${event.name}`, `on${event.name}`]) {
					attributes.add(attribute);
					attributes.add(attribute.toLowerCase());
				}
			}
			return [item.name, [...attributes]];
		})
	);
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
