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
import { parseCssRules, parseSelectorList, stripCssComments } from './cssText';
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
			completionProvider: { triggerCharacters: ['.', '#'] },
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
						const context = classAttributeAt(text, offset);
						if (!context || isImportedClass(text, context.valueStart, importNames(rootText))) {
							return undefined;
						}
						const style = collectStyleClasses(rootText);
						if (!style.hasStyle) {
							return undefined;
						}
						const prefix = /[^\s]*$/.exec(text.slice(context.valueStart, offset))?.[0] ?? '';
						const prefixStart = offset - prefix.length;
						const items: CompletionItem[] = [...style.names]
							.filter(name => !prefix || name.startsWith(prefix))
							.sort()
							.map(name => ({
								label: name,
								kind: CompletionItemKind.Value,
								detail: 'class · <style>',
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
					if (document.languageId === 'css') {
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
					const token = classTokenAt(text, context.valueStart, context.valueEnd, offset);
					const rootText = readRootText(document.uri);
					if (!token || !rootText || isImportedClass(text, context.valueStart, importNames(rootText))) {
						return undefined;
					}
					const rules = collectStyleRules(rootText).rules.filter(rule =>
						rule.classes.some(item => item.name === token.name)
					);
					if (!rules.length) {
						return undefined;
					}
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `**\`${token.name}\`**\n\n\`\`\`css\n${rules
								.map(rule => rule.ruleText)
								.join('\n\n')}\n\`\`\``,
						},
						range: {
							start: document.positionAt(token.start),
							end: document.positionAt(token.end),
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
					if (document.languageId === 'css') {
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
					if (document.languageId === 'css') {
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
	const style = collectStyleClasses(rootText);
	if (!style.hasStyle) {
		return undefined;
	}
	const imported = importNames(rootText);
	const { classes } = templateClassRefs(text, imported, 0);
	const diagnostics: Diagnostic[] = [];
	for (const ref of classes) {
		if (ref.imported || style.names.has(ref.name)) {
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

/** 收集 `<style>` 区块中的类选择器 */
function collectStyleClasses(rootText: string): { hasStyle: boolean; names: Set<string> } {
	const names = new Set<string>();
	let hasStyle = false;
	for (const block of parseUxBlocks(rootText)) {
		if (block.tag !== 'style') {
			continue;
		}
		hasStyle = true;
		const content = rootText.slice(block.contentStart, block.contentEnd);
		for (const ref of parseClassSelectors(content, block.contentStart)) {
			names.add(ref.name);
		}
	}
	return { hasStyle, names };
}

/** 解析 CSS 文本中的类选择器，返回类名与绝对偏移 */
function parseClassSelectors(text: string, baseOffset = 0): ClassRef[] {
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
			const pattern = /\.([A-Za-z_][\w-]*)/g;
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

/** 定位光标所在的静态 class 属性值 */
function classAttributeAt(text: string, offset: number): ClassValueContext | undefined {
	const attribute = findAttributeValueContext(text, offset);
	if (!attribute || attribute.attrName !== 'class' || attribute.valueStart === undefined) {
		return undefined;
	}
	const valueEnd = attribute.valueEnd ?? attribute.valueStart;
	const raw = text.slice(attribute.valueStart, valueEnd);
	if (raw.includes('{{') || raw.includes('}}')) {
		return undefined;
	}
	return { valueStart: attribute.valueStart, valueEnd };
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

/** `<style>` 选择器补全：输入 `.` / `#` 时列出模板已用的 class / id */
function selectorCompletionItems(
	css: string,
	offset: number,
	rootText: string,
	positionAt: (offset: number) => { line: number; character: number }
): CompletionItem[] {
	if (!isUxStyleText(rootText, css)) {
		return [];
	}
	const context = selectorPrefixAt(css, offset);
	if (!context) {
		return [];
	}
	const used = templateNames(rootText);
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

/** 判断光标是否位于顶层选择器位置，并取 `./#` 后的前缀 */
function selectorPrefixAt(css: string, offset: number): { prefix: string } | undefined {
	const commentOpen = css.lastIndexOf('/*', offset);
	if (commentOpen > css.lastIndexOf('*/', offset)) {
		return undefined;
	}
	const cleaned = stripCssComments(css);
	let depth = 0;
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
			depth++;
		} else if (char === '}') {
			depth = Math.max(0, depth - 1);
			segmentStart = i + 1;
		} else if (char === ';' && depth === 0) {
			segmentStart = i + 1;
		}
	}
	if (depth > 0) {
		return undefined;
	}
	const match = /[.#]([-\w]*)$/.exec(cleaned.slice(segmentStart, offset));
	return match ? { prefix: match[1] } : undefined;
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
