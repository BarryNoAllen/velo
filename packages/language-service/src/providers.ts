import type { IAttributeData, IHTMLDataProvider, ITagData, IValueData } from 'vscode-html-languageservice';
import type { ICSSDataProvider, IPropertyData } from 'vscode-css-languageservice';
import { commonData, components, componentMap, getComponentStyles } from './data';
import type { AttributeData, ComponentData, EventData, StyleData } from './data';

/** 事件支持 `onclick` 与 `@click` 两种写法，统一由事件数据生成 */
function toEventAttributes(events: EventData[]): IAttributeData[] {
	return events.flatMap(event => {
		const description = [event.description, event.params ? `参数：\`${event.params}\`` : undefined]
			.filter(Boolean)
			.join('\n\n');
		return [
			{ name: `on${event.name}`, description },
			{ name: `@${event.name}`, description },
		];
	});
}

function attributeValueNames(attribute: AttributeData): string[] | undefined {
	if (attribute.values?.length) {
		return attribute.values;
	}
	// 布尔属性同样给出取值建议，避免引号内为空时没有任何提示
	return attribute.type === 'boolean' ? ['true', 'false'] : undefined;
}

function toAttribute({ name, description, type, values }: AttributeData): IAttributeData {
	const valueNames = attributeValueNames({ name, type, values });
	return { name, description, values: valueNames?.map(value => ({ name: value })) };
}

/** 组件私有属性 + 私有事件 */
function toComponentAttributes(component: ComponentData): IAttributeData[] {
	return [
		...(component.attributes ?? []).map(toAttribute),
		...toEventAttributes(component.events ?? []),
	];
}

function toTagData(component: ComponentData): ITagData {
	return {
		name: component.name,
		description: component.description,
		attributes: toComponentAttributes(component),
		references: component.uri ? [{ name: '查看官方文档', url: component.uri }] : undefined,
	};
}

/** HTML 数据源：组件标签、公共/私有属性、公共/私有事件、枚举值 */
export function createQuickAppHtmlDataProvider(): IHTMLDataProvider {
	// 数据可能随厂商私有配置热更新，所有数据都在请求时读取
	const globalAttributes = (): IAttributeData[] => [
		...commonData.attributes.map(toAttribute),
		...toEventAttributes(commonData.events),
	];

	return {
		getId: () => 'velo-quickapp',
		isApplicable: () => true,
		provideTags: () => components.map(toTagData),
		provideAttributes: (tag?: string) => {
			const attributes = globalAttributes();
			const component = tag ? componentMap.get(tag.toLowerCase()) : undefined;
			return component ? [...attributes, ...toComponentAttributes(component)] : attributes;
		},
		provideValues: (tag: string | undefined, attribute: string): IValueData[] => {
			const component = tag ? componentMap.get(tag.toLowerCase()) : undefined;
			const matched = [...commonData.attributes, ...(component?.attributes ?? [])].find(
				item => item.name === attribute
			);
			return (matched ? attributeValueNames(matched) : undefined)?.map(name => ({ name })) ?? [];
		},
	};
}

function toPropertyData({ name, description, values }: StyleData): IPropertyData {
	return { name, description, values: values?.map(value => ({ name: value })) };
}

/** CSS 数据源：公共样式 + 各组件私有样式（请求时实时合并，支持热更新） */
export function createQuickAppCssDataProvider(): ICSSDataProvider {
	return {
		provideProperties: () => {
			const properties = new Map<string, IPropertyData>();
			for (const style of commonData.styles) {
				properties.set(style.name, toPropertyData(style));
			}
			for (const component of components) {
				for (const style of getComponentStyles(component)) {
					if (!properties.has(style.name)) {
						properties.set(style.name, toPropertyData(style));
					}
				}
			}
			return [...properties.values()];
		},
		provideAtDirectives: () => [],
		providePseudoClasses: () => [],
		providePseudoElements: () => [],
	};
}
