import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem } from 'vscode-languageserver-types';
import { CompletionItemKind, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';

/** `<style>` / `<script>` 起始标签上下文 */
interface BlockTagContext {
	tag: 'style' | 'script';
	/** 起始标签 `<` 的偏移 */
	tagStart: number;
}

/** `lang` 属性值的补全上下文 */
interface LangValueContext {
	tag: 'style' | 'script';
	prefix: string;
	/** 已输入内容的起始偏移 */
	valueStart: number;
}

const STYLE_LANGS = [
	{ value: 'less', description: 'Less 预处理器，支持嵌套与变量。' },
	{ value: 'scss', description: 'SCSS 预处理器（Sass 的 CSS 语法）。' },
	{ value: 'sass', description: 'Sass 缩进语法。' },
	{ value: 'stylus', description: 'Stylus 预处理器。' },
	{ value: 'css', description: '原生 CSS。' },
];

const SCRIPT_LANGS = [
	{ value: 'ts', description: 'TypeScript。' },
	{ value: 'js', description: 'JavaScript。' },
];

/**
 * `<style>` / `<script>` 起始标签的属性补全：
 * - 输入 `lan` 或标签后空格时提示 `lang`；
 * - `lang="` 后按区块类型提示 less / scss / sass / stylus / css 或 ts / js。
 * 起始标签属于 `.ux` 根文档（languageId `quickapp`），不在 template 嵌入文档中。
 */
export function createBlockLangPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-block-lang',
		capabilities: {
			// 空格用于标签名后、引号用于 `lang="` 后立即拉起补全
			completionProvider: { triggerCharacters: [' ', '"', "'"] },
		},
		create() {
			return {
				provideCompletionItems(document, position) {
					if (document.languageId !== 'quickapp') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const tag = blockTagAt(text, offset);
					if (!tag) {
						return undefined;
					}
					const value = langValueAt(text, offset, tag);
					if (value) {
						return completeLangValue(document, offset, value);
					}
					return completeLangAttribute(document, text, offset, tag);
				},
			};
		},
	};
}

/** 光标是否位于 `<style` / `<script` 起始标签内部 */
function blockTagAt(text: string, offset: number): BlockTagContext | undefined {
	const tagStart = text.lastIndexOf('<', offset - 1);
	if (tagStart < 0 || text[tagStart + 1] === '/') {
		return undefined;
	}
	const tagEnd = text.indexOf('>', tagStart);
	if (tagEnd >= 0 && tagEnd < offset) {
		return undefined;
	}
	const match = /^<(style|script)(?=[\s/>]|$)/i.exec(text.slice(tagStart, tagStart + 8));
	if (!match) {
		return undefined;
	}
	return { tag: match[1].toLowerCase() as 'style' | 'script', tagStart };
}

/** `lang="..."` / `lang=...` 值上下文；引号内到光标仍未闭合 */
function langValueAt(text: string, offset: number, tag: BlockTagContext): LangValueContext | undefined {
	const region = text.slice(tag.tagStart, offset);
	const match = /\blang\s*=\s*(["']?)([^"'\s<>]*)$/i.exec(region);
	if (!match) {
		return undefined;
	}
	return {
		tag: tag.tag,
		prefix: match[2],
		valueStart: offset - match[2].length,
	};
}

function completeLangValue(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: LangValueContext
) {
	const values = context.tag === 'style' ? STYLE_LANGS : SCRIPT_LANGS;
	const range = {
		start: document.positionAt(context.valueStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = values
		.filter(item => !context.prefix || item.value.startsWith(context.prefix.toLowerCase()))
		.map(item => ({
			label: item.value,
			kind: CompletionItemKind.Value,
			detail: context.tag === 'style' ? '样式语言' : '脚本语言',
			filterText: item.value,
			sortText: '0_' + item.value,
			documentation: {
				kind: MarkupKind.Markdown,
				value: item.description,
			},
			textEdit: { range, newText: item.value },
			insertTextFormat: InsertTextFormat.PlainText,
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 起始标签内补全 `lang` 属性名，插入后自动拉起语言值补全 */
function completeLangAttribute(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	offset: number,
	tag: BlockTagContext
) {
	const tagNameEnd = tag.tagStart + 1 + tag.tag.length;
	const region = text.slice(tagNameEnd, offset);
	if (insideAttributeValue(region)) {
		return undefined;
	}
	// 已声明 lang 时不再重复提示
	if (/\blang\s*=/i.test(region)) {
		return undefined;
	}
	const prefix = /[A-Za-z][\w:-]*$/.exec(region)?.[0] ?? '';
	if (prefix && !'lang'.startsWith(prefix.toLowerCase())) {
		return undefined;
	}
	const range = {
		start: document.positionAt(offset - prefix.length),
		end: document.positionAt(offset),
	};
	const item: CompletionItem = {
		label: 'lang',
		kind: CompletionItemKind.Property,
		detail: tag.tag === 'style' ? '样式语言' : '脚本语言',
		filterText: 'lang',
		sortText: '0_lang',
		documentation: {
			kind: MarkupKind.Markdown,
			value:
				tag.tag === 'style'
					? '指定样式预处理语言：`less`、`scss`、`sass`、`stylus` 或 `css`。'
					: '指定脚本语言：`ts`（TypeScript）或 `js`（JavaScript）。',
		},
		textEdit: { range, newText: 'lang="$0"' },
		insertTextFormat: InsertTextFormat.Snippet,
		command: { title: 'Trigger Suggest', command: 'editor.action.triggerSuggest' },
	};
	return { isIncomplete: false, items: [item] };
}

/** region 内是否有未闭合的引号，即光标处于某个属性值中 */
function insideAttributeValue(region: string): boolean {
	let quote: string | undefined;
	for (const char of region) {
		if (quote) {
			if (char === quote) {
				quote = undefined;
			}
		} else if (char === '"' || char === "'") {
			quote = char;
		}
	}
	return quote !== undefined;
}
