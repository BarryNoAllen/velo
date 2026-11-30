import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';

/** props 支持的类型构造函数 */
const PROP_TYPES = new Set(['String', 'Number', 'Boolean', 'Function', 'Object', 'Array']);

export interface Entry {
	/** 键名；数组形式为空 */
	key: string;
	keyStart: number;
	valueStart: number;
	valueEnd: number;
	/** 是否为 `validator(value) { ... }` 这样的方法简写 */
	method: boolean;
}

/**
 * Props 校验：按官方 props 规则检查 `export default { props }` 的声明。
 * - 数组形式只能写字符串字面量；
 * - 对象形式支持类型、必填、函数校验与默认值；
 * - 校验顺序为必填 → 类型 → 函数，与框架运行时的告警顺序一致。
 */
export function createPropsDiagnosticPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-props-diagnostic',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (
						(document.languageId !== 'javascript' && document.languageId !== 'typescript') ||
						!isDiagnosticEnabled('script')
					) {
						return undefined;
					}
					const text = document.getText();
					const props = findProps(text);
					if (!props) {
						return undefined;
					}
					const diagnostics: Diagnostic[] = [];
					if (props.kind === 'array') {
						for (const entry of splitEntries(text, props.start, props.end)) {
							const value = text.slice(entry.valueStart, entry.valueEnd).trim();
							if (!/^(['"])[^'"]*\1$/.test(value)) {
								diagnostics.push(
									diagnostic(document, entry.valueStart, entry.valueEnd, 'Prop names in the array form must be string literals.')
								);
							}
						}
					} else {
						validatePropsObject(document, text, props.start, props.end, diagnostics);
					}
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

function validatePropsObject(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	start: number,
	end: number,
	diagnostics: Diagnostic[]
) {
	for (const entry of splitEntries(text, start, end)) {
		if (!entry.key) {
			continue;
		}
		const value = text.slice(entry.valueStart, entry.valueEnd).trim();
		if (entry.method) {
			diagnostics.push(
				diagnostic(document, entry.keyStart, entry.valueEnd, `Prop '${entry.key}' declaration must be a type or a configuration object.`)
			);
			continue;
		}
		if (!value) {
			continue;
		}
		if (/^[A-Za-z_$][\w$]*$/.test(value)) {
			if (!PROP_TYPES.has(value)) {
				diagnostics.push(
					diagnostic(
						document,
						entry.valueStart,
						entry.valueEnd,
						`Unknown type '${value}' for prop '${entry.key}'. Use String, Number, Boolean, Function, Object or Array.`
					)
				);
			}
			continue;
		}
		if (value.startsWith('{')) {
			validatePropConfig(document, text, entry, diagnostics);
			continue;
		}
		diagnostics.push(
			diagnostic(
				document,
				entry.valueStart,
				entry.valueEnd,
				`Prop '${entry.key}' declaration must be a supported type or a configuration object.`
			)
		);
	}
}

function validatePropConfig(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	prop: Entry,
	diagnostics: Diagnostic[]
) {
	const close = findMatching(text, prop.valueStart);
	if (close < 0) {
		return;
	}
	const entries = splitEntries(text, prop.valueStart, close);
	let typeName: string | undefined;
	let defaultEntry: Entry | undefined;

	for (const entry of entries) {
		const value = text.slice(entry.valueStart, entry.valueEnd).trim();
		switch (entry.key) {
			case 'type': {
				const types = parseTypes(value);
				if (!types) {
					diagnostics.push(
						diagnostic(
							document,
							entry.valueStart,
							entry.valueEnd,
							`Type of prop '${prop.key}' must be one of String, Number, Boolean, Function, Object or Array.`
						)
					);
					break;
				}
				const unknown = types.find(type => !PROP_TYPES.has(type));
				if (unknown) {
					diagnostics.push(
						diagnostic(
							document,
							entry.valueStart,
							entry.valueEnd,
							`Unknown type '${unknown}' for prop '${prop.key}'. Use String, Number, Boolean, Function, Object or Array.`
						)
					);
					break;
				}
				typeName = types[0];
				break;
			}
			case 'required':
				if (value !== 'true' && value !== 'false') {
					diagnostics.push(
						diagnostic(
							document,
							entry.valueStart,
							entry.valueEnd,
							`Prop '${prop.key}' required must be a boolean.`
						)
					);
				}
				break;
			case 'validator':
				if (!entry.method && !/^(function\b|async\b)/.test(value) && !value.includes('=>')) {
					diagnostics.push(
						diagnostic(
							document,
							entry.valueStart,
							entry.valueEnd,
							`Prop '${prop.key}' validator must be a function.`
						)
					);
				}
				break;
			case 'default':
				defaultEntry = entry;
				break;
			default:
				break;
		}
	}

	if (typeName && defaultEntry) {
		const kind = literalKind(text.slice(defaultEntry.valueStart, defaultEntry.valueEnd));
		if (kind && kind !== expectedKind(typeName)) {
			diagnostics.push(
				diagnostic(
					document,
					defaultEntry.valueStart,
					defaultEntry.valueEnd,
					`Default value of prop '${prop.key}' must be a ${typeName}.`
				)
			);
		}
	}
}

/** 解析 type 的取值：单个构造函数或构造函数数组 */
function parseTypes(value: string): string[] | undefined {
	if (/^[A-Za-z_$][\w$]*$/.test(value)) {
		return [value];
	}
	if (value.startsWith('[')) {
		const close = value.lastIndexOf(']');
		if (close < 0) {
			return undefined;
		}
		const inner = value.slice(1, close);
		if (!inner.trim()) {
			return [];
		}
		const parts = inner.split(',').map(part => part.trim());
		return parts.every(part => /^[A-Za-z_$][\w$]*$/.test(part)) ? parts : undefined;
	}
	return undefined;
}

/** 判断默认值的字面量类型；无法静态确定时返回 undefined */
function literalKind(value: string): string | undefined {
	const text = value.trim();
	if (/^['"`]/.test(text)) {
		return 'string';
	}
	if (/^-?\d+(\.\d+)?$/.test(text)) {
		return 'number';
	}
	if (text === 'true' || text === 'false') {
		return 'boolean';
	}
	if (text.startsWith('[')) {
		return 'array';
	}
	if (text.startsWith('{')) {
		return 'object';
	}
	if (/^(function\b|async\b)/.test(text) || text.includes('=>')) {
		return 'function';
	}
	return undefined;
}

function expectedKind(type: string): string {
	switch (type) {
		case 'String':
			return 'string';
		case 'Number':
			return 'number';
		case 'Boolean':
			return 'boolean';
		case 'Array':
			return 'array';
		case 'Object':
			return 'object';
		default:
			return 'function';
	}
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

/** 定位 `export default` 对象里的 props 声明 */
function findProps(text: string): { kind: 'array' | 'object'; start: number; end: number } | undefined {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const pattern = /\bprops\s*:\s*/g;
	pattern.lastIndex = exportIndex;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const start = match.index + match[0].length;
		const char = text[start];
		if (char !== '[' && char !== '{') {
			continue;
		}
		const end = findMatching(text, start);
		if (end < 0) {
			continue;
		}
		return { kind: char === '[' ? 'array' : 'object', start, end };
	}
	return undefined;
}

/** 按顶层逗号拆分对象 / 数组的成员 */
export function splitEntries(text: string, start: number, end: number): Entry[] {
	const entries: Entry[] = [];
	let segmentStart = start + 1;
	let depth = 0;
	for (let i = start + 1; i < end; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && text[i + 1] === '/') {
			const lineEnd = text.indexOf('\n', i);
			i = lineEnd < 0 ? end : lineEnd;
			continue;
		}
		if (char === '/' && text[i + 1] === '*') {
			const close = text.indexOf('*/', i + 2);
			i = close < 0 ? end : close + 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			depth--;
		} else if (char === ',' && depth === 0) {
			pushEntry(text, segmentStart, i, entries);
			segmentStart = i + 1;
		}
	}
	pushEntry(text, segmentStart, end, entries);
	return entries;
}

function pushEntry(text: string, segmentStart: number, segmentEnd: number, entries: Entry[]) {
	const raw = text.slice(segmentStart, segmentEnd);
	if (!raw.trim()) {
		return;
	}
	const start = segmentStart + (raw.length - raw.trimStart().length);
	const end = segmentEnd - (raw.length - raw.trimEnd().length);

	let colon = -1;
	let depth = 0;
	for (let i = start; i < end; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			depth--;
		} else if (char === ':' && depth === 0) {
			colon = i;
			break;
		}
	}

	if (colon >= 0) {
		const keyRaw = text.slice(start, colon).trim();
		const key = keyRaw.replace(/^(['"`])(.*)\1$/, '$2');
		let valueStart = colon + 1;
		while (valueStart < end && /\s/.test(text[valueStart])) {
			valueStart++;
		}
		entries.push({ key, keyStart: start, valueStart, valueEnd: end, method: false });
		return;
	}

	const method = /^([A-Za-z_$][\w$]*)/.exec(text.slice(start, end));
	entries.push({
		key: method?.[1] ?? '',
		keyStart: start,
		valueStart: start,
		valueEnd: end,
		method: true,
	});
}

/** 找到与 start 处括号配对的结束位置 */
export function findMatching(text: string, start: number): number {
	const open = text[start];
	const close = open === '{' ? '}' : open === '[' ? ']' : open === '(' ? ')' : '';
	if (!close) {
		return -1;
	}
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && text[i + 1] === '/') {
			const lineEnd = text.indexOf('\n', i);
			if (lineEnd < 0) {
				return -1;
			}
			i = lineEnd;
			continue;
		}
		if (char === '/' && text[i + 1] === '*') {
			const end = text.indexOf('*/', i + 2);
			if (end < 0) {
				return -1;
			}
			i = end + 1;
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

/** 跳过字符串，返回结束引号之后的位置；未闭合的行内字符串停在换行前 */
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
		if (quote !== '`' && char === '\n') {
			return i;
		}
		i++;
	}
	return i;
}
