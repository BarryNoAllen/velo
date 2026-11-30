/** 属性、样式、方法的取值类型 */
export type ValueType = 'string' | 'number' | 'boolean' | 'array' | 'object' | 'function' | 'enum';

/** 组件属性（事件也以属性形式绑定在标签上） */
export interface AttributeData {
	name: string;
	description?: string;
	type?: ValueType;
	/** type 为 enum 时的候选值 */
	values?: string[];
	default?: string;
	/** 是否为必填属性 */
	required?: boolean;
}

/** 组件事件 */
export interface EventData {
	name: string;
	description?: string;
	/** 回调参数类型，如 TouchEvent */
	params?: string;
}

/** 组件样式属性 */
export interface StyleData {
	name: string;
	description?: string;
	type?: ValueType;
	values?: string[];
	default?: string;
}

export interface MethodParamData {
	name: string;
	type?: string;
	optional?: boolean;
}

/** 组件方法（一期只保存数据，二期生成 $element 类型声明） */
export interface MethodData {
	name: string;
	description?: string;
	params?: MethodParamData[];
	returns?: string;
}

/** 单个内置组件 */
export interface ComponentData {
	name: string;
	description?: string;
	/** 官方文档地址，用于 hover 时的文档跳转 */
	uri?: string;
	/** 继承的组件名，复用其私有样式（如 list-item 继承 div） */
	extends?: string;
	/** 私有属性 */
	attributes?: AttributeData[];
	/** 私有事件 */
	events?: EventData[];
	/** 私有样式 */
	styles?: StyleData[];
	/** 私有方法 */
	methods?: MethodData[];
}

/** 所有组件共有的数据 */
export interface CommonData {
	attributes: AttributeData[];
	events: EventData[];
	styles: StyleData[];
	methods: MethodData[];
}
