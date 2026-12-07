/** CSS 文本解析工具：保留原始偏移，跳过注释与字符串 */

import { findMatchingBrace, skipString } from './scan';

/** 按 `<style lang>` 识别的样式语言（含预处理器） */
const STYLE_LANGUAGE_IDS = new Set(['css', 'less', 'scss', 'sass', 'stylus', 'styl']);

/** 是否为 `.ux` 的样式区块语言 */
export function isStyleLanguage(languageId: string): boolean {
	return STYLE_LANGUAGE_IDS.has(languageId);
}

export interface CssRule {
	/** 选择器文本（已去掉首尾空白） */
	selector: string;
	/** 选择器起始偏移（去掉前导空白后） */
	selectorStart: number;
	/** 选择器结束偏移（`{` 的位置） */
	selectorEnd: number;
	/** 规则体起始偏移（`{` 之后） */
	bodyStart: number;
	/** 规则体结束偏移（`}` 的位置，未闭合时为文本长度） */
	bodyEnd: number;
	/** 规则体是否包含嵌套规则（如 @media） */
	nested: boolean;
}

export interface CssDeclaration {
	name: string;
	nameStart: number;
	nameEnd: number;
	value: string;
	valueStart: number;
	valueEnd: number;
}

export interface CssSelector {
	text: string;
	start: number;
	end: number;
}

/** 把注释替换为等长空白，保证后续偏移与原文一致 */
export function stripCssComments(text: string): string {
	return text.replace(/\/\*[\s\S]*?\*\//g, match => ' '.repeat(match.length));
}

/** 解析顶层规则；嵌套规则的内部规则不展开，仅标记 nested */
export function parseCssRules(text: string): CssRule[] {
	const cleaned = stripCssComments(text);
	const rules: CssRule[] = [];
	let segmentStart = 0;
	let i = 0;
	while (i < cleaned.length) {
		const char = cleaned[i];
		if (char === '"' || char === "'") {
			i = skipString(cleaned, i);
			continue;
		}
		if (char === ';' || char === '}') {
			segmentStart = i + 1;
			i++;
			continue;
		}
		if (char !== '{') {
			i++;
			continue;
		}

		const close = findMatchingBrace(cleaned, i);
		const bodyEnd = close < 0 ? cleaned.length : close;
		const rawSelector = cleaned.slice(segmentStart, i);
		const selector = rawSelector.trim();
		const leading = rawSelector.length - rawSelector.trimStart().length;
		rules.push({
			selector,
			selectorStart: segmentStart + leading,
			selectorEnd: segmentStart + leading + selector.length,
			bodyStart: i + 1,
			bodyEnd,
			nested: hasNestedBrace(cleaned, i + 1, bodyEnd),
		});

		i = close < 0 ? cleaned.length : close + 1;
		segmentStart = i;
	}
	return rules;
}

/** 解析规则体内的声明；嵌套规则体返回空数组 */
export function parseCssDeclarations(text: string, rule: CssRule): CssDeclaration[] {
	if (rule.nested) {
		return [];
	}
	return parseCssBlockDeclarations(text, rule.bodyStart, rule.bodyEnd);
}

/** 解析区块内直属的声明，嵌套规则体整体跳过 */
export function parseCssBlockDeclarations(text: string, start: number, end: number): CssDeclaration[] {
	const cleaned = stripCssComments(text);
	const declarations: CssDeclaration[] = [];
	let segmentStart = start;
	let i = start;
	while (i <= end) {
		const atEnd = i >= end;
		if (!atEnd) {
			const char = cleaned[i];
			if (char === '"' || char === "'") {
				i = skipString(cleaned, i);
				continue;
			}
			if (char === '{') {
				// 嵌套规则的选择器与规则体都不是当前区块的声明
				const close = findMatchingBrace(cleaned, i);
				i = close < 0 || close >= end ? end : close + 1;
				segmentStart = i;
				continue;
			}
			if (char !== ';') {
				i++;
				continue;
			}
		}
		pushDeclaration(cleaned, segmentStart, i, declarations);
		segmentStart = i + 1;
		i++;
	}
	return declarations;
}

/** 解析单条 `name: value` 声明，保留原始偏移 */
function pushDeclaration(text: string, start: number, end: number, declarations: CssDeclaration[]): void {
	const segment = text.slice(start, end);
	const colon = segment.indexOf(':');
	if (colon < 0) {
		return;
	}
	const rawName = segment.slice(0, colon);
	const name = rawName.trim();
	if (!name) {
		return;
	}
	const rawValue = segment.slice(colon + 1);
	const value = rawValue.trim();
	const nameStart = start + rawName.length - rawName.trimStart().length;
	const valueStart = start + colon + 1 + (rawValue.length - rawValue.trimStart().length);
	declarations.push({
		name,
		nameStart,
		nameEnd: nameStart + name.length,
		value,
		valueStart,
		valueEnd: valueStart + value.length,
	});
}

/** 按顶层逗号切分选择器列表，保留每项的原始偏移 */
export function parseSelectorList(rule: CssRule): CssSelector[] {
	const selector = rule.selector;
	const selectors: CssSelector[] = [];
	let start = 0;
	let depth = 0;
	for (let i = 0; i <= selector.length; i++) {
		const char = i === selector.length ? ',' : selector[i];
		if (char === '(' || char === '[') {
			depth++;
		} else if (char === ')' || char === ']') {
			depth = Math.max(0, depth - 1);
		}
		if (char !== ',' || depth > 0) {
			continue;
		}

		const raw = selector.slice(start, i);
		const text = raw.trim();
		if (text) {
			const leading = raw.length - raw.trimStart().length;
			const itemStart = rule.selectorStart + start + leading;
			selectors.push({ text, start: itemStart, end: itemStart + text.length });
		}
		start = i + 1;
	}
	return selectors;
}

/** 判断区间内是否存在嵌套规则的大括号（忽略字符串中的大括号） */
function hasNestedBrace(text: string, start: number, end: number): boolean {
	for (let i = start; i < end; i++) {
		if (text[i] === '"' || text[i] === "'") {
			i = skipString(text, i) - 1;
		} else if (text[i] === '{' || text[i] === '}') {
			return true;
		}
	}
	return false;
}


