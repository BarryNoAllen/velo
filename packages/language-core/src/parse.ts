export type UxBlockTag = 'template' | 'style' | 'script';

export interface UxBlock {
	/** 区块标签名 */
	tag: UxBlockTag;
	/** 起始标签 `<` 的偏移 */
	start: number;
	/** 结束标签 `>` 之后的偏移 */
	end: number;
	/** 内容起始偏移 */
	contentStart: number;
	/** 内容结束偏移（不含） */
	contentEnd: number;
	/** 起始标签上的属性字符串 */
	attributes: string;
	/** `lang` 属性，例如 `<script lang="ts">` */
	lang: string | undefined;
}

const OPEN_TAG_RE = /<(template|style|script)(\s[^>]*)?>/gi;

/**
 * 解析快应用 `.ux` 单文件组件中的 template / style / script 区块。
 * 仅做基础实现：按顶层标签顺序扫描，遇到同名结束标签即认为区块结束。
 */
export function parseUxBlocks(text: string): UxBlock[] {
	const blocks: UxBlock[] = [];
	let searchFrom = 0;

	OPEN_TAG_RE.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = OPEN_TAG_RE.exec(text))) {
		const start = match.index;
		if (start < searchFrom) {
			continue;
		}

		const tag = match[1].toLowerCase() as UxBlockTag;
		const attributes = match[2] ?? '';
		const isSelfClosing = match[0].endsWith('/>');
		const contentStart = start + match[0].length;

		if (isSelfClosing) {
			blocks.push({
				tag,
				start,
				end: contentStart,
				contentStart,
				contentEnd: contentStart,
				attributes,
				lang: getAttribute(attributes, 'lang'),
			});
			searchFrom = contentStart;
			OPEN_TAG_RE.lastIndex = contentStart;
			continue;
		}

		const closeTagRe = new RegExp(`</${tag}\\s*>`, 'gi');
		closeTagRe.lastIndex = contentStart;
		const close = closeTagRe.exec(text);
		const contentEnd = close ? close.index : text.length;
		const end = close ? close.index + close[0].length : text.length;

		blocks.push({
			tag,
			start,
			end,
			contentStart,
			contentEnd,
			attributes,
			lang: getAttribute(attributes, 'lang'),
		});

		searchFrom = end;
		OPEN_TAG_RE.lastIndex = end;
		if (!close) {
			break;
		}
	}

	return blocks;
}

function getAttribute(attributes: string, name: string): string | undefined {
	const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>]+))`, 'i');
	const match = re.exec(attributes);
	return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}
