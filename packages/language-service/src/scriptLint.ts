import type { LanguageServicePlugin } from '@volar/language-service';
import type { CodeAction, Diagnostic } from 'vscode-languageserver-types';
import { CodeActionKind, DiagnosticSeverity } from 'vscode-languageserver-types';
import { isDiagnosticEnabled } from './config';
import { findMatchingToken, skipComment, skipString } from './scan';

interface ImportBinding {
	name: string;
	start: number;
	end: number;
	statementStart: number;
	statementEnd: number;
	kind: 'default' | 'named' | 'namespace';
	sole: boolean;
}

/** 语言内置全局标识符，避免把 `require(...)`、`Number(...)` 当成未定义函数 */
const KNOWN_GLOBALS = new Set([
	'require', 'module', 'exports', 'process', 'Buffer', 'console', 'global', 'globalThis',
	'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
	'requestAnimationFrame', 'cancelAnimationFrame',
	'parseInt', 'parseFloat', 'isNaN', 'isFinite',
	'encodeURI', 'decodeURI', 'encodeURIComponent', 'decodeURIComponent',
	'escape', 'unescape',
	'Object', 'Array', 'String', 'Number', 'Boolean', 'Date', 'RegExp', 'Promise',
	'Error', 'TypeError', 'RangeError', 'SyntaxError', 'Map', 'Set', 'WeakMap', 'WeakSet',
	'Symbol', 'Proxy', 'Reflect', 'Intl', 'BigInt', 'JSON', 'Math',
	'ArrayBuffer', 'DataView', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array',
	'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array',
]);

/** 出现在 `(` 之前但不是函数调用的关键字 */
const NON_CALL_WORDS = new Set([
	'if', 'for', 'while', 'switch', 'catch', 'with', 'function', 'return', 'typeof',
	'new', 'delete', 'void', 'instanceof', 'in', 'of', 'await', 'yield', 'super',
	'import', 'export', 'class', 'extends',
]);

/**
 * `.ux` 脚本的轻量 lint：
 * - `import` 进来的绑定没有被使用；
 * - 直接调用了一个在当前脚本里不存在、也不是全局函数的标识符。
 *
 * ESLint 无法直接解析 `.ux`，TypeScript 的 `checkJs` 只覆盖 TS 工程，
 * 因此这两条最常见的问题由 Velo 在脚本虚拟文档上完成。
 */
export function createScriptLintPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-script-lint',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'javascript' || !isDiagnosticEnabled('script')) {
						return undefined;
					}
					return lintScript(document);
				},
				provideCodeActions(document, range, actionContext) {
					if (document.languageId !== 'javascript' || !isDiagnosticEnabled('script')) {
						return undefined;
					}
					const action = unusedImportAction(document, range, actionContext);
					return action ? [action] : undefined;
				},
			};
		},
	};
}

function lintScript(document: {
	getText(): string;
	positionAt(offset: number): { line: number; character: number };
}): Diagnostic[] | undefined {
	const text = document.getText();
	const masked = maskCode(text);
	const imports = collectImports(text, masked);
	const diagnostics: Diagnostic[] = [];

	for (const binding of imports) {
		if (isReferenced(masked, binding, imports)) {
			continue;
		}
		diagnostics.push({
			range: { start: document.positionAt(binding.start), end: document.positionAt(binding.end) },
			message: `Import '${binding.name}' is declared but never used.`,
			severity: DiagnosticSeverity.Error,
			source: 'velo-quickapp',
			code: 'velo-quickapp/unused-import',
		});
	}

	diagnostics.push(...undefinedCalls(document, masked));

	return diagnostics.length ? diagnostics : undefined;
}

/** 把字符串、注释替换为空格，保留换行与偏移 */
function maskCode(text: string): string {
	let result = '';
	for (let i = 0; i < text.length; ) {
		const char = text[i];
		if (char === '"' || char === "'" || char === '`') {
			const end = skipString(text, i);
			result += text.slice(i, end).replace(/[^\n]/g, ' ');
			i = end;
			continue;
		}
		const commentEnd = skipComment(text, i);
		if (commentEnd >= 0) {
			result += text.slice(i, commentEnd).replace(/[^\n]/g, ' ');
			i = commentEnd;
			continue;
		}
		result += char;
		i++;
	}
	return result;
}

function collectImports(text: string, masked: string): ImportBinding[] {
	const bindings: ImportBinding[] = [];
	const pattern = /(^|\n)([ \t]*)import\s+([\s\S]*?)\s+from\s*(['"])([^'"]+)\4\s*;?/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const importIndex = match.index + match[1].length;
		if (masked[importIndex] !== 'i') {
			continue;
		}
		const clause = match[3];
		if (/^type\b/.test(clause.trim())) {
			continue;
		}
		const clauseStart = text.indexOf(match[3], importIndex);
		const statementStart = importIndex;
		let statementEnd = match.index + match[0].length;
		if (text[statementEnd] === '\r' && text[statementEnd + 1] === '\n') {
			statementEnd += 2;
		} else if (text[statementEnd] === '\n') {
			statementEnd += 1;
		}
		const found: ImportBinding[] = [];
		const defaultMatch = /^[\s]*([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
		if (defaultMatch) {
			found.push(makeBinding(defaultMatch[1], clause, clauseStart, statementStart, statementEnd, 'default'));
		}
		const namespaceMatch = /\*\s*as\s+([A-Za-z_$][\w$]*)/.exec(clause);
		if (namespaceMatch) {
			found.push(makeBinding(namespaceMatch[1], clause, clauseStart, statementStart, statementEnd, 'namespace'));
		}
		const namedMatch = /\{([\s\S]*)\}/.exec(clause);
		if (namedMatch) {
			const inner = namedMatch[1];
			const innerStart = clauseStart + namedMatch.index + 1;
			let offset = 0;
			for (const part of inner.split(',')) {
				const trimmed = part.trim();
				if (trimmed) {
					const aliasMatch = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(trimmed);
					if (aliasMatch) {
						const local = aliasMatch[2] ?? aliasMatch[1];
						const localIndex = innerStart + offset + part.indexOf(local, part.indexOf(aliasMatch[1]));
						found.push({
							name: local,
							start: localIndex,
							end: localIndex + local.length,
							statementStart,
							statementEnd,
							kind: 'named',
							sole: false,
						});
					}
				}
				offset += part.length + 1;
			}
		}
		for (const binding of found) {
			binding.sole = found.length === 1;
			bindings.push(binding);
		}
	}
	return bindings;
}

function makeBinding(
	name: string,
	clause: string,
	clauseStart: number,
	statementStart: number,
	statementEnd: number,
	kind: ImportBinding['kind']
): ImportBinding {
	const index = clause.indexOf(name);
	return {
		name,
		start: clauseStart + index,
		end: clauseStart + index + name.length,
		statementStart,
		statementEnd,
		kind,
		sole: false,
	};
}

function isReferenced(masked: string, binding: ImportBinding, imports: ImportBinding[]): boolean {
	let searchable = masked;
	for (const item of imports) {
		searchable =
			searchable.slice(0, item.statementStart) +
			' '.repeat(item.statementEnd - item.statementStart) +
			searchable.slice(item.statementEnd);
	}
	return new RegExp(`\\b${escapeRegExp(binding.name)}\\b`).test(searchable);
}

function undefinedCalls(
	document: { getText(): string; positionAt(offset: number): { line: number; character: number } },
	masked: string
): Diagnostic[] {
	const calls = new Map<string, number>();
	const occurred = new Map<string, number>();
	const diagnostics: Diagnostic[] = [];
	const pattern = /([A-Za-z_$][\w$]*)\s*\(/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(masked))) {
		const name = match[1];
		const index = match.index;
		const before = masked.slice(Math.max(0, index - 16), index);
		if (/[.$?]\s*$/.test(before) || /\b(function|new|class|extends|import)\s+$/.test(before)) {
			continue;
		}
		if (
			NON_CALL_WORDS.has(name) ||
			KNOWN_GLOBALS.has(name) ||
			name.startsWith('$') ||
			/^\d/.test(name)
		) {
			continue;
		}
		const open = masked.indexOf('(', index);
		const close = findMatchingToken(masked, open, '(', ')');
		if (close >= 0 && masked.slice(close + 1).trimStart().startsWith('{')) {
			// 方法/函数定义，而不是调用
			continue;
		}
		calls.set(name, (calls.get(name) ?? 0) + 1);
		if (!occurred.has(name)) {
			occurred.set(name, index);
		}
	}

	for (const [name, count] of calls) {
		if (nameOccurrences(masked, name) > count) {
			// 脚本其它位置出现过该标识符（声明、参数、属性名等），按宽松策略不报
			continue;
		}
		const index = occurred.get(name) ?? 0;
		diagnostics.push({
			range: { start: document.positionAt(index), end: document.positionAt(index + name.length) },
			message: `Function '${name}' is not defined.`,
			severity: DiagnosticSeverity.Error,
			source: 'velo-quickapp',
			code: 'velo-quickapp/undefined-call',
		});
	}
	return diagnostics;
}

function nameOccurrences(text: string, name: string): number {
	return [...text.matchAll(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'g'))].length;
}

function unusedImportAction(
	document: { uri: string; getText(): string; positionAt(offset: number): { line: number; character: number } },
	range: { start: { line: number; character: number } },
	actionContext: { diagnostics: Diagnostic[] }
): CodeAction | undefined {
	const diagnostic = actionContext.diagnostics.find(item => item.code === 'velo-quickapp/unused-import');
	if (!diagnostic) {
		return undefined;
	}
	const text = document.getText();
	const masked = maskCode(text);
	const imports = collectImports(text, masked);
	const offset = offsetAt(document, range.start);
	const binding = imports.find(item => offset >= item.start && offset <= item.end);
	if (!binding) {
		return undefined;
	}

	let start = binding.start;
	let end = binding.end;
	let newText = '';
	if (binding.sole) {
		start = binding.statementStart;
		end = binding.statementEnd;
		newText = '';
	} else {
		const afterComma = text.indexOf(',', binding.end);
		const beforeComma = text.lastIndexOf(',', binding.start);
		if (afterComma >= 0 && afterComma < binding.statementEnd) {
			end = afterComma + 1;
		} else if (beforeComma >= 0 && beforeComma > binding.statementStart) {
			start = beforeComma;
		}
	}

	return {
		title: `Remove unused import '${binding.name}'`,
		kind: CodeActionKind.QuickFix,
		diagnostics: [diagnostic],
		edit: {
			changes: {
				[document.uri]: [
					{
						range: { start: document.positionAt(start), end: document.positionAt(end) },
						newText,
					},
				],
			},
		},
	};
}

function offsetAt(
	document: { getText(): string },
	position: { line: number; character: number }
): number {
	const lines = document.getText().split('\n');
	let offset = 0;
	for (let i = 0; i < position.line && i < lines.length; i++) {
		offset += lines[i].length + 1;
	}
	return offset + position.character;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
