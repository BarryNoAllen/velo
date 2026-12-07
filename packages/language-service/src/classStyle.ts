import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem, Diagnostic, LocationLink } from 'vscode-languageserver-types';
import {
	CompletionItemKind,
	DiagnosticSeverity,
	InsertTextFormat,
	MarkupKind,
} from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { findAttributeValueContext, offsetToPosition, parseTemplateTags } from './templateText';
import { isStyleLanguage, parseCssRules, parseSelectorList, stripCssComments } from './cssText';
import { isDiagnosticEnabled } from './config';

/** 结构化标签不参与 class 校验 */
const STRUCTURAL_TAGS = new Set(['block', 'slot', 'import', 'template', 'script', 'style']);

interface ClassRef {
	name: string;
	/** 类名起始偏移（不含 `.`） */
	start: number;
	end: number;
	/** 是否位于导入的自定义组件标签上 */
	imported: boolean;
}

/**
 * class 与样式选择器一致性：
 * - 模板中使用的静态 class 应在 `<style>` 中定义；
 * - `<style>` 中的类选择器应在模板中被使用（存在动态 class 时关闭反向检查）。
 */
export function createClassStylePlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-class-style',
		capabilities: {
			completionProvider: { triggerCharacters: ['.', '#', '"', "'"] },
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

			return {
				// 与 HTML / CSS 服务的补全并列返回
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					const text = document.getText();
					const offset = document.offsetAt(position);
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					if (document.languageId === 'html') {
						const context = styleAttributeAt(text, offset);
						if (!context || isImportedClass(text, context.valueStart, importNames(rootText))) {
							return undefined;
						}
						const style = collectStyleSelectors(rootText);
						if (!style.hasStyle) {
							return undefined;
						}
						const isId = context.attrName === 'id';
						const names = isId ? style.ids : style.classes;
						const prefix = /[^\s]*$/.exec(text.slice(context.valueStart, offset))?.[0] ?? '';
						const prefixStart = offset - prefix.length;
						const items: CompletionItem[] = [...names]
							.filter(name => !prefix || name.startsWith(prefix))
							.sort()
							.map(name => ({
								label: name,
								kind: CompletionItemKind.Value,
								detail: isId ? 'id · <style>' : 'class · <style>',
								filterText: name,
								sortText: (prefix ? '0_' : '1_') + name,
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
					}
					if (isStyleLanguage(document.languageId)) {
						const items = selectorCompletionItems(text, offset, rootText, p => document.positionAt(p));
						return items.length ? { isIncomplete: true, items } : undefined;
					}
					return undefined;
				},

				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const context = classAttributeAt(text, offset);
					if (!context) {
						return undefined;
					}
					const rootText = readRootText(document.uri);
					if (!rootText || isImportedClass(text, context.valueStart, importNames(rootText))) {
						return undefined;
					}
					// 光标位于具体类名上时只展示该类；否则展示该 class 属性下所有静态类的样式
					const token = classTokenAt(text, context.valueStart, context.valueEnd, offset);
					const tokens = token ? [token] : classTokensIn(text, context.valueStart, context.valueEnd);
					if (!tokens.length) {
						return undefined;
					}
					const rules = collectStyleRules(rootText).rules;
					const blocks: string[] = [];
					const seen = new Set<number>();
					for (const item of tokens) {
						for (const rule of rules) {
							if (seen.has(rule.start) || !rule.classes.some(cls => cls.name === item.name)) {
								continue;
							}
							seen.add(rule.start);
							blocks.push(rule.ruleText);
						}
					}
					if (!blocks.length) {
						return undefined;
					}
					// 规则原文已经包含选择器，不再额外展示 class 名称
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `\`\`\`css\n${blocks.join('\n\n')}\n\`\`\``,
						},
						range: {
							start: document.positionAt(token ? token.start : context.valueStart),
							end: document.positionAt(token ? token.end : context.valueEnd),
						},
					};
				},

				provideDefinition(document, position) {
					const text = document.getText();
					const offset = document.offsetAt(position);
					const rootText = readRootText(document.uri);
					if (!rootText) {
						return undefined;
					}
					if (isStyleLanguage(document.languageId)) {
						return selectorDefinition(
							document,
							text,
							offset,
							rootText,
							resolveRootUri(document.uri).toString()
						);
					}
					if (document.languageId !== 'html') {
						return undefined;
					}
					const context = classAttributeAt(text, offset);
					if (!context) {
						return undefined;
					}
					const token = classTokenAt(text, context.valueStart, context.valueEnd, offset);
					if (!token || isImportedClass(text, context.valueStart, importNames(rootText))) {
						return undefined;
					}
					for (const rule of collectStyleRules(rootText).rules) {
						const target = rule.classes.find(item => item.name === token.name);
						if (!target) {
							continue;
						}
						return [
							{
								targetUri: resolveRootUri(document.uri).toString(),
								targetRange: {
									start: offsetToPosition(rootText, rule.start),
									end: offsetToPosition(rootText, rule.end),
								},
								targetSelectionRange: {
									start: offsetToPosition(rootText, target.start),
									end: offsetToPosition(rootText, target.end),
								},
							} satisfies LocationLink,
						];
					}
					return undefined;
				},

				provideDiagnostics(document) {
					if (document.languageId === 'html') {
						if (!isDiagnosticEnabled('template')) {
							return undefined;
						}
						return checkTemplateClasses(document, document.getText(), readRootText(document.uri));
					}
					if (isStyleLanguage(document.languageId)) {
						if (!isDiagnosticEnabled('style')) {
							return undefined;
						}
						return checkStyleSelectors(document, document.getText(), readRootText(document.uri));
					}
					return undefined;
				},
			};
		},
	};
}

/** 模板侧：使用了但样式表中不存在的类名 */
function checkTemplateClasses(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string | undefined
): Diagnostic[] | undefined {
	if (!rootText) {
		return undefined;
	}
	const style = collectStyleSelectors(rootText);
	if (!style.hasStyle) {
		return undefined;
	}
	const imported = importNames(rootText);
	const { classes } = templateClassRefs(text, imported, 0);
	const diagnostics: Diagnostic[] = [];
	for (const ref of classes) {
		if (ref.imported || style.classes.has(ref.name)) {
			continue;
		}
		diagnostics.push({
			range: {
				start: document.positionAt(ref.start),
				end: document.positionAt(ref.end),
			},
			message: `Class '${ref.name}' is not defined in <style>.`,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	}
	return diagnostics.length ? diagnostics : undefined;
}

/** 样式侧：定义但模板中未使用的类选择器（有动态 class 时跳过） */
function checkStyleSelectors(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string | undefined
): Diagnostic[] | undefined {
	if (!rootText) {
		return undefined;
	}
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return undefined;
	}
	const content = rootText.slice(template.contentStart, template.contentEnd);
	const imported = importNames(rootText);
	const { classes, hasDynamic } = templateClassRefs(content, imported, template.contentStart);
	if (hasDynamic) {
		return undefined;
	}
	const used = new Set(classes.map(ref => ref.name));
	const diagnostics: Diagnostic[] = [];
	for (const ref of parseClassSelectors(text)) {
		if (used.has(ref.name)) {
			continue;
		}
		diagnostics.push({
			range: {
				start: document.positionAt(ref.start),
				end: document.positionAt(ref.end),
			},
			message: `Class selector '.${ref.name}' is not used in the template.`,
			severity: DiagnosticSeverity.Hint,
			source: 'velo-quickapp',
		});
	}
	return diagnostics.length ? diagnostics : undefined;
}

/** 收集 `<style>` 区块中的 class / id 选择器 */
function collectStyleSelectors(rootText: string): { hasStyle: boolean; classes: Set<string>; ids: Set<string> } {
	const classes = new Set<string>();
	const ids = new Set<string>();
	let hasStyle = false;
	for (const block of parseUxBlocks(rootText)) {
		if (block.tag !== 'style') {
			continue;
		}
		hasStyle = true;
		const content = rootText.slice(block.contentStart, block.contentEnd);
		for (const ref of parseClassSelectors(content)) {
			classes.add(ref.name);
		}
		for (const ref of parseClassSelectors(content, 0, '#')) {
			ids.add(ref.name);
		}
	}
	return { hasStyle, classes, ids };
}

/** 解析 CSS 文本中的类/ID 选择器，返回名称与绝对偏移 */
function parseClassSelectors(text: string, baseOffset = 0, marker: '.' | '#' = '.'): ClassRef[] {
	// 用等长空白替换注释，保证偏移不变
	const cleaned = text.replace(/\/\*[\s\S]*?\*\//g, match => ' '.repeat(match.length));
	const refs: ClassRef[] = [];
	let segmentStart = 0;
	for (let i = 0; i < cleaned.length; i++) {
		const char = cleaned[i];
		if (char !== '{' && char !== '}') {
			continue;
		}
		if (char === '{') {
			const selector = cleaned.slice(segmentStart, i);
			const pattern = new RegExp(`\\${marker}([A-Za-z_][\\w-]*)`, 'g');
			let match: RegExpExecArray | null;
			while ((match = pattern.exec(selector))) {
				const start = baseOffset + segmentStart + match.index + 1;
				refs.push({ name: match[1], start, end: start + match[1].length, imported: false });
			}
		}
		segmentStart = i + 1;
	}
	return refs;
}

/** 收集模板标签上的静态 class token */
function templateClassRefs(
	text: string,
	imported: Set<string>,
	baseOffset: number
): { classes: ClassRef[]; hasDynamic: boolean } {
	const classes: ClassRef[] = [];
	let hasDynamic = false;
	for (const tag of parseTemplateTags(text)) {
		if (tag.closing || STRUCTURAL_TAGS.has(tag.name.toLowerCase())) {
			continue;
		}
		const attribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'class');
		if (attribute?.valueStart === undefined) {
			continue;
		}
		const raw = text.slice(attribute.valueStart, attribute.valueEnd ?? attribute.valueStart);
		if (raw.includes('{{') || raw.includes('}}')) {
			hasDynamic = true;
			continue;
		}
		const isImported = imported.has(tag.name) || imported.has(tag.name.toLowerCase());
		const pattern = /\S+/g;
		let match: RegExpExecArray | null;
		while ((match = pattern.exec(raw))) {
			const start = baseOffset + attribute.valueStart + match.index;
			classes.push({ name: match[0], start, end: start + match[0].length, imported: isImported });
		}
	}
	return { classes, hasDynamic };
}

/** 从 `<import name="...">` 收集导入组件标签名 */
function importNames(rootText: string): Set<string> {
	const names = new Set<string>();
	for (const match of rootText.matchAll(/<import\b[^>]*\bname\s*=\s*(["'])([^"']+)\1/gi)) {
		names.add(match[2]);
	}
	return names;
}

interface StyleClassRef {
	name: string;
	start: number;
	end: number;
}

interface StyleRuleInfo {
	selector: string;
	/** 规则原文起始偏移（选择器开头） */
	start: number;
	/** 规则原文结束偏移（`}` 之后） */
	end: number;
	ruleText: string;
	classes: StyleClassRef[];
}

interface ClassValueContext {
	valueStart: number;
	valueEnd: number;
}

/** 定位光标所在的静态 class / id 属性值 */
function styleAttributeAt(text: string, offset: number): { attrName: 'class' | 'id'; valueStart: number; valueEnd: number } | undefined {
	const attribute = findAttributeValueContext(text, offset);
	if (!attribute || attribute.valueStart === undefined) {
		return undefined;
	}
	if (attribute.attrName !== 'class' && attribute.attrName !== 'id') {
		return undefined;
	}
	const valueEnd = attribute.valueEnd ?? attribute.valueStart;
	const raw = text.slice(attribute.valueStart, valueEnd);
	if (raw.includes('{{') || raw.includes('}}')) {
		return undefined;
	}
	return { attrName: attribute.attrName, valueStart: attribute.valueStart, valueEnd };
}

/** 定位光标所在的静态 class 属性值（光标落在 `class` 属性名上时取其值范围） */
function classAttributeAt(text: string, offset: number): ClassValueContext | undefined {
	const context = styleAttributeAt(text, offset);
	if (context?.attrName === 'class') {
		return { valueStart: context.valueStart, valueEnd: context.valueEnd };
	}
	return classAttributeNameAt(text, offset);
}

/** 光标位于 `class` 属性名上时，返回该属性值的范围 */
function classAttributeNameAt(text: string, offset: number): ClassValueContext | undefined {
	const tagStart = text.lastIndexOf('<', offset);
	if (tagStart < 0 || text[tagStart + 1] === '/') {
		return undefined;
	}
	const tagEnd = text.indexOf('>', tagStart);
	if (tagEnd !== -1 && tagEnd < offset) {
		return undefined;
	}
	const limit = tagEnd < 0 ? text.length : tagEnd;
	const tagText = text.slice(tagStart, limit);
	const pattern = /\bclass\s*=\s*(["'])/gi;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(tagText))) {
		const nameStart = tagStart + match.index;
		if (offset < nameStart || offset > nameStart + 'class'.length) {
			continue;
		}
		const quote = match[1];
		const valueStart = tagStart + match.index + match[0].length;
		const valueEnd = text.indexOf(quote, valueStart);
		const rawEnd = valueEnd < 0 ? text.length : valueEnd;
		const raw = text.slice(valueStart, rawEnd);
		if (raw.includes('{{') || raw.includes('}}')) {
			return undefined;
		}
		return { valueStart, valueEnd: rawEnd };
	}
	return undefined;
}

/** 取 class 值中光标所在的类名 token */
function classTokenAt(
	text: string,
	valueStart: number,
	valueEnd: number,
	offset: number
): StyleClassRef | undefined {
	let start = valueStart;
	while (start < valueEnd) {
		while (start < valueEnd && /\s/.test(text[start])) {
			start++;
		}
		if (start >= valueEnd) {
			break;
		}
		let end = start;
		while (end < valueEnd && !/\s/.test(text[end])) {
			end++;
		}
		if (offset >= start && offset <= end) {
			return { name: text.slice(start, end), start, end };
		}
		start = end;
	}
	return undefined;
}

/** 取 class 值中所有静态类名 token */
function classTokensIn(text: string, valueStart: number, valueEnd: number): StyleClassRef[] {
	const refs: StyleClassRef[] = [];
	const raw = text.slice(valueStart, valueEnd);
	for (const match of raw.matchAll(/\S+/g)) {
		const start = valueStart + match.index;
		refs.push({ name: match[0], start, end: start + match[0].length });
	}
	return refs;
}

/** 当前 class 属性是否位于导入的自定义组件上 */
function isImportedClass(text: string, valueStart: number, imported: Set<string>): boolean {
	if (!imported.size) {
		return false;
	}
	const tag = parseTemplateTags(text).find(item =>
		!item.closing && item.attributes.some(attribute => attribute.valueStart === valueStart)
	);
	return !!tag && (imported.has(tag.name) || imported.has(tag.name.toLowerCase()));
}

/** 收集 `<style>` 中的规则、原文与类选择器偏移 */
function collectStyleRules(rootText: string): { hasStyle: boolean; rules: StyleRuleInfo[] } {
	const rules: StyleRuleInfo[] = [];
	let hasStyle = false;
	for (const block of parseUxBlocks(rootText)) {
		if (block.tag !== 'style') {
			continue;
		}
		hasStyle = true;
		const content = rootText.slice(block.contentStart, block.contentEnd);
		for (const rule of parseCssRules(content)) {
			if (!rule.selector) {
				continue;
			}
			const start = block.contentStart + rule.selectorStart;
			const end = block.contentStart + Math.min(rule.bodyEnd + 1, content.length);
			const classes: StyleClassRef[] = [];
			for (const selector of parseSelectorList(rule)) {
				classes.push(...classSelectorRefs(selector.text, block.contentStart + selector.start));
			}
			rules.push({
				selector: rule.selector,
				start,
				end,
				ruleText: rootText.slice(start, end),
				classes,
			});
		}
	}
	return { hasStyle, rules };
}

/** 解析选择器中的 `.name`，返回类名与绝对偏移 */
function classSelectorRefs(text: string, baseOffset: number): StyleClassRef[] {
	const refs: StyleClassRef[] = [];
	for (let i = 0; i < text.length; i++) {
		if (text[i] !== '.') {
			continue;
		}
		const start = i + 1;
		let end = start;
		while (end < text.length && /[\w-]/.test(text[end])) {
			end++;
		}
		if (end > start) {
			refs.push({ name: text.slice(start, end), start: baseOffset + start, end: baseOffset + end });
			i = end - 1;
		}
	}
	return refs;
}

/** 当前 CSS 文本是否等于根 `.ux` 的某个 `<style>` 区块 */
function isUxStyleText(rootText: string, css: string): boolean {
	return parseUxBlocks(rootText).some(
		block => block.tag === 'style' && rootText.slice(block.contentStart, block.contentEnd) === css
	);
}

interface SelectorNameRef {
	name: string;
	start: number;
	end: number;
	kind: 'class' | 'id';
}

/** `<style>` 选择器定义跳转：`.class` / `#id` 跳转到模板使用处 */
function selectorDefinition(
	document: { positionAt(offset: number): { line: number; character: number } },
	css: string,
	offset: number,
	rootText: string,
	targetUri: string
): LocationLink[] | undefined {
	if (!isUxStyleText(rootText, css)) {
		return undefined;
	}
	const token = selectorTokenAt(css, offset);
	if (!token) {
		return undefined;
	}
	const targets = templateNameRefs(rootText).filter(
		ref => !ref.imported && ref.kind === token.kind && ref.name === token.name
	);
	if (!targets.length) {
		return undefined;
	}
	const originSelectionRange = {
		start: document.positionAt(token.start),
		end: document.positionAt(token.end),
	};
	return targets.map(ref => ({
		targetUri,
		targetRange: {
			start: offsetToPosition(rootText, ref.start),
			end: offsetToPosition(rootText, ref.end),
		},
		targetSelectionRange: {
			start: offsetToPosition(rootText, ref.start),
			end: offsetToPosition(rootText, ref.end),
		},
		originSelectionRange,
	}));
}

/** 取光标所在的选择器 `.class` / `#id` token */
function selectorTokenAt(css: string, offset: number): SelectorNameRef | undefined {
	for (const rule of parseCssRules(css)) {
		if (rule.selector.startsWith('@') || offset < rule.selectorStart || offset > rule.selectorEnd) {
			continue;
		}
		for (const selector of parseSelectorList(rule)) {
			if (offset < selector.start || offset > selector.end) {
				continue;
			}
			let bracket = 0;
			for (let i = 0; i < selector.text.length; i++) {
				const char = selector.text[i];
				if (char === '[') {
					bracket++;
					continue;
				}
				if (char === ']') {
					bracket = Math.max(0, bracket - 1);
					continue;
				}
				if (bracket > 0 || (char !== '.' && char !== '#')) {
					continue;
				}
				const start = i + 1;
				let end = start;
				while (end < selector.text.length && /[\w-]/.test(selector.text[end])) {
					end++;
				}
				if (end === start) {
					continue;
				}
				if (offset >= selector.start + i && offset <= selector.start + end) {
					return {
						name: selector.text.slice(start, end),
						start: selector.start + start,
						end: selector.start + end,
						kind: char === '.' ? 'class' : 'id',
					};
				}
				i = end - 1;
			}
		}
	}
	return undefined;
}

/** `<style>` 选择器补全：输入 `.` / `#` 时列出模板已用的 class / id（嵌套时优先列出子节点） */
function selectorCompletionItems(
	css: string,
	offset: number,
	rootText: string,
	positionAt: (offset: number) => { line: number; character: number }
): CompletionItem[] {
	if (!isUxStyleText(rootText, css)) {
		return [];
	}
	const context = selectorScopeAt(css, offset);
	if (!context) {
		return [];
	}
	const used = templateNamesInScope(rootText, context.ancestors) ?? templateNames(rootText);
	const defined = definedSelectorKeys(css);
	const items: CompletionItem[] = [];
	const add = (name: string, marker: '.' | '#', kind: CompletionItemKind, sortPrefix: string) => {
		if (context.prefix && !name.startsWith(context.prefix)) {
			return;
		}
		if (defined.has(marker + name)) {
			return;
		}
		items.push({
			label: name,
			kind,
			detail: marker === '.' ? 'class · template' : 'id · template',
			filterText: name,
			sortText: sortPrefix + name,
			textEdit: {
				range: {
					start: positionAt(offset - context.prefix.length),
					end: positionAt(offset),
				},
				newText: name,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	};
	for (const name of [...used.classes].sort()) {
		add(name, '.', CompletionItemKind.Class, '0_');
	}
	for (const name of [...used.ids].sort()) {
		add(name, '#', CompletionItemKind.Reference, '1_');
	}
	return items;
}

interface SelectorScope {
	/** `./#` 后的前缀 */
	prefix: string;
	/** 由外到内的规则选择器链（已解析 `&`，忽略 @ 规则） */
	ancestors: string[];
}

/** 判断光标是否位于选择器位置，返回 `.`/`#` 前缀与所在的嵌套选择器链 */
function selectorScopeAt(css: string, offset: number): SelectorScope | undefined {
	if (insideCssComment(css, offset)) {
		return undefined;
	}
	const cleaned = stripCssComments(css);
	const stack: { selector: string; start: number }[] = [];
	let segmentStart = 0;
	for (let i = 0; i < offset; i++) {
		const char = cleaned[i];
		if (char === '"' || char === "'") {
			const end = skipCssString(cleaned, i);
			if (end > offset) {
				return undefined;
			}
			i = end - 1;
			continue;
		}
		if (char === '{') {
			const raw = cleaned.slice(segmentStart, i).trim();
			const parent = stack[stack.length - 1]?.selector ?? '';
			stack.push({ selector: parent && raw.includes('&') ? raw.replace(/&/g, parent) : raw, start: i + 1 });
			segmentStart = i + 1;
		} else if (char === '}') {
			stack.pop();
			segmentStart = i + 1;
		} else if (char === ';') {
			segmentStart = i + 1;
		}
	}
	const current = cleaned.slice(segmentStart, offset);
	// 去掉伪类后仍含冒号说明当前位于属性声明中，不提供选择器补全
	if (current.replace(/:{1,2}[\w-]+(\([^)]*\))?/g, '').includes(':')) {
		return undefined;
	}
	const match = /[.#]([-\w]*)$/.exec(current);
	if (!match) {
		return undefined;
	}
	return {
		prefix: match[1],
		// @media / @supports 等条件规则无法映射到模板节点，忽略
		ancestors: stack.map(item => item.selector).filter(selector => selector && !selector.startsWith('@')),
	};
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

/** 偏移是否严格位于注释内部（恰好在 `/*` 起始处不算） */
function insideCssComment(text: string, offset: number): boolean {
	const open = text.lastIndexOf('/*', offset);
	if (open < 0 || open >= offset) {
		return false;
	}
	const close = text.indexOf('*/', open + 2);
	return close < 0 || close >= offset;
}

interface TemplateNameRef {
	name: string;
	start: number;
	end: number;
	kind: 'class' | 'id';
	imported: boolean;
}

/** 收集模板中静态使用的 class / id 及其绝对偏移 */
function templateNameRefs(rootText: string): TemplateNameRef[] {
	const refs: TemplateNameRef[] = [];
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return refs;
	}
	const imported = importNames(rootText);
	const content = rootText.slice(template.contentStart, template.contentEnd);
	for (const tag of parseTemplateTags(content)) {
		if (tag.closing || STRUCTURAL_TAGS.has(tag.name.toLowerCase())) {
			continue;
		}
		const isImported = imported.has(tag.name) || imported.has(tag.name.toLowerCase());
		const classAttribute = tag.attributes.find(attribute => attribute.name.toLowerCase() === 'class');
		if (classAttribute?.valueStart !== undefined) {
			const raw = content.slice(classAttribute.valueStart, classAttribute.valueEnd ?? classAttribute.valueStart);
			if (!raw.includes('{{') && !raw.includes('}}')) {
				for (const match of raw.matchAll(/\S+/g)) {
					const start = template.contentStart + classAttribute.valueStart + match.index;
					refs.push({
						name: match[0],
						start,
						end: start + match[0].length,
						kind: 'class',
						imported: isImported,
					});
				}
			}
		}
		const idAttribute = tag.attributes.find(attribute => attribute.name.toLowerCase() === 'id');
		if (idAttribute?.valueStart !== undefined) {
			const raw = content.slice(idAttribute.valueStart, idAttribute.valueEnd ?? idAttribute.valueStart);
			if (!raw.includes('{{') && !raw.includes('}}')) {
				const id = raw.trim();
				if (id && !/[\s{}]/.test(id)) {
					const start = template.contentStart + idAttribute.valueStart + raw.length - raw.trimStart().length;
					refs.push({ name: id, start, end: start + id.length, kind: 'id', imported: isImported });
				}
			}
		}
	}
	return refs;
}

/** 收集模板中静态使用的 class / id */
function templateNames(rootText: string): { classes: Set<string>; ids: Set<string> } {
	const classes = new Set<string>();
	const ids = new Set<string>();
	for (const ref of templateNameRefs(rootText)) {
		if (ref.kind === 'class') {
			classes.add(ref.name);
		} else {
			ids.add(ref.name);
		}
	}
	return { classes, ids };
}

interface TemplateNode {
	name: string;
	classes: Set<string>;
	id?: string;
	children: TemplateNode[];
}

/** 树结构里忽略的标签（自身不是可样式化节点，或不属于模板结构） */
const TREE_IGNORED_TAGS = new Set(['import', 'script', 'style', 'template']);

/** 按标签配对关系构建模板元素树 */
function buildTemplateTree(content: string): TemplateNode[] {
	const roots: TemplateNode[] = [];
	const stack: TemplateNode[] = [];
	for (const tag of parseTemplateTags(content)) {
		const name = tag.name.toLowerCase();
		if (TREE_IGNORED_TAGS.has(name)) {
			continue;
		}
		if (tag.closing) {
			for (let i = stack.length - 1; i >= 0; i--) {
				if (stack[i].name === name) {
					stack.length = i;
					break;
				}
			}
			continue;
		}
		const classes = new Set<string>();
		const classAttribute = tag.attributes.find(attribute => attribute.name.toLowerCase() === 'class');
		if (classAttribute?.valueStart !== undefined) {
			const raw = content.slice(classAttribute.valueStart, classAttribute.valueEnd ?? classAttribute.valueStart);
			if (!raw.includes('{{') && !raw.includes('}}')) {
				for (const match of raw.matchAll(/\S+/g)) {
					classes.add(match[0]);
				}
			}
		}
		const idAttribute = tag.attributes.find(attribute => attribute.name.toLowerCase() === 'id');
		let id: string | undefined;
		if (idAttribute?.valueStart !== undefined) {
			const raw = content.slice(idAttribute.valueStart, idAttribute.valueEnd ?? idAttribute.valueStart).trim();
			if (raw && !/[\s{}]/.test(raw)) {
				id = raw;
			}
		}
		const node: TemplateNode = { name, classes, id, children: [] };
		const parent = stack[stack.length - 1];
		if (parent) {
			parent.children.push(node);
		} else {
			roots.push(node);
		}
		if (content[tag.end - 1] !== '/') {
			stack.push(node);
		}
	}
	return roots;
}

/** 在节点集合及其后代中查找匹配某个选择器末端复合部分（标签/class/id）的节点 */
function matchElements(nodes: TemplateNode[], selector: string): TemplateNode[] {
	const compound = selector
		.replace(/:{1,2}[\w-]+(\([^)]*\))?/g, '')
		.split(/[\s>+~]+/)
		.filter(Boolean)
		.pop();
	if (!compound) {
		return nodes;
	}
	const tag = /^([a-zA-Z][\w-]*)/.exec(compound)?.[1]?.toLowerCase();
	const classes = [...compound.matchAll(/\.([_a-zA-Z][\w-]*)/g)].map(match => match[1]);
	const id = /#([_a-zA-Z][\w-]*)/.exec(compound)?.[1];
	if (!tag && !classes.length && !id) {
		// `&` 等无法定位的选择器：保持当前候选集合
		return nodes;
	}
	const result: TemplateNode[] = [];
	const visit = (list: TemplateNode[]) => {
		for (const node of list) {
			if (
				(!tag || node.name === tag) &&
				classes.every(name => node.classes.has(name)) &&
				(!id || node.id === id)
			) {
				result.push(node);
			}
			visit(node.children);
		}
	};
	visit(nodes);
	return result;
}

/** 收集节点及其后代的 class / id */
function collectTemplateNames(nodes: TemplateNode[], classes: Set<string>, ids: Set<string>) {
	for (const node of nodes) {
		for (const name of node.classes) {
			classes.add(name);
		}
		if (node.id) {
			ids.add(node.id);
		}
		collectTemplateNames(node.children, classes, ids);
	}
}

/** 按嵌套选择器定位模板子节点，返回其内部可用的 class / id；无法定位时返回 undefined */
function templateNamesInScope(
	rootText: string,
	ancestors: string[]
): { classes: Set<string>; ids: Set<string> } | undefined {
	if (!ancestors.length) {
		return undefined;
	}
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return undefined;
	}
	const content = rootText.slice(template.contentStart, template.contentEnd);
	let candidates = buildTemplateTree(content);
	for (const selector of ancestors) {
		const matched = matchElements(candidates, selector);
		if (!matched.length) {
			return undefined;
		}
		candidates = matched;
	}
	const classes = new Set<string>();
	const ids = new Set<string>();
	collectTemplateNames(candidates, classes, ids);
	return { classes, ids };
}

/** 已定义的选择器（`.name` / `#id`），用于避免重复补全 */
function definedSelectorKeys(css: string): Set<string> {
	const keys = new Set<string>();
	for (const rule of parseCssRules(css)) {
		for (const selector of parseSelectorList(rule)) {
			for (const ref of classSelectorRefs(selector.text, 0)) {
				keys.add('.' + ref.name);
			}
			for (const match of selector.text.matchAll(/#([A-Za-z_][\w-]*)/g)) {
				keys.add('#' + match[1]);
			}
		}
	}
	return keys;
}
