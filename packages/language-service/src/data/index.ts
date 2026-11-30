export * from './types';
export { commonData } from './common';
export { components, componentMap } from './components';

import { componentMap } from './components';
import type { ComponentData, StyleData } from './types';

/** 组件支持的私有样式，包含通过 extends 继承的样式（同名时子组件优先） */
export function getComponentStyles(component: ComponentData | undefined): StyleData[] {
	if (!component) {
		return [];
	}
	const styles = [...(component.styles ?? [])];
	const parent = component.extends ? componentMap.get(component.extends) : undefined;
	for (const style of getComponentStyles(parent)) {
		if (!styles.some(item => item.name === style.name)) {
			styles.push(style);
		}
	}
	return styles;
}
