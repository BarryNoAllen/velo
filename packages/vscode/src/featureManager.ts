import * as path from 'node:path';
import * as vscode from 'vscode';
import { findProject, readManifest, writeManifest } from './scaffold';
import {
	FEATURE_OPTIONS,
	applyEntryFeatures,
	declaredFeatures,
	isRecord,
	resolveFeatureScope,
} from './featureList';

/**
 * 注册「接口管理」命令。
 * - 卡片目录：管理 `router.widgets.<卡片>.features`；
 * - 快应用页面目录 / 工程根：管理 manifest 顶层 `features`（package 同级），所有页面公用。
 */
export function registerFeatureManagerCommand(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('velo.manageFeatures', (uri?: vscode.Uri) => manageFeatures(uri))
	);
}

async function manageFeatures(uri?: vscode.Uri): Promise<void> {
	const project = findProject(uri);
	if (!project) {
		await vscode.window.showErrorMessage('未找到快应用工程（src/manifest.json）。请在工程内执行。');
		return;
	}
	const parsed = readManifest(project.manifestPath);
	if (!parsed) {
		await vscode.window.showErrorMessage(`manifest.json 解析失败：${project.manifestPath}`);
		return;
	}

	const folder = uri?.fsPath ?? project.sourceRoot;
	const scope = resolveFeatureScope(parsed.manifest, project.sourceRoot, folder);
	if (scope.kind === 'unmatched') {
		const relative = path.relative(project.sourceRoot, folder) || folder;
		await vscode.window.showErrorMessage(
			`卡片目录 '${relative}' 尚未在 manifest.json 的 router.widgets 中声明，请先运行「修复 manifest 路由配置」。`
		);
		return;
	}

	// 卡片写回 widgets 条目；快应用页面写回顶层 features
	const holder = scope.kind === 'widget' ? scope.container! : parsed.manifest;
	const target = scope.kind === 'widget' ? scope.key! : undefined;
	const entry = target
		? isRecord(holder[target])
			? holder[target]
			: (holder[target] = {})
		: holder;

	const declared = declaredFeatures(entry);
	const declaredSet = new Set(declared);
	const descriptions = new Map(FEATURE_OPTIONS.map(option => [option.name, option.description]));
	for (const name of declared) {
		if (!descriptions.has(name)) {
			descriptions.set(name, '已在 manifest.json 中声明');
		}
	}
	// 已声明的接口排在最前，其余按名称排序
	const ordered = [
		...declared.filter(name => descriptions.has(name)),
		...[...descriptions.keys()].filter(name => !declaredSet.has(name)).sort(),
	];
	const items = ordered.map(name => ({
		label: name,
		description: descriptions.get(name),
		picked: declaredSet.has(name),
	}));

	const isWidget = scope.kind === 'widget';
	const picked = await vscode.window.showQuickPick(items, {
		canPickMany: true,
		title: isWidget ? `接口管理 - 卡片 ${target}` : '接口管理 - 全局 features',
		placeHolder: isWidget
			? `勾选需要为卡片 '${target}' 声明的接口`
			: '勾选需要声明的接口；声明为全局，所有页面公用',
		matchOnDescription: true,
	});
	if (!picked) {
		return;
	}

	const selected = picked.map(item => item.label);
	const after = new Set(selected);
	const added = selected.filter(name => !declaredSet.has(name));
	const removed = declared.filter(name => !after.has(name));
	if (!added.length && !removed.length) {
		await vscode.window.showInformationMessage('接口声明未变化。');
		return;
	}

	applyEntryFeatures(entry, selected);
	writeManifest(project.manifestPath, parsed.manifest, parsed.indent);
	const parts: string[] = [];
	if (added.length) {
		parts.push(`新增 ${added.length}`);
	}
	if (removed.length) {
		parts.push(`移除 ${removed.length}`);
	}
	const scopeLabel = isWidget ? `卡片 '${target}'` : '全局接口声明（features）';
	await vscode.window.showInformationMessage(`已更新${scopeLabel}：${parts.join('，')}。`);
}
