/**
 * 文本扫描公共方法：跳过字符串 / 注释、查找配对的括号。
 * script、css、template 的解析规则一致，集中实现避免多份副本各自漂移。
 */

/** 跳过字符串字面量，返回闭合引号之后的位置；未闭合的行内字符串停在换行前 */
export function skipString(text: string, start: number): number {
	const quote = text[start];
	let i = start + 1;
	while (i < text.length) {
		const char = text[i];
		if (char === '\\') {
			i += 2;
			continue;
		}
		if (char === quote) {
			return i + 1;
		}
		if (quote !== '`' && (char === '\n' || char === '\r')) {
			return i;
		}
		i++;
	}
	return i;
}

/** 跳过注释，返回注释之后的位置；不在注释处返回 -1 */
export function skipComment(text: string, index: number): number {
	if (text[index] === '/' && text[index + 1] === '/') {
		const newline = text.indexOf('\n', index + 2);
		return newline < 0 ? text.length : newline + 1;
	}
	if (text[index] === '/' && text[index + 1] === '*') {
		const close = text.indexOf('*/', index + 2);
		return close < 0 ? text.length : close + 2;
	}
	return -1;
}

/** 从 start 处的 open 字符开始，查找配对的 close 字符（跳过字符串与注释） */
export function findMatchingToken(text: string, start: number, open: string, close: string): number {
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			i = commentEnd - 1;
			continue;
		}
		if (char === open) {
			depth++;
		} else if (char === close) {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

/** 根据 start 处的括号类型查找配对位置（`{` / `[` / `(`） */
export function findMatching(text: string, start: number): number {
	const open = text[start];
	const close = open === '{' ? '}' : open === '[' ? ']' : open === '(' ? ')' : '';
	if (!close) {
		return -1;
	}
	return findMatchingToken(text, start, open, close);
}

/** 查找与 `{` 配对的 `}` */
export function findMatchingBrace(text: string, open: number): number {
	return findMatchingToken(text, open, '{', '}');
}

/** 查找与 `(` 配对的 `)` */
export function findMatchingParen(text: string, open: number): number {
	return findMatchingToken(text, open, '(', ')');
}
