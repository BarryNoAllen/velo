import {
    Connection,
    TextDocuments,
    DocumentSymbolParams,
    DocumentSymbol,
    SymbolKind,
    Range
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { UxParser } from '../parser/ux-parser';

const parser = new UxParser();

/**
 * 为 .ux 文件提供文档符号能力
 * 提取 template、style、script 三大区块作为符号
 */
export function setupDocumentSymbol(connection: Connection, documents: TextDocuments<TextDocument>) {
  connection.onDocumentSymbol((params: DocumentSymbolParams): DocumentSymbol[] => {
    try {
      const document = documents.get(params.textDocument.uri);
      if (!document) return [];

      const content = document.getText();
      const blocks = parser.parse(content);

      const symbols: DocumentSymbol[] = [];

      blocks.forEach(block => {
        const range: Range = {
          start: { line: block.range.start.line, character: block.range.start.column },
          end: { line: block.range.end.line, character: block.range.end.column }
        };

        const symbol: DocumentSymbol = {
          name: `<${block.type}>`,
          detail: `${block.type} block`,
          kind: block.type === 'script' ? SymbolKind.Function : SymbolKind.Namespace,
          range,
          selectionRange: range
        };

        // 为 script 区块提取函数和变量
        if (block.type === 'script') {
          symbol.children = extractScriptSymbols(block.content, block.range.start.line);
        }

        symbols.push(symbol);
      });

      return symbols;
    } catch (error) {
      connection.console.error(`DocumentSymbol error: ${error}`);
      return [];
    }
  });
}

/**
 * 从 script 内容中提取函数和变量符号
 */
function extractScriptSymbols(content: string, baseLine: number): DocumentSymbol[] {
  const symbols: DocumentSymbol[] = [];
  const lines = content.split('\n');

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    
    // 匹配函数声明：function name() {}
    const funcMatch = trimmed.match(/^function\s+(\w+)\s*\(/);
    if (funcMatch) {
      const name = funcMatch[1];
      const lineNum = baseLine + index;
      symbols.push({
        name,
        kind: SymbolKind.Function,
        range: {
          start: { line: lineNum, character: 0 },
          end: { line: lineNum, character: line.length }
        },
        selectionRange: {
          start: { line: lineNum, character: line.indexOf(name) },
          end: { line: lineNum, character: line.indexOf(name) + name.length }
        }
      });
    }

    // 匹配变量声明：const/let/var name =
    const varMatch = trimmed.match(/^(const|let|var)\s+(\w+)\s*=/);
    if (varMatch) {
      const name = varMatch[2];
      const lineNum = baseLine + index;
      symbols.push({
        name,
        kind: SymbolKind.Variable,
        range: {
          start: { line: lineNum, character: 0 },
          end: { line: lineNum, character: line.length }
        },
        selectionRange: {
          start: { line: lineNum, character: line.indexOf(name) },
          end: { line: lineNum, character: line.indexOf(name) + name.length }
        }
      });
    }
  });

  return symbols;
}
