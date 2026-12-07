import * as vscode from 'vscode';
import { createRequire } from 'node:module';
import * as path from 'node:path';

interface PrettierLike {
	format(text: string, options: Record<string, unknown>): string | Promise<string>;
	resolveConfig?(filePath: string, options?: Record<string, unknown>): Promise<Record<string, unknown> | null>;
}

interface TextFormattingOptions {
	tabSize: number;
	insertSpaces: boolean;
}

type RequireFunction = (id: string) => unknown;

/**
 * 使用项目自身安装的 Prettier（含 prettier-plugin-ux）格式化整个 `.ux` 文件。
 *
 * 快应用工程通常在项目内配置了 Prettier 与 `.ux` 插件，直接复用可以保证
 * 与 `prettier --write` 处理项目内文件的结果完全一致；项目未安装时返回
 * `undefined`，由语言服务内置的格式化作为兜底。
 */
export async function formatWithWorkspacePrettier(
	document: vscode.TextDocument,
	options: TextFormattingOptions
): Promise<string | undefined> {
	if (document.uri.scheme !== 'file') {
		return undefined;
	}
	const filePath = document.uri.fsPath;
	let requireFromProject: RequireFunction;
	try {
		// 以 .ux 所在目录为基准解析依赖，保证使用项目自己的 Prettier
		requireFromProject = createRequire(path.join(path.dirname(filePath), '__velo_format__.js'));
	} catch {
		return undefined;
	}

	let prettier: PrettierLike;
	let uxPlugin: unknown;
	try {
		prettier = requireFromProject('prettier') as PrettierLike;
		uxPlugin = requireFromProject('prettier-plugin-ux');
	} catch {
		return undefined;
	}
	if (!prettier || typeof prettier.format !== 'function') {
		return undefined;
	}

	let config: Record<string, unknown> = {};
	try {
		config = (prettier.resolveConfig ? await prettier.resolveConfig(filePath) : null) ?? {};
	} catch {
		config = {};
	}

	const formatOptions: Record<string, unknown> = {
		...config,
		filepath: filePath,
		plugins: [uxPlugin],
	};
	if (formatOptions.tabWidth === undefined) {
		formatOptions.tabWidth = options.tabSize;
	}
	if (formatOptions.useTabs === undefined) {
		formatOptions.useTabs = !options.insertSpaces;
	}
	if (formatOptions.endOfLine === undefined) {
		formatOptions.endOfLine = document.eol === vscode.EndOfLine.CRLF ? 'crlf' : 'lf';
	}

	try {
		const result = await prettier.format(document.getText(), formatOptions);
		return typeof result === 'string' && result.trim() ? result : undefined;
	} catch {
		return undefined;
	}
}

/** 用 Prettier 的结果生成覆盖整个文档的编辑 */
export function createPrettierEdit(document: vscode.TextDocument, text: string): vscode.TextEdit {
	const range = new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length));
	return vscode.TextEdit.replace(range, text);
}
