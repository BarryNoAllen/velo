import {
  Connection,
  TextDocuments,
  DocumentHighlightParams,
  DocumentHighlight,
  DocumentHighlightKind
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';

function getWordAtPosition(text: string, offset: number): { word: string; start: number; end: number } | null {
  if (offset < 0 || offset >= text.length) return null;
  if (!/[\w$]/.test(text[offset])) return null;
  let start = offset;
  while (start > 0 && /[\w$]/.test(text[start - 1])) start--;
  let end = offset;
  while (end < text.length && /[\w$]/.test(text[end])) end++;
  if (start === end) return null;
  return { word: text.slice(start, end), start, end };
}

export function setupHighlight(connection: Connection, documents: TextDocuments<TextDocument>) {
  connection.onDocumentHighlight((params: DocumentHighlightParams): DocumentHighlight[] => {
    try {
      const document = documents.get(params.textDocument.uri);
      if (!document) return [];

      const text = document.getText();
      const offset = document.offsetAt(params.position);
      const wordResult = getWordAtPosition(text, offset);
      if (!wordResult) return [];

      const { word } = wordResult;
      const regex = new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
      const highlights: DocumentHighlight[] = [];
      let match;

      while ((match = regex.exec(text)) !== null) {
        highlights.push({
          range: {
            start: document.positionAt(match.index),
            end: document.positionAt(match.index + word.length)
          },
          kind: DocumentHighlightKind.Text
        });
      }

      return highlights;
    } catch (error) {
      connection.console.error(`Highlight error: ${error}`);
      return [];
    }
  });
}