import {
	createConnection,
	createServer,
	createSimpleProject,
	createTypeScriptProject,
	loadTsdkByPath,
} from '@volar/language-server/node';
import type { InitializeParams, LanguageServicePlugin } from '@volar/language-server/node';
import { createUxLanguagePlugin } from '@velo/language-core';
import {
	createQuickAppCssDataProvider,
	createQuickAppHtmlDataProvider,
	createQuickAppServicePlugins,
	isDiagnosticEnabled,
	updateDiagnosticSettings,
	withCssPropertyDefaults,
	withTagAutoClose,
	updateCustomData,
} from '@velo/language-service';
import type * as ts from 'typescript';
import { create as createCssService } from 'volar-service-css';
import { create as createHtmlService } from 'volar-service-html';
import { create as createTypeScriptService } from 'volar-service-typescript';

const connection = createConnection();
const server = createServer(connection);

connection.listen();

// 厂商私有扩展数据热更新：客户端解析配置文件后推送结果，刷新已打开文档的诊断。
// LSP 通知的 params 必须是对象：数组会被当作位置参数拆开。
connection.onNotification('velo/updateCustomData', (message: { configs?: unknown }) => {
	const configs = Array.isArray(message?.configs) ? message.configs : [];
	updateCustomData(configs);
	try {
		void Promise.resolve(server.languageFeatures.requestRefresh(true)).catch(() => undefined);
	} catch {
		// 初始化尚未完成时忽略
	}
});

connection.onInitialize((params) => {
	// 启动时的厂商私有数据随初始化参数传入，保证首个补全请求即可用
	const vendorConfigs = (params.initializationOptions as { velo?: { customData?: unknown } } | undefined)
		?.velo?.customData;
	updateCustomData(Array.isArray(vendorConfigs) ? vendorConfigs : []);
	void refreshSettings();
	const tsdk = loadTsdk(params);
	const languagePlugins = [createUxLanguagePlugin()];
	const servicePlugins: LanguageServicePlugin[] = [
		// 使用快应用自有数据（组件、属性、事件、样式），不引入 HTML/CSS 的 MDN 数据
		withTagAutoClose(
			createHtmlService({
				useDefaultDataProvider: false,
				getCustomData: () => [createQuickAppHtmlDataProvider()],
				// 资源路径补全交由快应用插件处理，关闭 HTML 自带的路径补全以消除无关目录噪音
				getDocumentContext: () => ({ resolveReference: () => undefined }),
			})
		),
		withCssPropertyDefaults(
			createCssService({
				useDefaultDataProvider: false,
				getCustomData: () => [createQuickAppCssDataProvider()],
				// 组件私有样式尚未补全时关闭未知属性/at-rule 校验，避免误报
				getLanguageSettings: () => ({
					validate: isDiagnosticEnabled('style'),
					lint: {
						unknownProperties: 'ignore',
						unknownAtRules: 'ignore',
					},
				}),
			})
		),
		...createQuickAppServicePlugins(),
	];

	if (!tsdk) {
		// 未加载到 TypeScript 时降级：template / style 能力仍可用
		connection.console.warn(
			'No TypeScript runtime found. Please set "typescript.tsdk" to enable script language features.',
		);
		return server.initialize(params, createSimpleProject(languagePlugins), servicePlugins);
	}

	servicePlugins.unshift(...createTypeScriptService(tsdk.typescript));

	// 快应用脚本插件需要排在 TypeScript 之前：Volar 的签名提示 / hover 只取第一个有结果的插件。
	// `$element('id').scrollTo(...)` 等方法与 DOM 同名，全局方法需要展示快应用文档而不是 DOM 文档。
	for (const name of ['velo-quickapp-global-api', 'velo-quickapp-script-api', 'velo-quickapp-module-api']) {
		const index = servicePlugins.findIndex(plugin => plugin.name === name);
		if (index > 0) {
			servicePlugins.unshift(...servicePlugins.splice(index, 1));
		}
	}

	return server.initialize(
		params,
		// 与 Volar 的 Vue 服务一致：按 tsconfig / 推断项目创建 TypeScript 语言服务
		createTypeScriptProject(tsdk.typescript, tsdk.diagnosticMessages, ({ projectHost }) => {
			// `ThisType` 需要 noImplicitThis 才能生效，否则组件方法里的 `this` 会退化为 any。
			// 用户显式配置时保持其选择，未配置时默认开启。
			const getCompilationSettings = projectHost.getCompilationSettings.bind(projectHost);
			projectHost.getCompilationSettings = () => {
				const options = getCompilationSettings();
				return options.noImplicitThis === undefined ? { ...options, noImplicitThis: true } : options;
			};
			return {
				languagePlugins,
			};
		}),
		servicePlugins,
	);
});

connection.onInitialized(() => {
	server.initialized();
});

// 通过 Volar 的配置回调注册：直接监听 connection 会被 Volar 内部的同方法处理器覆盖
server.configurations.onDidChange(async () => {
	await refreshSettings();
	// 配置变化后主动刷新诊断，避免客户端继续展示旧的诊断结果
	await server.languageFeatures.requestRefresh(false);
});

connection.onShutdown(() => {
	server.shutdown();
});

/** 读取客户端 `velo.diagnostics` 配置；缺失时保持默认全开 */
async function refreshSettings(): Promise<void> {
	try {
		const settings = await connection.workspace.getConfiguration('velo.diagnostics');
		updateDiagnosticSettings(settings);
	} catch {
		updateDiagnosticSettings(undefined);
	}
}

/**
 * 从客户端传入的 tsdk 路径加载 TypeScript（通常是 VS Code 内置的 TypeScript）。
 * TypeScript 不打包进服务端，以减小扩展体积。
 */
function loadTsdk(
	params: InitializeParams,
): { typescript: typeof ts; diagnosticMessages: ts.MapLike<string> | undefined } | undefined {
	const initializationOptions = params.initializationOptions as
		| { typescript?: { tsdk?: string } }
		| undefined;
	const tsdkPath = initializationOptions?.typescript?.tsdk;

	if (!tsdkPath) {
		return undefined;
	}

	try {
		return loadTsdkByPath(tsdkPath, params.locale);
	} catch (error) {
		connection.console.error(`Failed to load TypeScript from "${tsdkPath}": ${String(error)}`);
		return undefined;
	}
}
