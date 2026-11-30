import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { parseTemplateTags } from './templateText';

/** 空值不影响编译的通用属性，不提示 */
const IGNORED_ATTRIBUTES = new Set(['class', 'id', 'style', 'title', 'key', 'slot', 'ref']);

/**
 * 空属性值诊断：如 `<marquee scrollamount="" @bounce="">` 这类空值会导致编译失败，
 * 在模板块（html 虚拟文档）中逐标签检查并给出错误提示。
 */
export function createEmptyAttributePlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-empty-attribute',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					for (const tag of parseTemplateTags(text)) {
						if (tag.closing) {
							continue;
						}
						for (const attr of tag.attributes) {
							if (attr.valueStart === undefined) {
								continue;
							}
							const value = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart);
							if (value.trim() !== '') {
								continue;
							}
							const lower = attr.name.toLowerCase();
							if (
								IGNORED_ATTRIBUTES.has(lower) ||
								lower.startsWith('data-') ||
								lower.startsWith('aria-')
							) {
								continue;
							}
							diagnostics.push({
								range: {
									start: document.positionAt(attr.start),
									end: document.positionAt(attr.end),
								},
								// 与 HTMLHint 的 attr-value-not-empty 规则保持一致的英文文案
								message: `The attribute [ ${attr.name} ] must have a value.`,
								severity: DiagnosticSeverity.Error,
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
