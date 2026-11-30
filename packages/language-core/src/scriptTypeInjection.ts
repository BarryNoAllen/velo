/**
 * TypeScript 脚本的 `this` 类型注入。
 *
 * 快应用组件把状态挂在 `data` / `public` / `protected` / `private` / `props` 上，
 * 并通过 `this.xxx` 读写。TypeScript 默认会把对象字面量方法里的 `this` 推断为
 * 该对象自身，从而对 `this.a`、`this.cache` 报 “属性不存在”。
 *
 * 这里为 `export default { ... }` 追加 `satisfies` 与 `ThisType<...>`：
 * - 状态字段按初始值推断类型，后续赋成其它类型会报错；
 * - 未声明的 `this.xxx` 通过 `Record<string, any>` 放行，支持动态挂载非响应式数据。
 */

export interface ComponentObjectRange {
	/** `{` 的偏移 */
	open: number;
	/** 配对 `}` 的偏移 */
	close: number;
}

export interface ThisTypeInjection {
	/** 注入后的完整脚本文本 */
	text: string;
	/** `satisfies` 在原文本中的插入位置（根对象 `}` 之后） */
	insertAt: number;
	/** 插入的 `satisfies` 文本长度 */
	insertedLength: number;
}

export interface ThisAssignment {
	name: string;
	nameStart: number;
	nameEnd: number;
	/** 赋值运算符，例如 `=`、`+=`、`++` */
	operator: string;
	/** 赋值表达式起始偏移（`++` / `--` 没有） */
	valueStart?: number;
	/** 赋值表达式结束偏移 */
	valueEnd?: number;
	/** `=` 右侧表达式推断出的类型；无法静态确定时为空 */
	type?: string;
}

interface MemberEntry {
	name: string;
	valueStart?: number;
	valueEnd?: number;
	method: boolean;
}

interface TypeField {
	name: string;
	type: string;
}

/** props 类型构造函数到 TypeScript 类型的映射 */
const PROP_TYPE_MAP: Record<string, string> = {
	String: 'string',
	Number: 'number',
	Boolean: 'boolean',
	Array: 'any[]',
	Object: 'Record<string, any>',
	Function: '(...args: any[]) => any',
};

/**
 * 为 TypeScript 脚本生成带 `ThisType` 上下文的文本。
 * 找不到 `export default { ... }` 或插入点不安全时返回 undefined。
 */
export function injectThisType(content: string): ThisTypeInjection | undefined {
	const root = findComponentObject(content);
	if (!root) {
		return undefined;
	}
	// 只在根对象后紧跟分号、换行或文件结尾时注入，避免破坏 `as any` 等写法
	if (!canInsertAfter(content, root.close)) {
		return undefined;
	}

	const fields = collectThisFields(content, root);
	const thisBody = fields.length
		? fields.map(field => `\t${JSON.stringify(field.name)}: ${field.type};`).join('\n')
		: '';
	const declarations = [
		'type __VeloThis__ = {',
		thisBody,
		'} & Record<string, any>;',
		'type __VeloComponent__ = {',
		'\tdata?: any;',
		'\tpublic?: any;',
		'\tprotected?: any;',
		'\tprivate?: any;',
		'\tprops?: any;',
		'\tcomputed?: any;',
		'\tmethods?: any;',
		'\texternalClasses?: any;',
		'\tdirectives?: any;',
		'\t[key: string]: any;',
		'} & ThisType<__VeloThis__>;',
	].join('\n');

	const insertion = ' satisfies __VeloComponent__';
	const insertAt = root.close + 1;
	const text = `${content.slice(0, insertAt)}${insertion}${content.slice(insertAt)}\n${declarations}\n`;
	return { text, insertAt, insertedLength: insertion.length };
}

/** 定位 `export default { ... }` 的根对象，跳过字符串与注释 */
export function findComponentObject(text: string): ComponentObjectRange | undefined {
	const mask = codeMask(text);
	const pattern = /\bexport\s+default\b/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const index = match.index ?? 0;
		if (mask[index]) {
			continue;
		}
		const open = skipTrivia(text, index + match[0].length);
		if (text[open] !== '{') {
			continue;
		}
		const close = findMatching(text, open);
		if (close > open) {
			return { open, close };
		}
	}
	return undefined;
}

/** 收集组件实例上可直接访问的字段及其推断类型 */
function collectThisFields(text: string, root: ComponentObjectRange): TypeField[] {
	const fields = new Map<string, string>();
	const add = (name: string, type: string) => {
		if (name && !fields.has(name)) {
			fields.set(name, type);
		}
	};

	for (const member of scanMembers(text, root.open, root.close)) {
		const nestedClose = member.valueStart !== undefined && text[member.valueStart] === '{'
			? findMatching(text, member.valueStart)
			: -1;
		switch (member.name) {
			case 'data':
			case 'public':
			case 'protected':
			case 'private': {
				if (nestedClose < 0) {
					break;
				}
				for (const entry of scanMembers(text, member.valueStart!, nestedClose)) {
					if (!entry.name) {
						continue;
					}
					if (entry.method || entry.valueStart === undefined || entry.valueEnd === undefined) {
						add(entry.name, '(...args: any[]) => any');
						continue;
					}
					add(entry.name, inferValueType(text.slice(entry.valueStart, entry.valueEnd)) ?? 'any');
				}
				break;
			}
			case 'props': {
				collectPropFields(text, member, add);
				break;
			}
			case 'computed': {
				if (nestedClose < 0) {
					break;
				}
				for (const entry of scanMembers(text, member.valueStart!, nestedClose)) {
					add(entry.name, 'any');
				}
				break;
			}
			case 'methods': {
				if (nestedClose < 0) {
					break;
				}
				for (const entry of scanMembers(text, member.valueStart!, nestedClose)) {
					add(entry.name, '(...args: any[]) => any');
				}
				break;
			}
			default:
				// 顶层生命周期函数与过滤器函数也可以被 `this.xxx` 访问
				if (member.method) {
					add(member.name, '(...args: any[]) => any');
				}
				break;
		}
	}

	// 动态挂载：`this.cache = ...` 视为实例字段，并沿用首次赋值的类型
	for (const assignment of collectThisAssignments(text)) {
		if (assignment.name.startsWith('$') || fields.has(assignment.name) || !assignment.type) {
			continue;
		}
		add(assignment.name, assignment.type);
	}

	return [...fields].map(([name, type]) => ({ name, type }));
}

function collectPropFields(
	text: string,
	member: MemberEntry,
	add: (name: string, type: string) => void
) {
	if (member.valueStart === undefined) {
		return;
	}
	const char = text[member.valueStart];
	if (char !== '{' && char !== '[') {
		return;
	}
	const close = findMatching(text, member.valueStart);
	if (close < 0) {
		return;
	}
	for (const entry of scanMembers(text, member.valueStart, close)) {
		if (entry.valueStart === undefined || entry.valueEnd === undefined) {
			continue;
		}
		if (char === '[') {
			// 数组形式只声明了名称，类型未知
			const literal = /^(['"`])(.*)\1$/s.exec(text.slice(entry.valueStart, entry.valueEnd).trim());
			if (literal) {
				add(literal[2], 'any');
			}
			continue;
		}
		if (!entry.name) {
			continue;
		}
		add(entry.name, inferPropValueType(text.slice(entry.valueStart, entry.valueEnd)) ?? 'any');
	}
}

/**
 * 从初始值表达式推断字段类型；无法确定时返回 undefined。
 * 只做字面量层面的推断，保持与 TypeScript 的宽化规则一致。
 */
export function inferValueType(raw: string, depth = 0): string | undefined {
	const text = stripOuterParens(raw.trim());
	if (!text) {
		return undefined;
	}
	if (/^['"`]/.test(text)) {
		return 'string';
	}
	if (/^(?:0[xX][\da-fA-F]+|0[bB][01]+|0[oO][0-7]+|\d[\d_]*(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+)(?:n)?$/.test(text)) {
		return 'number';
	}
	if (text === 'true' || text === 'false') {
		return 'boolean';
	}
	if (text === 'NaN' || text === 'Infinity' || text === 'Number.NaN') {
		return 'number';
	}
	if (text === 'null' || text === 'undefined') {
		return 'any';
	}
	if (/^(?:async\s+)?function\b/.test(text) || /=>/.test(text)) {
		return '(...args: any[]) => any';
	}
	if (text.startsWith('[')) {
		return inferArrayType(text, depth);
	}
	if (text.startsWith('{')) {
		return inferObjectType(text, depth);
	}
	return undefined;
}

function inferArrayType(text: string, depth: number): string {
	if (depth >= 2) {
		return 'any[]';
	}
	const close = text.lastIndexOf(']');
	if (close <= 0) {
		return 'any[]';
	}
	const types = new Set<string>();
	for (const entry of splitTopLevel(text.slice(1, close))) {
		const type = inferValueType(entry, depth + 1);
		if (!type) {
			return 'any[]';
		}
		types.add(type);
	}
	if (!types.size) {
		return 'any[]';
	}
	const list = [...types];
	return list.length === 1 ? `${list[0]}[]` : `(${list.join(' | ')})[]`;
}

function inferObjectType(text: string, depth: number): string {
	if (depth >= 2) {
		return 'Record<string, any>';
	}
	const close = text.lastIndexOf('}');
	if (close <= 0) {
		return 'Record<string, any>';
	}
	const wrapped = `{${text.slice(1, close)}}`;
	const members = scanMembers(wrapped, 0, wrapped.length - 1);
	const lines = members
		.filter(member => member.name)
		.map(member => {
			if (member.method || member.valueStart === undefined || member.valueEnd === undefined) {
				return `${JSON.stringify(member.name)}: (...args: any[]) => any;`;
			}
			const type = inferValueType(wrapped.slice(member.valueStart, member.valueEnd), depth + 1) ?? 'any';
			return `${JSON.stringify(member.name)}: ${type};`;
		});
	return lines.length ? `{ ${lines.join(' ')} }` : 'Record<string, any>';
}

/** 从 props 的声明推断类型：构造函数、构造函数数组或配置对象 */
export function inferPropValueType(raw: string): string | undefined {
	const text = stripOuterParens(raw.trim());
	if (!text) {
		return undefined;
	}
	if (/^[A-Za-z_$][\w$]*$/.test(text)) {
		return PROP_TYPE_MAP[text];
	}
	if (text.startsWith('[')) {
		const close = text.lastIndexOf(']');
		if (close <= 0) {
			return undefined;
		}
		const types = splitTopLevel(text.slice(1, close)).map(entry => PROP_TYPE_MAP[entry.trim()]);
		if (!types.length || types.some(type => !type)) {
			return undefined;
		}
		return types.length === 1 ? types[0] : `(${types.join(' | ')})`;
	}
	if (text.startsWith('{')) {
		const close = text.lastIndexOf('}');
		if (close <= 0) {
			return 'any';
		}
		let typeNames: string[] | undefined;
		let defaultType: string | undefined;
		for (const member of scanMembers(text, 0, close)) {
			if (member.valueStart === undefined || member.valueEnd === undefined) {
				continue;
			}
			const value = text.slice(member.valueStart, member.valueEnd).trim();
			if (member.name === 'type') {
				typeNames = parsePropTypeList(value);
			} else if (member.name === 'default') {
				defaultType = inferValueType(value);
			}
		}
		if (typeNames && typeNames.length) {
			return typeNames.length === 1 ? typeNames[0] : `(${typeNames.join(' | ')})`;
		}
		return defaultType ?? 'any';
	}
	return undefined;
}

function parsePropTypeList(value: string): string[] | undefined {
	if (/^[A-Za-z_$][\w$]*$/.test(value)) {
		const type = PROP_TYPE_MAP[value];
		return type ? [type] : undefined;
	}
	if (value.startsWith('[')) {
		const close = value.lastIndexOf(']');
		if (close <= 0) {
			return undefined;
		}
		const types = splitTopLevel(value.slice(1, close)).map(entry => PROP_TYPE_MAP[entry.trim()]);
		if (!types.length || types.some(type => !type)) {
			return undefined;
		}
		return types as string[];
	}
	return undefined;
}

/** 收集 `this.xxx` 的赋值语句，用于识别动态挂载的实例字段 */
export function collectThisAssignments(text: string): ThisAssignment[] {
	const mask = codeMask(text);
	const assignments: ThisAssignment[] = [];
	const pattern = /\bthis\s*\.\s*([A-Za-z_$][\w$]*)/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const index = match.index ?? 0;
		if (mask[index]) {
			continue;
		}
		const name = match[1];
		const nameStart = index + match[0].lastIndexOf(name);
		const nameEnd = nameStart + name.length;
		let i = nameEnd;
		while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
			i++;
		}
		let operator: string | undefined;
		if (text[i] === '=' && text[i + 1] !== '=' && text[i + 1] !== '>') {
			operator = '=';
		} else if ('+-*/%&|^'.includes(text[i]) && text[i + 1] === '=') {
			operator = text[i] + '=';
		} else if (text.slice(i, i + 3) === '<<=') {
			operator = '<<=';
		} else if (text.slice(i, i + 4) === '>>>=') {
			operator = '>>>=';
		} else if (text.slice(i, i + 3) === '>>=') {
			operator = '>>=';
		} else if (text[i] === '+' && text[i + 1] === '+') {
			operator = '++';
		} else if (text[i] === '-' && text[i + 1] === '-') {
			operator = '--';
		}
		if (!operator) {
			continue;
		}
		const assignment: ThisAssignment = { name, nameStart, nameEnd, operator };
		if (operator !== '++' && operator !== '--') {
			const valueStart = skipTrivia(text, i + operator.length);
			const valueEnd = findExpressionEnd(text, valueStart);
			assignment.valueStart = valueStart;
			assignment.valueEnd = valueEnd;
			if (operator === '=') {
				assignment.type = inferValueType(text.slice(valueStart, valueEnd));
			}
		}
		assignments.push(assignment);
	}
	return assignments;
}

/** 按顶层逗号拆分文本（不处理偏移） */
function splitTopLevel(text: string): string[] {
	const parts: string[] = [];
	let start = 0;
	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			i = skipComment(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			depth--;
		} else if (char === ',' && depth === 0) {
			parts.push(text.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(text.slice(start));
	return parts.filter(part => part.trim());
}

/** 扫描对象 / 数组的顶层成员 */
function scanMembers(text: string, open: number, close: number): MemberEntry[] {
	const entries: MemberEntry[] = [];
	let segmentStart = open + 1;
	let depth = 0;
	for (let i = open + 1; i < close; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			i = skipComment(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			depth--;
		} else if (char === ',' && depth === 0) {
			pushMember(text, segmentStart, i, entries);
			segmentStart = i + 1;
		}
	}
	pushMember(text, segmentStart, close, entries);
	return entries;
}

function pushMember(text: string, segmentStart: number, segmentEnd: number, entries: MemberEntry[]) {
	const raw = text.slice(segmentStart, segmentEnd);
	if (!raw.trim()) {
		return;
	}
	const start = segmentStart + (raw.length - raw.trimStart().length);
	let end = segmentEnd;
	while (end > start && /\s/.test(text[end - 1])) {
		end--;
	}
	if (start >= end) {
		return;
	}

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
		const keyText = text.slice(start, colon).trim();
		const name = keyText.replace(/^(['"`])(.*)\1$/s, '$2');
		const valueStart = skipTrivia(text, colon + 1);
		entries.push({ name, valueStart, valueEnd: end, method: false });
		return;
	}

	// 方法简写：`foo() {}` / `get foo() {}` / `async foo() {}`
	const match = /^(?:async\s+|get\s+|set\s+)?([A-Za-z_$][\w$]*)/.exec(text.slice(start, end));
	entries.push({
		name: match?.[1] ?? '',
		valueStart: start,
		valueEnd: end,
		method: true,
	});
}

function stripOuterParens(text: string): string {
	let value = text;
	while (value.startsWith('(') && value.endsWith(')')) {
		const close = findMatching(value, 0);
		if (close !== value.length - 1) {
			break;
		}
		value = value.slice(1, -1).trim();
	}
	return value;
}

function canInsertAfter(text: string, close: number): boolean {
	let i = close + 1;
	while (i < text.length) {
		const char = text[i];
		if (char === '\n' || char === '\r') {
			return true;
		}
		if (char === ' ' || char === '\t') {
			i++;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			return true;
		}
		return char === ';';
	}
	return true;
}

/** 找到与 start 处括号配对的结束位置 */
function findMatching(text: string, start: number): number {
	const openChar = text[start];
	const closeChar = openChar === '{' ? '}' : openChar === '[' ? ']' : openChar === '(' ? ')' : '';
	if (!closeChar) {
		return -1;
	}
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			i = skipComment(text, i) - 1;
			continue;
		}
		if (char === openChar) {
			depth++;
		} else if (char === closeChar) {
			depth--;
			if (depth === 0) {
				return i;
			}
		}
	}
	return -1;
}

function skipString(text: string, start: number): number {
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
		if (quote === '`' && char === '$' && text[i + 1] === '{') {
			const close = findMatching(text, i + 1);
			if (close < 0) {
				return text.length;
			}
			i = close + 1;
			continue;
		}
		i++;
	}
	return text.length;
}

function skipComment(text: string, start: number): number {
	if (text[start] === '/' && text[start + 1] === '/') {
		const lineEnd = text.indexOf('\n', start);
		return lineEnd < 0 ? text.length : lineEnd;
	}
	if (text[start] === '/' && text[start + 1] === '*') {
		const end = text.indexOf('*/', start + 2);
		return end < 0 ? text.length : end + 2;
	}
	return start + 1;
}

function skipTrivia(text: string, start: number): number {
	let i = start;
	while (i < text.length) {
		const char = text[i];
		if (/\s/.test(char)) {
			i++;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			i = skipComment(text, i);
			continue;
		}
		break;
	}
	return i;
}

/** 赋值表达式结束位置：顶层分号、换行、逗号或外层右括号 */
function findExpressionEnd(text: string, start: number): number {
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			i = skipComment(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
		} else if (char === ')' || char === ']' || char === '}') {
			if (depth === 0) {
				return i;
			}
			depth--;
		} else if ((char === ';' || char === '\n' || char === ',') && depth === 0) {
			return i;
		}
	}
	return text.length;
}

/** 标记字符串与注释区间，避免在它们内部做匹配 */
function codeMask(text: string): Uint8Array {
	const mask = new Uint8Array(text.length);
	let i = 0;
	while (i < text.length) {
		if (text[i] === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) {
			const end = skipComment(text, i);
			mask.fill(1, i, end);
			i = end;
			continue;
		}
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			const end = skipString(text, i);
			mask.fill(1, i, end);
			i = end;
			continue;
		}
		i++;
	}
	return mask;
}
