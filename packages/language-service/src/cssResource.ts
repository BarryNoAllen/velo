import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem, Diagnostic } from 'vscode-languageserver-types';
import { CompletionItemKind, DiagnosticSeverity, InsertTextFormat } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as fs from 'node:fs';
import { isDiagnosticEnabled } from './config';
import { isStyleLanguage } from './cssText';
import {
	isRemoteResource,
	readResourceDirectory,
	resolveCompletionTarget,
	resolveResourcePath,
} from './resourcePaths';

/**
 * `<style>` 中 `url(...)` 的资源路径补全（含 less / scss / sass / stylus）。
 * 与模板属性共用同一套解析：`/` 开头相对项目 `src`，其它相对当前 `.ux` 所在目录。
 */
export function createCssResourcePlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-css-resource-path',
		capabilities: {
			completionProvider: { triggerCharacters: ['/'] },
			definitionProvider: true,
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create(context) {
			const resolveRootPath = (documentUri: string): string | undefined => {
				const embedded = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				return (decoded ? decoded[0] : embedded).fsPath;
			};

			return {
				isAdditionalCompletion: true,
				provideCompletionItems(document, position) {
					if (!isStyleLanguage(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const typed = urlValueBefore(text, offset);
					if (typed === undefined || isRemoteResource(typed)) {
						return undefined;
					}
					const rootPath = resolveRootPath(document.uri);
					if (!rootPath) {
						return undefined;
					}

					const target = resolveCompletionTarget(rootPath, typed);
					const entries = readResourceDirectory(target.dir);
					if (!entries) {
						return undefined;
					}

					const wordStart = offset - target.prefix.length;
					const range = {
						start: document.positionAt(wordStart),
						end: document.positionAt(offset),
					};
					const prefix = target.prefix.toLowerCase();
					const items: CompletionItem[] = [];
					for (const entry of entries) {
						if (!entry.name.toLowerCase().startsWith(prefix)) {
							continue;
						}
						items.push({
							label: entry.directory ? entry.name + '/' : entry.name,
							kind: entry.directory ? CompletionItemKind.Folder : CompletionItemKind.File,
							filterText: entry.name,
							sortText: (entry.directory ? '0_' : '1_') + entry.name,
							textEdit: {
								range,
								// 目录不补结尾 `/`，由用户继续输入 `/` 时再次触发补全
								newText: entry.name,
							},
							insertTextFormat: InsertTextFormat.PlainText,
						});
					}
					return items.length ? { isIncomplete: true, items } : undefined;
				},

				provideDefinition(document, position) {
					if (!isStyleLanguage(document.languageId)) {
						return undefined;
					}
					const rootPath = resolveRootPath(document.uri);
					if (!rootPath) {
						return undefined;
					}
					const text = document.getText();
					const resource = urlResourceAt(text, document.offsetAt(position));
					if (!resource || isLocalReference(resource.value)) {
						return undefined;
					}
					const fileUri = resolveExistingFile(resolveResourcePath(rootPath, resource.value));
					if (!fileUri) {
						return undefined;
					}
					return [{
						targetUri: fileUri,
						targetRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
						targetSelectionRange: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
					}];
				},

				provideDiagnostics(document) {
					if (!isStyleLanguage(document.languageId) || !isDiagnosticEnabled('style')) {
						return undefined;
					}
					const rootPath = resolveRootPath(document.uri);
					if (!rootPath) {
						return undefined;
					}
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					for (const resource of urlResources(text)) {
						if (isLocalReference(resource.value)) {
							continue;
						}
						if (fs.existsSync(resolveResourcePath(rootPath, resource.value))) {
							continue;
						}
						diagnostics.push({
							range: {
								start: document.positionAt(resource.valueStart),
								end: document.positionAt(resource.valueEnd),
							},
							message: `Resource file '${resource.value}' not found.`,
							severity: DiagnosticSeverity.Warning,
							source: 'velo-quickapp',
						});
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

/** 取光标所在的 `url(...)` 内已输入内容；不在 url() 内时返回 undefined */
function urlValueBefore(text: string, offset: number): string | undefined {
	const before = text.slice(0, offset);
	const match = /url\(\s*(["']?)([^"')]*)$/i.exec(before);
	return match ? match[2] : undefined;
}

interface UrlResource {
	value: string;
	valueStart: number;
	valueEnd: number;
}

/** 解析已闭合的 `url(...)` 资源引用 */
function urlResources(text: string): UrlResource[] {
	const resources: UrlResource[] = [];
	const pattern = /url\(\s*(["']?)([^"')]+)\1\s*\)/gi;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const start = match.index;
		const open = match[0].indexOf('(');
		const leading = /^\s*/.exec(match[0].slice(open + 1))?.[0].length ?? 0;
		const valueStart = start + open + 1 + leading + (match[1] ? 1 : 0);
		resources.push({
			value: match[2],
			valueStart,
			valueEnd: valueStart + match[2].length,
		});
	}
	return resources;
}

function urlResourceAt(text: string, offset: number): UrlResource | undefined {
	return urlResources(text).find(resource => offset >= resource.valueStart && offset <= resource.valueEnd);
}

/** 空值、锚点、远程地址与 data URI 不参与资源文件检查 */
function isLocalReference(value: string): boolean {
	return !value || value.startsWith('#') || isRemoteResource(value);
}

function resolveExistingFile(abs: string): string | undefined {
	try {
		return fs.statSync(abs).isFile() ? URI.file(abs).toString() : undefined;
	} catch {
		return undefined;
	}
}
