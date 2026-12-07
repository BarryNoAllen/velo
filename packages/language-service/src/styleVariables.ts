import type { LanguageServicePlugin } from '@volar/language-service';
import type { Hover, InlayHint } from 'vscode-languageserver-types';
import { InlayHintKind, MarkupKind } from 'vscode-languageserver-types';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { isStyleLanguage, stripCssComments } from './cssText';
import { skipComment, skipString } from './scan';

interface StyleVariable {
	name: string;
	symbol: '$' | '@';
	/** 定义值（已去除注释） */
	value: string;
	/** 定义所在文件；同文件时为空 */
	source?: string;
}

interface VariableToken {
	name: string;
	start: number;
	end: number;
}

/** less 中与变量同形的 at-rule，不能当作变量 */
const AT_RULES = new Set([
	'import', 'use', 'forward', 'media', 'include', 'mixin', 'function', 'if', 'else', 'each', 'for',
	'while', 'extend', 'at-root', 'content', 'debug', 'warn', 'error', 'return', 'charset', 'keyframes',
	'font-face', 'supports', 'namespace', 'page', 'layer', 'container', 'property', 'apply', 'tailwind',
]);

/**
 * 样式预处理器变量提示：
 * - less `@var` / scss `$var`（含 `@{var}`、`#{$var}` 插值）悬停显示定义值；
 * - 支持通过 `@import` / `@use` 引入的变量文件；
 * - 使用处直接内联显示解析值（Inlay Hint），无需悬停；
 * - 值中引用其他变量时展示代入后的结果，纯数值表达式展示计算值。
 */
export function createStyleVariablesPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-style-variables',
		capabilities: {
			hoverProvider: true,
			inlayHintProvider: {},
		},
		create(context) {
			const rootInfo = (documentUri: string) => {
				const decoded = context.decodeEmbeddedDocumentUri(URI.parse(documentUri));
				if (!decoded) {
					return undefined;
				}
				const script = context.language.scripts.get(decoded[0]);
				const text = script?.snapshot.getText(0, script.snapshot.getLength());
				if (!text) {
					return undefined;
				}
				return { rootText: text, dir: path.dirname(decoded[0].fsPath) };
			};

			return {
				provideHover(document, position) {
					if (!isStyleLanguage(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const info = rootInfo(document.uri);
					if (!info || !isUxStyleText(info.rootText, text)) {
						return undefined;
					}
					const offset = document.offsetAt(position);
					if (insideComment(text, offset)) {
						return undefined;
					}
					const token = variableTokenAt(text, offset);
					if (!token) {
						return undefined;
					}
					const variables = collectVariablesWithImports(text, info.dir);
					const definition = variables.get(token.name);
					if (!definition) {
						return undefined;
					}
					const resolved = normalize(resolveVariables(definition.value, variables));
					const computed = evaluateExpression(resolved);
					const lines = [
						`**\`${definition.symbol}${definition.name}\`**`,
						'',
						'```less',
						`${definition.symbol}${definition.name}: ${definition.value};`,
						'```',
					];
					if (definition.source) {
						lines.push('', `来源：${definition.source}`);
					}
					if (resolved !== normalize(definition.value)) {
						lines.push('', `解析值：\`${resolved}\``);
					}
					if (computed) {
						lines.push('', `计算值：\`${computed}\``);
					}
					return {
						contents: { kind: MarkupKind.Markdown, value: lines.join('\n') },
						range: {
							start: document.positionAt(token.start),
							end: document.positionAt(token.end),
						},
					} satisfies Hover;
				},

				provideInlayHints(document, range) {
					if (!isStyleLanguage(document.languageId)) {
						return undefined;
					}
					const text = document.getText();
					const info = rootInfo(document.uri);
					if (!info || !isUxStyleText(info.rootText, text)) {
						return undefined;
					}
					const variables = collectVariablesWithImports(text, info.dir);
					if (!variables.size) {
						return undefined;
					}
					const masked = maskNonCode(text);
					const hints: InlayHint[] = [];
					const pattern = /(#\{)?([$@])\{?([\w-]+)\}?/g;
					let match: RegExpExecArray | null;
					while ((match = pattern.exec(masked))) {
						const raw = text.slice(match.index, match.index + match[0].length);
						const name = match[3];
						if (AT_RULES.has(name)) {
							continue;
						}
						const definition = variables.get(name);
						if (!definition) {
							continue;
						}
						const end = match.index + match[0].length;
						if (end < document.offsetAt(range.start) || match.index > document.offsetAt(range.end)) {
							continue;
						}
						// 跳过变量定义本身（`$name: value`）
						let next = end;
						while (next < text.length && /[ \t]/.test(text[next])) {
							next++;
						}
						if (!match[1] && text[next] === ':') {
							continue;
						}
						const resolved = normalize(resolveVariables(definition.value, variables));
						const value = evaluateExpression(resolved) ?? resolved;
						if (!value || normalize(raw) === value) {
							continue;
						}
						hints.push({
							position: document.positionAt(end),
							label: `= ${value}`,
							kind: InlayHintKind.Type,
							paddingLeft: true,
						});
					}
					return hints.length ? hints : undefined;
				},
			};
		},
	};
}

/** 当前样式文本是否来自某个 `.ux` 的 `<style>` 区块 */
function isUxStyleText(rootText: string, css: string): boolean {
	return parseUxBlocks(rootText).some(
		block => block.tag === 'style' && rootText.slice(block.contentStart, block.contentEnd) === css
	);
}

/** 光标是否位于注释内 */
function insideComment(text: string, offset: number): boolean {
	return text.lastIndexOf('/*', offset) > text.lastIndexOf('*/', offset);
}

/** 取光标所在的变量 token（支持 `$var`、`@var`、`@{var}`、`#{$var}`） */
function variableTokenAt(text: string, offset: number): VariableToken | undefined {
	let start = offset;
	while (start > 0 && /[\w-]/.test(text[start - 1])) {
		start--;
	}
	let end = offset;
	while (end < text.length && /[\w-]/.test(text[end])) {
		end++;
	}
	if (start === end) {
		return undefined;
	}
	const symbolIndex = start - 1;
	const symbol = text[symbolIndex];
	if (symbol !== '$' && symbol !== '@') {
		return undefined;
	}
	let tokenStart = symbolIndex;
	if (text[symbolIndex - 1] === '{') {
		tokenStart = text[symbolIndex - 2] === '#' ? symbolIndex - 2 : symbolIndex - 1;
	}
	return { name: text.slice(start, end), start: tokenStart, end };
}

/** 把注释与字符串替换为等长空格，便于按偏移扫描变量 */
function maskNonCode(text: string): string {
	const chars = text.split('');
	let i = 0;
	while (i < text.length) {
		const char = text[i];
		if (char === '"' || char === "'") {
			const end = skipString(text, i);
			for (let k = i; k < end; k++) {
				if (chars[k] !== '\n' && chars[k] !== '\r') {
					chars[k] = ' ';
				}
			}
			i = end;
			continue;
		}
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			for (let k = i; k < commentEnd; k++) {
				if (chars[k] !== '\n' && chars[k] !== '\r') {
					chars[k] = ' ';
				}
			}
			i = commentEnd;
			continue;
		}
		i++;
	}
	return chars.join('');
}

/** 收集样式文本中的变量定义（`$name: value;` / `@name: value;`） */
function collectVariables(css: string, source?: string): Map<string, StyleVariable> {
	const variables = new Map<string, StyleVariable>();
	const cleaned = stripCssComments(css);
	let i = 0;
	while (i < cleaned.length) {
		const char = cleaned[i];
		if (char === '"' || char === "'") {
			i = skipString(cleaned, i);
			continue;
		}
		if (char !== '$' && char !== '@') {
			i++;
			continue;
		}
		// 变量定义只能出现在声明位置，避免把属性值里的变量当成定义
		const previous = cleaned[i - 1] ?? '\n';
		if (!/[\s;{}]/.test(previous)) {
			i++;
			continue;
		}
		let nameEnd = i + 1;
		while (nameEnd < cleaned.length && /[\w-]/.test(cleaned[nameEnd])) {
			nameEnd++;
		}
		const name = cleaned.slice(i + 1, nameEnd);
		if (!name || AT_RULES.has(name)) {
			i++;
			continue;
		}
		let k = nameEnd;
		while (k < cleaned.length && /\s/.test(cleaned[k])) {
			k++;
		}
		if (cleaned[k] !== ':') {
			i = nameEnd;
			continue;
		}
		let valueStart = k + 1;
		while (valueStart < cleaned.length && /[ \t]/.test(cleaned[valueStart])) {
			valueStart++;
		}
		let valueEnd = valueStart;
		let depth = 0;
		while (valueEnd < cleaned.length) {
			const valueChar = cleaned[valueEnd];
			if (valueChar === '"' || valueChar === "'") {
				valueEnd = skipString(cleaned, valueEnd);
				continue;
			}
			if (valueChar === '(') {
				depth++;
			} else if (valueChar === ')') {
				depth = Math.max(0, depth - 1);
			} else if ((valueChar === ';' || valueChar === '}') && depth === 0) {
				break;
			}
			valueEnd++;
		}
		let trimmedEnd = valueEnd;
		while (trimmedEnd > valueStart && /\s/.test(cleaned[trimmedEnd - 1])) {
			trimmedEnd--;
		}
		if (trimmedEnd > valueStart) {
			variables.set(name, {
				name,
				symbol: char as '$' | '@',
				value: cleaned.slice(valueStart, trimmedEnd),
				source,
			});
		}
		i = valueEnd + 1;
	}
	return variables;
}

/** 同文件变量 + `@import` / `@use` / `@forward` 引入文件的变量，本地定义优先 */
function collectVariablesWithImports(text: string, dir: string | undefined): Map<string, StyleVariable> {
	const variables = new Map<string, StyleVariable>();
	if (dir) {
		const visited = new Set<string>();
		for (const file of importedFiles(text, dir)) {
			mergeFileVariables(file, variables, visited, 0);
		}
	}
	for (const [name, variable] of collectVariables(text)) {
		variables.set(name, variable);
	}
	return variables;
}

/** 解析样式文本中的导入语句，返回可读取的样式文件 */
function importedFiles(text: string, dir: string): string[] {
	const files: string[] = [];
	const cleaned = stripCssComments(text);
	const pattern = /@(?:import|use|forward)\s+([^;{}]+)[;}]/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(cleaned))) {
		const spec = match[1];
		const quoted = /(['"])([^'"]+)\1/g;
		let item: RegExpExecArray | null;
		while ((item = quoted.exec(spec))) {
			const resolved = resolveImport(item[2], dir);
			if (resolved) {
				files.push(resolved);
			}
		}
	}
	return files;
}

/** 把导入路径解析为实际文件，支持省略扩展名与 `_partial.scss` */
function resolveImport(spec: string, dir: string): string | undefined {
	if (/^(?:https?:|data:|url\()/i.test(spec) || spec.startsWith('~')) {
		return undefined;
	}
	const base = path.resolve(dir, spec);
	const candidateExts = ['', '.scss', '.less', '.sass'];
	const candidates: string[] = [];
	for (const ext of candidateExts) {
		candidates.push(base + ext);
		if (!path.extname(spec)) {
			candidates.push(path.join(path.dirname(base), `_${path.basename(base)}${ext || '.scss'}`));
			candidates.push(path.join(path.dirname(base), `_${path.basename(base)}${ext || '.less'}`));
		}
	}
	for (const candidate of candidates) {
		if (!/\.(scss|less|sass)$/i.test(candidate)) {
			continue;
		}
		if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
			return candidate;
		}
	}
	return undefined;
}

function mergeFileVariables(
	file: string,
	variables: Map<string, StyleVariable>,
	visited: Set<string>,
	depth: number
): void {
	if (depth > 4 || visited.has(file)) {
		return;
	}
	visited.add(file);
	let content: string;
	try {
		content = fs.readFileSync(file, 'utf8');
	} catch {
		return;
	}
	for (const imported of importedFiles(content, path.dirname(file))) {
		mergeFileVariables(imported, variables, visited, depth + 1);
	}
	const source = path.basename(file);
	for (const [name, variable] of collectVariables(content, source)) {
		variables.set(name, variable);
	}
}

/** 递归代入变量引用，返回解析后的值 */
function resolveVariables(
	value: string,
	variables: Map<string, StyleVariable>,
	depth = 0,
	seen = new Set<string>()
): string {
	if (depth > 8) {
		return value;
	}
	return value.replace(/(#\{)?([$@])\{?([\w-]+)\}?/g, (match, _hash, _symbol, name: string) => {
		const definition = variables.get(name);
		if (!definition || seen.has(name)) {
			return match;
		}
		seen.add(name);
		const resolved = resolveVariables(definition.value, variables, depth + 1, seen);
		seen.delete(name);
		return resolved;
	});
}

function normalize(value: string): string {
	return value.replace(/\s+/g, ' ').trim();
}

interface Quantity {
	amount: number;
	unit: string;
}

type ExpressionToken = { type: 'number'; quantity: Quantity } | { type: 'operator'; value: string };

/** 计算纯数值表达式（支持单位与括号），无法计算时返回 undefined */
function evaluateExpression(input: string): string | undefined {
	let source = normalize(input);
	const calc = /^calc\(([\s\S]*)\)$/i.exec(source);
	if (calc) {
		source = normalize(calc[1]);
	}
	// 不含运算符的纯数值没有计算意义
	if (!/[+\-*/]/.test(source.replace(/^-/, ''))) {
		return undefined;
	}
	const tokens = tokenize(source);
	if (!tokens) {
		return undefined;
	}
	let index = 0;

	const parseFactor = (): Quantity | undefined => {
		const token = tokens[index];
		if (!token) {
			return undefined;
		}
		if (token.type === 'number') {
			index++;
			return token.quantity;
		}
		if (token.value === '(') {
			index++;
			const inner = parseSum();
			const closing = tokens[index];
			if (!inner || closing?.type !== 'operator' || closing.value !== ')') {
				return undefined;
			}
			index++;
			return inner;
		}
		if (token.value === '-') {
			index++;
			const inner = parseFactor();
			return inner ? { amount: -inner.amount, unit: inner.unit } : undefined;
		}
		return undefined;
	};

	const parseProduct = (): Quantity | undefined => {
		let left = parseFactor();
		while (left) {
			const operator = tokens[index];
			if (operator?.type !== 'operator' || (operator.value !== '*' && operator.value !== '/')) {
				break;
			}
			index++;
			const right = parseFactor();
			const combined = right ? compute(left, operator.value, right) : undefined;
			if (!combined) {
				return undefined;
			}
			left = combined;
		}
		return left;
	};

	const parseSum = (): Quantity | undefined => {
		let left = parseProduct();
		while (left) {
			const operator = tokens[index];
			if (operator?.type !== 'operator' || (operator.value !== '+' && operator.value !== '-')) {
				break;
			}
			index++;
			const right = parseProduct();
			const combined = right ? compute(left, operator.value, right) : undefined;
			if (!combined) {
				return undefined;
			}
			left = combined;
		}
		return left;
	};

	const result = parseSum();
	if (!result || index !== tokens.length) {
		return undefined;
	}
	return `${formatNumber(result.amount)}${result.unit}`;
}

function tokenize(source: string): ExpressionToken[] | undefined {
	const tokens: ExpressionToken[] = [];
	let i = 0;
	while (i < source.length) {
		const char = source[i];
		if (/\s/.test(char)) {
			i++;
			continue;
		}
		if (/[+\-*/()]/.test(char)) {
			tokens.push({ type: 'operator', value: char });
			i++;
			continue;
		}
		const match = /^(\d*\.?\d+)([a-zA-Z%]*)/.exec(source.slice(i));
		if (!match) {
			return undefined;
		}
		tokens.push({ type: 'number', quantity: { amount: Number(match[1]), unit: match[2].toLowerCase() } });
		i += match[0].length;
	}
	return tokens.length ? tokens : undefined;
}

function compute(left: Quantity, operator: string, right: Quantity): Quantity | undefined {
	switch (operator) {
		case '+':
		case '-': {
			if (left.unit && right.unit && left.unit !== right.unit) {
				return undefined;
			}
			return {
				amount: operator === '+' ? left.amount + right.amount : left.amount - right.amount,
				unit: left.unit || right.unit,
			};
		}
		case '*': {
			if (left.unit && right.unit) {
				return undefined;
			}
			return { amount: left.amount * right.amount, unit: left.unit || right.unit };
		}
		case '/': {
			if (right.amount === 0) {
				return undefined;
			}
			if (right.unit) {
				return left.unit === right.unit ? { amount: left.amount / right.amount, unit: '' } : undefined;
			}
			return { amount: left.amount / right.amount, unit: left.unit };
		}
	}
	return undefined;
}

function formatNumber(value: number): string {
	return String(Math.round(value * 1000) / 1000);
}
