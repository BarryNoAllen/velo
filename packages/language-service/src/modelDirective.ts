import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { parseTemplateTags } from './templateText';

/**
 * 双向绑定指令只接受一个动态表达式。
 * 表达式内的字段诊断与补全由现有 templateExpression 插件统一处理。
 */
export function createModelDirectivePlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-model-directive',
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
							if (!attr.name.toLowerCase().startsWith('model:')) {
								continue;
							}
							const raw = attr.valueStart === undefined
								? ''
								: text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
							// 空引号已由空属性诊断报告；未闭合表达式处于编辑中，不按静态值误报
							if ((attr.valueStart !== undefined && !raw) || isIncompleteExpression(raw) || isDynamicExpression(raw)) {
								continue;
							}
							const start = attr.valueStart ?? attr.start;
							const end = attr.valueStart === undefined ? attr.end : (attr.valueEnd ?? attr.valueStart);
							diagnostics.push({
								range: {
									start: document.positionAt(start),
									end: document.positionAt(end),
								},
								message: `The value of '${attr.name}' must be a single dynamic expression such as '{{ value }}'.`,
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

function isDynamicExpression(value: string): boolean {
	if (!value.startsWith('{{')) {
		return false;
	}
	const close = value.indexOf('}}', 2);
	return close >= 0 && value.slice(2, close).trim().length > 0 && value.slice(close + 2).trim().length === 0;
}

function isIncompleteExpression(value: string): boolean {
	return value.startsWith('{{') && !value.includes('}}');
}
