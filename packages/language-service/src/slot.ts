import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CompletionItem, Diagnostic, LocationLink } from 'vscode-languageserver-types';
import { CompletionItemKind, DiagnosticSeverity, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseUxBlocks } from '@velo/language-core';
import { findAttributeValueContext, offsetToPosition, parseTemplateTags } from './templateText';
import type { TemplateAttribute, TemplateTag } from './templateText';

/** 被引入组件中的一个静态插槽声明；空名称表示默认插槽 */
interface SlotDefinition {
	name: string;
	tagStart: number;
	tagEnd: number;
	valueStart?: number;
	valueEnd?: number;
}

interface ImportedSlotComponent {
	name: string;
	srcRaw: string;
	srcPath: string;
	srcText: string;
	hasTemplate: boolean;
	/** 存在动态插槽名时不做静态未知名称诊断 */
	hasDynamicSlotName: boolean;
	slots: SlotDefinition[];
}

interface SlotUsage {
	component: ImportedSlotComponent;
	attribute: TemplateAttribute;
}

/**
 * 自定义组件插槽联动：仅处理自定义组件的直接子节点上的静态 slot 属性。
 * 未写 slot 或写空值都表示默认插槽；动态值交给模板表达式服务，不做静态名称校验。
 */
export function createSlotPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-slot',
		capabilities: {
			completionProvider: { triggerCharacters: ['"', "'"] },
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
				const script = context.language.scripts.get(resolveRootUri(documentUri));
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};
			const getComponents = (documentUri: string): ImportedSlotComponent[] => {
				const rootText = readRootText(documentUri);
				if (!rootText) {
					return [];
				}
				const baseDir = path.dirname(resolveRootUri(documentUri).fsPath);
				return parseSlotComponents(rootText, baseDir);
			};

			return {
				// 与 HTML 服务及其他模板补全并列返回
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const usage = findSlotUsage(text, offset, getComponents(document.uri));
					if (!usage) {
						return undefined;
					}
					const valueStart = usage.attribute.valueStart!;
					const typed = text.slice(valueStart, offset);
					const prefix = /[\w-]*$/.exec(typed)?.[0] ?? '';
					const prefixStart = offset - prefix.length;
					const names = [...new Set(usage.component.slots.map(slot => slot.name).filter(Boolean))];
					const items: CompletionItem[] = names
						.filter(name => !prefix || name.startsWith(prefix))
						.map(name => ({
							label: name,
							kind: CompletionItemKind.Value,
							detail: `插槽 · ${usage.component.name}`,
							filterText: name,
							sortText: '0_' + name,
							documentation: {
								kind: MarkupKind.Markdown,
								value: `来源：\`${usage.component.srcRaw}\` 中的 \`<slot name="${name}">\``,
							},
							textEdit: {
								range: {
									start: document.positionAt(prefixStart),
									end: document.positionAt(offset),
								},
								newText: name,
							},
							insertTextFormat: InsertTextFormat.PlainText,
						}));
					return items.length ? { isIncomplete: true, items } : undefined;
				},

				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const usage = findSlotUsage(text, offset, getComponents(document.uri));
					if (!usage) {
						return undefined;
					}
					const value = slotValue(text, usage.attribute);
					const definitions = findSlotDefinitions(usage.component, value.name);
					if (!definitions.length) {
						return undefined;
					}
					const label = value.name || 'default';
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `**${label}** · ${usage.component.name} 的${value.name ? '具名' : '默认'}插槽\n\n来源：\`${usage.component.srcRaw}\``,
						},
						range: {
							start: document.positionAt(value.start),
							end: document.positionAt(value.end),
						},
					};
				},

				provideDefinition(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const usage = findSlotUsage(text, offset, getComponents(document.uri));
					if (!usage) {
						return undefined;
					}
					const value = slotValue(text, usage.attribute);
					const definitions = findSlotDefinitions(usage.component, value.name);
					return definitions.length
						? definitions.map(slot => slotDefinitionLink(usage.component, slot))
						: undefined;
				},

				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const tags = parseTemplateTags(text);
					const components = getComponents(document.uri);
					if (!tags.length || !components.length) {
						return undefined;
					}
					const parents = directParents(text, tags);
					const diagnostics: Diagnostic[] = [];
					for (let index = 0; index < tags.length; index++) {
						const tag = tags[index];
						if (tag.closing) {
							continue;
						}
						const component = findImport(components, tags[parents[index]]?.name ?? '');
						if (!component?.hasTemplate || component.hasDynamicSlotName) {
							continue;
						}
						for (const attribute of tag.attributes) {
							if (attribute.name.toLowerCase() !== 'slot' || attribute.valueStart === undefined) {
								continue;
							}
							const value = slotValue(text, attribute);
							if (value.dynamic || !value.name || findSlotDefinitions(component, value.name).length) {
								continue;
							}
							const available = availableSlotNames(component);
							diagnostics.push({
								range: {
									start: document.positionAt(value.start),
									end: document.positionAt(value.end),
								},
								message: available.length
									? `Unknown slot '${value.name}' on <${component.name}>. Available slots: ${available.join(', ')}.`
									: `Unknown slot '${value.name}' on <${component.name}>. The component does not declare any slots.`,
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

/** 定位直接子节点上的静态 slot 属性值 */
function findSlotUsage(text: string, offset: number, components: ImportedSlotComponent[]): SlotUsage | undefined {
	const context = findAttributeValueContext(text, offset);
	if (!context || context.attrName !== 'slot') {
		return undefined;
	}
	const raw = text.slice(context.valueStart, context.valueEnd);
	if (raw.includes('{{') || raw.includes('}}')) {
		return undefined;
	}
	const tags = parseTemplateTags(text);
	const index = tags.findIndex(tag =>
		!tag.closing && tag.attributes.some(attribute => attribute.valueStart === context.valueStart)
	);
	if (index < 0) {
		return undefined;
	}
	const attribute = tags[index].attributes.find(item =>
		item.name.toLowerCase() === 'slot' && item.valueStart === context.valueStart
	);
	if (!attribute) {
		return undefined;
	}
	const parents = directParents(text, tags);
	const component = findImport(components, tags[parents[index]]?.name ?? '');
	return component ? { component, attribute } : undefined;
}

/** 计算每个开标签的直接父标签下标，未匹配时使用 -1 */
function directParents(text: string, tags: TemplateTag[]): number[] {
	const parents = new Array<number>(tags.length).fill(-1);
	const stack: number[] = [];
	for (let index = 0; index < tags.length; index++) {
		const tag = tags[index];
		if (tag.closing) {
			for (let i = stack.length - 1; i >= 0; i--) {
				if (tags[stack[i]].name.toLowerCase() === tag.name.toLowerCase()) {
					stack.splice(i, 1);
					break;
				}
			}
			continue;
		}
		parents[index] = stack.length ? stack[stack.length - 1] : -1;
		if (!/\/\s*>$/.test(text.slice(tag.start, tag.end + 1))) {
			stack.push(index);
		}
	}
	return parents;
}

/** 从当前文件的 import 声明读取组件模板及插槽 */
function parseSlotComponents(rootText: string, baseDir: string): ImportedSlotComponent[] {
	const result: ImportedSlotComponent[] = [];
	const seen = new Set<string>();
	for (const tag of parseTemplateTags(rootText)) {
		if (tag.closing || tag.name.toLowerCase() !== 'import') {
			continue;
		}
		const name = staticAttributeValue(rootText, tag, 'name');
		const src = staticAttributeValue(rootText, tag, 'src');
		if (!name || !src || seen.has(name) || /^[a-z]+:\/\//i.test(src)) {
			continue;
		}
		seen.add(name);
		const srcPath = path.resolve(baseDir, src.replace(/^\/+/, ''));
		let srcText = '';
		let hasTemplate = false;
		let hasDynamicSlotName = false;
		let slots: SlotDefinition[] = [];
		try {
			srcText = fs.readFileSync(srcPath, 'utf8');
			const parsed = extractSlotDefinitions(srcText);
			hasTemplate = parsed.hasTemplate;
			hasDynamicSlotName = parsed.hasDynamicSlotName;
			slots = parsed.slots;
		} catch {
			// 文件不存在或不可读时不校验插槽名，避免产生误报
		}
		result.push({ name, srcRaw: src, srcPath, srcText, hasTemplate, hasDynamicSlotName, slots });
	}
	return result;
}

/** 只扫描 template 区块，避免脚本字符串中的 slot 文本被误认为声明 */
function extractSlotDefinitions(source: string): {
	hasTemplate: boolean;
	hasDynamicSlotName: boolean;
	slots: SlotDefinition[];
} {
	const template = parseUxBlocks(source).find(block => block.tag === 'template');
	if (!template) {
		return { hasTemplate: false, hasDynamicSlotName: false, slots: [] };
	}
	const content = source.slice(template.contentStart, template.contentEnd);
	const slots: SlotDefinition[] = [];
	let hasDynamicSlotName = false;
	for (const tag of parseTemplateTags(content)) {
		if (tag.closing || tag.name.toLowerCase() !== 'slot') {
			continue;
		}
		const nameAttribute = tag.attributes.find(attribute => attribute.name.toLowerCase() === 'name');
		if (!nameAttribute) {
			slots.push({
				name: '',
				tagStart: template.contentStart + tag.start,
				tagEnd: template.contentStart + tag.end,
			});
			continue;
		}
		if (nameAttribute.valueStart === undefined) {
			continue;
		}
		const raw = content.slice(nameAttribute.valueStart, nameAttribute.valueEnd ?? nameAttribute.valueStart);
		if (raw.includes('{{') || raw.includes('}}')) {
			hasDynamicSlotName = true;
			continue;
		}
		const leading = raw.length - raw.trimStart().length;
		const name = raw.trim();
		slots.push({
			name,
			tagStart: template.contentStart + tag.start,
			tagEnd: template.contentStart + tag.end,
			valueStart: template.contentStart + nameAttribute.valueStart + leading,
			valueEnd: template.contentStart + nameAttribute.valueStart + leading + name.length,
		});
	}
	return { hasTemplate: true, hasDynamicSlotName, slots };
}

function staticAttributeValue(text: string, tag: TemplateTag, name: string): string | undefined {
	const attribute = tag.attributes.find(item => item.name.toLowerCase() === name);
	if (attribute?.valueStart === undefined) {
		return undefined;
	}
	const value = text.slice(attribute.valueStart, attribute.valueEnd ?? attribute.valueStart).trim();
	return value.includes('{{') ? undefined : value;
}

function slotValue(
	text: string,
	attribute: TemplateAttribute
): { name: string; start: number; end: number; dynamic: boolean } {
	const valueStart = attribute.valueStart ?? attribute.start;
	const valueEnd = attribute.valueEnd ?? valueStart;
	const raw = text.slice(valueStart, valueEnd);
	const name = raw.trim();
	const leading = raw.length - raw.trimStart().length;
	return {
		name,
		start: valueStart + leading,
		end: name ? valueStart + leading + name.length : valueEnd,
		dynamic: raw.includes('{{') || raw.includes('}}'),
	};
}

function findImport(components: ImportedSlotComponent[], name: string): ImportedSlotComponent | undefined {
	return components.find(component => component.name === name) ??
		components.find(component => component.name.toLowerCase() === name.toLowerCase());
}

function findSlotDefinitions(component: ImportedSlotComponent, name: string): SlotDefinition[] {
	return component.slots.filter(slot => slot.name === name);
}

function availableSlotNames(component: ImportedSlotComponent): string[] {
	return [...new Set(component.slots.map(slot => slot.name || 'default'))];
}

function slotDefinitionLink(component: ImportedSlotComponent, slot: SlotDefinition): LocationLink {
	const targetRange = {
		start: offsetToPosition(component.srcText, slot.tagStart),
		end: offsetToPosition(component.srcText, slot.tagEnd + 1),
	};
	const selectionStart = slot.valueStart ?? slot.tagStart + 1;
	const selectionEnd = slot.valueEnd ?? slot.tagStart + 1 + 'slot'.length;
	const targetSelectionRange = {
		start: offsetToPosition(component.srcText, selectionStart),
		end: offsetToPosition(component.srcText, selectionEnd),
	};
	return {
		targetUri: URI.file(component.srcPath).toString(),
		targetRange,
		targetSelectionRange,
	};
}
