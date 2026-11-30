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

/** 资源路径属性：标签 -> 属性名与允许的扩展名 */
const RESOURCE_RULES: Record<string, { attr: string; extensions: string[] }> = {
	image: {
		attr: 'src',
		extensions: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.heic', '.bmp'],
	},
	lottie: { attr: 'source', extensions: ['.json'] },
	video: { attr: 'src', extensions: ['.mp4', '.webm', '.m3u8', '.mkv', '.mov', '.ts'] },
	web: { attr: 'src', extensions: ['.html', '.htm'] },
	import: { attr: 'src', extensions: ['.ux'] },
	'share-button': {
		attr: 'icon',
		extensions: ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp'],
	},
};

/**
 * 资源路径补全：image.src / lottie.source / video.src / web.src / share-button.icon。
 * 相对当前 `.ux` 所在目录列举文件；并对 image.src 提供图片预览 hover。
 */
export function createResourcePathPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-resource-path',
		capabilities: {
			completionProvider: {},
			hoverProvider: true,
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
					const rule = RESOURCE_RULES[attr.tagName];
					if (!rule || rule.attr !== attr.attrName) {
						return undefined;
					}

					const typed = text.slice(attr.valueStart, offset);
					// 表达式绑定、远程地址交给其它能力处理
					if (typed.includes('{{') || /^(https?:)?\/\//i.test(typed)) {
						return undefined;
					}

					const rootUri = resolveRootUri(document.uri);
					const baseDir = path.dirname(rootUri.fsPath);
					const slash = typed.lastIndexOf('/');
					const dirPart = slash >= 0 ? typed.slice(0, slash) : '';
					const prefix = slash >= 0 ? typed.slice(slash + 1) : typed;
					const targetDir = dirPart ? path.join(baseDir, dirPart.replace(/^\/+/, '')) : baseDir;
					const wordStart = offset - prefix.length;

					const entries = safeReadDir(targetDir);
					if (!entries) {
						return undefined;
					}

					const items: CompletionItem[] = [];
					for (const entry of entries) {
						if (!entry.name.toLowerCase().startsWith(prefix.toLowerCase())) {
							continue;
						}
						const range = {
							start: document.positionAt(wordStart),
							end: document.positionAt(offset),
						};
						if (entry.isDirectory()) {
							items.push({
								label: entry.name + '/',
								kind: CompletionItemKind.Folder,
								filterText: entry.name,
								sortText: '0_' + entry.name,
								textEdit: { range, newText: entry.name + '/' },
								insertTextFormat: InsertTextFormat.PlainText,
							});
						} else if (rule.extensions.includes(path.extname(entry.name).toLowerCase())) {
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
					if (!attr || attr.tagName !== 'image' || attr.attrName !== 'src') {
						return undefined;
					}
					const src = text.slice(attr.valueStart, attr.valueEnd).trim();
					if (!src || src.includes('{{') || /^(https?:)?\/\//i.test(src)) {
						return undefined;
					}

					const rootUri = resolveRootUri(document.uri);
					const abs = path.resolve(path.dirname(rootUri.fsPath), src.replace(/^\/+/, ''));
					let stat: fs.Stats;
					try {
						stat = fs.statSync(abs);
					} catch {
						return undefined;
					}
					if (!stat.isFile()) {
						return undefined;
					}
					const fileUri = URI.file(abs).toString();
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: `![图片预览](${fileUri})\n\n\`${src}\``,
						},
					};
				},

				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const baseDir = path.dirname(resolveRootUri(document.uri).fsPath);
					const diagnostics: Diagnostic[] = [];
					for (const tag of parseTemplateTags(text)) {
						if (tag.closing) {
							continue;
						}
						const rule = RESOURCE_RULES[tag.name.toLowerCase()];
						// import 由自定义组件处理，这里不重复提示
						if (!rule || rule.attr === 'src' && tag.name.toLowerCase() === 'import') {
							continue;
						}
						for (const attr of tag.attributes) {
							if (attr.name.toLowerCase() !== rule.attr || attr.valueStart === undefined) {
								continue;
							}
							const src = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
							if (!src || src.includes('{{') || /^(https?:)?\/\//i.test(src)) {
								continue;
							}
							const abs = path.resolve(baseDir, src.replace(/^\/+/, ''));
							if (fs.existsSync(abs)) {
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

function safeReadDir(dir: string): fs.Dirent[] | undefined {
	try {
		return fs.readdirSync(dir, { withFileTypes: true });
	} catch {
		return undefined;
	}
}
