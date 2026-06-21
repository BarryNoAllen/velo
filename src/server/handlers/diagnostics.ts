import { Connection, TextDocuments, Diagnostic, DiagnosticSeverity, TextDocumentChangeEvent } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';

export function setupDiagnostics(connection: Connection, documents: TextDocuments<TextDocument>) {
  // 当文档内容改变时，触发诊断
  documents.onDidChangeContent((change: TextDocumentChangeEvent<TextDocument>) => {
    const diagnostics: Diagnostic[] = [];
    const document = change.document;
    const text = document.getText();

    // 示例：检查是否缺少 <template> 标签
    if (!text.includes('<template>')) {
      diagnostics.push({
        severity: DiagnosticSeverity.Warning,
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } },
        message: '缺少 <template> 区块，快应用页面必须包含 template。',
        source: 'velo'
      });
    }

    // 发送诊断结果给客户端
    connection.sendDiagnostics({ uri: document.uri, diagnostics });
  });
}