import { ExtensionContext } from 'vscode';
import { activate as activateClient, deactivate as deactivateClient } from './client';

// 插件激活入口
export function activate(context: ExtensionContext) {
  console.log('Velo is now active!');
  activateClient(context);
}

// 插件停用清理
export function deactivate() {
  return deactivateClient();
}