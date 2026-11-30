import type { LanguageServicePlugin } from '@volar/language-service';
import { CompletionItemKind, MarkupKind } from 'vscode-languageserver-types';
import type { CompletionItem, Hover } from 'vscode-languageserver-types';

interface GlobalApi {
	name: string;
	/** 展示用签名 */
	signature: string;
	description: string;
	version: string;
	kind: CompletionItemKind;
	/** 参考链接 */
	reference?: string;
}

/** 快应用框架层提供的全局方法（global-api） */
const GLOBAL_APIS: GlobalApi[] = [
	{
		name: 'setTimeout',
		signature: 'setTimeout(handler: Function, timeout?: number, ...args: any[]): number',
		description: '设定一个定时器，在指定毫秒后执行回调，用法与浏览器一致。',
		version: '1000+',
		kind: CompletionItemKind.Function,
	},
	{
		name: 'setInterval',
		signature: 'setInterval(handler: Function, timeout?: number, ...args: any[]): number',
		description: '设定一个重复执行的定时器，用法与浏览器一致。',
		version: '1000+',
		kind: CompletionItemKind.Function,
	},
	{
		name: 'clearTimeout',
		signature: 'clearTimeout(timeoutId: number): void',
		description: '清除由 setTimeout 创建的定时器。',
		version: '1000+',
		kind: CompletionItemKind.Function,
	},
	{
		name: 'clearInterval',
		signature: 'clearInterval(intervalId: number): void',
		description: '清除由 setInterval 创建的定时器。',
		version: '1000+',
		kind: CompletionItemKind.Function,
	},
	{
		name: 'TextDecoder',
		signature: "new TextDecoder(encoding?: string, params?: { fatal?: boolean; ignoreBOM?: boolean })",
		description:
			'框架层提供的全局类（1080+），用于将字节流解码为字符串。`encoding` 默认 `utf-8`；`params.fatal` 与 `params.ignoreBOM` 默认 `false`。提供 `decode(input, options?)` 方法。',
		version: '1080+',
		kind: CompletionItemKind.Class,
		reference: 'https://developer.mozilla.org/en-US/docs/Web/API/TextDecoder/TextDecoder',
	},
];

/**
 * 框架全局方法：为 script 中的 setTimeout / setInterval / clearTimeout /
 * clearInterval / TextDecoder 提供补全与快应用版本说明。
 */
export function createGlobalApiPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-global-api',
		capabilities: {
			completionProvider: { triggerCharacters: ['.'] },
			hoverProvider: true,
		},
		create() {
			return {
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					if (!isScript(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0];
					if (!prefix) {
						return undefined;
					}
					const start = offset - prefix.length;
					if (text[start - 1] === '.') {
						return undefined;
					}
					if (insideStringOrComment(text, offset)) {
						return undefined;
					}
					const items: CompletionItem[] = GLOBAL_APIS.filter(api => api.name.startsWith(prefix)).map(api => ({
						label: api.name,
						kind: api.kind,
						detail: `全局${api.kind === CompletionItemKind.Class ? '类' : '方法'}（${api.version}）`,
						filterText: api.name,
						sortText: '0_' + api.name,
						documentation: { kind: MarkupKind.Markdown, value: toMarkdown(api) },
					}));
					return items.length ? { isIncomplete: true, items } : undefined;
				},

				provideHover(document, position) {
					if (!isScript(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const name = wordAt(text, offset);
					if (!name) {
						return undefined;
					}
					const api = GLOBAL_APIS.find(item => item.name === name);
					if (!api) {
						return undefined;
					}
					return { contents: { kind: MarkupKind.Markdown, value: toMarkdown(api) } } as Hover;
				},
			};
		},
	};
}

function toMarkdown(api: GlobalApi): string {
	const lines = [`**${api.signature}**`, '', api.description, '', `快应用框架全局${api.kind === CompletionItemKind.Class ? '类' : '方法'}（${api.version}）`];
	if (api.reference) {
		lines.push('', `[MDN Reference](${api.reference})`);
	}
	return lines.join('\n');
}

function isScript(languageId: string): boolean {
	return languageId === 'javascript' || languageId === 'typescript';
}

/** 取光标处的标识符 */
function wordAt(text: string, offset: number): string | undefined {
	let start = offset;
	while (start > 0 && /[\w$]/.test(text[start - 1])) {
		start--;
	}
	let end = offset;
	while (end < text.length && /[\w$]/.test(text[end])) {
		end++;
	}
	return end > start ? text.slice(start, end) : undefined;
}

/** 粗略判断偏移是否位于字符串或注释内 */
function insideStringOrComment(text: string, offset: number): boolean {
	let i = 0;
	while (i < offset) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			let j = i + 1;
			while (j < offset && text[j] !== char) {
				if (text[j] === '\\') {
					j += 2;
					continue;
				}
				if (char !== '`' && text[j] === '\n') {
					break;
				}
				j++;
			}
			if (j >= offset) {
				return true;
			}
			i = j + 1;
			continue;
		}
		if (char === '/' && text[i + 1] === '/') {
			const lineEnd = text.indexOf('\n', i);
			if (lineEnd < 0 || lineEnd >= offset) {
				return true;
			}
			i = lineEnd + 1;
			continue;
		}
		if (char === '/' && text[i + 1] === '*') {
			const end = text.indexOf('*/', i + 2);
			if (end < 0 || end >= offset) {
				return true;
			}
			i = end + 2;
			continue;
		}
		i++;
	}
	return false;
}
