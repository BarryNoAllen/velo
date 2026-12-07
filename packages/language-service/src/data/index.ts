export * from './types';
import { components as builtinComponents } from './components';
import { commonData as builtinCommonData } from './common';
import type { CommonData, ComponentData, StyleData } from './types';

/** 当前生效的组件数据（内置 + 厂商私有），原地重建以保持引用不变 */
export const components: ComponentData[] = [];

/** 组件名（小写）→ 组件数据 */
export const componentMap = new Map<string, ComponentData>();

/** 当前生效的公共数据（内置 + 厂商私有） */
export const commonData: CommonData = {
	attributes: [],
	events: [],
	styles: [],
	methods: [],
};

/** 深拷贝组件数据，避免合并时污染内置快照 */
export function cloneComponentData(component: ComponentData): ComponentData {
	return {
		...component,
		attributes: component.attributes?.map(attr => ({
			...attr,
			values: attr.values ? [...attr.values] : undefined,
		})),
		events: component.events?.map(event => ({ ...event })),
		styles: component.styles?.map(style => ({
			...style,
			values: style.values ? [...style.values] : undefined,
		})),
		methods: component.methods?.map(method => ({
			...method,
			params: method.params?.map(param => ({ ...param })),
		})),
	};
}

/** 深拷贝公共数据，避免合并时污染内置快照 */
export function cloneCommonData(common: CommonData): CommonData {
	return {
		attributes: common.attributes.map(attr => ({
			...attr,
			values: attr.values ? [...attr.values] : undefined,
		})),
		events: common.events.map(event => ({ ...event })),
		styles: common.styles.map(style => ({
			...style,
			values: style.values ? [...style.values] : undefined,
		})),
		methods: common.methods.map(method => ({
			...method,
			params: method.params?.map(param => ({ ...param })),
		})),
	};
}

/** 原地替换生效数据，保持导出数组 / Map / 对象引用不变 */
export function applyData(list: ComponentData[], common: CommonData): void {
	components.splice(0, components.length, ...list);
	componentMap.clear();
	for (const component of components) {
		componentMap.set(component.name.toLowerCase(), component);
	}
	commonData.attributes.splice(0, commonData.attributes.length, ...common.attributes);
	commonData.events.splice(0, commonData.events.length, ...common.events);
	commonData.styles.splice(0, commonData.styles.length, ...common.styles);
	commonData.methods.splice(0, commonData.methods.length, ...common.methods);
}

applyData(builtinComponents.map(cloneComponentData), cloneCommonData(builtinCommonData));

/** 组件支持的私有样式，包含通过 extends 继承的样式（同名时子组件优先） */
export function getComponentStyles(component: ComponentData | undefined): StyleData[] {
	if (!component) {
		return [];
	}
	const styles = [...(component.styles ?? [])];
	const parent = component.extends ? componentMap.get(component.extends.toLowerCase()) : undefined;
	for (const style of getComponentStyles(parent)) {
		if (!styles.some(item => item.name === style.name)) {
			styles.push(style);
		}
	}
	return styles;
}
