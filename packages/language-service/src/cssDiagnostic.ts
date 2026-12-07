import type { LanguageServicePlugin } from '@volar/language-service';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { commonData, componentMap, components, getComponentStyles } from './data';
import type { StyleData } from './data';
import { parseTemplateTags } from './templateText';
import { isDiagnosticEnabled } from './config';
import { isStyleLanguage, parseCssBlockDeclarations, stripCssComments } from './cssText';
import type { CssDeclaration } from './cssText';
import { findMatchingBrace, skipString } from './scan';

interface CssDocument {
	uri: string;
	getText(): string;
	positionAt(offset: number): { line: number; character: number };
}

/** 一个样式规则；SCSS / Less 的嵌套已展开为完整选择器 */
interface StyleRuleBlock {
	/** 完整选择器列表（父选择器 + 当前选择器） */
	selectors: string[];
	/** 原始选择器文本偏移，用于重复选择器诊断 */
	selectorStart: number;
	selectorEnd: number;
	/** 规则体内直属的声明（不含嵌套规则） */
	declarations: CssDeclaration[];
}

/**
 * `<style>` 诊断：未知属性、组件不支持的属性、非法枚举值、重复属性与重复选择器。
 * 只处理根 `.ux` 的样式区块，避免影响独立 CSS 文件；支持 scss / less 嵌套。
 */
export function createCssDiagnosticPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-css-diagnostic',
		capabilities: {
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

			return {
				provideDiagnostics(document) {
					if (!isStyleLanguage(document.languageId) || !isDiagnosticEnabled('style')) {
						return undefined;
					}
					const script = context.language.scripts.get(resolveRootUri(document.uri));
					if (!script) {
						return undefined;
					}
					const rootText = script.snapshot.getText(0, script.snapshot.getLength());
					const text = document.getText();
					const isUxStyle = parseUxBlocks(rootText).some(
						block => block.tag === 'style' && rootText.slice(block.contentStart, block.contentEnd) === text
					);
					if (!isUxStyle) {
						return undefined;
					}
					const diagnostics = checkCss(document, text, rootText);
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

function checkCss(document: CssDocument, text: string, rootText: string): Diagnostic[] {
	const diagnostics: Diagnostic[] = [];
	const report = (start: number, end: number, message: string) => {
		diagnostics.push({
			range: {
				start: document.positionAt(start),
				end: document.positionAt(end),
			},
			message,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	};

	const commonNames = new Set(commonData.styles.map(style => style.name.toLowerCase()));
	const { styles, owners } = createStyleIndex();
	const templateStyles = templateSupportedStyles(rootText);
	const classTargets = templateNameTargets(rootText);
	const seenSelectors = new Set<string>();

	for (const block of collectRuleBlocks(text)) {
		const targets = new Set<string>();
		let targetsKnown = true;
		for (const selector of block.selectors) {
			const key = selector.replace(/\s+/g, ' ');
			if (seenSelectors.has(key)) {
				report(block.selectorStart, block.selectorEnd, `Duplicate selector '${selector}'.`);
			} else {
				seenSelectors.add(key);
			}

			const target = selectorTargets(selector, classTargets);
			if (target) {
				for (const name of target) {
					// 自定义组件的样式规则未知，按目标不明处理，避免误报
					if (componentMap.has(name)) {
						targets.add(name);
					} else {
						targetsKnown = false;
					}
				}
			} else {
				targetsKnown = false;
			}
		}

		const seenProperties = new Set<string>();
		for (const declaration of block.declarations) {
			const name = declaration.name.toLowerCase();
			if (seenProperties.has(name)) {
				report(
					declaration.nameStart,
					declaration.nameEnd,
					`Duplicate style property '${declaration.name}'.`
				);
			} else {
				seenProperties.add(name);
			}
			checkDeclaration(declaration, name, {
				commonNames,
				styles,
				owners,
				templateStyles,
				targets,
				targetsKnown,
				report,
			});
		}
	}
	return diagnostics;
}

/** 解析全部规则（含 scss / less 嵌套与 @media 内部规则） */
function collectRuleBlocks(
	text: string,
	start = 0,
	end = text.length,
	parents: string[] = ['']
): StyleRuleBlock[] {
	const cleaned = stripCssComments(text);
	const blocks: StyleRuleBlock[] = [];
	let segmentStart = start;
	let i = start;
	while (i < end) {
		const char = cleaned[i];
		if (char === '"' || char === "'") {
			i = skipString(cleaned, i);
			continue;
		}
		if (char === ';') {
			segmentStart = i + 1;
			i++;
			continue;
		}
		if (char !== '{') {
			i++;
			continue;
		}

		const close = findMatchingBrace(cleaned, i);
		const bodyEnd = close < 0 ? end : Math.min(close, end);
		const rawSelector = cleaned.slice(segmentStart, i);
		const selector = rawSelector.trim();
		if (selector.startsWith('@')) {
			// @media / @supports 等：内部规则沿用父选择器；@keyframes 内部不是组件规则，跳过
			if (!/^@(-\w+-)?keyframes\b/i.test(selector)) {
				blocks.push(...collectRuleBlocks(text, i + 1, bodyEnd, parents));
			}
		} else if (selector) {
			const selectors = composeSelectors(parents, selector);
			const leading = rawSelector.length - rawSelector.trimStart().length;
			blocks.push({
				selectors,
				selectorStart: segmentStart + leading,
				selectorEnd: segmentStart + leading + selector.length,
				declarations: parseCssBlockDeclarations(text, i + 1, bodyEnd),
			});
			blocks.push(...collectRuleBlocks(text, i + 1, bodyEnd, selectors));
		}

		i = close < 0 ? end : close + 1;
		segmentStart = i;
	}
	return blocks;
}

/** 把嵌套选择器展开成完整选择器（支持 `&`） */
function composeSelectors(parents: string[], selectorText: string): string[] {
	const parts = splitTopLevelCommas(selectorText);
	const result: string[] = [];
	for (const parent of parents) {
		for (const part of parts) {
			result.push(
				part.includes('&')
					? part.replace(/&/g, parent).trim()
					: parent
						? `${parent} ${part}`
						: part
			);
		}
	}
	return result;
}

/** 按顶层逗号切分选择器文本 */
function splitTopLevelCommas(text: string): string[] {
	const parts: string[] = [];
	let start = 0;
	let depth = 0;
	for (let i = 0; i <= text.length; i++) {
		const char = i === text.length ? ',' : text[i];
		if (char === '(' || char === '[') {
			depth++;
		} else if (char === ')' || char === ']') {
			depth = Math.max(0, depth - 1);
		}
		if (char === ',' && depth === 0) {
			const part = text.slice(start, i).trim();
			if (part) {
				parts.push(part);
			}
			start = i + 1;
		}
	}
	return parts;
}

/**
 * 选择器最终作用的组件：
 * - 标签选择器直接取标签名（`text` / `div.foo` / `div text`）；
 * - class / id 选择器按模板里的使用位置反查。
 * 无法确定时返回 undefined，只做全局属性校验。
 */
function selectorTargets(selector: string, classTargets: Map<string, Set<string>>): string[] | undefined {
	const compounds = selector.split(/[\s>+~]+/).filter(Boolean);
	const last = compounds[compounds.length - 1]?.replace(/\([^)]*\)/g, '');
	if (!last) {
		return undefined;
	}
	const tag = /^([a-zA-Z][\w-]*)/.exec(last)?.[1]?.toLowerCase();
	if (tag) {
		return componentMap.has(tag) ? [tag] : undefined;
	}

	const tags = new Set<string>();
	for (const match of last.matchAll(/\.([\w-]+)/g)) {
		for (const name of classTargets.get(match[1]) ?? []) {
			tags.add(name);
		}
	}
	for (const match of last.matchAll(/#([\w-]+)/g)) {
		for (const name of classTargets.get(`#${match[1]}`) ?? []) {
			tags.add(name);
		}
	}
	return tags.size ? [...tags] : undefined;
}

/** 模板中 class / id 分别被哪些组件使用 */
function templateNameTargets(rootText: string): Map<string, Set<string>> {
	const map = new Map<string, Set<string>>();
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return map;
	}
	const content = rootText.slice(template.contentStart, template.contentEnd);
	for (const tag of parseTemplateTags(content)) {
		if (tag.closing) {
			continue;
		}
		const tagName = tag.name.toLowerCase();
		for (const attribute of tag.attributes) {
			const key = attribute.name.toLowerCase();
			if ((key !== 'class' && key !== 'id') || attribute.valueStart === undefined) {
				continue;
			}
			const value = content.slice(attribute.valueStart, attribute.valueEnd ?? attribute.valueStart);
			if (value.includes('{{')) {
				continue;
			}
			for (const token of value.split(/\s+/)) {
				if (!token) {
					continue;
				}
				const name = key === 'class' ? token : `#${token}`;
				const set = map.get(name) ?? new Set<string>();
				set.add(tagName);
				map.set(name, set);
			}
		}
	}
	return map;
}

/** 全局样式索引：属性定义（含枚举值）与支持该属性的组件 */
export function createStyleIndex(): { styles: Map<string, StyleData>; owners: Map<string, string[]> } {
	const styles = new Map<string, StyleData>();
	const owners = new Map<string, string[]>();
	const addStyle = (style: StyleData) => {
		const name = style.name.toLowerCase();
		const previous = styles.get(name);
		if (!previous) {
			styles.set(name, { ...style, values: style.values ? [...style.values] : undefined });
			return;
		}
		const values = [...new Set([...(previous.values ?? []), ...(style.values ?? [])])];
		styles.set(name, { ...previous, values: values.length ? values : undefined });
	};

	for (const style of commonData.styles) {
		addStyle(style);
	}
	for (const component of components) {
		for (const style of getComponentStyles(component)) {
			addStyle(style);
			const name = style.name.toLowerCase();
			const list = owners.get(name) ?? [];
			if (!list.includes(component.name)) {
				list.push(component.name);
			}
			owners.set(name, list);
		}
	}
	return { styles, owners };
}

/** 公共样式 ∪ 模板中实际使用组件的私有样式，用于无法确定目标组件时的兜底 */
function templateSupportedStyles(rootText: string): Set<string> {
	const names = new Set(commonData.styles.map(style => style.name.toLowerCase()));
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (template) {
		const content = rootText.slice(template.contentStart, template.contentEnd);
		const seen = new Set<string>();
		for (const tag of parseTemplateTags(content)) {
			if (tag.closing) {
				continue;
			}
			const name = tag.name.toLowerCase();
			if (seen.has(name)) {
				continue;
			}
			seen.add(name);
			for (const style of getComponentStyles(componentMap.get(name))) {
				names.add(style.name.toLowerCase());
			}
		}
	}
	return names;
}

export function componentSupportsStyle(tag: string, name: string): boolean {
	return getComponentStyles(componentMap.get(tag)).some(style => style.name.toLowerCase() === name);
}

/** 组件名列表 → `<text>, <input>`，过多时截断 */
export function formatComponentList(names: string[]): string {
	const shown = names.slice(0, 3).map(name => `<${name}>`).join(', ');
	return names.length > 3 ? `${shown} 等` : shown;
}

interface CheckContext {
	commonNames: Set<string>;
	styles: Map<string, StyleData>;
	owners: Map<string, string[]>;
	templateStyles: Set<string>;
	targets: Set<string>;
	targetsKnown: boolean;
	report: (start: number, end: number, message: string) => void;
}

function checkDeclaration(declaration: CssDeclaration, name: string, context: CheckContext): void {
	if (name.startsWith('--') || !/^-?[a-zA-Z][\w-]*$/.test(name)) {
		return;
	}
	const { report } = context;

	if (!context.commonNames.has(name)) {
		if (context.targetsKnown && context.targets.size) {
			const supported = [...context.targets].some(tag => componentSupportsStyle(tag, name));
			if (!supported) {
				const owners = context.owners.get(name);
				if (!owners) {
					report(declaration.nameStart, declaration.nameEnd, `Unknown style property '${declaration.name}'.`);
				} else {
					report(
						declaration.nameStart,
						declaration.nameEnd,
						`Style property '${declaration.name}' is only supported by ${formatComponentList(owners)}, not by ${formatComponentList([...context.targets])}.`
					);
				}
				return;
			}
		} else if (!context.templateStyles.has(name)) {
			report(declaration.nameStart, declaration.nameEnd, `Unknown style property '${declaration.name}'.`);
			return;
		}
	}

	checkValue(declaration, context.styles.get(name), report);
}

function checkValue(
	declaration: CssDeclaration,
	style: StyleData | undefined,
	report: (start: number, end: number, message: string) => void
): void {
	const raw = findInvalidValue(declaration.value, style);
	if (!raw) {
		return;
	}
	report(declaration.valueStart, declaration.valueEnd, `Invalid value '${raw}' for '${declaration.name}'.`);
}

/** 返回不合法的枚举值；合法或无法判定时返回 undefined */
export function findInvalidValue(value: string, style: StyleData | undefined): string | undefined {
	if (!style?.values?.length) {
		return undefined;
	}
	const raw = value.replace(/!\s*important\s*$/i, '').trim();
	// 只校验单一枚举值，跳过函数、变量、动态值与多值
	if (!raw || /\s/.test(raw) || /["'()/{}\\]/.test(raw) || raw.includes('{{')) {
		return undefined;
	}
	if (!/^-?[a-zA-Z][a-zA-Z-]*$/.test(raw)) {
		return undefined;
	}
	if (style.values.some(item => item.toLowerCase() === raw.toLowerCase())) {
		return undefined;
	}
	return raw;
}
