import type { LanguageServicePlugin } from '@volar/language-service';
import type { DocumentSymbol } from 'vscode-languageserver-types';
import { SymbolKind } from 'vscode-languageserver-types';
import { findMatching, splitEntries } from './propsDiagnostic';

/** 子成员最多展开的层级 */
const MAX_SYMBOL_DEPTH = 2;

/** 组件选项区块的符号类型 */
const SECTION_KINDS: Record<string, SymbolKind> = {
	data: SymbolKind.Object,
	public: SymbolKind.Object,
	protected: SymbolKind.Object,
	private: SymbolKind.Object,
	props: SymbolKind.Object,
	computed: SymbolKind.Object,
};

/**
 * 脚本大纲：为 `export default { ... }` 的顶层成员与一层子成员提供文档符号。
 * 模板大纲由 HTML 服务提供，这里只补充脚本部分。
 */
export function createScriptSymbolsPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-script-symbols',
		capabilities: {
			documentSymbolProvider: true,
		},
		create() {
			return {
				provideDocumentSymbols(document) {
					if (document.languageId !== 'javascript' && document.languageId !== 'typescript') {
						return undefined;
					}
					const text = document.getText();
					const exportIndex = text.indexOf('export default');
					if (exportIndex < 0) {
						return undefined;
					}
					const open = text.indexOf('{', exportIndex);
					if (open < 0) {
						return undefined;
					}
					const close = findMatching(text, open);
					if (close < 0) {
						return undefined;
					}
					const symbols = buildSymbols(document, text, open, close, 0);
					return symbols.length ? symbols : undefined;
				},
			};
		},
	};
}

function buildSymbols(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	open: number,
	close: number,
	depth: number
): DocumentSymbol[] {
	const symbols: DocumentSymbol[] = [];
	for (const entry of splitEntries(text, open, close)) {
		if (!entry.key) {
			continue;
		}
		const value = text.slice(entry.valueStart, entry.valueEnd).trim();
		let kind: SymbolKind = entry.method ? SymbolKind.Method : SymbolKind.Property;
		let children: DocumentSymbol[] | undefined;

		if (value.startsWith('{')) {
			kind = depth === 0 ? (SECTION_KINDS[entry.key] ?? SymbolKind.Object) : SymbolKind.Object;
			if (depth < MAX_SYMBOL_DEPTH) {
				const childClose = findMatching(text, entry.valueStart);
				if (childClose > 0) {
					children = buildSymbols(document, text, entry.valueStart, childClose, depth + 1);
				}
			}
		} else if (value.startsWith('[')) {
			kind = SymbolKind.Array;
			const childClose = findMatching(text, entry.valueStart);
			if (childClose > 0) {
				children = arrayItemSymbols(document, text, entry.valueStart, childClose);
			}
		}

		const selectionEnd = entry.keyStart + entry.key.length;
		symbols.push({
			name: entry.key,
			kind,
			range: {
				start: document.positionAt(entry.keyStart),
				end: document.positionAt(entry.valueEnd),
			},
			selectionRange: {
				start: document.positionAt(entry.keyStart),
				end: document.positionAt(selectionEnd),
			},
			...(children?.length ? { children } : {}),
		});
	}
	return symbols;
}

/** 数组形式区块的子项，例如 `props: ['title']` */
function arrayItemSymbols(
	document: { positionAt(offset: number): { line: number; character: number } },
	text: string,
	open: number,
	close: number
): DocumentSymbol[] {
	const symbols: DocumentSymbol[] = [];
	for (const entry of splitEntries(text, open, close)) {
		const raw = text.slice(entry.valueStart, entry.valueEnd);
		const literal = /^\s*(['"`])([\s\S]*)\1\s*$/.exec(raw);
		// 空字符串项（如 externalClasses: ['']）不能作为符号名，否则客户端会报 name must not be falsy
		if (!literal || !literal[2]) {
			continue;
		}
		const range = {
			start: document.positionAt(entry.valueStart),
			end: document.positionAt(entry.valueEnd),
		};
		symbols.push({
			name: literal[2],
			kind: SymbolKind.String,
			range,
			selectionRange: range,
		});
	}
	return symbols;
}
