import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { CompletionItemKind, DiagnosticSeverity, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { findMatching, splitEntries, skipString } from './propsDiagnostic';

/** 向上查找 app.ux 的最大目录层数，避免补全时不限界访问文件系统 */
const MAX_APP_UX_SEARCH_DEPTH = 16;

/** 自定义指令支持的钩子 */
const HOOKS: { name: string; params: string; description: string }[] = [
	{
		name: 'mounted',
		params: 'el, binding',
		description: '所在元素创建并插入父节点后调用。binding 包含 `name` 与 `data`（指令绑定值）。',
	},
	{
		name: 'update',
		params: 'el, binding',
		description: '所在元素更新时调用。binding 额外包含 `type`、`key`、`newValue`、`oldValue`。',
	},
	{
		name: 'destroy',
		params: '',
		description: '所在元素销毁后调用，无法获取 DOM 与 binding 信息。',
	},
];

const HOOK_NAMES = new Set(HOOKS.map(hook => hook.name));

interface DirectivesBlock {
	/** `{` 或 `[` 的偏移 */
	start: number;
	/** 配对结束符偏移 */
	end: number;
	isObject: boolean;
}

/**
 * 自定义指令（1100+）：
 * - 在元素上补全 `dir:` 指令名；
 * - 在 `directives: { name: { | } }` 内补全 mounted / update / destroy；
 * - 校验 directives 的书写格式。
 */
export function createDirectivesPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-directives',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
			completionProvider: { triggerCharacters: [':'] },
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embeddedUri = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embeddedUri);
				return decoded ? decoded[0] : embeddedUri;
			};
			const readRootText = (documentUri: string): string | undefined => {
				const script = context.language.scripts.get(resolveRootUri(documentUri));
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			return {
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					const offset = document.offsetAt(position);
					const text = document.getText();
					if (document.languageId === 'html') {
						const rootText = readRootText(document.uri);
						if (!rootText) {
							return undefined;
						}
						return completeDirectiveAttributes(document, text, offset, rootText, resolveRootUri(document.uri));
					}
					if (document.languageId === 'javascript' || document.languageId === 'typescript') {
						return completeHooks(document, text, offset);
					}
					return undefined;
				},

				provideDiagnostics(document) {
					if (
						(document.languageId !== 'javascript' && document.languageId !== 'typescript') ||
						!isDiagnosticEnabled('script')
					) {
						return undefined;
					}
					const text = document.getText();
					const directives = findDirectives(text);
					if (!directives) {
						return undefined;
					}
					const diagnostics: Diagnostic[] = [];
					if (!directives.isObject) {
						diagnostics.push(
							diagnostic(document, directives.start, directives.end + 1, 'directives must be an object.')
						);
						return diagnostics;
					}
					for (const entry of splitEntries(text, directives.start, directives.end)) {
						if (!entry.key) {
							continue;
						}
						const value = text.slice(entry.valueStart, entry.valueEnd).trim();
						if (!entry.method && value.startsWith('{')) {
							validateHooks(document, text, entry.key, entry.valueStart, entry.valueEnd, diagnostics);
							continue;
						}
						diagnostics.push(
							diagnostic(
								document,
								entry.keyStart,
								entry.valueEnd,
								`Directive '${entry.key}' must be an object with mounted/update/destroy hooks.`
							)
						);
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

function validateHooks(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	name: string,
	start: number,
	end: number,
	diagnostics: Diagnostic[]
) {
	const close = findMatching(text, start);
	if (close < 0) {
		return;
	}
	for (const hook of splitEntries(text, start, close)) {
		if (!hook.key) {
			continue;
		}
		if (!HOOK_NAMES.has(hook.key)) {
			diagnostics.push(
				diagnostic(
					document,
					hook.keyStart,
					hook.keyStart + hook.key.length,
					`Directive '${name}' only supports mounted, update and destroy hooks.`
				)
			);
			continue;
		}
		const value = text.slice(hook.valueStart, hook.valueEnd).trim();
		const isFunction = hook.method || /^(function\b|async\b)/.test(value) || value.includes('=>');
		if (!isFunction) {
			diagnostics.push(
				diagnostic(
					document,
					hook.valueStart,
					hook.valueEnd,
					`Directive '${name}'.${hook.key} must be a function.`
				)
			);
		}
	}
}

/** 在 `dir:` 后补全当前文件与 app.ux 中定义的指令名 */
function completeDirectiveAttributes(
	document: {
		positionAt(offset: number): { line: number; character: number };
	},
	text: string,
	offset: number,
	rootText: string,
	rootUri: URI
) {
	const lastOpen = text.lastIndexOf('<', offset);
	if (lastOpen < 0) {
		return undefined;
	}
	const segment = text.slice(lastOpen, offset);
	if (!/^<[A-Za-z][\w-]*/.test(segment)) {
		return undefined;
	}
	const afterName = segment.replace(/^<[A-Za-z][\w-]*/, '');
	// 处于属性值内部时不补全
	if ((afterName.match(/"/g)?.length ?? 0) % 2 === 1 || (afterName.match(/'/g)?.length ?? 0) % 2 === 1) {
		return undefined;
	}
	const match = /(?:^|\s)dir:([A-Za-z_$][\w$]*)?$/.exec(segment);
	if (!match) {
		return undefined;
	}
	const prefix = match[1] ?? '';
	const prefixStart = offset - prefix.length;
	const directives = new Map<string, string | undefined>();
	for (const name of extractDirectiveNames(rootText)) {
		directives.set(name, undefined);
	}
	const global = findGlobalDirectives(rootUri);
	if (global) {
		for (const name of global.names) {
			if (!directives.has(name)) {
				directives.set(name, global.source);
			}
		}
	}
	const items = [...directives]
		.filter(([name]) => !prefix || name.startsWith(prefix))
		.map(([name, source]) => ({
			label: name,
			kind: CompletionItemKind.Property,
			detail: source ? `全局指令（${source}）` : '自定义指令',
			filterText: name,
			sortText: '0_' + name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: source
					? `全局指令 \`dir:${name}\`（1100+），定义于 \`${source}\` 的 \`directives\` 中。`
					: `自定义指令 \`dir:${name}\`（1100+），在 \`directives\` 中定义。`,
			},
			textEdit: {
				range: {
					start: document.positionAt(prefixStart),
					end: document.positionAt(offset),
				},
				newText: name,
			},
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 在 `directives: { name: { | } }` 内补全钩子 */
function completeHooks(
	document: {
		positionAt(offset: number): { line: number; character: number };
	},
	text: string,
	offset: number
) {
	const directives = findDirectives(text);
	if (!directives || !directives.isObject) {
		return undefined;
	}
	const config = hookConfigAt(text, directives, offset);
	if (!config) {
		return undefined;
	}
	const inner = text.slice(config.start + 1, offset);
	if (braceDepth(inner) > 0) {
		return undefined;
	}
	const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
	const linePrefix = text.slice(lineStart, offset);
	if (linePrefix.includes(':') || linePrefix.includes(';')) {
		return undefined;
	}
	const prefix = /[A-Za-z]*$/.exec(linePrefix)?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const items = HOOKS.filter(hook => !prefix || hook.name.startsWith(prefix)).map(hook => ({
		label: hook.name,
		kind: CompletionItemKind.Method,
		detail: '指令钩子',
		filterText: hook.name,
		sortText: '0_' + hook.name,
		documentation: { kind: MarkupKind.Markdown, value: hook.description },
		textEdit: {
			range: {
				start: document.positionAt(prefixStart),
				end: document.positionAt(offset),
			},
			newText: `${hook.name}(${hook.params}) {\n\t$0\n}`,
		},
		insertTextFormat: InsertTextFormat.Snippet,
	}));
	return items.length ? { isIncomplete: false, items } : undefined;
}

function extractDirectiveNames(rootText: string): string[] {
	const directives = findDirectives(rootText);
	if (!directives || !directives.isObject) {
		return [];
	}
	return splitEntries(rootText, directives.start, directives.end)
		.map(entry => entry.key)
		.filter(Boolean);
}

/** 从当前文件的同目录或祖先目录读取最近的 app.ux 全局指令 */
function findGlobalDirectives(rootUri: URI): { names: string[]; source: string } | undefined {
	if (rootUri.scheme !== 'file' || !rootUri.fsPath) {
		return undefined;
	}
	const rootPath = path.resolve(rootUri.fsPath);
	const rootDir = path.dirname(rootPath);
	let directory = rootDir;
	for (let depth = 0; depth < MAX_APP_UX_SEARCH_DEPTH; depth++) {
		const appPath = path.join(directory, 'app.ux');
		if (appPath !== rootPath) {
			try {
				const appText = fs.readFileSync(appPath, 'utf8');
				return {
					names: extractDirectiveNames(appText),
					source: path.relative(rootDir, appPath).split(path.sep).join('/'),
				};
			} catch {
				// 当前目录没有可读取的 app.ux，继续向上查找
			}
		}
		const parent = path.dirname(directory);
		if (parent === directory) {
			break;
		}
		directory = parent;
	}
	return undefined;
}

/** 定位 `directives` 区块 */
function findDirectives(text: string): DirectivesBlock | undefined {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const pattern = /\bdirectives\s*:\s*/g;
	pattern.lastIndex = exportIndex;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const start = match.index + match[0].length;
		const char = text[start];
		if (char !== '{' && char !== '[') {
			continue;
		}
		const end = findMatching(text, start);
		if (end < 0) {
			continue;
		}
		return { start, end, isObject: char === '{' };
	}
	return undefined;
}

/** 光标所在的单个指令配置对象 */
function hookConfigAt(
	text: string,
	directives: DirectivesBlock,
	offset: number
): { start: number; end: number } | undefined {
	for (const entry of splitEntries(text, directives.start, directives.end)) {
		if (text[entry.valueStart] !== '{') {
			continue;
		}
		const end = findMatching(text, entry.valueStart);
		if (end >= 0 && offset > entry.valueStart && offset <= end) {
			return { start: entry.valueStart, end };
		}
	}
	return undefined;
}

/** 统计 `{` 深度，判断光标是否仍在配置对象顶层 */
function braceDepth(text: string): number {
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '{') {
			depth++;
		} else if (char === '}') {
			depth--;
		}
	}
	return depth;
}

function diagnostic(
	document: { positionAt(offset: number): { line: number; character: number } },
	start: number,
	end: number,
	message: string
): Diagnostic {
	return {
		range: { start: document.positionAt(start), end: document.positionAt(end) },
		message,
		severity: DiagnosticSeverity.Warning,
		source: 'velo-quickapp',
	};
}
