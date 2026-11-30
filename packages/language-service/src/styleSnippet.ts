import type { StyleData } from './data';

/**
 * 生成样式属性补全的插入文本。
 * 多枚举值的样式自动填入默认值并选中，同时列出全部可选值，
 * 例如 flex-direction → `flex-direction: ${1|row,row-reverse,column,column-reverse|};`
 */
export function buildPropertySnippet(style: StyleData): string {
	const values = style.values ?? [];
	if (values.length > 1) {
		const ordered =
			style.default && values.includes(style.default)
				? [style.default, ...values.filter(value => value !== style.default)]
				: values;
		return `${style.name}: \${1|${ordered.join(',')}|};`;
	}
	return `${style.name}: $1;`;
}
