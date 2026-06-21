# LSP Connection 生命周期钩子与 API 参考

本文档介绍 `vscode-languageserver` 中 `Connection` 对象提供的生命周期钩子和常用 API。

## 目录

- [初始化钩子](#初始化钩子)
- [文档同步钩子](#文档同步钩子)
- [补全相关钩子](#补全相关钩子)
- [悬浮提示钩子](#悬浮提示钩子)
- [跳转定义钩子](#跳转定义钩子)
- [高亮相关钩子](#高亮相关钩子)
- [符号相关钩子](#符号相关钩子)
- [折叠相关钩子](#折叠相关钩子)
- [诊断相关方法](#诊断相关方法)
- [日志与通知](#日志与通知)
- [完整示例](#完整示例)

---

## 初始化钩子

### `connection.onInitialize`

**作用**：客户端连接时调用，返回服务端支持的 capabilities。

**使用示例**：

```typescript
connection.onInitialize((params: InitializeParams): InitializeResult => {
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: {
        resolveProvider: true,
        triggerCharacters: ['.', ':', '<', '=', '"', "'"],
      },
      hoverProvider: true,
      definitionProvider: true,
      documentHighlightProvider: true,
      documentSymbolProvider: true,
      foldingRangeProvider: true,
    },
  };
});
```

**参数说明**：

- `params.rootPath`：工作区根路径
- `params.capabilities`：客户端支持的能力
- `params.processId`：客户端进程 ID

---

### `connection.onInitialized`

**作用**：初始化完成后调用，可用于注册动态能力或执行初始化逻辑。

**使用示例**：

```typescript
connection.onInitialized(() => {
  connection.console.log('Language server initialized');
  
  // 动态注册能力（可选）
  connection.client.register(DidChangeConfigurationNotification.type, undefined);
});
```

---

## 文档同步钩子

### `connection.onDidOpenTextDocument`

**作用**：文档被打开时调用。

**使用示例**：

```typescript
connection.onDidOpenTextDocument((params) => {
  const document = params.textDocument;
  connection.console.log(`Document opened: ${document.uri}`);
  
  // 执行初始诊断
  validateDocument(document);
});
```

---

### `connection.onDidChangeTextDocument`

**作用**：文档内容变化时调用。

**使用示例**：

```typescript
connection.onDidChangeTextDocument((params) => {
  const { textDocument, contentChanges } = params;
  
  // 增量更新时，contentChanges 包含变化的部分
  for (const change of contentChanges) {
    if (change.range) {
      // 有 range 表示局部更新
      connection.console.log(`Changed at line ${change.range.start.line}`);
    } else {
      // 无 range 表示全文更新
      connection.console.log('Full document update');
    }
  }
  
  // 重新验证文档
  validateDocument(textDocument);
});
```

---

### `connection.onDidCloseTextDocument`

**作用**：文档被关闭时调用。

**使用示例**：

```typescript
connection.onDidCloseTextDocument((params) => {
  const uri = params.textDocument.uri;
  connection.console.log(`Document closed: ${uri}`);
  
  // 清理诊断信息
  connection.sendDiagnostics({ uri, diagnostics: [] });
});
```

---

## 补全相关钩子

### `connection.onCompletion`

**作用**：收到补全请求时调用，返回补全项列表。

**使用示例**：

```typescript
connection.onCompletion((params: CompletionParams): CompletionItem[] => {
  const { textDocument, position } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return [];
  
  const items: CompletionItem[] = [];
  
  // 根据上下文返回不同的补全项
  items.push({
    label: 'onInit',
    kind: CompletionItemKind.Method,
    detail: '页面初始化生命周期',
    documentation: {
      kind: MarkupKind.Markdown,
      value: '监听页面初始化，只触发一次',
    },
  });
  
  return items;
});
```

**返回类型**：

- `CompletionItem[]`：补全项数组
- `CompletionList`：包含 `isIncomplete` 标志的补全列表

**CompletionItem 常用字段**：

```typescript
{
  label: 'onInit',                    // 显示标签（必填）
  kind: CompletionItemKind.Method,    // 类型（Method/Function/Property 等）
  detail: '生命周期方法',              // 简短描述
  documentation: {                    // 详细文档
    kind: MarkupKind.Markdown,
    value: '**触发时机**: 页面创建时',
  },
  insertText: 'onInit() {\n  $0\n}',  // 插入文本（支持 snippet）
  insertTextFormat: InsertTextFormat.Snippet,  // snippet 格式
  sortText: '0_onInit',               // 排序权重
  filterText: 'onInit',               // 过滤文本
}
```

---

### `connection.onCompletionResolve`

**作用**：补全项被选中时调用，用于补充详细信息（延迟加载）。

**使用示例**：

```typescript
connection.onCompletionResolve((item: CompletionItem): CompletionItem => {
  // 根据 label 查询详细信息
  if (item.label === 'onInit') {
    item.documentation = {
      kind: MarkupKind.Markdown,
      value: `
# onInit

监听页面初始化。当页面完成初始化时调用，只触发一次。

## 触发时机

页面被创建后，数据准备前

## 示例

\`\`\`javascript
export default {
  onInit() {
    console.log('页面初始化');
  }
}
\`\`\`
      `,
    };
  }
  
  return item;
});
```

---

## 悬浮提示钩子

### `connection.onHover`

**作用**：鼠标悬浮时调用，返回悬浮信息。

**使用示例**：

```typescript
connection.onHover((params: HoverParams): Hover | null => {
  const { textDocument, position } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return null;
  
  // 获取光标下的单词
  const word = getWordAtPosition(document, position);
  
  if (!word) return null;
  
  // 查找对应的文档
  const info = findDocumentation(word);
  
  if (!info) return null;
  
  return {
    contents: {
      kind: MarkupKind.Markdown,
      value: `**${info.name}**\n\n${info.description}`,
    },
    range: word.range,
  };
});
```

**返回类型**：

```typescript
{
  contents: {
    kind: MarkupKind.Markdown | MarkupKind.PlainText,
    value: string,
  },
  range?: Range,  // 高亮范围
}
```

---

## 跳转定义钩子

### `connection.onDefinition`

**作用**：Ctrl+点击（或 F12）跳转到定义时调用。

**使用示例**：

```typescript
connection.onDefinition((params: DefinitionParams): Location | Location[] | null => {
  const { textDocument, position } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return null;
  
  // 查找定义位置
  const definition = findDefinition(document, position);
  
  if (!definition) return null;
  
  return {
    uri: definition.uri,
    range: definition.range,
  };
});
```

---

## 高亮相关钩子

### `connection.onDocumentHighlight`

**作用**：高亮文档中相同的标识符。

**使用示例**：

```typescript
connection.onDocumentHighlight((params: DocumentHighlightParams): DocumentHighlight[] => {
  const { textDocument, position } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return [];
  
  const word = getWordAtPosition(document, position);
  
  if (!word) return [];
  
  // 查找所有相同单词
  const highlights: DocumentHighlight[] = [];
  const text = document.getText();
  const regex = new RegExp(`\\b${word.word}\\b`, 'g');
  
  let match;
  while ((match = regex.exec(text)) !== null) {
    const start = document.positionAt(match.index);
    const end = document.positionAt(match.index + match[0].length);
    
    highlights.push({
      range: { start, end },
      kind: DocumentHighlightKind.Read,  // Read/Write
    });
  }
  
  return highlights;
});
```

---

## 符号相关钩子

### `connection.onDocumentSymbol`

**作用**：获取文档符号列表（用于大纲视图）。

**使用示例**：

```typescript
connection.onDocumentSymbol((params: DocumentSymbolParams): SymbolInformation[] => {
  const { textDocument } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return [];
  
  const symbols: SymbolInformation[] = [];
  
  // 查找所有函数定义
  const text = document.getText();
  const funcRegex = /function\s+(\w+)/g;
  
  let match;
  while ((match = funcRegex.exec(text)) !== null) {
    const start = document.positionAt(match.index);
    const end = document.positionAt(match.index + match[0].length);
    
    symbols.push({
      name: match[1],
      kind: SymbolKind.Function,
      location: {
        uri: document.uri,
        range: { start, end },
      },
    });
  }
  
  return symbols;
});
```

---

## 折叠相关钩子

### `connection.onFoldingRanges`

**作用**：获取可折叠区域。

**使用示例**：

```typescript
connection.onFoldingRanges((params: FoldingRangeParams): FoldingRange[] => {
  const { textDocument } = params;
  const document = documents.get(textDocument.uri);
  
  if (!document) return [];
  
  const ranges: FoldingRange[] = [];
  const text = document.getText();
  
  // 查找 { } 块
  const braceRegex = /\{/g;
  let match;
  
  while ((match = braceRegex.exec(text)) !== null) {
    const startOffset = match.index;
    let depth = 1;
    let i = startOffset + 1;
    
    while (i < text.length && depth > 0) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
      i++;
    }
    
    if (depth === 0) {
      const endOffset = i - 1;
      const startLine = document.positionAt(startOffset).line;
      const endLine = document.positionAt(endOffset).line;
      
      if (endLine > startLine) {
        ranges.push({
          startLine,
          endLine,
          kind: FoldingRangeKind.Region,
        });
      }
    }
  }
  
  return ranges;
});
```

---

## 诊断相关方法

### `connection.sendDiagnostics`

**作用**：发送诊断信息（错误、警告等）。

**使用示例**：

```typescript
function validateDocument(document: TextDocument) {
  const diagnostics: Diagnostic[] = [];
  const text = document.getText();
  
  // 检查语法错误
  const lines = text.split('\n');
  lines.forEach((line, index) => {
    if (line.includes('error')) {
      diagnostics.push({
        severity: DiagnosticSeverity.Error,
        range: {
          start: { line: index, character: 0 },
          end: { line: index, character: line.length },
        },
        message: '检测到错误关键词',
        source: 'velo-language-server',
      });
    }
  });
  
  connection.sendDiagnostics({
    uri: document.uri,
    diagnostics,
  });
}
```

**Diagnostic 字段说明**：

```typescript
{
  severity: DiagnosticSeverity.Error | Warning | Information | Hint,
  range: {
    start: { line: number, character: number },
    end: { line: number, character: number },
  },
  message: string,
  source?: string,
  code?: string | number,
  relatedInformation?: DiagnosticRelatedInformation[],
}
```

---

## 日志与通知

### `connection.console`

**作用**：输出日志到 VSCode 的输出面板。

**使用示例**：

```typescript
connection.console.log('普通日志');
connection.console.info('信息日志');
connection.console.warn('警告日志');
connection.console.error('错误日志');
```

---

### `connection.window`

**作用**：显示窗口通知。

**使用示例**：

```typescript
// 显示信息消息
connection.window.showInformationMessage('操作成功');

// 显示警告消息
connection.window.showWarningMessage('配置可能有问题');

// 显示错误消息
connection.window.showErrorMessage('发生错误');

// 带按钮的消息
connection.window.showInformationMessage(
  '是否保存更改？',
  '保存',
  '不保存',
  '取消'
).then((selection) => {
  if (selection === '保存') {
    // 处理保存逻辑
  }
});
```

---

## 完整示例

```typescript
import {
  createConnection,
  TextDocuments,
  ProposedFeatures,
  InitializeParams,
  InitializeResult,
  TextDocumentSyncKind,
  CompletionItem,
  CompletionItemKind,
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';

// 创建连接
const connection = createConnection(ProposedFeatures.all);

// 文档管理器
const documents = new TextDocuments(TextDocument);

// 初始化
connection.onInitialize((params: InitializeParams): InitializeResult => {
  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: {
        resolveProvider: true,
        triggerCharacters: ['.', ':'],
      },
      hoverProvider: true,
    },
  };
});

// 初始化完成
connection.onInitialized(() => {
  connection.console.log('Server initialized');
});

// 文档打开
documents.onDidOpen((event) => {
  connection.console.log(`Opened: ${event.document.uri}`);
});

// 文档变化
documents.onDidChangeContent((change) => {
  validateDocument(change.document);
});

// 补全
connection.onCompletion((params): CompletionItem[] => {
  return [
    {
      label: 'example',
      kind: CompletionItemKind.Text,
      detail: '示例补全项',
    },
  ];
});

// 悬浮
connection.onHover((params) => {
  return {
    contents: '悬浮提示内容',
  };
});

// 验证函数
function validateDocument(document: TextDocument) {
  const diagnostics = [];
  // ... 验证逻辑
  
  connection.sendDiagnostics({
    uri: document.uri,
    diagnostics,
  });
}

// 启动
documents.listen(connection);
connection.listen();
```

---

## 相关资源

- [LSP 官方文档](https://microsoft.github.io/language-server-protocol/)
- [vscode-languageserver-node](https://github.com/microsoft/vscode-languageserver-node)
- [Language Server Guide](https://code.visualstudio.com/api/language-extensions/language-server-extension-guide)
