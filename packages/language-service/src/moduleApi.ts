import type { LanguageServicePlugin } from '@volar/language-service';
import type { CompletionItem, Diagnostic } from 'vscode-languageserver-types';
import { CompletionItemKind, DiagnosticSeverity, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { MODULE_MAP, MODULES } from './moduleData';
import { skipComment, skipString } from './scan';
import { collectLocalScriptModules, isScriptFile } from './localModules';
import { readResourceDirectory, resolveCompletionTarget } from './resourcePaths';
import type { MethodData, ModuleData, ModuleParamData } from './moduleData';

interface ImportSourceContext {
	prefix: string;
	prefixStart: number;
}

/** `import` / `import f` 这类未进入字符串的导入语句上下文 */
interface ImportStatementContext {
	prefix: string;
	statementStart: number;
}

interface MemberContext {
	module: ModuleData;
	prefix: string;
	prefixStart: number;
}

interface CallContext {
	module: ModuleData;
	method: MethodData;
}

interface ObjectArgumentContext {
	call: CallContext;
	prefix: string;
	prefixStart: number;
}

/**
 * 快应用 `@system` / `@service` 模块的导入路径、方法及对象参数补全。
 * 仅在 `.ux` 内嵌的 javascript / typescript 虚拟文档中生效。
 */
export function createModuleApiPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-module-api',
		capabilities: {
			completionProvider: {
				triggerCharacters: ['.', "'", '"', '@', '/', '(', '{', ','],
			},
			hoverProvider: true,
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create(context) {
			const isVirtualScript = (document: { languageId: string; uri: string }) => {
				if (document.languageId !== 'javascript' && document.languageId !== 'typescript') {
					return false;
				}
				return context.decodeEmbeddedDocumentUri(URI.parse(document.uri)) !== undefined;
			};

			/** 内嵌脚本对应的 `.ux` 文件路径，用于扫描本地脚本 */
			const resolveRootPath = (documentUri: string): string | undefined => {
				return context.decodeEmbeddedDocumentUri(URI.parse(documentUri))?.[0].fsPath;
			};

			return {
				isAdditionalCompletion: true,

				provideCompletionItems(document, position) {
					if (!isVirtualScript(document)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);

					const statement = importStatementContext(text, offset);
					if (statement) {
						return completeImportStatements(
							document,
							offset,
							statement,
							resolveRootPath(document.uri)
						);
					}

					const source = importSourceContext(text, offset);
					if (source) {
						return completeImportSource(
							document,
							offset,
							source,
							resolveRootPath(document.uri)
						);
					}

					const bindings = moduleBindings(text);
					const member = memberContext(text, offset, bindings);
					if (member) {
						return completeMethods(document, offset, member);
					}

					const objectArgument = objectArgumentContext(text, offset, bindings);
					if (objectArgument) {
						return completeObjectArgument(document, offset, objectArgument);
					}
					return undefined;
				},

				provideHover(document, position) {
					if (!isVirtualScript(document)) {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					const word = wordAt(text, offset);
					if (!word.name) {
						return undefined;
					}
					const before = text.slice(0, word.start).replace(/\s+$/, '');
					const access = receiverAccess(before);
					if (!access) {
						return undefined;
					}
					const module = moduleBindings(text).get(access);
					const method = module?.methods.find(item => item.name === word.name);
					if (!module || !method) {
						return undefined;
					}
					return {
						contents: {
							kind: MarkupKind.Markdown,
							value: methodMarkdown(module, method),
						},
					};
				},

				provideDiagnostics(document) {
					if (document.languageId !== 'javascript' || !isVirtualScript(document)) {
						return undefined;
					}
					const text = document.getText();
					const diagnostics: Diagnostic[] = [];
					validateModules(document, text, diagnostics);
					validateModuleMembers(document, text, diagnostics);
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

/** `import` / `import f` / `import f from` 这类未进入字符串的导入语句上下文 */
function importStatementContext(text: string, offset: number): ImportStatementContext | undefined {
	const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
	// 允许末尾空格：`import fetch ` 与 `import fetch from ` 都应继续提示
	const before = text.slice(lineStart, offset).replace(/\s+$/, '');
	const statement = /^([ \t]*)(import)(?:\s+([A-Za-z_$][\w$]*))?$/.exec(before);
	if (statement) {
		return { prefix: statement[3] ?? '', statementStart: lineStart + statement[1].length };
	}
	const from = /^([ \t]*)(import)\s+([A-Za-z_$][\w$]*)\s+from$/.exec(before);
	if (from) {
		return { prefix: from[3], statementStart: lineStart + from[1].length };
	}
	return undefined;
}

/** 模块的默认导入名：`@system.fetch` → `fetch` */
function moduleAlias(module: ModuleData): string {
	return module.name.slice(module.name.lastIndexOf('.') + 1);
}

function startsWithPrefix(value: string, prefix: string): boolean {
	return !prefix || value.toLowerCase().startsWith(prefix.toLowerCase());
}

/**
 * 整句导入补全：
 * - 系统接口优先（`0_` 前缀），按默认导入名过滤，如 `import f` → `import fetch from '@system.fetch';`；
 * - 其次是本地 js/ts 的导出项（`1_` 前缀），按 `.ux` 所在目录层级排序。
 */
function completeImportStatements(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: ImportStatementContext,
	uxPath: string | undefined
) {
	const range = {
		start: document.positionAt(context.statementStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = [];
	for (const module of MODULES) {
		const alias = moduleAlias(module);
		if (!startsWithPrefix(alias, context.prefix) && !startsWithPrefix(module.name, context.prefix)) {
			continue;
		}
		const statement = `import ${alias} from '${module.name}';`;
		items.push({
			label: statement,
			kind: CompletionItemKind.Module,
			detail: `${module.description}（快应用 ${module.version}）`,
			// textEdit 覆盖整行，filterText 必须以整句开头，否则会被编辑器按“import xx”过滤掉
			filterText: statement,
			sortText: '0_' + alias,
			documentation: {
				kind: MarkupKind.Markdown,
				value: moduleMarkdown(module),
			},
			textEdit: { range, newText: statement },
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}

	if (uxPath) {
		let localCount = 0;
		for (const local of collectLocalScriptModules(uxPath)) {
			for (const exported of local.exports) {
				if (localCount >= 80) {
					break;
				}
				if (!startsWithPrefix(exported.name, context.prefix)) {
					continue;
				}
				const statement = exported.isDefault
					? `import ${exported.name} from '${local.specifier}';`
					: `import { ${exported.name} } from '${local.specifier}';`;
				localCount++;
				items.push({
					label: statement,
					kind: CompletionItemKind.Module,
					detail: `本地脚本 ${local.specifier}`,
					// 同样覆盖整行，使用整句作为过滤文本
					filterText: statement,
					sortText: `1_${local.depth}_${local.specifier}`,
					documentation: {
						kind: MarkupKind.Markdown,
						value: `从本地脚本 \`${local.specifier}\` 导入 \`${exported.name}\`。`,
					},
					textEdit: { range, newText: statement },
					insertTextFormat: InsertTextFormat.PlainText,
				});
			}
		}
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** `import x from '...'`、`import '...'` 与 `require('...')` 的来源字符串。 */
function importSourceContext(text: string, offset: number): ImportSourceContext | undefined {
	const match = /\b(?:import\s+(?:[A-Za-z_$][\w$]*\s+from\s+)?|require\s*\(\s*)(['"])([^'"]*)$/.exec(
		text.slice(0, offset)
	);
	if (!match) {
		return undefined;
	}
	const prefix = match[2];
	return { prefix, prefixStart: offset - prefix.length };
}

/** 引号内导入路径：系统模块 + 相对路径的本地脚本 */
function completeImportSource(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: ImportSourceContext,
	uxPath: string | undefined
) {
	const items = modulePathItems(document, offset, context);
	// 本地路径仅在相对路径或空前缀时参与，避免与 `@system` 模块混淆
	if (uxPath && (context.prefix === '' || context.prefix.startsWith('.') || context.prefix.startsWith('/'))) {
		items.push(...localPathItems(document, offset, context, uxPath));
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

function modulePathItems(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: ImportSourceContext
): CompletionItem[] {
	const range = {
		start: document.positionAt(context.prefixStart),
		end: document.positionAt(offset),
	};
	return MODULES.filter(module => matchesModulePrefix(module, context.prefix)).map(module => ({
		label: module.name,
		kind: CompletionItemKind.Module,
		detail: `${module.description}（快应用 ${module.version}）`,
		filterText: module.name,
		sortText: '0_' + module.name,
		documentation: {
			kind: MarkupKind.Markdown,
			value: moduleMarkdown(module),
		},
		textEdit: { range, newText: module.name },
		insertTextFormat: InsertTextFormat.PlainText,
	}));
}

/**
 * 模块路径前缀匹配：
 * - `@system.f` 按完整模块路径匹配；
 * - `@f` / `@fetch` 等省略 system/service 的写法按默认导入名匹配，关联到 `@system.fetch`。
 */
function matchesModulePrefix(module: ModuleData, prefix: string): boolean {
	if (!prefix || module.name.startsWith(prefix)) {
		return true;
	}
	const alias = moduleAlias(module);
	if (prefix.startsWith('@')) {
		const bare = prefix.slice(1);
		// 已经输入 @system / @service 前缀时只按路径匹配，避免混入同首字母的其它模块
		if (bare.startsWith('system') || bare.startsWith('service')) {
			return false;
		}
		return startsWithPrefix(alias, bare);
	}
	return startsWithPrefix(alias, prefix);
}

/** 引号内 `./`、`../`、`/` 后的本地脚本路径补全 */
function localPathItems(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: ImportSourceContext,
	uxPath: string
): CompletionItem[] {
	const target = resolveCompletionTarget(uxPath, context.prefix);
	const entries = readResourceDirectory(target.dir);
	if (!entries) {
		return [];
	}
	const range = {
		start: document.positionAt(offset - target.prefix.length),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = [];
	for (const entry of entries) {
		if (entry.name.startsWith('.') || !entry.name.toLowerCase().startsWith(target.prefix.toLowerCase())) {
			continue;
		}
		if (entry.directory) {
			items.push({
				label: entry.name + '/',
				kind: CompletionItemKind.Folder,
				detail: '目录',
				filterText: entry.name,
				sortText: '1_' + entry.name,
				// 目录不补结尾 `/`，由用户继续输入 `/` 时再次触发补全
				textEdit: { range, newText: entry.name },
				insertTextFormat: InsertTextFormat.PlainText,
			});
			continue;
		}
		if (!isScriptFile(entry.name)) {
			continue;
		}
		items.push({
			label: entry.name,
			kind: CompletionItemKind.File,
			detail: '本地脚本',
			filterText: entry.name,
			sortText: '1_' + entry.name,
			textEdit: { range, newText: entry.name },
			insertTextFormat: InsertTextFormat.PlainText,
		});
	}
	return items;
}

/** 解析官方默认导入及 const / let / var 的 require 别名。 */
function moduleBindings(text: string): Map<string, ModuleData> {
	const bindings = new Map<string, ModuleData>();
	const importPattern = /\bimport\s+([A-Za-z_$][\w$]*)\s+from\s*(['"])(@(?:system|service)\.[\w$]+)\2/g;
	for (const match of text.matchAll(importPattern)) {
		const module = MODULE_MAP.get(match[3]);
		if (module) {
			bindings.set(match[1], module);
		}
	}
	const requirePattern = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*require\s*\(\s*(['"])(@(?:system|service)\.[\w$]+)\2\s*\)/g;
	for (const match of text.matchAll(requirePattern)) {
		const module = MODULE_MAP.get(match[3]);
		if (module) {
			bindings.set(match[1], module);
		}
	}
	return bindings;
}

/** 模块别名后的 `.` 成员访问。 */
function memberContext(
	text: string,
	offset: number,
	bindings: Map<string, ModuleData>
): MemberContext | undefined {
	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	const before = text.slice(0, prefixStart).replace(/\s+$/, '');
	const receiver = receiverAccess(before);
	const module = receiver ? bindings.get(receiver) : undefined;
	return module ? { module, prefix, prefixStart } : undefined;
}

/** 返回末尾成员访问的接收者，排除 `object.alias.` 等非裸别名。 */
function receiverAccess(before: string): string | undefined {
	return /(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*\.\s*$/.exec(before)?.[1];
}

function completeMethods(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: MemberContext
) {
	const range = {
		start: document.positionAt(context.prefixStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = context.module.methods
		.filter(method => !context.prefix || method.name.startsWith(context.prefix))
		.map(method => ({
			label: method.name,
			kind: CompletionItemKind.Method,
			detail: `${method.signature}（快应用 ${method.version}）`,
			filterText: method.name,
			sortText: '0_' + method.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: methodMarkdown(context.module, method),
			},
			textEdit: { range, newText: method.name },
			insertTextFormat: InsertTextFormat.PlainText,
		}));
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** `alias.method({ ... })` 的直接对象实参。 */
function objectArgumentContext(
	text: string,
	offset: number,
	bindings: Map<string, ModuleData>
): ObjectArgumentContext | undefined {
	const brace = findOpenBrace(text, offset);
	if (brace < 0) {
		return undefined;
	}
	let paren = brace - 1;
	while (paren >= 0 && /\s/.test(text[paren])) {
		paren--;
	}
	if (paren < 0 || text[paren] !== '(') {
		return undefined;
	}
	const call = callContextAt(text, paren, bindings);
	if (!call) {
		return undefined;
	}
	const prefix = /[A-Za-z_$][\w$]*$/.exec(text.slice(0, offset))?.[0] ?? '';
	const prefixStart = offset - prefix.length;
	let previous = prefixStart - 1;
	while (previous >= 0 && /\s/.test(text[previous])) {
		previous--;
	}
	if (previous >= 0 && text[previous] !== '{' && text[previous] !== ',' && text[previous] !== '}') {
		return undefined;
	}
	return { call, prefix, prefixStart };
}

function callContextAt(
	text: string,
	openParen: number,
	bindings: Map<string, ModuleData>
): CallContext | undefined {
	let end = openParen;
	while (end > 0 && /\s/.test(text[end - 1])) {
		end--;
	}
	let start = end;
	while (start > 0 && /[\w$]/.test(text[start - 1])) {
		start--;
	}
	const methodName = text.slice(start, end);
	const receiver = receiverAccess(text.slice(0, start).replace(/\s+$/, ''));
	const module = receiver ? bindings.get(receiver) : undefined;
	const method = module?.methods.find(item => item.name === methodName);
	return module && method ? { module, method } : undefined;
}

/** 从光标向前找到未闭合的 `{`。 */
function findOpenBrace(text: string, offset: number): number {
	let depth = 0;
	for (let i = offset - 1; i >= 0; i--) {
		const char = text[i];
		if (char === '}') {
			depth++;
		} else if (char === '{') {
			if (depth === 0) {
				return i;
			}
			depth--;
		}
	}
	return -1;
}

function completeObjectArgument(
	document: { positionAt(offset: number): { line: number; character: number } },
	offset: number,
	context: ObjectArgumentContext
) {
	const params = context.call.method.params ?? [];
	if (!params.length) {
		return undefined;
	}
	const range = {
		start: document.positionAt(context.prefixStart),
		end: document.positionAt(offset),
	};
	const items: CompletionItem[] = [];
	for (const param of params) {
		if (context.prefix && !param.name.startsWith(context.prefix)) {
			continue;
		}
		items.push({
			label: param.name,
			kind: CompletionItemKind.Property,
			detail: param.type ? `参数：${param.type}` : '参数',
			filterText: param.name,
			sortText: '0_' + param.name,
			documentation: {
				kind: MarkupKind.Markdown,
				value: paramMarkdown(param, context.call.method),
			},
			textEdit: { range, newText: paramSnippet(param) },
			insertTextFormat: InsertTextFormat.Snippet,
		});
	}
	return items.length ? { isIncomplete: true, items } : undefined;
}

/** 与 scriptApi 一致使用箭头函数；所有对象属性片段均以逗号结尾。 */
function paramSnippet(param: ModuleParamData): string {
	if (/function/i.test(param.type ?? '')) {
		const args = param.name === 'fail' ? 'msg, code' : param.name === 'success' ? 'res' : '';
		return `${param.name}: (${args}) => {\n\t$0\n},`;
	}
	if (param.type === 'String' || param.type === 'HexColor') {
		return `${param.name}: '$0',`;
	}
	return `${param.name}: $0,`;
}

function paramMarkdown(param: ModuleParamData, method: MethodData): string {
	const lines = [`\`${method.signature}\` 的参数。`];
	if (param.description) {
		lines.push('', param.description);
	}
	if (param.optional) {
		lines.push('', '可选参数。');
	}
	return lines.join('\n');
}

function moduleMarkdown(module: ModuleData): string {
	return [
		`**${module.name}**`,
		'',
		module.description,
		'',
		`快应用 ${module.version}`,
		'',
		`[官方文档](${module.reference})`,
	].join('\n');
}

function methodMarkdown(module: ModuleData, method: MethodData): string {
	const lines = [
		`**${method.signature}**`,
		'',
		method.description,
		'',
		`模块：\`${module.name}\` · 快应用 ${method.version}`,
	];
	if (method.returns) {
		lines.push('', `返回：\`${method.returns}\``);
	}
	if (method.promise) {
		lines.push('', '返回：`Promise`（1010+；调用时不传递任何回调函数）。');
	}
	lines.push('', `[官方文档](${module.reference})`);
	return lines.join('\n');
}

/** 未知 `@system` / `@service` 模块 */
function validateModules(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const pattern = /\b(?:from|require\s*\()\s*(['"])(@(?:system|service)\.[\w$]+)\1/g;
	for (const match of text.matchAll(pattern)) {
		const specifier = match[2];
		if (MODULE_MAP.has(specifier)) {
			continue;
		}
		const index = match.index ?? 0;
		const start = index + match[0].lastIndexOf(specifier);
		diagnostics.push({
			range: {
				start: document.positionAt(start),
				end: document.positionAt(start + specifier.length),
			},
			message: `Unknown quick app module '${specifier}'.`,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	}
}

/** 已知模块别名访问了不存在的方法 */
function validateModuleMembers(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	diagnostics: Diagnostic[]
) {
	const bindings = moduleBindings(text);
	if (!bindings.size) {
		return;
	}
	const mask = codeMask(text);
	const pattern = /(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)/g;
	for (const match of text.matchAll(pattern)) {
		const index = match.index ?? 0;
		const alias = match[1];
		const member = match[2];
		const module = bindings.get(alias);
		if (!module || module.open) {
			continue;
		}
		const memberStart = index + match[0].lastIndexOf(member);
		if (mask[index] || mask[memberStart]) {
			continue;
		}
		// 赋值目标不是方法调用
		let after = memberStart + member.length;
		while (after < text.length && /\s/.test(text[after])) {
			after++;
		}
		if (text[after] === '=' && text[after + 1] !== '=' && text[after + 1] !== '>') {
			continue;
		}
		if (module.methods.some(item => item.name === member)) {
			continue;
		}
		diagnostics.push({
			range: {
				start: document.positionAt(memberStart),
				end: document.positionAt(memberStart + member.length),
			},
			message: `'${module.name}' has no member '${member}'.`,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	}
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

/** 取光标处的标识符。 */
function wordAt(text: string, offset: number): { name: string; start: number; end: number } {
	let start = offset;
	while (start > 0 && /[\w$]/.test(text[start - 1])) {
		start--;
	}
	let end = offset;
	while (end < text.length && /[\w$]/.test(text[end])) {
		end++;
	}
	return { name: text.slice(start, end), start, end };
}
