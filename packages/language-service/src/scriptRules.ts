import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CodeAction, Diagnostic } from 'vscode-languageserver-types';
import { CodeActionKind, DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { findMatching, skipComment, skipString } from './scan';
import { splitEntries } from './propsDiagnostic';
import { elementMethods } from './scriptApi';
import { collectDynamicThisMembers } from './scriptTypes';
import { APP_APIS, PAGE_APIS } from './scriptData';
import { getInstanceApis, getLifecycleMethods } from './customData';
import { extractComponentFields } from './templateExpression';

/** 动态挂载到 this 上的非响应式属性统一前缀（如 this.qa_timer） */
export const DYNAMIC_THIS_PREFIX = 'qa_';

/** 是否以约定的动态属性前缀命名 */
export function isDynamicThisMember(name: string): boolean {
	return name.startsWith(DYNAMIC_THIS_PREFIX);
}

/** Node 内置模块，快应用环境不允许引用 */
const NODE_BUILTINS = new Set([
	'assert',
	'buffer',
	'child_process',
	'cluster',
	'console',
	'constants',
	'crypto',
	'dgram',
	'dns',
	'domain',
	'events',
	'fs',
	'http',
	'https',
	'module',
	'net',
	'os',
	'path',
	'perf_hooks',
	'process',
	'punycode',
	'querystring',
	'readline',
	'repl',
	'stream',
	'string_decoder',
	'timers',
	'tls',
	'tty',
	'url',
	'util',
	'v8',
	'vm',
	'worker_threads',
	'zlib',
]);

/** 数据模型属性名禁用的保留字 */
const RESERVED_NAMES = new Set(['for', 'if', 'show', 'tid']);

/** 需要检查属性名的是数据模型区块 */
const MODEL_SECTIONS = ['data', 'public', 'protected', 'private', 'props', 'computed'];

interface Section {
	/** `{` 或 `[` 的偏移 */
	start: number;
	/** 配对结束符偏移 */
	end: number;
	isObject: boolean;
	/** 区块名的偏移 */
	keyStart: number;
}

/**
 * script 语法规范：
 * - 数据模型属性名不能以 `$` / `_` 开头，不能使用 for/if/show/tid 等保留字；
 * - `data` 不能与 public / protected / private 同时声明；
 * - `externalClasses` 必须为字符串数组，且不能与 props 同名；
 * - 不能引用 Node 内置模块。
 */
export function createScriptRulesPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-script-rules',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
			codeActionProvider: {
				codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.SourceFixAll],
			},
		},
		create(context) {
			const readRootText = (documentUri: string) => {
				const decoded = context.decodeEmbeddedDocumentUri(URI.parse(documentUri));
				if (!decoded) {
					return undefined;
				}
				const script = context.language.scripts.get(decoded[0]);
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			return {
				provideDiagnostics(document) {
					if (
						(document.languageId !== 'javascript' && document.languageId !== 'typescript') ||
						!isDiagnosticEnabled('script')
					) {
						return undefined;
					}
					const text = document.getText();
					const rootText = readRootText(document.uri);
					const diagnostics: Diagnostic[] = [];
					validateModelSections(document, text, diagnostics);
					validateExternalClasses(document, text, diagnostics);
					validateImports(document, text, diagnostics);
					validateDuplicateSections(document, text, diagnostics);
					validateComponentOptions(
						document,
						text,
						context.decodeEmbeddedDocumentUri(URI.parse(document.uri))?.[0],
						diagnostics
					);
					validateMissingCommas(document, text, diagnostics);
					validateThisMembers(document, text, rootText, diagnostics, document.languageId === 'typescript');
					validateWatch(document, text, rootText, diagnostics);
					return diagnostics.length ? diagnostics : undefined;
				},
				provideCodeActions(document, range, actionContext) {
					if (
						(document.languageId !== 'javascript' && document.languageId !== 'typescript') ||
						!isDiagnosticEnabled('script')
					) {
						return undefined;
					}
					const text = document.getText();
					const actions = [
						...(commaActions(document, text, range, actionContext) ?? []),
						...(undefinedMemberActions(document, text, range, actionContext) ?? []),
					];
					return actions.length ? actions : undefined;
				},
			};
		},
	};
}

function validateModelSections(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const sections = new Map<string, Section>();
	for (const name of MODEL_SECTIONS) {
		const section = findSection(text, name);
		if (section) {
			sections.set(name, section);
		}
	}

	const data = sections.get('data');
	if (data && ['public', 'protected', 'private'].some(name => sections.has(name))) {
		diagnostics.push(
			diagnostic(
				document,
				data.keyStart,
				data.keyStart + 4,
				"'data' cannot be used together with public/protected/private.",
				DiagnosticSeverity.Error
			)
		);
	}

	for (const [name, section] of sections) {
		const isPropsArray = name === 'props' && !section.isObject;
		for (const entry of splitEntries(text, section.start, section.end)) {
			let propName = entry.key;
			if (isPropsArray) {
				const raw = text.slice(entry.valueStart, entry.valueEnd).trim();
				const literal = /^(['"`])(.*)\1$/.exec(raw);
				// 非字符串字面量由 props 校验处理
				if (!literal) {
					continue;
				}
				propName = literal[2];
			}
			if (!propName) {
				continue;
			}
			if (propName.startsWith('$') || propName.startsWith('_')) {
				diagnostics.push(
					diagnostic(
						document,
						entry.keyStart,
						entry.keyStart + propName.length,
						`Property '${propName}' must not start with '$' or '_'.`
					)
				);
				continue;
			}
			if (RESERVED_NAMES.has(propName)) {
				diagnostics.push(
					diagnostic(
						document,
						entry.keyStart,
						entry.keyStart + propName.length,
						`Property '${propName}' is a reserved word (for, if, show, tid).`
					)
				);
			}
		}
	}
}

function validateExternalClasses(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const section = findSection(text, 'externalClasses');
	if (!section) {
		return;
	}
	if (section.isObject) {
		diagnostics.push(
			diagnostic(
				document,
				section.start,
				section.end + 1,
				'externalClasses must be an array of strings.'
			)
		);
		return;
	}

	const props = findSection(text, 'props');
	const propNames = new Set<string>();
	if (props) {
		for (const entry of splitEntries(text, props.start, props.end)) {
			if (props.isObject) {
				if (entry.key) {
					propNames.add(entry.key);
				}
				continue;
			}
			const raw = text.slice(entry.valueStart, entry.valueEnd).trim();
			const literal = /^(['"`])(.*)\1$/.exec(raw);
			if (literal) {
				propNames.add(literal[2]);
			}
		}
	}

	for (const entry of splitEntries(text, section.start, section.end)) {
		const raw = text.slice(entry.valueStart, entry.valueEnd).trim();
		const literal = /^(['"`])(.*)\1$/.exec(raw);
		if (!literal) {
			diagnostics.push(
				diagnostic(
					document,
					entry.valueStart,
					entry.valueEnd,
					'External class name must be a string literal.'
				)
			);
			continue;
		}
		const name = literal[2];
		if (propNames.has(name)) {
			diagnostics.push(
				diagnostic(
					document,
					entry.valueStart,
					entry.valueEnd,
					`External class '${name}' conflicts with the prop of the same name.`
				)
			);
		}
	}
}

function validateImports(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const pattern = /\bfrom\s*(['"])([^'"]+)\1/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const specifier = match[2];
		const base = specifier.replace(/^node:/, '').split('/')[0];
		if (!NODE_BUILTINS.has(base)) {
			continue;
		}
		const specifierStart = match.index + match[0].lastIndexOf(specifier);
		diagnostics.push(
			diagnostic(
				document,
				specifierStart,
				specifierStart + specifier.length,
				`Quick app is not a Node environment. Do not import the Node built-in module '${specifier}'.`
			)
		);
	}
}

/** 定位 `export default` 里的区块 */
function findSection(text: string, name: string): Section | undefined {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const pattern = new RegExp(`\\b${name}\\s*:\\s*`, 'g');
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
		return { start, end, isObject: char === '{', keyStart: match.index };
	}
	return undefined;
}

function diagnostic(
	document: { positionAt(offset: number): { line: number; character: number } },
	start: number,
	end: number,
	message: string,
	severity: DiagnosticSeverity = DiagnosticSeverity.Warning
): Diagnostic {
	return {
		range: { start: document.positionAt(start), end: document.positionAt(end) },
		message,
		severity,
		source: 'velo-quickapp',
	};
}

/** 需要检查成员重复与逗号的区块（快应用没有 methods 区块，方法直接写在顶层） */
const OBJECT_SECTIONS = new Set(MODEL_SECTIONS);

interface ScannedMember {
	name: string;
	/** 成员名起始偏移 */
	keyStart: number;
	/** 成员结束偏移（不含逗号） */
	end: number;
	valueStart?: number;
	valueEnd?: number;
}

interface CommaGap {
	/** 插入逗号的位置（前一个成员末尾） */
	insertAt: number;
	/** 下一个成员起始位置 */
	at: number;
}

interface ScannedObject {
	open: number;
	close: number;
	members: ScannedMember[];
	gaps: CommaGap[];
}

/** 组件选项白名单（不含生命周期，生命周期按 page / app 区分；方法直接写在顶层，无需额外选项） */
const COMPONENT_OPTIONS = new Set([
	...MODEL_SECTIONS,
	'directives',
	'filters',
	'externalClasses',
]);

/** 未知顶层组件选项：仅对非函数值成员告警 */
function validateComponentOptions(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootUri: { fsPath: string } | undefined,
	diagnostics: Diagnostic[]
) {
	const root = componentObject(text);
	if (!root) {
		return;
	}
	const isApp = !!rootUri && /app\.ux$/i.test(rootUri.fsPath);
	const lifecycle = getLifecycleMethods(isApp);
	const known = new Set([...COMPONENT_OPTIONS, ...lifecycle.map(item => item.name)]);
	for (const member of root.members) {
		if (!member.name || known.has(member.name)) {
			continue;
		}
		if (member.valueStart === undefined) {
			// 简写方法
			continue;
		}
		const value = text.slice(member.valueStart, member.valueEnd ?? member.valueStart).trim();
		if (isFunctionValue(value)) {
			continue;
		}
		diagnostics.push(
			diagnostic(
				document,
				member.keyStart,
				member.keyStart + member.name.length,
				`Unknown component option '${member.name}'.`
			)
		);
	}
}

/** 属性值是否为函数 / 箭头函数 */
function isFunctionValue(value: string): boolean {
	return /^(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(value);
}

/** 禁止在组件选项中重复声明同名成员（生命周期、状态区块与顶层方法） */
function validateDuplicateSections(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const root = componentObject(text);
	if (!root) {
		return;
	}
	const counts = new Map<string, number>();
	for (const member of root.members) {
		if (!member.name) {
			continue;
		}
		const count = (counts.get(member.name) ?? 0) + 1;
		counts.set(member.name, count);
		if (count > 1) {
			diagnostics.push(
				diagnostic(
					document,
					member.keyStart,
					member.keyStart + member.name.length,
					`Duplicate declaration '${member.name}' in component options.`
				)
			);
		}
	}

	for (const member of root.members) {
		if (!OBJECT_SECTIONS.has(member.name) || member.valueStart === undefined) {
			continue;
		}
		if (text[member.valueStart] === '{') {
			const nested = scanObject(text, member.valueStart);
			if (nested) {
				validateDuplicateMembers(document, nested.members, member.name, diagnostics);
			}
		} else if (member.name === 'props' && text[member.valueStart] === '[') {
			validateDuplicateArrayEntries(document, text, member.valueStart, diagnostics);
		}
	}
}

function validateDuplicateMembers(
	document: { positionAt(offset: number): { line: number; character: number } },
	members: ScannedMember[],
	section: string,
	diagnostics: Diagnostic[]
) {
	const seen = new Set<string>();
	for (const member of members) {
		if (!member.name) {
			continue;
		}
		if (seen.has(member.name)) {
			diagnostics.push(
				diagnostic(
					document,
					member.keyStart,
					member.keyStart + member.name.length,
					`Duplicate declaration '${member.name}' in '${section}'.`
				)
			);
			continue;
		}
		seen.add(member.name);
	}
}

function validateDuplicateArrayEntries(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	open: number,
	diagnostics: Diagnostic[]
) {
	const close = findMatching(text, open);
	if (close < 0) {
		return;
	}
	const seen = new Set<string>();
	let i = open + 1;
	while (i < close) {
		i = skipTrivia(text, i);
		if (i >= close) {
			break;
		}
		if (text[i] === ',') {
			i++;
			continue;
		}
		if (text[i] !== '"' && text[i] !== "'" && text[i] !== '`') {
			i++;
			continue;
		}
		const end = skipString(text, i);
		const name = text.slice(i + 1, Math.max(i + 1, end - 1));
		if (seen.has(name)) {
			diagnostics.push(diagnostic(document, i, end, `Duplicate declaration '${name}' in 'props'.`));
		} else {
			seen.add(name);
		}
		i = end;
	}
}

/** 组件选项与区块成员之间缺少逗号 */
function validateMissingCommas(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	for (const gap of collectCommaGaps(text)) {
		let end = gap.at;
		while (end < text.length && /[\w$]/.test(text[end])) {
			end++;
		}
		const name = text.slice(gap.at, end);
		diagnostics.push({
			...diagnostic(
				document,
				gap.at,
				end,
				name ? `Missing comma before '${name}'.` : 'Missing comma between component options.'
			),
			code: 'velo-quickapp/missing-comma',
		});
	}
}

/** 检查 `this.xxx` 是否访问了不存在的状态或方法 */
function validateThisMembers(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string | undefined,
	diagnostics: Diagnostic[],
	lenientDynamic: boolean
) {
	if (!rootText) {
		return;
	}
	const root = componentObject(text);
	if (!root) {
		return;
	}
	const fields = new Set(extractComponentFields(rootText).map(field => field.name));
	// TypeScript 模式暂时沿用宽松策略：赋值过的成员视为已声明（后续由注入类型约束）
	const dynamic = lenientDynamic ? collectDynamicThisMembers(text) : new Set<string>();
	const instance = new Set(getInstanceApis().map(item => item.name));
	const page = new Set(PAGE_APIS.map(item => item.name));
	const app = new Set(APP_APIS.map(item => item.name));
	const mask = codeMask(text);
	const inComponent = (offset: number) => offset > root.open && offset < root.close;
	const report = (offset: number, name: string, owner: string, code?: string) => {
		diagnostics.push({
			...diagnostic(document, offset, offset + name.length, `'${name}' is not defined on ${owner}.`),
			severity: DiagnosticSeverity.Error,
			...(code ? { code } : {}),
		});
	};

	for (const match of text.matchAll(/\bthis\s*\.\s*\$page\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
		const index = match.index ?? 0;
		const name = match[1];
		const offset = index + match[0].lastIndexOf(name);
		if (mask[index] || !inComponent(index) || page.has(name) || isAssignmentTarget(text, offset + name.length)) {
			continue;
		}
		report(offset, name, "'$page'");
	}

	for (const match of text.matchAll(/\bthis\s*\.\s*\$app\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
		const index = match.index ?? 0;
		const name = match[1];
		const offset = index + match[0].lastIndexOf(name);
		if (mask[index] || !inComponent(index) || app.has(name) || isAssignmentTarget(text, offset + name.length)) {
			continue;
		}
		report(offset, name, "'$app'");
	}

	for (const match of text.matchAll(
		/\bthis\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*([A-Za-z_$][\w$]*)/g
	)) {
		const index = match.index ?? 0;
		const id = match[2];
		const name = match[3];
		const offset = index + match[0].lastIndexOf(name);
		if (mask[index] || !inComponent(index) || isAssignmentTarget(text, offset + name.length)) {
			continue;
		}
		const methods = new Set(elementMethods(rootText, id).map(item => item.name));
		if (!methods.has(name)) {
			report(offset, name, `component '${id}'`);
		}
	}

	for (const match of text.matchAll(/\bthis\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
		const index = match.index ?? 0;
		const name = match[1];
		const offset = index + match[0].lastIndexOf(name);
		if (
			mask[index] ||
			!inComponent(index) ||
			instance.has(name) ||
			fields.has(name) ||
			isDynamicThisMember(name) ||
			(lenientDynamic && (dynamic.has(name) || isAssignmentTarget(text, offset + name.length)))
		) {
			continue;
		}
		report(offset, name, "'this'", 'velo-quickapp/undefined-member');
	}
}

/** 校验 `this.$watch('data', 'method')` 的数据字段与处理方法是否存在 */
function validateWatch(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string | undefined,
	diagnostics: Diagnostic[]
) {
	if (!rootText) {
		return;
	}
	const fields = extractComponentFields(rootText);
	const state = new Set(
		fields.filter(field => !field.isMethod).map(field => field.name)
	);
	const methods = new Set(fields.filter(field => field.isMethod).map(field => field.name));
	const mask = codeMask(text);
	const pattern = /\bthis\s*\.\s*\$watch\s*\(\s*(['"])([^'"]*)\1\s*,\s*(['"])([^'"]*)\3/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const index = match.index ?? 0;
		if (mask[index]) {
			continue;
		}
		const watched = match[2];
		const handler = match[4];
		const firstQuote = match[0].indexOf(match[1]);
		const watchedStart = index + firstQuote + 1;
		if (!state.has(watched)) {
			diagnostics.push(
				diagnostic(
					document,
					watchedStart,
					watchedStart + watched.length,
					`Watched property '${watched}' is not defined in 'data'.`
				)
			);
		}
		const secondQuote = match[0].indexOf(match[3], firstQuote + watched.length + 2);
		const handlerStart = index + secondQuote + 1;
		if (!methods.has(handler)) {
			diagnostics.push(
				diagnostic(
					document,
					handlerStart,
					handlerStart + handler.length,
					`Watch handler '${handler}' is not defined as a method.`
				)
			);
		}
	}
}

/** 判断成员访问之后是否为赋值目标，避免把动态挂载的属性当作读取 */
function isAssignmentTarget(text: string, end: number): boolean {
	let i = end;
	while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
		i++;
	}
	const char = text[i];
	if (char === '=' && text[i + 1] !== '=' && text[i + 1] !== '>') {
		const previous = text[i - 1];
		return previous !== '=' && previous !== '!' && previous !== '<' && previous !== '>';
	}
	if ('+-*/%'.includes(char) && text[i + 1] === '=') {
		return true;
	}
	return (char === '+' && text[i + 1] === '+') || (char === '-' && text[i + 1] === '-');
}

/** 未定义 `this` 成员的快速修复：按调用形态补到 data 或组件顶层方法 */
function undefinedMemberActions(
	document: {
		uri: string;
		positionAt(offset: number): { line: number; character: number };
		offsetAt(position: { line: number; character: number }): number;
	},
	text: string,
	range: { start: { line: number; character: number }; end: { line: number; character: number } },
	actionContext: { diagnostics?: Diagnostic[]; only?: string[] } | undefined
): CodeAction[] | undefined {
	if (actionContext?.only && !actionContext.only.includes(CodeActionKind.QuickFix)) {
		return undefined;
	}
	const diagnostics = actionContext?.diagnostics ?? [];
	if (!diagnostics.length) {
		return undefined;
	}
	const start = document.offsetAt(range.start);
	const end = document.offsetAt(range.end);
	const actions: CodeAction[] = [];
	const seen = new Set<string>();

	for (const item of diagnostics) {
		const message = typeof item.message === 'string' ? item.message : item.message.value;
		const matched = /^'([^']+)' is not defined on 'this'\.$/.exec(message);
		if (!matched) {
			continue;
		}
		const name = matched[1];
		const nameStart = document.offsetAt(item.range.start);
		const nameEnd = nameStart + name.length;
		if (nameEnd < start || nameStart > end || seen.has(name)) {
			continue;
		}
		seen.add(name);

		let i = nameEnd;
		while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
			i++;
		}
		const isMethod = text[i] === '(';
		const inserted = insertMember(text, isMethod ? 'methods' : 'data', name, isMethod);
		if (!inserted) {
			continue;
		}
		const position = document.positionAt(inserted.offset);
		actions.push({
			title: isMethod ? `Declare method '${name}'` : `Declare '${name}' in 'data'`,
			kind: CodeActionKind.QuickFix,
			diagnostics: [item],
			edit: {
				changes: {
					[document.uri]: [{ range: { start: position, end: position }, newText: inserted.text }],
				},
			},
		});
	}

	return actions.length ? actions : undefined;
}

/** 计算向数据区块 / 组件顶层插入成员的编辑（快应用方法直接写在顶层） */
function insertMember(
	text: string,
	section: 'data' | 'methods',
	name: string,
	isMethod: boolean
): { offset: number; text: string } | undefined {
	if (isMethod) {
		const root = componentObject(text);
		if (!root) {
			return undefined;
		}
		if (!root.members.length) {
			return { offset: root.open + 1, text: `\n  ${name}() {}\n` };
		}
		let before = root.close - 1;
		while (before > root.open && /\s/.test(text[before])) {
			before--;
		}
		const separator = text[before] === ',' ? '' : ',';
		return { offset: root.close, text: `${separator}\n  ${name}() {}\n` };
	}
	const member = `${name}: undefined`;
	const found = findSection(text, section);
	if (found) {
		if (!found.isObject) {
			return undefined;
		}
		if (found.end === found.start + 1) {
			return { offset: found.end, text: member };
		}
		let before = found.end - 1;
		while (before > found.start && /\s/.test(text[before])) {
			before--;
		}
		const separator = text[before] === ',' ? ' ' : ', ';
		return { offset: found.end, text: `${separator}${member}` };
	}

	const root = componentObject(text);
	if (!root) {
		return undefined;
	}
	return { offset: root.open + 1, text: `${section}: { ${member} },` };
}

/** 缺失逗号的快速修复与 source.fixAll 修复 */
function commaActions(
	document: {
		uri: string;
		positionAt(offset: number): { line: number; character: number };
		offsetAt(position: { line: number; character: number }): number;
	},
	text: string,
	range: { start: { line: number; character: number }; end: { line: number; character: number } },
	actionContext: { only?: string[] } | undefined
): CodeAction[] | undefined {
	const gaps = collectCommaGaps(text);
	if (!gaps.length) {
		return undefined;
	}
	const only = actionContext?.only;
	const wantsQuickFix = !only || only.includes(CodeActionKind.QuickFix);
	const wantsSourceFixAll = only?.includes(CodeActionKind.SourceFixAll) ?? false;
	const insert = (offset: number) => {
		const position = document.positionAt(offset);
		return { range: { start: position, end: position }, newText: ',' };
	};
	const actions: CodeAction[] = [];

	if (wantsSourceFixAll) {
		actions.push({
			title: 'Add missing commas',
			kind: CodeActionKind.SourceFixAll,
			edit: { changes: { [document.uri]: gaps.map(gap => insert(gap.insertAt)) } },
		});
	}

	if (wantsQuickFix) {
		const start = document.offsetAt(range.start);
		const end = document.offsetAt(range.end);
		const targeted = gaps.find(gap => gap.at >= start && gap.at <= end);
		if (targeted) {
			actions.push({
				title: 'Add missing comma',
				kind: CodeActionKind.QuickFix,
				edit: { changes: { [document.uri]: [insert(targeted.insertAt)] } },
			});
		}
	}

	return actions.length ? actions : undefined;
}

/** 收集 `export default` 组件选项及数据/方法区块内缺少逗号的位置 */
function collectCommaGaps(text: string): CommaGap[] {
	const root = componentObject(text);
	if (!root) {
		return [];
	}
	const gaps = [...root.gaps];
	const scanned = new Set<number>();
	for (const member of root.members) {
		if (!OBJECT_SECTIONS.has(member.name) || member.valueStart === undefined) {
			continue;
		}
		if (text[member.valueStart] !== '{' || scanned.has(member.valueStart)) {
			continue;
		}
		const nested = scanObject(text, member.valueStart);
		if (nested) {
			scanned.add(member.valueStart);
			gaps.push(...nested.gaps);
		}
	}
	return gaps;
}

function componentObject(text: string): ScannedObject | undefined {
	const exportIndex = text.indexOf('export default');
	if (exportIndex < 0) {
		return undefined;
	}
	const open = text.indexOf('{', exportIndex);
	if (open < 0) {
		return undefined;
	}
	return scanObject(text, open);
}

/** 扫描对象字面量的直接成员，容忍缺失逗号的写法 */
function scanObject(text: string, open: number): ScannedObject | undefined {
	if (text[open] !== '{') {
		return undefined;
	}
	const close = findMatching(text, open);
	if (close < 0) {
		return undefined;
	}
	const members: ScannedMember[] = [];
	const gaps: CommaGap[] = [];
	let i = open + 1;
	while (i < close) {
		i = skipTrivia(text, i);
		if (i >= close) {
			break;
		}
		if (text[i] === ',') {
			i++;
			continue;
		}
		const member = readMember(text, i, close);
		if (!member) {
			const next = findValueEnd(text, i, close);
			i = next <= i ? i + 1 : next + 1;
			continue;
		}
		members.push(member);
		const after = skipTrivia(text, member.end);
		if (text[after] === ',') {
			i = after + 1;
			continue;
		}
		if (after >= close || text[after] === '}') {
			break;
		}
		gaps.push({ insertAt: member.end, at: after });
		i = after;
	}
	return { open, close, members, gaps };
}

function readMember(text: string, start: number, limit: number): ScannedMember | undefined {
	let i = start;
	if (text[i] === '*') {
		i = skipTrivia(text, i + 1);
	}
	const char = text[i];
	let name: string;
	let afterName: number;
	if (char === '"' || char === "'") {
		const end = skipString(text, i);
		if (end <= i + 1) {
			return undefined;
		}
		name = text.slice(i + 1, end - 1);
		afterName = end;
	} else if (char !== undefined && /[A-Za-z_$]/.test(char)) {
		let end = i;
		while (end < limit && /[\w$]/.test(text[end])) {
			end++;
		}
		name = text.slice(i, end);
		afterName = end;
		// `get foo() {}` / `set foo() {}` / `async foo() {}`
		if (name === 'get' || name === 'set' || name === 'async') {
			const next = skipTrivia(text, afterName);
			if (next < limit && /[A-Za-z_$]/.test(text[next])) {
				let endOfNext = next;
				while (endOfNext < limit && /[\w$]/.test(text[endOfNext])) {
					endOfNext++;
				}
				name = text.slice(next, endOfNext);
				i = next;
				afterName = endOfNext;
			}
		}
	} else {
		return undefined;
	}

	const next = skipTrivia(text, afterName);
	if (text[next] === '(') {
		const paramsClose = findMatching(text, next);
		if (paramsClose < 0 || paramsClose >= limit) {
			return { name, keyStart: i, end: afterName };
		}
		const body = skipTrivia(text, paramsClose + 1);
		if (text[body] === '{') {
			const bodyClose = findMatching(text, body);
			if (bodyClose > 0) {
				return { name, keyStart: i, end: bodyClose + 1 };
			}
		}
		return { name, keyStart: i, end: paramsClose + 1 };
	}
	if (text[next] === ':') {
		const valueStart = skipTrivia(text, next + 1);
		const valueEnd = findValueEnd(text, valueStart, limit);
		return { name, keyStart: i, end: valueEnd, valueStart, valueEnd };
	}
	return { name, keyStart: i, end: afterName };
}

/** 找到对象成员值的结束位置（顶层逗号或外层右花括号） */
function findValueEnd(text: string, start: number, limit: number): number {
	let depth = 0;
	for (let i = start; i < limit; i++) {
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			i = commentEnd - 1;
			continue;
		}
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			i = skipString(text, i) - 1;
			continue;
		}
		if (char === '(' || char === '[' || char === '{') {
			depth++;
			continue;
		}
		if (char === ')' || char === ']' || char === '}') {
			if (depth === 0) {
				return i;
			}
			depth--;
			continue;
		}
		if (char === ',' && depth === 0) {
			return i;
		}
	}
	return limit;
}

function skipTrivia(text: string, start: number): number {
	let i = start;
	while (i < text.length) {
		const char = text[i];
		if (/\s/.test(char)) {
			i++;
			continue;
		}
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			i = commentEnd;
			continue;
		}
		break;
	}
	return i;
}

/** 标记字符串与注释区间，避免在它们内部做成员检查 */
function codeMask(text: string): Uint8Array {
	const mask = new Uint8Array(text.length);
	let i = 0;
	while (i < text.length) {
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			mask.fill(1, i, commentEnd);
			i = commentEnd;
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
