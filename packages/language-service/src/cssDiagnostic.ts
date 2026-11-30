import type { LanguageServicePlugin } from '@volar/language-service';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { commonData } from './data';
import type { StyleData } from './data';
import { supportedStyles } from './inlineStyle';
import { parseTemplateTags } from './templateText';
import { isDiagnosticEnabled } from './config';
import { parseCssDeclarations, parseCssRules, parseSelectorList } from './cssText';
import type { CssDeclaration } from './cssText';

interface CssDocument {
	uri: string;
	getText(): string;
	positionAt(offset: number): { line: number; character: number };
}

/**
 * `<style>` 诊断：未知属性、非法枚举值、重复属性与重复选择器。
 * 只处理根 `.ux` 的样式区块，避免影响独立 CSS 文件。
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
					if (document.languageId !== 'css' || !isDiagnosticEnabled('style')) {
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
	const allowed = allowedStyles(rootText);
	const diagnostics: Diagnostic[] = [];
	const selectors = new Set<string>();

	const report = (
		start: number,
		end: number,
		message: string
	) => {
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

	for (const rule of parseCssRules(text)) {
		// @ 规则与嵌套规则体不参与属性诊断，也不计入选择器重复
		if (rule.selector.startsWith('@') || rule.nested) {
			continue;
		}
		for (const selector of parseSelectorList(rule)) {
			const key = selector.text.replace(/\s+/g, ' ');
			if (selectors.has(key)) {
				report(selector.start, selector.end, `Duplicate selector '${selector.text}'.`);
			} else {
				selectors.add(key);
			}
		}

		const seenProperties = new Map<string, CssDeclaration>();
		for (const declaration of parseCssDeclarations(text, rule)) {
			const name = declaration.name.toLowerCase();
			if (seenProperties.has(name)) {
				report(
					declaration.nameStart,
					declaration.nameEnd,
					`Duplicate style property '${declaration.name}'.`
				);
			} else {
				seenProperties.set(name, declaration);
			}
			checkProperty(declaration, allowed.get(name), report);
		}
	}
	return diagnostics;
}

/** 允许的样式：公共样式 ∪ 当前模板使用组件的私有样式 */
function allowedStyles(rootText: string): Map<string, StyleData> {
	const styles = new Map<string, StyleData>();
	const add = (style: StyleData) => {
		const previous = styles.get(style.name);
		if (!previous) {
			styles.set(style.name, {
				...style,
				values: style.values ? [...style.values] : undefined,
			});
			return;
		}
		if (!previous.values && !style.values) {
			return;
		}
		const values = [...new Set([...(previous.values ?? []), ...(style.values ?? [])])];
		styles.set(style.name, {
			...previous,
			values: values.length ? values : undefined,
			default: previous.default === style.default ? previous.default : undefined,
		});
	};
	for (const style of commonData.styles) {
		add(style);
	}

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
			for (const style of supportedStyles(name)) {
				add(style);
			}
		}
	}
	return styles;
}

function checkProperty(
	declaration: CssDeclaration,
	style: StyleData | undefined,
	report: (start: number, end: number, message: string) => void
): void {
	const name = declaration.name.toLowerCase();
	if (name.startsWith('--') || !/^-?[a-zA-Z][\w-]*$/.test(name)) {
		return;
	}
	if (!style) {
		report(declaration.nameStart, declaration.nameEnd, `Unknown style property '${declaration.name}'.`);
		return;
	}
	if (!style.values?.length) {
		return;
	}
	const raw = declaration.value.replace(/!\s*important\s*$/i, '').trim();
	// 只校验单一枚举值，跳过函数、变量、动态值与多值
	if (!raw || /\s/.test(raw) || /["'()/{}\\]/.test(raw) || raw.includes('{{')) {
		return;
	}
	if (!/^-?[a-zA-Z][a-zA-Z-]*$/.test(raw)) {
		return;
	}
	if (style.values.some(value => value.toLowerCase() === raw.toLowerCase())) {
		return;
	}
	report(
		declaration.valueStart,
		declaration.valueEnd,
		`Invalid value '${raw}' for '${declaration.name}'.`
	);
}
