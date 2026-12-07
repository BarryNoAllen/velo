import type { LanguageServicePlugin } from '@volar/language-service';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { parseUxBlocks } from '@velo/language-core';
import { isDiagnosticEnabled } from './config';
import { parseCssRules } from './cssText';
import type { CssRule } from './cssText';

/** 支持嵌套语法的样式预处理器 */
const PREPROCESSORS = new Set(['less', 'scss', 'sass', 'styl', 'stylus']);

/**
 * `<style>` 起始标签诊断：
 * - 未使用预处理器时出现嵌套规则（快应用的 css 不支持嵌套）
 * - 使用了快应用不支持的 `scoped` 属性
 */
export function createStyleBlockPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-style-block',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'quickapp' || !isDiagnosticEnabled('style')) {
						return undefined;
					}
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					const report = (start: number, end: number, message: string, severity: DiagnosticSeverity) => {
						diagnostics.push({
							range: {
								start: document.positionAt(start),
								end: document.positionAt(end),
							},
							message,
							severity,
							source: 'velo-quickapp',
						});
					};

					for (const block of parseUxBlocks(text)) {
						if (block.tag !== 'style') {
							continue;
						}
						const lang = (block.lang ?? '').toLowerCase();
						if (!PREPROCESSORS.has(lang)) {
							const content = text.slice(block.contentStart, block.contentEnd);
							const nested = findFirstNestedRule(content);
							if (nested) {
								report(
									block.contentStart + nested.selectorStart,
									block.contentStart + nested.selectorEnd,
									'Nested rules require a preprocessor. Add lang="less" or lang="scss" to the <style> block.',
									DiagnosticSeverity.Error
								);
							}
						}

						// 快应用没有 scoped 样式，标签上的 scoped 会被忽略
						const scoped = /\bscoped\b/i.exec(block.attributes);
						if (scoped) {
							const start = block.start + 1 + block.tag.length + scoped.index;
							report(
								start,
								start + scoped[0].length,
								"The 'scoped' attribute is not supported in quickapp style blocks.",
								DiagnosticSeverity.Warning
							);
						}
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

/** 找到第一条嵌套规则（忽略声明，只有出现 `{` 才会被解析为规则） */
function findFirstNestedRule(content: string): CssRule | undefined {
	for (const rule of parseCssRules(content)) {
		if (!rule.nested) {
			continue;
		}
		const inner = content.slice(rule.bodyStart, rule.bodyEnd);
		const child = parseCssRules(inner)[0];
		if (!child) {
			continue;
		}
		return {
			...child,
			selectorStart: rule.bodyStart + child.selectorStart,
			selectorEnd: rule.bodyStart + child.selectorEnd,
		};
	}
	return undefined;
}
