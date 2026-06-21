import {
  Connection,
  InitializeParams,
  InitializeResult,
  TextDocuments,
  TextDocumentSyncKind,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { setupCompletion } from "./handlers/completion";

// import { setupHover } from "./handlers/hover";
// import { setupDefinition } from "./handlers/definition";
// import { setupDiagnostics } from "./handlers/diagnostics";
// import { setupHighlight } from "./providers/highlight";
// import { setupFolding } from "./providers/folding";
// import { setupDocumentSymbol } from "./providers/documentSymbol";

const documents = new TextDocuments(TextDocument);

export function startServer(connection: Connection) {
  connection.onInitialize((params: InitializeParams): InitializeResult => {
    return {
      capabilities: {
        textDocumentSync: {
          openClose: true,
          change: TextDocumentSyncKind.Incremental,
        },
        completionProvider: {
          resolveProvider: true,
          triggerCharacters: ['<', '.', ':', '=', '"', "'", '/'],
        },
      },
    };
  });

  const safeSetup = (name: string, setup: () => void) => {
    try {
      setup();
    } catch (error) {
      connection.console.error(`Failed to setup ${name}: ${error}`);
    }
  };

  safeSetup("completion", () => setupCompletion(connection, documents));

  documents.listen(connection);
}
