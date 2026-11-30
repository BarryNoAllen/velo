import type { LanguageServicePlugin } from '@volar/language-service';
import type { Color, ColorInformation, ColorPresentation, CompletionItem } from 'vscode-languageserver-types';
import {
	CompletionItemKind,
	InsertTextFormat,
	MarkupKind,
	TextEdit,
} from 'vscode-languageserver-types';
import { commonData, componentMap, getComponentStyles } from './data';
import type { StyleData } from './data';
import { parseTemplateTags } from './templateText';
import { buildPropertySnippet } from './styleSnippet';

interface StyleContext {
	/** style 属性值的起始偏移 */
	valueStart: number;
	/** 所在开标签的标签名，如 div */
	tagName?: string;
}

/**
 * 内联样式补全：`<text style="|">` 中的属性名与枚举值。
 * `<style>` 区块由 volar-service-css 处理，这里只处理 style 属性值。
 */
export function createInlineStylePlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-inline-style',
		capabilities: {
			completionProvider: {},
			colorProvider: true,
		},
		create(_context) {
			return {
				provideCompletionItems(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const context = findStyleContext(text, offset);
					if (!context) {
						return undefined;
					}
					const styles = supportedStyles(context.tagName);
					const items = collectCompletionItems(
						text,
						context.valueStart,
						offset,
						styles,
						p => document.positionAt(p)
					);
					if (!items.length) {
						return undefined;
					}
					// 逐字输入时持续刷新提示
					return { isIncomplete: true, items };
				},

				provideDocumentColors(document) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const colors: ColorInformation[] = [];
					for (const tag of parseTemplateTags(text)) {
						if (tag.closing) {
							continue;
						}
						for (const attr of tag.attributes) {
							if (attr.name.toLowerCase() !== 'style' || attr.valueStart === undefined) {
								continue;
							}
							const value = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart);
							const pattern = /#([0-9a-fA-F]{3,8})\b/g;
							let match: RegExpExecArray | null;
							while ((match = pattern.exec(value))) {
								const color = parseHexColor(match[1]);
								if (!color) {
									continue;
								}
								const start = attr.valueStart + match.index;
								colors.push({
									range: {
										start: document.positionAt(start),
										end: document.positionAt(start + match[0].length),
									},
									color,
								});
							}
						}
					}
					return colors.length ? colors : undefined;
				},

				provideColorPresentations(_document, color, range) {
					const hex = toHexColor(color);
					const presentation: ColorPresentation = {
						label: hex,
						textEdit: TextEdit.replace(range, hex),
					};
					return [presentation];
				},
			};
		},
	};
}

/** 判断 offset 是否位于开标签的 style="..." 值内，并取出标签名 */
function findStyleContext(text: string, offset: number): StyleContext | undefined {
	const tagStart = text.lastIndexOf('<', offset);
	if (tagStart < 0 || text[tagStart + 1] === '/') {
		return undefined;
	}
	const tagEnd = text.indexOf('>', tagStart);
	if (tagEnd !== -1 && tagEnd < offset) {
		return undefined;
	}

	const region = text.slice(tagStart, offset);
	const pattern = /\bstyle\s*=\s*(["'])/g;
	let match: RegExpExecArray | null;
	let last: RegExpExecArray | undefined;
	while ((match = pattern.exec(region))) {
		last = match;
	}
	if (!last) {
		return undefined;
	}

	const valueStart = tagStart + last.index + last[0].length;
	const quote = last[1];
	const valueEnd = text.indexOf(quote, valueStart);
	if (valueEnd !== -1 && valueEnd < offset) {
		return undefined;
	}

	const tagName = /^<([a-zA-Z][\w-]*)/.exec(region)?.[1]?.toLowerCase();
	return { valueStart, tagName };
}

/** 组件支持的样式：公共样式与私有样式合并，同名时以私有样式为准 */
export function supportedStyles(tagName: string | undefined): StyleData[] {
	const styles: StyleData[] = [];
	const privateStyles = tagName ? getComponentStyles(componentMap.get(tagName)) : [];
	for (const style of privateStyles) {
		styles.push(style);
	}
	for (const style of commonData.styles) {
		if (!styles.some(item => item.name === style.name)) {
			styles.push(style);
		}
	}
	return styles;
}

function collectCompletionItems(
	text: string,
	valueStart: number,
	offset: number,
	styles: StyleData[],
	positionAt: (offset: number) => { line: number; character: number }
): CompletionItem[] {
	const valueText = text.slice(valueStart, offset);
	const declarationStart = valueText.lastIndexOf(';') + 1;
	const declaration = valueText.slice(declarationStart);
	const colon = declaration.indexOf(':');

	if (colon < 0) {
		return propertyItems(valueText, valueStart, declarationStart, declaration, offset, styles, positionAt);
	}
	return valueItems(valueStart, declarationStart, declaration, colon, offset, styles, positionAt);
}

function propertyItems(
	valueText: string,
	valueStart: number,
	declarationStart: number,
	declaration: string,
	offset: number,
	styles: StyleData[],
	positionAt: (offset: number) => { line: number; character: number }
): CompletionItem[] {
	const prefix = declaration.trim().toLowerCase();
	const prefixStart = valueStart + declarationStart + (declaration.length - declaration.trimStart().length);
	const used = new Set(
		valueText
			.slice(0, declarationStart)
			.split(';')
			.map(item => item.split(':')[0]?.trim())
			.filter(Boolean)
	);

	const items: CompletionItem[] = [];
	for (const style of styles) {
		if (used.has(style.name)) {
			continue;
		}
		if (prefix && !style.name.toLowerCase().startsWith(prefix)) {
			continue;
		}
		const documentation = [style.description, style.default ? `默认值：\`${style.default}\`` : undefined]
			.filter(Boolean)
			.join('\n\n');
		items.push({
			label: style.name,
			kind: CompletionItemKind.Property,
			detail: style.type,
			filterText: style.name,
			sortText: (prefix ? '0_' : '1_') + style.name,
			documentation: documentation
				? { kind: MarkupKind.Markdown, value: documentation }
				: undefined,
			textEdit: {
				range: { start: positionAt(prefixStart), end: positionAt(offset) },
				newText: buildPropertySnippet(style),
			},
			insertTextFormat: InsertTextFormat.Snippet,
		});
	}
	return items;
}

function valueItems(
	valueStart: number,
	declarationStart: number,
	declaration: string,
	colon: number,
	offset: number,
	styles: StyleData[],
	positionAt: (offset: number) => { line: number; character: number }
): CompletionItem[] {
	const name = declaration.slice(0, colon).trim();
	const data = styles.find(style => style.name === name);
	if (!data?.values?.length) {
		return [];
	}

	const rawValue = declaration.slice(colon + 1);
	const prefix = rawValue.trim().toLowerCase();
	const prefixStart = valueStart + declarationStart + colon + 1 + (rawValue.length - rawValue.trimStart().length);

	const items: CompletionItem[] = [];
	for (const value of data.values) {
		if (prefix && !value.toLowerCase().startsWith(prefix)) {
			continue;
		}
		items.push({
			label: value,
			kind: CompletionItemKind.Value,
			filterText: value,
			sortText: (prefix ? '0_' : '1_') + value,
			textEdit: {
				range: { start: positionAt(prefixStart), end: positionAt(offset) },
				newText: value,
			},
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items;
}

/** 解析 `#rgb` / `#rgba` / `#rrggbb` / `#rrggbbaa` */
function parseHexColor(hex: string): Color | undefined {
	const toUnit = (value: number) => value / 255;
	if (hex.length === 3 || hex.length === 4) {
		const r = parseInt(hex[0] + hex[0], 16);
		const g = parseInt(hex[1] + hex[1], 16);
		const b = parseInt(hex[2] + hex[2], 16);
		const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) : 255;
		return { red: toUnit(r), green: toUnit(g), blue: toUnit(b), alpha: toUnit(a) };
	}
	if (hex.length === 6 || hex.length === 8) {
		const r = parseInt(hex.slice(0, 2), 16);
		const g = parseInt(hex.slice(2, 4), 16);
		const b = parseInt(hex.slice(4, 6), 16);
		const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
		return { red: toUnit(r), green: toUnit(g), blue: toUnit(b), alpha: toUnit(a) };
	}
	return undefined;
}

/** 颜色转 `#rrggbb` / `#rrggbbaa` */
function toHexColor(color: Color): string {
	const toByte = (value: number) =>
		Math.round(Math.max(0, Math.min(1, value)) * 255)
			.toString(16)
			.padStart(2, '0');
	const base = `#${toByte(color.red)}${toByte(color.green)}${toByte(color.blue)}`;
	return color.alpha < 1 ? base + toByte(color.alpha) : base;
}
