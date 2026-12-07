import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CompletionItem, Diagnostic } from 'vscode-languageserver-types';
import {
	CompletionItemKind,
	DiagnosticSeverity,
	InsertTextFormat,
	MarkupKind,
} from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { findAttributeValueContext, parseTemplateTags } from './templateText';
import {
	isRemoteResource,
	readResourceDirectory,
	resolveCompletionTarget,
	resolveResourcePath,
	resourceExtensions,
} from './resourcePaths';

/**
 * 资源路径补全：image.src / lottie.source / video.src / web.src / share-button.icon 等。
 * 以 `/` 开头相对项目 `src` 目录，其它相对当前 `.ux` 所在目录；并对 image.src 提供图片预览 hover。
 */
export function createResourcePathPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-resource-path',
		capabilities: {
			completionProvider: { triggerCharacters: ['/'] },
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

			return {
				// 与 HTML 服务的补全并列返回，避免被主补全锁定后跳过
				isAdditionalCompletion: true,
				provideCompletionItems(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const attr = findAttributeValueContext(text, offset);
					if (!attr?.tagName) {
						return undefined;
					}
					const extensions = resourceExtensions(attr.tagName, attr.attrName);
					if (!extensions) {
						return undefined;
					}

					const typed = text.slice(attr.valueStart, offset);
					// 表达式绑定、远程地址交给其它能力处理
					if (typed.includes('{{') || isRemoteResource(typed)) {
						return undefined;
					}

					const rootPath = resolveRootUri(document.uri).fsPath;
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
					const items: CompletionItem[] = [];
					for (const entry of entries) {
						if (!entry.name.toLowerCase().startsWith(target.prefix.toLowerCase())) {
							continue;
						}
						if (entry.directory) {
							// 目录不补结尾 `/`，由用户继续输入 `/` 时再次触发补全
							items.push({
								label: entry.name + '/',
								kind: CompletionItemKind.Folder,
								filterText: entry.name,
								sortText: '0_' + entry.name,
								textEdit: { range, newText: entry.name },
								insertTextFormat: InsertTextFormat.PlainText,
							});
						} else if (extensions.includes(path.extname(entry.name).toLowerCase())) {
							items.push({
								label: entry.name,
								kind: CompletionItemKind.File,
								filterText: entry.name,
								sortText: '1_' + entry.name,
								textEdit: { range, newText: entry.name },
								insertTextFormat: InsertTextFormat.PlainText,
							});
						}
					}
					if (!items.length) {
						return undefined;
					}
					return { isIncomplete: true, items };
				},

				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const attr = findAttributeValueContext(text, offset);
					if (!attr?.tagName || !resourceExtensions(attr.tagName, attr.attrName)) {
						return undefined;
					}
					const src = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
					if (!src || src.includes('{{') || isRemoteResource(src)) {
						return undefined;
					}
					const abs = resolveResourcePath(resolveRootUri(document.uri).fsPath, src);
					const fileUri = resolveExistingFile(abs);
					if (!fileUri) {
						return undefined;
					}
					if (attr.tagName.toLowerCase() === 'image' && attr.attrName.toLowerCase() === 'src') {
						return {
							contents: {
								kind: MarkupKind.Markdown,
								value: `![图片预览](${fileUri})\n\n\`${src}\``,
							},
						};
					}
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `**${attr.tagName}.${attr.attrName}**\n\n\`${src}\``,
						},
					};
				},

				provideDefinition(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const attr = findAttributeValueContext(text, offset);
					if (!attr?.tagName || !resourceExtensions(attr.tagName, attr.attrName)) {
						return undefined;
					}
					const src = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
					if (!src || src.includes('{{') || isRemoteResource(src)) {
						return undefined;
					}
					const fileUri = resolveExistingFile(resolveResourcePath(resolveRootUri(document.uri).fsPath, src));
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
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const rootPath = resolveRootUri(document.uri).fsPath;
					const diagnostics: Diagnostic[] = [];
					for (const tag of parseTemplateTags(text)) {
						if (tag.closing) {
							continue;
						}
						const tagName = tag.name.toLowerCase();
						// import 由自定义组件处理，这里不重复提示
						if (tagName === 'import') {
							continue;
						}
						for (const attr of tag.attributes) {
							if (!resourceExtensions(tagName, attr.name) || attr.valueStart === undefined) {
								continue;
							}
							const src = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
							if (!src || src.includes('{{') || isRemoteResource(src)) {
								continue;
							}
							if (fs.existsSync(resolveResourcePath(rootPath, src))) {
								continue;
							}
							diagnostics.push({
								range: {
									start: document.positionAt(attr.valueStart),
									end: document.positionAt(attr.valueEnd ?? attr.valueStart),
								},
								message: `Resource file '${src}' not found.`,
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

/** 目标为已存在的文件时返回文件 URI，否则返回 undefined */
function resolveExistingFile(abs: string): string | undefined {
	try {
		return fs.statSync(abs).isFile() ? URI.file(abs).toString() : undefined;
	} catch {
		return undefined;
	}
}
