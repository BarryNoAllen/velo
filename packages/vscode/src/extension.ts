import * as vscode from 'vscode';
import {
	LanguageClient,
	type LanguageClientOptions,
	type ServerOptions,
	TransportKind,
} from 'vscode-languageclient/node';

let client: LanguageClient | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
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
		},
	};

	client = new LanguageClient('velo-quickapp', 'Velo 快应用语言服务', serverOptions, clientOptions);
	context.subscriptions.push(client);

	await client.start();
}

export function deactivate(): Promise<void> | undefined {
	return client?.stop();
}

/**
 * 定位 TypeScript 的 lib 目录：
 * 1. 用户配置的 `typescript.tsdk`
 * 2. VS Code 内置的 TypeScript（<appRoot>/extensions/node_modules/typescript/lib）
 */
async function resolveTsdk(): Promise<string | undefined> {
	const configured = vscode.workspace.getConfiguration('typescript').get<string>('tsdk');
	if (configured) {
		return configured;
	}

	const bundled = vscode.Uri.joinPath(
		vscode.Uri.file(vscode.env.appRoot),
		'extensions',
		'node_modules',
		'typescript',
		'lib',
	);
	try {
		await vscode.workspace.fs.stat(vscode.Uri.joinPath(bundled, 'typescript.js'));
		return bundled.fsPath;
	} catch {
		return undefined;
	}
}
