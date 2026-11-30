import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import type { TemplateTag } from './templateText';
import { parseTemplateTags } from './templateText';

/** 元素范围（用于判断 `$item` / `$idx` 是否处于 for 作用域） */
interface ElementRange {
	start: number;
	end: number;
	hasFor: boolean;
}

/**
 * 指令结构校验：
 * - `elif` / `else` 必须紧跟同级的 `if` / `elif`；
 * - `$item` / `$idx` 只能出现在带 `for` 的元素范围内。
 */
export function createDirectiveDiagnosticPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-directive',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const tags = parseTemplateTags(text);
					if (!tags.length) {
						return undefined;
					}
					const diagnostics: Diagnostic[] = [];
					checkIfChains(text, tags, document, diagnostics);
					checkItemScope(text, tags, document, diagnostics);
					return diagnostics.length ? diagnostics : undefined;
				},
			};
		},
	};
}

/** 校验 if / elif / else 的相邻关系 */
function checkIfChains(
	text: string,
	tags: TemplateTag[],
	document: { positionAt(offset: number): { line: number; character: number } },
	diagnostics: Diagnostic[]
) {
	const parents: number[] = [];
	const stack: number[] = [];
	for (let index = 0; index < tags.length; index++) {
		const tag = tags[index];
		if (tag.closing) {
			for (let s = stack.length - 1; s >= 0; s--) {
				if (tags[stack[s]].name.toLowerCase() === tag.name.toLowerCase()) {
					stack.splice(s, 1);
					break;
				}
			}
			parents[index] = -1;
			continue;
		}
		parents[index] = stack.length ? stack[stack.length - 1] : -1;
		if (!isSelfClosing(text, tag)) {
			stack.push(index);
		}
	}

	// 按父节点分组，保留文档顺序
	for (let index = 0; index < tags.length; index++) {
		const tag = tags[index];
		if (tag.closing) {
			continue;
		}
		const elif = findAttribute(tag, 'elif');
		const elseAttr = findAttribute(tag, 'else');
		if (!elif && !elseAttr) {
			continue;
		}
		const target = elif ?? elseAttr!;
		const previous = previousSibling(tags, parents, index);
		const hasPrecedingBranch = previous !== undefined && (!!findAttribute(tags[previous], 'if') || !!findAttribute(tags[previous], 'elif'));
		if (hasPrecedingBranch) {
			continue;
		}
		const keyword = elif ? 'elif' : 'else';
		diagnostics.push({
			range: {
				start: document.positionAt(target.start),
				end: document.positionAt(target.end),
			},
			message: `'${keyword}' must directly follow an element using 'if' or 'elif'.`,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	}
}

/** 校验 `$item` / `$idx` 是否位于 for 作用域内 */
function checkItemScope(
	text: string,
	tags: TemplateTag[],
	document: { positionAt(offset: number): { line: number; character: number } },
	diagnostics: Diagnostic[]
) {
	const ranges = buildElementRanges(text, tags);
	const pattern = /\{\{([\s\S]*?)\}\}/g;
	let match: RegExpExecArray | null;
	while ((match = pattern.exec(text))) {
		const body = match[1];
		const base = match.index + 2;
		for (const name of ['$item', '$idx']) {
			const re = new RegExp(`(?<![\\w$])${escapeRegExp(name)}(?![\\w$])`, 'g');
			let hit: RegExpExecArray | null;
			while ((hit = re.exec(body))) {
				const offset = base + hit.index;
				if (isInsideForScope(ranges, offset)) {
					continue;
				}
				diagnostics.push({
					range: {
						start: document.positionAt(offset),
						end: document.positionAt(offset + name.length),
					},
					message: `'${name}' can only be used inside an element that declares 'for'.`,
					severity: DiagnosticSeverity.Warning,
					source: 'velo-quickapp',
				});
			}
		}
	}
}

/** 由标签序列计算元素范围列表 */
function buildElementRanges(text: string, tags: TemplateTag[]): ElementRange[] {
	const ranges: ElementRange[] = [];
	const stack: { index: number; start: number; hasFor: boolean }[] = [];
	for (let index = 0; index < tags.length; index++) {
		const tag = tags[index];
		if (tag.closing) {
			for (let s = stack.length - 1; s >= 0; s--) {
				if (tags[stack[s].index].name.toLowerCase() === tag.name.toLowerCase()) {
					const open = stack[s];
					ranges.push({ start: open.start, end: tag.end, hasFor: open.hasFor });
					stack.splice(s, 1);
					break;
				}
			}
			continue;
		}
		const hasFor = !!findAttribute(tag, 'for');
		if (isSelfClosing(text, tag)) {
			ranges.push({ start: tag.start, end: tag.end, hasFor });
		} else {
			stack.push({ index, start: tag.start, hasFor });
		}
	}
	// 未闭合元素延伸到文本末尾
	for (const open of stack) {
		ranges.push({ start: open.start, end: text.length, hasFor: open.hasFor });
	}
	return ranges;
}

function isInsideForScope(ranges: ElementRange[], offset: number): boolean {
	return ranges.some(range => range.hasFor && offset >= range.start && offset <= range.end);
}

function previousSibling(tags: TemplateTag[], parents: number[], index: number): number | undefined {
	const parent = parents[index];
	for (let i = index - 1; i >= 0; i--) {
		if (tags[i].closing) {
			continue;
		}
		if (parents[i] === parent) {
			return i;
		}
		if (parents[i] === -1 && parent === -1) {
			return i;
		}
	}
	return undefined;
}

function findAttribute(tag: TemplateTag, name: string) {
	return tag.attributes.find(attr => attr.name.toLowerCase() === name);
}

/** 标签是否自闭合（`<image />`） */
function isSelfClosing(text: string, tag: TemplateTag): boolean {
	return /\/\s*>$/.test(text.slice(tag.start, tag.end + 1));
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
