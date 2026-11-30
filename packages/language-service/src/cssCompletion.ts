import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem } from 'vscode-languageserver-types';
import { InsertTextFormat } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { commonData } from './data';
import type { StyleData } from './data';
import { supportedStyles } from './inlineStyle';
import { parseTemplateTags } from './templateText';
import { buildPropertySnippet } from './styleSnippet';

/** CSS 服务对属性补全的插入文本，例如 `flex-direction: $0;` */
const PROPERTY_SNIPPET = /^([\w-]+): \$0;$/;

interface CssDocument {
	uri: string;
	getText(): string;
	offsetAt(position: { line: number; character: number }): number;
}

interface StyleScope {
	styles: StyleData[];
	propertyName?: string;
	inValue: boolean;
}

interface RuleContext {
	selector: string;
	declarationStart: number;
}

interface TemplateElement {
	name: string;
	classes: Set<string>;
	id?: string;
}

/**
 * `<style>` 区块的体验优化：按当前 `.ux` 的 template/style 对应关系
 * 限制组件私有样式，并为多枚举值样式填入默认值、列出全部可选值。
 */
export function withCssPropertyDefaults(plugin: LanguageServicePlugin): LanguageServicePlugin {
	const create = plugin.create;
	plugin.create = context => {
		const service = create(context);
		const provideCompletionItems = service.provideCompletionItems;
		if (!provideCompletionItems) {
			return service;
		}

		const readUxRoot = (documentUri: string): string | undefined => {
			const decoded = context.decodeEmbeddedDocumentUri(URI.parse(documentUri));
			if (!decoded || !decoded[0].path.toLowerCase().endsWith('.ux')) {
				return undefined;
			}
			const script = context.language.scripts.get(decoded[0]);
			return script?.snapshot.getText(0, script.snapshot.getLength());
		};

		service.provideCompletionItems = async (...args) => {
			const result = await provideCompletionItems(...args);
			const rootText = readUxRoot(args[0].uri);
			const scope = rootText === undefined ? undefined : resolveStyleScope(args[0], args[1], rootText);
			const items = Array.isArray(result) ? result : result?.items;
			if (scope && items) {
				const filtered = filterScopedItems(items, scope);
				items.splice(0, items.length, ...filtered);
			}
			if (items) {
				for (const item of items) {
					applyDefaultValue(item, scope?.styles ?? commonData.styles);
				}
			}
			return result;
		};

		return service;
	};
	return plugin;
}

function applyDefaultValue(item: CompletionItem, styles: StyleData[]): void {
	const edit = item.textEdit;
	if (!edit || !('newText' in edit)) {
		return;
	}
	const match = PROPERTY_SNIPPET.exec(edit.newText);
	if (!match) {
		return;
	}
	const style = styles.find(item => item.name === match[1]);
	if (!style || (style.values?.length ?? 0) < 2) {
		return;
	}
	edit.newText = buildPropertySnippet(style);
	item.insertTextFormat = InsertTextFormat.Snippet;
	delete item.command;
}

/** 仅在能够确认当前 CSS 属于某个 .ux style 区块时启用作用域过滤 */
function resolveStyleScope(
	document: CssDocument,
	position: { line: number; character: number },
	rootText: string
): StyleScope | undefined {
	const css = document.getText();
	const blocks = parseUxBlocks(rootText);
	if (!blocks.some(block => block.tag === 'style' && rootText.slice(block.contentStart, block.contentEnd) === css)) {
		return undefined;
	}
	const rule = findRuleContext(css, document.offsetAt(position));
	if (!rule || rule.selector.startsWith('@')) {
		return undefined;
	}
	const declarations = css.slice(rule.declarationStart, document.offsetAt(position));
	// 只分析分号后的当前声明，避免把前一条属性的类型套用到后续补全
	const declaration = declarations.slice(declarations.lastIndexOf(';') + 1);
	const colon = declaration.indexOf(':');
	const propertyName = colon >= 0 ? declaration.slice(0, colon).trim().toLowerCase() : undefined;
	if (propertyName !== undefined && !/^[\w-]+$/.test(propertyName)) {
		return undefined;
	}
	const template = blocks.find(block => block.tag === 'template');
	const templateText = template ? rootText.slice(template.contentStart, template.contentEnd) : '';
	const tags = selectorTagNames(rule.selector, templateElements(templateText));
	return {
		styles: stylesForTags(tags),
		propertyName,
		inValue: colon >= 0,
	};
}

/** 找到光标所在的最内层规则，忽略字符串与注释中的大括号 */
function findRuleContext(text: string, offset: number): RuleContext | undefined {
	const stack: RuleContext[] = [];
	let segmentStart = 0;
	let i = 0;
	while (i < offset) {
		if (text[i] === '/' && text[i + 1] === '*') {
			const close = text.indexOf('*/', i + 2);
			i = close < 0 ? text.length : close + 2;
			continue;
		}
		if (text[i] === '"' || text[i] === "'") {
			i = skipCssString(text, i);
			continue;
		}
		if (text[i] === '{') {
			const selector = text.slice(segmentStart, i).replace(/\/\*[\s\S]*?\*\//g, '').trim();
			stack.push({ selector, declarationStart: i + 1 });
			segmentStart = i + 1;
		} else if (text[i] === '}') {
			stack.pop();
			segmentStart = i + 1;
		}
		i++;
	}
	if (stack.some(rule => /@(?:-[\w]+-)?keyframes\b/i.test(rule.selector))) {
		return undefined;
	}
	return stack[stack.length - 1];
}

function skipCssString(text: string, start: number): number {
	const quote = text[start];
	for (let i = start + 1; i < text.length; i++) {
		if (text[i] === '\\') {
			i++;
		} else if (text[i] === quote) {
			return i + 1;
		}
	}
	return text.length;
}

/** 类名与 id 只匹配当前 template；右复合选择器带标签时以标签为准 */
function selectorTagNames(selector: string, elements: TemplateElement[]): Set<string> {
	const tags = new Set<string>();
	const clean = selector
		.replace(/\/\*[\s\S]*?\*\//g, '')
		.replace(/:[\w-]+\([^)]*\)/g, '')
		.replace(/\[[^\]]*\]/g, '');
	for (const part of clean.split(',')) {
		const compound = part.trim().split(/[\s>+~]+/).pop() ?? '';
		const tag = /^[a-zA-Z][\w-]*/.exec(compound)?.[0].toLowerCase();
		if (tag) {
			tags.add(tag);
			continue;
		}
		const classes = [...compound.matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => match[1]);
		const id = /#([_a-zA-Z][\w-]*)/.exec(compound)?.[1];
		if (!classes.length && !id) {
			continue;
		}
		for (const element of elements) {
			if (classes.every(name => element.classes.has(name)) && (!id || element.id === id)) {
				tags.add(element.name);
			}
		}
	}
	return tags;
}

function templateElements(templateText: string): TemplateElement[] {
	const elements: TemplateElement[] = [];
	for (const tag of parseTemplateTags(templateText)) {
		if (tag.closing) {
			continue;
		}
		const classValue = tag.attributes.find(attr => attr.name.toLowerCase() === 'class');
		const idValue = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		const classText = classValue?.valueStart !== undefined
			? templateText.slice(classValue.valueStart, classValue.valueEnd ?? classValue.valueStart)
			: '';
		const id = idValue?.valueStart !== undefined
			? templateText.slice(idValue.valueStart, idValue.valueEnd ?? idValue.valueStart)
			: undefined;
		elements.push({
			name: tag.name.toLowerCase(),
			classes: new Set(classText.split(/\s+/).filter(Boolean)),
			id,
		});
	}
	return elements;
}

/** 多组件共用选择器时合并取值；仅公共样式始终作为兜底 */
function stylesForTags(tags: Set<string>): StyleData[] {
	const styles = new Map<string, StyleData>();
	const names = tags.size ? [...tags] : [undefined];
	for (const tag of names) {
		for (const style of supportedStyles(tag)) {
			const previous = styles.get(style.name);
			if (!previous) {
				styles.set(style.name, { ...style, values: style.values ? [...style.values] : undefined });
				continue;
			}
			const values = previous.values && style.values
				? [...new Set([...previous.values, ...style.values])]
				: undefined;
			styles.set(style.name, {
				...previous,
				values,
				default: previous.default === style.default ? previous.default : undefined,
			});
		}
	}
	return [...styles.values()];
}

function filterScopedItems(items: CompletionItem[], scope: StyleScope): CompletionItem[] {
	if (!scope.inValue) {
		const allowed = new Set(scope.styles.map(style => style.name));
		return items.filter(item => typeof item.label === 'string' && allowed.has(item.label));
	}
	const style = scope.styles.find(item => item.name === scope.propertyName);
	if (!style) {
		return [];
	}
	if (style.values?.length) {
		const allowed = new Set(style.values);
		return items.filter(item => typeof item.label === 'string' && allowed.has(item.label));
	}
	return items;
}
