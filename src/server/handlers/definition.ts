import { Connection, TextDocuments, DefinitionParams, Location } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';

export function setupDefinition(connection: Connection, documents: TextDocuments<TextDocument>) {
  connection.onDefinition((params: DefinitionParams): Location | null => {
    // TODO: 实现跳转到定义逻辑
    // 例如：点击组件名跳转到对应的 .ux 文件
    return null;
  });
}