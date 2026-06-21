import * as vscode from 'vscode';
import { LanguageClient, ServerOptions, TransportKind } from 'vscode-languageclient/node';

let client: LanguageClient;
let statusBarItem: vscode.StatusBarItem;

export function activate(context: vscode.ExtensionContext) {
  // 创建状态栏项
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarItem.text = '$(loading~spin) Velo: 加载中...';
  statusBarItem.tooltip = 'Velo 快应用语言支持插件正在加载';
  statusBarItem.show();
  context.subscriptions.push(statusBarItem);

  // 指向编译后的服务端入口
  const serverModule = context.asAbsolutePath('./out/server/index.js');

  const serverOptions: ServerOptions = {
    run: { module: serverModule, transport: TransportKind.ipc },
    debug: {
      module: serverModule,
      transport: TransportKind.ipc,
      options: { execArgv: ['--nolazy', '--inspect=6009'] }
    }
  };

  const clientOptions = {
    documentSelector: [{ language: 'ux' }],
    synchronize: {
      fileEvents: vscode.workspace.createFileSystemWatcher('**/*.ux')
    }
  };

  client = new LanguageClient(
    'veloLanguageServer',
    'Velo Language Server',
    serverOptions,
    clientOptions
  );

  // 启动客户端并加入订阅以便清理
  client.start().then(() => {
    // 更新状态栏为就绪状态
    statusBarItem.text = '$(check) Velo: 就绪';
    statusBarItem.tooltip = 'Velo 快应用语言支持插件已就绪';
    
    // 显示就绪提示（3秒后自动消失）
    vscode.window.showInformationMessage('Velo 快应用语言支持已就绪', { modal: false });
    
    console.log('Velo Language Server started');
  }).catch((error) => {
    // 启动失败时更新状态栏
    statusBarItem.text = '$(error) Velo: 启动失败';
    statusBarItem.tooltip = `Velo 插件启动失败: ${error}`;
    statusBarItem.command = 'velo.showOutput';
    
    vscode.window.showErrorMessage(`Velo 插件启动失败: ${error}`);
    console.error('Velo Language Server failed to start:', error);
  });

  // 注册命令：显示输出面板
  const showOutputCommand = vscode.commands.registerCommand('velo.showOutput', () => {
    client.outputChannel.show();
  });
  context.subscriptions.push(showOutputCommand);

  // 监听文本变化，在智能位置输入时触发补全
  const textChangeListener = vscode.workspace.onDidChangeTextDocument((event) => {
    if (event.document.languageId !== 'ux') return;

    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document !== event.document) return;

    // 获取最后一次变化的信息
    const lastChange = event.contentChanges[event.contentChanges.length - 1];
    if (!lastChange) return;

    // 计算输入后的光标位置
    const position = {
      line: lastChange.range.start.line,
      character: lastChange.range.start.character + lastChange.text.length
    };

    const lineText = editor.document.lineAt(position.line).text;
    const textBeforeCursor = lineText.substring(0, position.character);
    const docText = event.document.getText();

    // 先判断当前所在的"区块上下文"（和 server 端逻辑对齐）
    const lines = docText.split('\n');
    let context: 'template' | 'style' | 'script' | 'unknown' = 'unknown';
    {
      // 粗略判断光标所在的大区块
      let b = '';
      for (let i = 0; i <= position.line; i++) b += lines[i] + '\n';
      // 找最近一个未闭合的区块标签
      const lastTemplateOpen = b.lastIndexOf('<template');
      const lastTemplateClose = b.lastIndexOf('</template>');
      const lastStyleOpen = b.lastIndexOf('<style');
      const lastStyleClose = b.lastIndexOf('</style>');
      const lastScriptOpen = b.lastIndexOf('<script');
      const lastScriptClose = b.lastIndexOf('</script>');

      const inTemplate = lastTemplateOpen > -1 && (lastTemplateClose === -1 || lastTemplateClose < lastTemplateOpen);
      const inStyle = lastStyleOpen > -1 && (lastStyleClose === -1 || lastStyleClose < lastStyleOpen);
      const inScript = lastScriptOpen > -1 && (lastScriptClose === -1 || lastScriptClose < lastScriptOpen);

      // 优先级：看哪个标签的 open 距离当前光标更近（且未被闭合）
      const candidates: Array<[string, number]> = [];
      if (inTemplate) candidates.push(['template', lastTemplateOpen]);
      if (inStyle) candidates.push(['style', lastStyleOpen]);
      if (inScript) candidates.push(['script', lastScriptOpen]);
      candidates.sort((a, b) => b[1] - a[1]);
      if (candidates.length > 0) context = candidates[0][0] as any;
    }

    // 判断"是否为值得触发补全的智能位置"
    let isSmartPosition = false;

    if (context === 'template') {
      // 1. 组件名位置：<|  或 <d|
      // 2. 属性名位置：<div o|
      // 3. 属性值位置：<div overflow="h|"  <div class='f|'
      const inTag = /<[\w-]*[^>]*$/.test(textBeforeCursor);
      if (inTag) isSmartPosition = true;
    } else if (context === 'style') {
      // 1. 样式名位置（新行开头缩进）
      // 2. 样式值位置：display: n|
      const isStyleValue = /[\w-]+\s*:\s*[^;]*$/.test(textBeforeCursor);
      const isStyleName = /^\s+[\w-]*$/.test(textBeforeCursor);
      if (isStyleValue || isStyleName) isSmartPosition = true;
    } else if (context === 'script') {
      // script 内的字母输入都触发（this.  / export default 内 / 普通代码）
      // 排除已经在方法/函数体内的情况（行内包含 ( 或 { 且光标在括号后）
      const trimmed = textBeforeCursor.trim();
      // 如果行内已经有 ( 或 {，说明可能已经在方法体内，不触发补全
      const hasOpenBracket = /[({]\s*$/.test(textBeforeCursor);
      if (trimmed.length > 0 && !hasOpenBracket) isSmartPosition = true;
    }

    if (!isSmartPosition) return;

    // 检查是否有实际的文本输入（非删除操作）
    // 排除 snippet 插入（包含换行或花括号的是补全结果，不是用户手动输入）
    const hasTextInput = event.contentChanges.some(change => {
      return change.text.length > 0 && !/[\n\r{}]/.test(change.text) && /^[\w\-\.#%:="'`]+$/.test(change.text);
    });

    if (!hasTextInput) return;

    // 使用较长的延迟（100ms），确保文档更新完成后再触发补全
    // 这样可以避免时序问题导致补全请求发送时文档状态不一致
    setTimeout(() => {
      try {
        // 确保在正确的编辑器中触发
        const currentEditor = vscode.window.activeTextEditor;
        if (currentEditor && currentEditor.document === event.document) {
          vscode.commands.executeCommand('editor.action.triggerSuggest').then(
            () => {
              // 成功触发
            },
            (err) => {
              console.error('Failed to trigger suggest:', err);
            }
          );
        }
      } catch (err) {
        console.error('Error triggering suggest:', err);
      }
    }, 100);
  });
  context.subscriptions.push(textChangeListener);

  context.subscriptions.push({
    dispose: () => {
      client.stop();
    }
  });
}

export function deactivate(): Thenable<void> | undefined {
  if (!client) {
    return undefined;
  }
  return client.stop();
}