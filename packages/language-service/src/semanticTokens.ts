import type { LanguageServicePlugin, SemanticToken } from '@volar/language-service';
import { URI } from 'vscode-uri';
import { INSTANCE_APIS } from './scriptData';
import { collectFields } from './scriptTypes';
import { skipString } from './propsDiagnostic';

/** 语义 token 类型，索引需按客户端实际 legend 查找 */
const TOKEN_TYPES = ['variable', 'property', 'method', 'function'];

/** 状态区块 → 语义类型 */
const SECTION_TYPES: Record<string, string> = {
	data: 'variable',
	public: 'variable',
	protected: 'variable',
	private: 'variable',
	computed: 'property',
	methods: 'method',
	options: 'method',
};

/**
 * 脚本语义高亮：按 `this.<字段>` 的来源区分颜色。
 * - data / public / protected / private → variable
 * - computed → property
 * - methods / 顶层方法 → method
 * - 快应用实例 API → function
 */
export function createSemanticTokensPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-semantic-tokens',
		capabilities: {
			semanticTokensProvider: {
				legend: {
					tokenTypes: TOKEN_TYPES,
					tokenModifiers: [],
				},
			},
		},
		create(context) {
			const isVirtualScript = (document: { languageId: string; uri: string }) => {
				if (document.languageId !== 'javascript' && document.languageId !== 'typescript') {
					return false;
				}
				return context.decodeEmbeddedDocumentUri(URI.parse(document.uri)) !== undefined;
			};

			return {
				provideDocumentSemanticTokens(document, range, legend) {
					if (!isVirtualScript(document)) {
						return undefined;
					}
					const text = document.getText();
					const fields = collectFields(text);
					const instance = new Set(INSTANCE_APIS.map(item => item.name));
					const mask = codeMask(text);
					const startOffset = document.offsetAt(range.start);
					const endOffset = document.offsetAt(range.end);
					const tokens: SemanticToken[] = [];
					for (const match of text.matchAll(/\bthis\s*\.\s*([A-Za-z_$][\w$]*)/g)) {
						const name = match[1];
						const nameStart = (match.index ?? 0) + match[0].lastIndexOf(name);
						if (mask[nameStart] || nameStart < startOffset || nameStart > endOffset) {
							continue;
						}
						const field = fields.get(name);
						const type = field ? SECTION_TYPES[field.section] : undefined;
						const tokenType = type ?? (instance.has(name) ? 'function' : undefined);
						if (!tokenType) {
							continue;
						}
						const typeIndex = legend.tokenTypes.indexOf(tokenType);
						if (typeIndex < 0) {
							continue;
						}
						const position = document.positionAt(nameStart);
						tokens.push([position.line, position.character, name.length, typeIndex, 0]);
					}
					if (!tokens.length) {
						return undefined;
					}
					tokens.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
					return tokens;
				},
			};
		},
	};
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
	return -1;
}

/** 标记字符串与注释区间，避免把其中的 `this.x` 当作字段引用 */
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
