import * as vscode from 'vscode';
import {
	LanguageClient,
	type LanguageClientOptions,
	type ServerOptions,
	TransportKind,
} from 'vscode-languageclient/node';
import { dedupeQuickAppCompletions, dropWordCompletions, restrictObjectParamCompletions, type CompletionLike } from './completionDedupe';
import { collapseScriptBlankLines } from './formatBlankLines';
import { createPrettierEdit, formatWithWorkspacePrettier } from './prettierFormat';
import { getConfiguredPatterns, loadCustomData, resolveTsdk, toWatchPattern } from './customData';
import { registerScaffoldCommands } from './scaffold';
import { registerManifestRouterCommand } from './manifestRouter';
import { registerFeatureManagerCommand } from './featureManager';

let client: LanguageClient | undefined;
/** 厂商私有数据文件的监听器，配置变化时重建 */
let customDataWatchers: vscode.Disposable[] = [];
let customDataTimer: ReturnType<typeof setTimeout> | undefined;
let output: vscode.OutputChannel | undefined;

function logCustomData(message: string): void {
	output?.appendLine(`[customData] ${message}`);
}

/** 汇总已加载配置中的组件名，便于确认厂商组件是否真正生效 */
function describeComponents(configs: unknown[]): string {
	const names: string[] = [];
	for (const config of configs) {
		const components = (config as { components?: unknown } | undefined)?.components;
		if (!Array.isArray(components)) {
			continue;
		}
		for (const component of components) {
			const name = (component as { name?: unknown } | undefined)?.name;
			if (typeof name === 'string') {
				names.push(name);
			}
		}
	}
	return names.length ? names.join('、') : '无';
}

/**
 * 在 `<script>` 的 import 语句中主动拉起补全，避免依赖
 * `editor.quickSuggestions` 等客户端设置。
 */
function triggerImportSuggestions(event: vscode.TextDocumentChangeEvent): void {
	if (event.document.languageId !== 'quickapp' || event.contentChanges.length !== 1) {
		return;
	}
	const editor = vscode.window.activeTextEditor;
	if (!editor || editor.document !== event.document) {
		return;
	}
	const change = event.contentChanges[0];
	if (!change.text || /[\r\n]/.test(change.text)) {
		return;
	}
	const position = editor.selection.active;
	const textBefore = event.document.getText(new vscode.Range(new vscode.Position(0, 0), position));
	const scriptOpen = textBefore.lastIndexOf('<script');
	if (scriptOpen < 0 || textBefore.lastIndexOf('</script') > scriptOpen) {
		return;
	}
	const line = event.document.lineAt(position.line).text.slice(0, position.character);
	if (!/^[ \t]*import(?:[ \t]+[A-Za-z_$][\w$]*)?(?:[ \t]+from)?[ \t]*$/.test(line)) {
		return;
	}
	// 延后一拍，确保语言客户端已把 didChange 发送给服务端
	setTimeout(() => {
		void vscode.commands.executeCommand('editor.action.triggerSuggest');
	}, 30);
}

/** 光标是否位于 `<template>` 区块内（进入 script / style 后不再算） */
function isInTemplate(document: vscode.TextDocument, position: vscode.Position): boolean {
	const before = document.getText(new vscode.Range(new vscode.Position(0, 0), position));
	const template = before.lastIndexOf('<template');
	if (template < 0) {
		return false;
	}
	return template > before.lastIndexOf('<script') && template > before.lastIndexOf('<style');
}

/** 光标是否位于模板中空的属性值引号内，例如 `<div overflow="|"` */
function isInsideEmptyAttributeValue(document: vscode.TextDocument, position: vscode.Position): boolean {
	const line = document.lineAt(position.line).text;
	const before = line.slice(0, position.character);
	const after = line.slice(position.character);
	if (!/^["']/.test(after)) {
		return false;
	}
	return /<[a-zA-Z][\w-]*\b[^<>]*=["']$/.test(before);
}

function scheduleSuggest(): void {
	setTimeout(() => {
		void vscode.commands.executeCommand('editor.action.triggerSuggest');
	}, 30);
}

/**
 * 模板里补齐花括号：`{` 后跟一个 `}`、`{{` 后跟 `}}`。
 * 编辑器在 HTML 文本节点里不会自动闭合 `{`，因此由扩展在光标稳定后处理。
 */
function ensureTemplateBraces(editor: vscode.TextEditor): void {
	const position = editor.selection.active;
	const line = editor.document.lineAt(position.line).text;
	const before = line.slice(0, position.character);
	const after = line.slice(position.character);
	if (!before.endsWith('{') || !isInTemplate(editor.document, position)) {
		return;
	}
	const closing = before.endsWith('{{') ? '}}' : '}';
	if (after.startsWith(closing)) {
		if (closing === '}}') {
			scheduleSuggest();
		}
		return;
	}
	// 只有一个 `}` 时扩成 `}}`；否则在光标处插入
	const range = closing === '}}' && after.startsWith('}')
		? new vscode.Range(position, position.translate(0, 1))
		: new vscode.Range(position, position);
	void editor.edit(edit => {
		edit.replace(range, closing);
	}).then(applied => {
		if (!applied) {
			return;
		}
		editor.selection = new vscode.Selection(position, position);
		if (closing === '}}') {
			scheduleSuggest();
		}
	});
}

/**
 * 在模板属性值引号内主动拉起补全：输入 `="` / `='` 后立即提示
 * 枚举 / 布尔 / 样式等取值，不依赖客户端的触发字符设置。
 */
function triggerAttributeValueSuggestions(event: vscode.TextDocumentChangeEvent): void {
	if (event.document.languageId !== 'quickapp') {
		return;
	}
	const editor = vscode.window.activeTextEditor;
	if (!editor || editor.document !== event.document) {
		return;
	}
	// 自动闭合引号时 change.text 可能是 `""`；属性名补全会一次性插入 `overflow=""`
	const insertedQuote = event.contentChanges.some(
		change => /^(["'])\1?$/.test(change.text) || /=\s*(["'])\1$/.test(change.text)
	);
	if (!insertedQuote || !isInsideEmptyAttributeValue(event.document, editor.selection.active)) {
		return;
	}
	scheduleSuggest();
}

/**
 * 光标移入空的属性值引号（例如补全插入 `overflow=""` 后）时也主动提示，
 * 否则用户需要手动按 Ctrl+Space 才能看到枚举值。
 */
function triggerAttributeValueSuggestionsOnSelection(event: vscode.TextEditorSelectionChangeEvent): void {
	const editor = event.textEditor;
	if (editor.document.languageId !== 'quickapp' || !editor.selection.isEmpty) {
		return;
	}
	const position = editor.selection.active;
	// 光标位于 `{` / `{{` 之后（包括粘贴、补全插入等非逐字输入）时补齐闭合并提示表达式字段
	const beforeCursor = editor.document.lineAt(position.line).text.slice(0, position.character);
	if (beforeCursor.endsWith('{') && isInTemplate(editor.document, position)) {
		setTimeout(() => {
			if (vscode.window.activeTextEditor === editor && editor.selection.isEmpty) {
				ensureTemplateBraces(editor);
			}
		}, 30);
		return;
	}
	if (!isInsideEmptyAttributeValue(editor.document, position)) {
		return;
	}
	setTimeout(() => {
		if (
			vscode.window.activeTextEditor === editor
			&& isInsideEmptyAttributeValue(editor.document, editor.selection.active)
		) {
			void vscode.commands.executeCommand('editor.action.triggerSuggest');
		}
	}, 30);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
	output = vscode.window.createOutputChannel('Velo 快应用');
	context.subscriptions.push(output);
	logCustomData(`扩展已激活，版本 ${context.extension.packageJSON.version}`);
	const folders = vscode.workspace.workspaceFolders;
	logCustomData(
		folders?.length ? `工作区：${folders.map(folder => folder.uri.fsPath).join('、')}` : '未打开工作区文件夹'
	);
	const customData = await loadCustomData(logCustomData);
	logCustomData(`已识别的厂商组件：${describeComponents(customData)}`);
	// 服务端由构建脚本打包到 dist/server.js，无需安装 node_modules
	const serverModule = vscode.Uri.joinPath(context.extensionUri, 'dist', 'server.js').fsPath;

	const serverOptions: ServerOptions = {
		run: { module: serverModule, transport: TransportKind.ipc },
		debug: {
			module: serverModule,
			transport: TransportKind.ipc,
			options: { execArgv: ['--nolazy', '--inspect=6010'] },
		},
	};

	const clientOptions: LanguageClientOptions = {
		documentSelector: [{ language: 'quickapp', scheme: 'file' }],
		synchronize: {
			fileEvents: vscode.workspace.createFileSystemWatcher('**/*.ux'),
			configurationSection: 'velo',
		},
		initializationOptions: {
			typescript: {
				tsdk: await resolveTsdk(),
			},
			velo: {
				customData,
			},
		},
		middleware: {
			provideCompletionItem: async (document, position, context, token, next) => {
				const result = await next(document, position, context, token);
				if (!result) {
					return result;
				}
				// 先去掉同名的 TypeScript 兜底项，再移除 abc 图标单词补全，保证快应用项排在最前；
				// 对象参数位置进一步只保留快应用项，隐藏 TypeScript 的 DOM 全局噪音
				const normalize = <T extends CompletionLike>(items: T[]) =>
					restrictObjectParamCompletions(dropWordCompletions(dedupeQuickAppCompletions(items)));
				if (Array.isArray(result)) {
					return normalize(result);
				}
				result.items = normalize(result.items);
				return result;
			},
			provideDocumentFormattingEdits: async (document, options, token, next) => {
				// 项目内安装了 Prettier + prettier-plugin-ux 时优先复用，结果与
				// `prettier --write` 完全一致；否则回退到语言服务内置格式化
				const prettierText = await formatWithWorkspacePrettier(document, options);
				if (prettierText !== undefined) {
					return [createPrettierEdit(document, prettierText)];
				}
				const edits = await next(document, options, token);
				if (!edits?.length) {
					return edits;
				}
				// TypeScript 格式化不会删除连续空行，这里对格式化结果做后处理
				return edits.map(edit => {
					const newText = collapseScriptBlankLines(edit.newText);
					return newText === edit.newText ? edit : { ...edit, newText };
				});
			},
		},
	};

	client = new LanguageClient('velo-quickapp', 'Velo 快应用语言服务', serverOptions, clientOptions);
	context.subscriptions.push(client);

	registerScaffoldCommands(context);
	registerManifestRouterCommand(context);
	registerFeatureManagerCommand(context);
	context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(triggerImportSuggestions));
	context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(triggerAttributeValueSuggestions));
	context.subscriptions.push(
		vscode.window.onDidChangeTextEditorSelection(triggerAttributeValueSuggestionsOnSelection)
	);
	context.subscriptions.push(
		vscode.commands.registerCommand('velo.reloadCustomData', async () => {
			const configs = await loadCustomData(logCustomData);
			logCustomData(`已识别的厂商组件：${describeComponents(configs)}`);
			client?.sendNotification('velo/updateCustomData', { configs });
			logCustomData(`已推送 ${configs.length} 份配置到语言服务`);
			void vscode.window.showInformationMessage(
				`Velo: 已重新加载 ${configs.length} 份自定义数据，详情见输出面板「Velo 快应用」。`
			);
		})
	);

	await client.start();

	setupCustomDataWatchers(context);
	context.subscriptions.push(
		vscode.workspace.onDidChangeConfiguration(event => {
			if (event.affectsConfiguration('velo.customData')) {
				setupCustomDataWatchers(context);
				scheduleCustomDataReload();
			}
		})
	);
}

export function deactivate(): Promise<void> | undefined {
	if (customDataTimer) {
		clearTimeout(customDataTimer);
		customDataTimer = undefined;
	}
	for (const watcher of customDataWatchers) {
		watcher.dispose();
	}
	customDataWatchers = [];
	return client?.stop();
}

/** 监听约定目录 / *.velo.json 与 `velo.customData` 中的 glob，变更后推送语言服务 */
function setupCustomDataWatchers(context: vscode.ExtensionContext): void {
	for (const watcher of customDataWatchers) {
		watcher.dispose();
	}
	customDataWatchers = [];
	const patterns = [
		'**/{*.velo.json,*.velo,.velo,.velo/**}',
		...getConfiguredPatterns().map(pattern => toWatchPattern(pattern)),
	];
	for (const pattern of patterns) {
		const watcher = vscode.workspace.createFileSystemWatcher(pattern);
		watcher.onDidChange(scheduleCustomDataReload);
		watcher.onDidCreate(scheduleCustomDataReload);
		watcher.onDidDelete(scheduleCustomDataReload);
		customDataWatchers.push(watcher);
		context.subscriptions.push(watcher);
	}
}

/** 防抖后重新加载并通知语言服务热更新 */
function scheduleCustomDataReload(): void {
	if (customDataTimer) {
		clearTimeout(customDataTimer);
	}
	customDataTimer = setTimeout(() => {
		customDataTimer = undefined;
		void loadCustomData(logCustomData).then(configs => {
			client?.sendNotification('velo/updateCustomData', { configs });
		});
	}, 300);
}
