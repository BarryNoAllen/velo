import * as vscode from 'vscode';
import { findProject, readManifest, writeManifest } from './scaffold';
import { syncManifestRouter } from './routeSync';
import type { RouteSyncResult } from './routeSync';

/** 注册「修复 manifest 路由配置」命令 */
export function registerManifestRouterCommand(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.commands.registerCommand('velo.fixManifestRouter', (uri?: vscode.Uri) => fixManifestRouter(uri))
	);
}

function summaryText(result: RouteSyncResult): string {
	const parts: string[] = [];
	if (result.renamed.length) {
		parts.push(`更名 ${result.renamed.length}`);
	}
	if (result.added.length) {
		parts.push(`新增 ${result.added.length}`);
	}
	if (result.removed.length) {
		parts.push(`删除 ${result.removed.length}`);
	}
	if (result.updated.length) {
		parts.push(`修正 ${result.updated.length}`);
	}
	if (result.skipped.length) {
		parts.push(`跳过 ${result.skipped.length} 个草稿`);
	}
	return parts.length ? parts.join('，') : '配置已更新';
}

function detailText(result: RouteSyncResult): string {
	return [
		...result.renamed.map(rename => `~ ${rename.from} → ${rename.to}`),
		...result.added.map(key => `+ ${key}`),
		...result.removed.map(key => `- ${key}`),
		...result.updated.map(key => `* ${key}`),
		...result.skipped.map(key => `· ${key}（草稿，已跳过）`),
	].join('\n');
}

async function fixManifestRouter(uri?: vscode.Uri): Promise<void> {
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
	const before = JSON.stringify(parsed.manifest);
	const draftSuffix = vscode.workspace.getConfiguration('velo').get<string>('manifest.draftSuffix', '_');
	const result = syncManifestRouter(parsed.manifest, project.sourceRoot, typeof draftSuffix === 'string' ? draftSuffix : '_');
	if (JSON.stringify(parsed.manifest) === before) {
		await vscode.window.showInformationMessage('manifest.json 路由配置已是最新。');
		return;
	}

	writeManifest(project.manifestPath, parsed.manifest, parsed.indent);
	const summary = summaryText(result);
	const detail = detailText(result);
	const message = result.warnings.length
		? `已修复 manifest.json 路由配置：${summary}。${result.warnings.join(' ')}`
		: `已修复 manifest.json 路由配置：${summary}。`;
	const choice = result.warnings.length
		? await vscode.window.showWarningMessage(message, '查看变更')
		: await vscode.window.showInformationMessage(message, '查看变更');
	if (choice) {
		await vscode.window.showInformationMessage(detail || summary, { modal: true });
	}
}
