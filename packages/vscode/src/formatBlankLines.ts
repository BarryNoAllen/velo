/**
 * 压缩 `<script>` 区块中的连续空行。
 *
 * TypeScript/JavaScript 格式化器不会删除连续空行，`onInit() {` 里堆积的空行会原样保留。
 * 这里在格式化结果上做后处理，规则与 Prettier 对齐：
 * - 区块开头、紧跟在 `{`/`[`/`(` 之后、紧邻 `}`/`)`/`]` 之前、区块结尾的空行全部删除
 * - 其余位置最多保留一个空行
 * - 模板字符串与块注释内部的空行保持原样
 */
export function collapseScriptBlankLines(text: string): string {
	const scriptRe = /<script(\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi;
	return text.replace(scriptRe, (match: string) => {
		const openEnd = match.indexOf('>') + 1;
		const closeStart = match.lastIndexOf('</');
		return match.slice(0, openEnd) + collapseBlankLines(match.slice(openEnd, closeStart)) + match.slice(closeStart);
	});
}

interface Line {
	text: string;
	/** 行尾换行符，最后一行可能为空字符串 */
	br: string;
	/** 该行在文本中的起始偏移 */
	start: number;
}

function collapseBlankLines(content: string): string {
	const lines = splitLines(content);
	const protectedRanges = scanProtected(content);
	const isProtected = (offset: number) =>
		protectedRanges.some(([start, end]) => offset >= start && offset < end);
	const isBlank = (index: number) => lines[index].text.trim() === '' && !isProtected(lines[index].start);

	const result: string[] = [];
	let index = 0;
	while (index < lines.length) {
		if (!isBlank(index)) {
			result.push(lines[index].text + lines[index].br);
			index++;
			continue;
		}

		let end = index;
		while (end < lines.length && isBlank(end)) {
			end++;
		}
		const prev = index > 0 ? lines[index - 1] : undefined;
		const next = end < lines.length ? lines[end] : undefined;
		// 块尾、紧贴括号的空行直接删除；块首（紧跟 <script> 的换行）以及其余位置保留一个空行
		const dropAll = !next
			|| (index > 0 && (!prev || /[{[(]\s*$/.test(prev.text)))
			|| /^\s*[})\]]/.test(next.text);
		if (!dropAll) {
			result.push(lines[index].text + lines[index].br);
		}
		index = end;
	}
	return result.join('');
}

function splitLines(text: string): Line[] {
	const lines: Line[] = [];
	let start = 0;
	for (let i = 0; i < text.length; i++) {
		if (text[i] !== '\n') {
			continue;
		}
		const crlf = i > start && text[i - 1] === '\r';
		lines.push({
			text: text.slice(start, crlf ? i - 1 : i),
			br: crlf ? '\r\n' : '\n',
			start,
		});
		start = i + 1;
	}
	if (start < text.length) {
		lines.push({ text: text.slice(start), br: '', start });
	}
	return lines;
}

/** 模板字符串与块注释区间：内部空行不做处理 */
function scanProtected(text: string): Array<[number, number]> {
	const ranges: Array<[number, number]> = [];
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === '`') {
			let j = i + 1;
			while (j < text.length) {
				if (text[j] === '\\') {
					j += 2;
					continue;
				}
				if (text[j] === '`') {
					j++;
					break;
				}
				j++;
			}
			ranges.push([i, j]);
			i = j - 1;
		} else if (char === '/' && text[i + 1] === '*') {
			const close = text.indexOf('*/', i + 2);
			const j = close < 0 ? text.length : close + 2;
			ranges.push([i, j]);
			i = j - 1;
		}
	}
	return ranges;
}
