import type { LanguageServicePlugin } from '@volar/language-service';

/**
 * 模板内容位于 `<template>` 区块内，HTML 格式化默认从 0 缩进开始，
 * 会把根节点顶格。这里把模板区块的初始缩进提升一层，保证格式化后
 * 根节点与子节点都相对 `<template>` 缩进。
 */
export function createTemplateFormatPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-template-format',
		capabilities: {
			// 只有声明该能力，服务端才会向客户端注册文档格式化，否则 VS Code
			// 会认为 .ux 没有可用的格式化程序并跳转扩展商店
			documentFormattingProvider: true,
		},
		create() {
			return {
				resolveEmbeddedCodeFormattingOptions(sourceScript, embeddedCode, options) {
					if (
						sourceScript.languageId === 'quickapp'
						&& embeddedCode.languageId === 'html'
					) {
						return { ...options, initialIndentLevel: options.initialIndentLevel + 1 };
					}
					return options;
				},
			};
		},
	};
}
