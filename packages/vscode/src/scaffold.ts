import * as vscode from 'vscode';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { normalizeJson } from './jsonc';

interface ProjectInfo {
	/** `manifest.json` 所在目录，即源码根目录（通常是 src） */
	sourceRoot: string;
	manifestPath: string;
}

const PROJECT_NAME = '快应用工程';
const PAGE_NAME = '页面';
const CARD_NAME = '卡片';
const COMPONENT_NAME = '组件';

/** 注册资源管理器右键菜单中的创建命令 */
export function registerScaffoldCommands(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('velo.createProject', (uri?: vscode.Uri) => createProject(uri)),
		vscode.commands.registerCommand('velo.createPage', (uri?: vscode.Uri) => createPage(uri)),
		vscode.commands.registerCommand('velo.createCard', (uri?: vscode.Uri) => createCard(uri)),
		vscode.commands.registerCommand('velo.createComponent', (uri?: vscode.Uri) => createComponent(uri))
	);
}

async function createProject(uri?: vscode.Uri): Promise<void> {
	const base = resolveFolder(uri);
	if (!base) {
		await vscode.window.showErrorMessage('请先打开一个文件夹，再创建快应用工程。');
		return;
	}
	const name = await promptName(PROJECT_NAME);
	if (!name) {
		return;
	}
	const projectDir = path.join(base, name);
	if (fs.existsSync(projectDir)) {
		const stat = fs.statSync(projectDir);
		if (!stat.isDirectory() || fs.readdirSync(projectDir).length > 0) {
			await vscode.window.showErrorMessage(`目录已存在且不为空：${projectDir}`);
			return;
		}
	}
	const sourceRoot = path.join(projectDir, 'src');
	const pageDir = path.join(sourceRoot, 'pages', 'index');
	writeFile(path.join(sourceRoot, 'manifest.json'), projectManifest(name, packageName(name)));
	writeFile(path.join(sourceRoot, 'app.ux'), appTemplate());
	writeFile(path.join(pageDir, 'index.ux'), pageTemplate(name));
	// 1x1 透明 PNG，避免 manifest 的 icon 指向不存在的文件
	writeFile(path.join(sourceRoot, 'Common', 'logo.png'), Buffer.from(
		'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
		'base64'
	));
	await openFile(path.join(pageDir, 'index.ux'));
}

async function createPage(uri?: vscode.Uri): Promise<void> {
	const project = findProject(uri);
	if (!project) {
		await vscode.window.showErrorMessage('未找到快应用工程（src/manifest.json）。请先创建工程或在工程内操作。');
		return;
	}
	const name = await promptName(PAGE_NAME);
	if (!name) {
		return;
	}
	const file = path.join(project.sourceRoot, 'pages', name, 'index.ux');
	if (fs.existsSync(file)) {
		await vscode.window.showErrorMessage(`页面已存在：${file}`);
		return;
	}
	writeFile(file, pageTemplate(name));
	await updateManifest(project.manifestPath, manifest => {
		manifest.router ??= {};
		manifest.router.pages ??= {};
		manifest.router.pages[`pages/${name}`] = { component: 'index' };
		if (!manifest.router.entry) {
			manifest.router.entry = `pages/${name}`;
		}
	});
	await openFile(file);
}

async function createCard(uri?: vscode.Uri): Promise<void> {
	const project = findProject(uri);
	if (!project) {
		await vscode.window.showErrorMessage('未找到快应用工程（src/manifest.json）。请先创建工程或在工程内操作。');
		return;
	}
	const name = await promptName(CARD_NAME);
	if (!name) {
		return;
	}
	const file = path.join(project.sourceRoot, 'cards', name, 'index.ux');
	if (fs.existsSync(file)) {
		await vscode.window.showErrorMessage(`卡片已存在：${file}`);
		return;
	}
	writeFile(file, cardTemplate(name));
	await updateManifest(project.manifestPath, manifest => {
		manifest.router ??= {};
		manifest.router.widgets ??= {};
		manifest.router.widgets[`cards/${name}`] = {
			name,
			description: `${name} 卡片`,
			component: 'index',
			minCardPlatformVersion: 2000,
			path: `/cards/${name}`,
			sizes: ['2x2', '4x2'],
			deviceTypeList: ['phone'],
		};
	});
	await openFile(file);
}

async function createComponent(uri?: vscode.Uri): Promise<void> {
	const project = findProject(uri);
	if (!project) {
		await vscode.window.showErrorMessage('未找到快应用工程（src/manifest.json）。请先创建工程或在工程内操作。');
		return;
	}
	const name = await promptName(COMPONENT_NAME);
	if (!name) {
		return;
	}
	const file = path.join(project.sourceRoot, 'components', `${name}.ux`);
	if (fs.existsSync(file)) {
		await vscode.window.showErrorMessage(`组件已存在：${file}`);
		return;
	}
	writeFile(file, componentTemplate(name));
	await openFile(file);
}

/** 从右键目标向上查找最近的 `src/manifest.json` 或 `manifest.json` */
export function findProject(uri?: vscode.Uri): ProjectInfo | undefined {
	let dir = resolveFolder(uri);
	if (!dir) {
		return undefined;
	}
	while (true) {
		for (const manifestPath of [
			path.join(dir, 'src', 'manifest.json'),
			path.join(dir, 'manifest.json'),
		]) {
			if (fs.existsSync(manifestPath)) {
				return { sourceRoot: path.dirname(manifestPath), manifestPath };
			}
		}
		const parent = path.dirname(dir);
		if (parent === dir) {
			return undefined;
		}
		dir = parent;
	}
}

/** 右键目标或工作区根目录对应的文件夹 */
function resolveFolder(uri?: vscode.Uri): string | undefined {
	if (uri) {
		try {
			const stat = fs.statSync(uri.fsPath);
			return stat.isDirectory() ? uri.fsPath : path.dirname(uri.fsPath);
		} catch {
			// URI 可能不是本地文件，退回工作区
		}
	}
	return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

async function promptName(kind: string): Promise<string | undefined> {
	const value = await vscode.window.showInputBox({
		title: `创建${kind}`,
		prompt: `请输入${kind}名称（字母、数字、下划线或短横线）`,
		validateInput: input => {
			const trimmed = input.trim();
			if (!trimmed) {
				return `请输入${kind}名称`;
			}
			if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) {
				return '名称只能包含字母、数字、下划线和短横线';
			}
			return undefined;
		},
	});
	return value?.trim() || undefined;
}

function writeFile(file: string, content: string | Buffer): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, content);
}

/** 读取 manifest；解析失败返回 undefined。indent 用于回写时保持原有缩进 */
export function readManifest(
	manifestPath: string
): { manifest: Record<string, any>; indent: string } | undefined {
	const text = fs.readFileSync(manifestPath, 'utf8');
	try {
		return {
			manifest: JSON.parse(normalizeJson(text.replace(/^\uFEFF/, ''))),
			indent: /\n([ \t]+)"/.exec(text)?.[1] ?? '  ',
		};
	} catch {
		return undefined;
	}
}

export function writeManifest(manifestPath: string, manifest: Record<string, any>, indent: string): void {
	fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, indent) + '\n');
}

async function updateManifest(
	manifestPath: string,
	mutate: (manifest: Record<string, any>) => void
): Promise<void> {
	const parsed = readManifest(manifestPath);
	if (!parsed) {
		await vscode.window.showWarningMessage(
			`manifest.json 解析失败，已创建文件但未更新路由配置：${manifestPath}`
		);
		return;
	}
	mutate(parsed.manifest);
	writeManifest(manifestPath, parsed.manifest, parsed.indent);
}

async function openFile(file: string): Promise<void> {
	const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
	await vscode.window.showTextDocument(document);
}

function packageName(name: string): string {
	const ascii = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
	return `com.example.${ascii || 'demo'}`;
}

function projectManifest(name: string, pkg: string): string {
	return JSON.stringify(
		{
			package: pkg,
			name,
			versionName: '1.0.0',
			versionCode: 1,
			minPlatformVersion: 1070,
			icon: '/Common/logo.png',
			features: [],
			config: { designWidth: 750 },
			router: {
				entry: 'pages/index',
				pages: {
					'pages/index': { component: 'index' },
				},
			},
			display: {
				titleBarBackgroundColor: '#ffffff',
				titleBarTextColor: '#000000',
				menu: false,
			},
		},
		null,
		'\t'
	) + '\n';
}

function appTemplate(): string {
	return [
		'<script>',
		'export default {',
		'  onCreate() {},',
		'  onDestroy() {},',
		'};',
		'</script>',
		'',
	].join('\n');
}

function pageTemplate(title: string): string {
	return [
		'<template>',
		'  <div class="page">',
		`    <text class="title">${title}</text>`,
		'  </div>',
		'</template>',
		'',
		'<style>',
		'.page {',
		'  flex: 1;',
		'  flex-direction: column;',
		'  justify-content: center;',
		'  align-items: center;',
		'}',
		'',
		'.title {',
		'  font-size: 32px;',
		'}',
		'</style>',
		'',
		'<script>',
		'export default {',
		'  data: {},',
		'  onInit() {},',
		'};',
		'</script>',
		'',
	].join('\n');
}

function cardTemplate(title: string): string {
	return [
		'<template>',
		'  <div class="card">',
		`    <text class="card-title">${title}</text>`,
		'  </div>',
		'</template>',
		'',
		'<style>',
		'.card {',
		'  flex: 1;',
		'  flex-direction: column;',
		'  padding: 16px;',
		'  background-color: #ffffff;',
		'}',
		'',
		'.card-title {',
		'  font-size: 28px;',
		'}',
		'</style>',
		'',
		'<script>',
		'export default {',
		'  data: {},',
		'  onInit() {},',
		'};',
		'</script>',
		'',
	].join('\n');
}

function componentTemplate(title: string): string {
	return [
		'<template>',
		'  <div class="component">',
		`    <text>${title}</text>`,
		'  </div>',
		'</template>',
		'',
		'<style>',
		'.component {',
		'  flex-direction: column;',
		'}',
		'</style>',
		'',
		'<script>',
		'export default {',
		'  props: {},',
		'  data: {},',
		'};',
		'</script>',
		'',
	].join('\n');
}
