import type { LanguageServicePlugin } from '@volar/language-service';
import type { AttributeData } from './data';
import { commonData, componentMap } from './data';
import { isInsideExpression, parseTemplateTags } from './templateText';
import { MarkupKind } from 'vscode-languageserver-types';

/** 结构性 / 通用属性的说明；其余属性优先取组件或公共数据里的定义 */
const STRUCTURAL_DOCS: Record<string, string> = {
	id: '组件唯一标识，可通过 `$element` 获取。',
	style: '内联样式，例如 `color: #000;`。',
	slot: '将内容插入父组件指定名称的插槽。',
	if: '条件渲染，值为布尔表达式或 `{{ }}` 绑定。',
	elif: '与 `if` 配合的否则如果分支。',
	else: '与 `if` 配合的否则分支。',
	for: '列表渲染，例如 `for="{{ list }}"`。',
	show: '是否显示，隐藏时保留占位。',
	ref: '引用名称。',
	key: '列表项的唯一标识。',
};

/**
 * 模板属性 hover：展示类型、可选值、默认值、是否必填与说明。
 * 覆盖内置组件、厂商私有组件以及公共属性。
 */
export function createAttributeHoverPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-attribute-hover',
		capabilities: {
			hoverProvider: true,
		},
		create() {
			return {
				provideHover(document, position) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const offset = document.offsetAt(position);
					// 表达式内部交给脚本服务处理
					if (isInsideExpression(text, offset)) {
						return undefined;
					}

					const tag = parseTemplateTags(text).find(
						item => !item.closing && item.start < offset && offset <= item.end
					);
					if (!tag) {
						return undefined;
					}
					const attribute = tag.attributes.find(item => {
						const end = item.valueEnd ?? item.end;
						return offset >= item.start && offset <= end;
					});
					if (!attribute) {
						return undefined;
					}

					const lower = attribute.name.toLowerCase();
					// class 由 classStyle 插件展示实际样式规则
					if (lower === 'class') {
						return undefined;
					}

					const component = componentMap.get(tag.name.toLowerCase());
					const specific = findAttribute(component?.attributes, lower);
					const common = findAttribute(commonData.attributes, lower);
					const data = specific ?? common;
					const structural = data ? undefined : STRUCTURAL_DOCS[lower];
					if (!data && !structural) {
						return undefined;
					}

					const lines = [`### \`${attribute.name}\``];
					if (data?.description) {
						lines.push('', data.description);
					} else if (structural) {
						lines.push('', structural);
					}

					const meta: string[] = [];
					if (data?.type) {
						meta.push(`- 类型：\`${data.type}\``);
					}
					if (data?.values?.length) {
						meta.push(`- 可选值：${data.values.map(value => `\`${value}\``).join(' | ')}`);
					}
					if (data?.default !== undefined) {
						meta.push(`- 默认值：\`${data.default}\``);
					}
					if (data?.required) {
						meta.push('- 必填：是');
					}
					if (meta.length) {
						lines.push('', ...meta);
					}
					if (specific) {
						lines.push('', `适用组件：\`<${tag.name}>\``);
					} else if (data) {
						lines.push('', '适用于所有组件。');
					}

					const rangeStart = offset <= attribute.end ? attribute.start : attribute.valueStart ?? attribute.start;
					const rangeEnd = offset <= attribute.end ? attribute.end : attribute.valueEnd ?? attribute.end;
					return {
						contents: { kind: MarkupKind.Markdown, value: lines.join('\n') },
						range: {
							start: document.positionAt(rangeStart),
							end: document.positionAt(rangeEnd),
						},
					};
				},
			};
		},
	};
}

function findAttribute(attributes: AttributeData[] | undefined, lower: string): AttributeData | undefined {
	return attributes?.find(item => item.name.toLowerCase() === lower);
}
