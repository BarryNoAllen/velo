import type { LanguageServicePlugin } from '@volar/language-service';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import { parseUxBlocks } from '@velo/language-core';
import { parseTemplateTags } from './templateText';
import { skipString } from './propsDiagnostic';
import { isDiagnosticEnabled } from './config';

/** 可作为 id 引用的常规名称；非常规值（动态拼接等）不做校验 */
const ID_NAME = /^[A-Za-z_$][\w$-]*$/;

/**
 * id 校验：
 * - 模板中重复的静态 id；
 * - `this.$element('id')` / `this.$child('id')` 引用模板中不存在的 id。
 * 动态值与非常规 id 一律跳过，避免误报。
 */
export function createIdDiagnosticPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-id',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embedded = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				return decoded ? decoded[0] : embedded;
			};

			const readRootText = (documentUri: string): string | undefined => {
				const script = context.language.scripts.get(resolveRootUri(documentUri));
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			return {
				provideDiagnostics(document) {
					if (document.languageId === 'html') {
						if (!isDiagnosticEnabled('template')) {
							return undefined;
						}
						return checkDuplicateIds(document, document.getText());
					}
					if (document.languageId === 'javascript' || document.languageId === 'typescript') {
						if (!isDiagnosticEnabled('script')) {
							return undefined;
						}
						const rootText = readRootText(document.uri);
						return rootText ? checkReferences(document, document.getText(), rootText) : undefined;
					}
					return undefined;
				},
			};
		},
	};
}

function checkDuplicateIds(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string
): Diagnostic[] | undefined {
	const seen = new Set<string>();
	const diagnostics: Diagnostic[] = [];
	for (const tag of parseTemplateTags(text)) {
		if (tag.closing) {
			continue;
		}
		const attribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		if (attribute?.valueStart === undefined) {
			continue;
		}
		const raw = text.slice(attribute.valueStart, attribute.valueEnd ?? attribute.valueStart);
		const name = raw.trim();
		if (!name || name.includes('{{') || name.includes('}}')) {
			continue;
		}
		if (!seen.has(name)) {
			seen.add(name);
			continue;
		}
		const leading = raw.length - raw.trimStart().length;
		const start = attribute.valueStart + leading;
		diagnostics.push({
			range: {
				start: document.positionAt(start),
				end: document.positionAt(start + name.length),
			},
			message: `Duplicate id '${name}'. Ids must be unique within a component.`,
			severity: DiagnosticSeverity.Warning,
			source: 'velo-quickapp',
		});
	}
	return diagnostics.length ? diagnostics : undefined;
}

function checkReferences(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	rootText: string
): Diagnostic[] | undefined {
	const template = parseUxBlocks(rootText).find(block => block.tag === 'template');
	if (!template) {
		return undefined;
	}
	const content = rootText.slice(template.contentStart, template.contentEnd);
	const importedNames = new Set<string>();
	for (const match of rootText.matchAll(/<import\b[^>]*\bname\s*=\s*(["'])([^"']+)\1/gi)) {
		importedNames.add(match[2]);
	}

	const ids = new Set<string>();
	const customIds = new Set<string>();
	for (const tag of parseTemplateTags(content)) {
		if (tag.closing) {
			continue;
		}
		const attribute = tag.attributes.find(attr => attr.name.toLowerCase() === 'id');
		if (attribute?.valueStart === undefined) {
			continue;
		}
		const name = content.slice(attribute.valueStart, attribute.valueEnd ?? attribute.valueStart).trim();
		if (!name || name.includes('{{') || name.includes('}}')) {
			continue;
		}
		ids.add(name);
		if (importedNames.has(tag.name) || importedNames.has(tag.name.toLowerCase())) {
			customIds.add(name);
		}
	}

	const diagnostics: Diagnostic[] = [];
	const mask = codeMask(text);

	const check = (method: 'element' | 'child', available: Set<string>) => {
		const pattern = new RegExp(
			`this\\s*\\.\\s*\\$${method}\\s*\\(\\s*(["'])([^"']*)\\1\\s*\\)`,
			'g'
		);
		for (const match of text.matchAll(pattern)) {
			const index = match.index ?? 0;
			if (mask[index]) {
				continue;
			}
			const id = match[2];
			if (!ID_NAME.test(id) || available.has(id)) {
				continue;
			}
			const quoteOffset = match[0].indexOf(match[1]);
			const start = index + quoteOffset + 1;
			diagnostics.push({
				range: {
					start: document.positionAt(start),
					end: document.positionAt(start + id.length),
				},
				message:
					method === 'element'
						? `Element id '${id}' referenced by '$element' is not defined in the template.`
						: `Component id '${id}' referenced by '$child' is not defined on an imported component.`,
				severity: DiagnosticSeverity.Warning,
				source: 'velo-quickapp',
			});
		}
	};

	check('element', ids);
	check('child', customIds);
	return diagnostics.length ? diagnostics : undefined;
}

/** 标记字符串与注释区间，避免在它们内部匹配调用 */
function codeMask(text: string): Uint8Array {
	const mask = new Uint8Array(text.length);
	let i = 0;
	while (i < text.length) {
		if (text[i] === '/' && text[i + 1] === '/') {
			const lineEnd = text.indexOf('\n', i);
			const end = lineEnd < 0 ? text.length : lineEnd;
			mask.fill(1, i, end);
			i = end;
			continue;
		}
		if (text[i] === '/' && text[i + 1] === '*') {
			const close = text.indexOf('*/', i + 2);
			const end = close < 0 ? text.length : close + 2;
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
