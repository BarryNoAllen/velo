/** 模板文本解析工具：用于定位属性值上下文与偏移换算 */

export interface AttributeValueContext {
	/** 所在开标签名，解析失败时为 undefined */
	tagName?: string;
	/** 属性名（已转小写） */
	attrName: string;
	/** 属性值起始偏移（引号之后） */
	valueStart: number;
	/** 属性值结束偏移（闭合引号处，找不到时为文本末尾） */
	valueEnd: number;
}

/** 定位 offset 所在开标签的属性值（引号内），返回标签名与属性名 */
export function findAttributeValueContext(text: string, offset: number): AttributeValueContext | undefined {
	const tagStart = text.lastIndexOf('<', offset);
	if (tagStart < 0 || text[tagStart + 1] === '/') {
		return undefined;
	}
	const tagEnd = text.indexOf('>', tagStart);
	if (tagEnd !== -1 && tagEnd < offset) {
		return undefined;
	}

	const region = text.slice(tagStart, offset);
	const tagName = /^<([a-zA-Z][\w-]*)/.exec(region)?.[1]?.toLowerCase();

	const pattern = /([@\w:.-]+)\s*=\s*(["'])/g;
	let match: RegExpExecArray | null;
	let last: RegExpExecArray | undefined;
	while ((match = pattern.exec(region))) {
		last = match;
	}
	if (!last) {
		return undefined;
	}

	const attrName = last[1].toLowerCase();
	const quote = last[2];
	const valueStart = tagStart + last.index + last[0].length;
	const valueEnd = text.indexOf(quote, valueStart);
	if (valueEnd !== -1 && valueEnd < offset) {
		return undefined;
	}
	return { tagName, attrName, valueStart, valueEnd: valueEnd < 0 ? text.length : valueEnd };
}

/** 偏移转行/列（用于在根文档坐标里定位） */
export function offsetToPosition(text: string, offset: number): { line: number; character: number } {
	let line = 0;
	let character = 0;
	for (let i = 0; i < offset && i < text.length; i++) {
		if (text[i] === '\n') {
			line++;
			character = 0;
		} else {
			character++;
		}
	}
	return { line, character };
}

export interface TemplateAttribute {
	name: string;
	/** 属性名起始偏移 */
	start: number;
	/** 属性名结束偏移 */
	end: number;
	/** 属性值起始偏移（引号之后）；无值时 undefined */
	valueStart?: number;
	/** 属性值结束偏移（闭合引号处）；无值时 undefined */
	valueEnd?: number;
}

export interface TemplateTag {
	name: string;
	/** `<` 的偏移 */
	start: number;
	/** `>` 的偏移 */
	end: number;
	closing: boolean;
	attributes: TemplateAttribute[];
}

/**
 * 扫描模板文本中的标签，跳过注释与 `{{ }}` 表达式内的 `<`。
 * 属性值内即使含 `>` 也不会截断标签。
 */
export function parseTemplateTags(text: string): TemplateTag[] {
	const tags: TemplateTag[] = [];
	let i = 0;
	while (i < text.length) {
		const lt = text.indexOf('<', i);
		if (lt < 0) {
			break;
		}

		if (text.startsWith('<!--', lt)) {
			const close = text.indexOf('-->', lt + 4);
			i = close < 0 ? text.length : close + 3;
			continue;
		}
		if (isInsideExpression(text, lt)) {
			i = lt + 1;
			continue;
		}

		const next = text[lt + 1] ?? '';
		const closing = next === '/';
		const first = closing ? text[lt + 2] ?? '' : next;
		if (!/[a-zA-Z]/.test(first)) {
			i = lt + 1;
			continue;
		}

		const nameStart = lt + (closing ? 2 : 1);
		let nameEnd = nameStart;
		while (nameEnd < text.length && /[\w-]/.test(text[nameEnd])) {
			nameEnd++;
		}

		const end = findTagEnd(text, lt);
		if (end < 0) {
			i = lt + 1;
			continue;
		}

		tags.push({
			name: text.slice(nameStart, nameEnd),
			start: lt,
			end,
			closing,
			attributes: closing ? [] : parseAttributes(text, nameEnd, end),
		});
		i = end + 1;
	}
	return tags;
}

/** 判断偏移是否位于 `{{ ... }}` 表达式内部 */
export function isInsideExpression(text: string, index: number): boolean {
	const open = text.lastIndexOf('{{', index);
	if (open < 0) {
		return false;
	}
	return open > text.lastIndexOf('}}', index);
}

/** 引号感知地查找标签结束 `>` */
function findTagEnd(text: string, lt: number): number {
	let quote = '';
	for (let i = lt + 1; i < text.length; i++) {
		const c = text[i];
		if (quote) {
			if (c === quote) {
				quote = '';
			}
		} else if (c === '"' || c === "'") {
			quote = c;
		} else if (c === '>') {
			return i;
		}
	}
	return -1;
}

/** 解析开标签上的属性（名称与值区间） */
function parseAttributes(text: string, from: number, to: number): TemplateAttribute[] {
	const attributes: TemplateAttribute[] = [];
	let i = from;
	while (i < to) {
		while (i < to && /[\s/]/.test(text[i])) {
			i++;
		}
		if (i >= to) {
			break;
		}

		const start = i;
		while (i < to && !/[\s=/>]/.test(text[i])) {
			i++;
		}
		const name = text.slice(start, i);
		if (!name) {
			i++;
			continue;
		}

		const attribute: TemplateAttribute = { name, start, end: i };
		let k = i;
		while (k < to && /\s/.test(text[k])) {
			k++;
		}
		if (text[k] === '=') {
			k++;
			while (k < to && /\s/.test(text[k])) {
				k++;
			}
			const quote = text[k];
			if (quote === '"' || quote === "'") {
				attribute.valueStart = k + 1;
				const valueEnd = text.indexOf(quote, k + 1);
				attribute.valueEnd = valueEnd < 0 ? to : valueEnd;
				i = valueEnd < 0 ? to : valueEnd + 1;
			} else {
				attribute.valueStart = k;
				while (k < to && !/[\s>]/.test(text[k])) {
					k++;
				}
				attribute.valueEnd = k;
				i = k;
			}
		} else {
			i = k;
		}
		attributes.push(attribute);
	}
	return attributes;
}
