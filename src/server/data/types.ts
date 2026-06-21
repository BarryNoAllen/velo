/**
 * 快应用数据类型定义
 * 包含厂商、版本、组件、属性、样式、事件、方法等
 */

// ============ 厂商定义 ============

/**
 * 支持的厂商
 */
export type Manufacturer = 
  | 'common'    // 通用（所有厂商支持）
  | 'oppo'      // OPPO
  | 'vivo'      // VIVO
  | 'xiaomi'    // 小米
  | 'honor'     // 荣耀
  | 'huawei';   // 华为

/**
 * 厂商显示名称
 */
export const manufacturerNames: Record<Manufacturer, string> = {
  common: '通用',
  oppo: 'OPPO',
  vivo: 'VIVO',
  xiaomi: '小米',
  honor: '荣耀',
  huawei: '华为',
};

// ============ 版本定义 ============

/**
 * 版本要求
 */
export interface VersionRequirement {
  /**
   * 最低支持版本
   */
  minVersion?: number;
  
  /**
   * 最高支持版本（如果组件被废弃）
   */
  maxVersion?: number;
  
  /**
   * 废弃说明
   */
  deprecated?: string;
  
  /**
   * 替代方案
   */
  replacedBy?: string;
}

// ============ 枚举值定义 ============

/**
 * 枚举值定义
 * 每个枚举值可以独立携带版本、厂商、描述等信息
 */
export interface EnumValueInfo {
  /**
   * 枚举值
   */
  value: string;
  
  /**
   * 值描述
   */
  description?: string;
  
  /**
   * 该值最低支持版本
   */
  version?: VersionRequirement;
  
  /**
   * 该值支持的厂商（为空表示所有厂商支持）
   */
  manufacturers?: Manufacturer[];
}

/**
 * 枚举值快捷声明
 * 支持简单字符串或完整的 EnumValueInfo 对象
 */
export type EnumValue = string | EnumValueInfo;

// ============ 属性定义 ============

/**
 * 属性值类型
 */
export type AttributeValueType = 
  | 'string'      // 字符串
  | 'number'      // 数字
  | 'boolean'     // 布尔值
  | 'expression'  // 表达式（如 {{value}}）
  | 'object'      // 对象
  | 'array'       // 数组
  | 'enum';       // 枚举值

/**
 * 属性定义
 */
export interface AttributeInfo {
  /**
   * 属性名
   */
  name: string;
  
  /**
   * 属性描述
   */
  description: string;
  
  /**
   * 属性值类型
   */
  type?: AttributeValueType;
  
  /**
   * 枚举值列表（当 type 为 enum 时）
   * 支持简单字符串或带版本/厂商信息的完整对象
   */
  enumValues?: EnumValue[];
  
  /**
   * 默认值
   */
  defaultValue?: string;
  
  /**
   * 是否必填
   */
  required?: boolean;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 样式定义 ============

/**
 * 样式定义
 */
export interface StyleInfo {
  /**
   * 样式名
   */
  name: string;
  
  /**
   * 样式描述
   */
  description: string;
  
  /**
   * 样式值类型
   */
  type?: 'string' | 'number' | 'color' | 'length' | 'percentage' | 'enum';
  
  /**
   * 枚举值列表
   * 支持简单字符串或带版本/厂商信息的完整对象
   */
  enumValues?: EnumValue[];
  
  /**
   * 默认值
   */
  defaultValue?: string;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 事件定义 ============

/**
 * 事件参数
 */
export interface EventParam {
  name: string;
  type: string;
  description: string;
}

/**
 * 事件定义
 */
export interface EventInfo {
  /**
   * 事件名
   */
  name: string;
  
  /**
   * 事件描述
   */
  description: string;
  
  /**
   * 事件参数
   */
  params?: EventParam[];
  
  /**
   * 事件对象类型（如 TouchEvent, MouseEvent）
   */
  eventType?: string;
  
  /**
   * 是否支持冒泡
   */
  bubbles?: boolean;
  
  /**
   * 冒泡支持的版本要求
   */
  bubblesVersion?: VersionRequirement;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 方法定义 ============

/**
 * 方法参数
 */
export interface MethodParam {
  name: string;
  type: string;
  description: string;
  required?: boolean;
  defaultValue?: string;
  version?: VersionRequirement;
  enumValues?: EnumValue[];
}

/**
 * 方法定义
 */
export interface MethodInfo {
  /**
   * 方法名
   */
  name: string;
  
  /**
   * 方法描述
   */
  description: string;
  
  /**
   * 方法参数
   */
  params?: MethodParam[];
  
  /**
   * 返回值类型
   */
  returnType?: string;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 组件实例定义 ============

/**
 * 组件实例方法（this 上的方法）
 * 支持嵌套结构，可以定义返回值上的方法
 */
export interface ThisInstanceMethod {
  /**
   * 方法名
   */
  name: string;
  
  /**
   * 方法描述
   */
  description: string;
  
  /**
   * 方法参数
   */
  params?: MethodParam[];
  
  /**
   * 返回值类型
   */
  returnType?: string;
  
  /**
   * 返回值描述（用于代码提示）
   */
  returnDescription?: string;
  
  /**
   * 返回值上的方法（链式调用）
   */
  returnMethods?: ThisInstanceMethod[];
  
  /**
   * 返回值上的属性
   */
  returnProperties?: ThisInstanceProperty[];
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 是否废弃
   */
  deprecated?: string;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

/**
 * 组件实例属性（this 上的属性）
 */
export interface ThisInstanceProperty {
  /**
   * 属性名
   */
  name: string;
  
  /**
   * 属性描述
   */
  description: string;
  
  /**
   * 属性类型
   */
  type?: string;
  
  /**
   * 属性上的方法
   */
  methods?: ThisInstanceMethod[];
  
  /**
   * 属性上的子属性
   */
  properties?: ThisInstanceProperty[];
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

/**
 * this 实例定义
 */
export interface ThisInstance {
  /**
   * 实例描述
   */
  description: string;
  
  /**
   * 实例方法
   */
  methods: ThisInstanceMethod[];
  
  /**
   * 实例属性
   */
  properties?: ThisInstanceProperty[];
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ DOM 元素定义 ============

/**
 * DOM 元素方法（this.$element('id') 返回的对象的方法）
 */
export interface DomElementMethod {
  /**
   * 方法名
   */
  name: string;
  
  /**
   * 方法描述
   */
  description: string;
  
  /**
   * 方法参数
   */
  params?: MethodParam[];
  
  /**
   * 返回值类型
   */
  returnType?: string;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

/**
 * DOM 元素定义（this.$element('id') 返回的对象）
 */
export interface DomElement {
  /**
   * 元素描述
   */
  description: string;
  
  /**
   * 元素方法
   */
  methods: DomElementMethod[];
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 组件定义 ============

/**
 * 组件分类
 */
export type ComponentCategory = 
  | 'layout'       // 布局
  | 'basic'        // 基础
  | 'form'         // 表单
  | 'media'        // 媒体
  | 'navigation'   // 导航
  | 'feedback'     // 反馈
  | 'animation'    // 动画
  | 'canvas'       // 画布
  | 'map'          // 地图
  | 'web'          // Web 组件
  | 'vendor';      // 厂商特有

/**
 * 组件定义
 */
export interface ComponentInfo {
  /**
   * 组件名
   */
  name: string;
  
  /**
   * 组件描述
   */
  description: string;
  
  /**
   * 组件分类
   */
  category?: ComponentCategory;
  
  /**
   * 支持的厂商（为空表示所有厂商支持）
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 组件特定属性（会合并通用属性）
   */
  attributes?: AttributeInfo[];
  
  /**
   * 组件特定样式（会合并通用样式）
   */
  styles?: StyleInfo[];
  
  /**
   * 组件特定事件（会合并通用事件）
   */
  events?: EventInfo[];
  
  /**
   * 组件特定方法（会合并通用方法）
   */
  methods?: MethodInfo[];
  
  /**
   * 允许的子组件（为空表示可以包含任意组件）
   */
  children?: string[];
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 相关文档链接
   */
  docUrl?: string;
}

// ============ 生命周期定义 ============

/**
 * 生命周期参数
 */
export interface LifecycleParam {
  name: string;
  type: string;
  description: string;
  version?: VersionRequirement;
}

/**
 * 生命周期定义
 */
export interface LifecycleInfo {
  /**
   * 生命周期方法名
   */
  name: string;
  
  /**
   * 描述
   */
  description: string;
  
  /**
   * 触发时机
   */
  trigger?: string;
  
  /**
   * 参数列表
   */
  params?: LifecycleParam[];
  
  /**
   * 返回值类型
   */
  returnType?: string;
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 使用示例
   */
  example?: string;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 系统 API 定义 ============

/**
 * API 模块定义
 */
export interface ApiModule {
  /**
   * 模块名（如 router）
   */
  name: string;
  
  /**
   * 完整模块名（如 @system.router）
   */
  fullName: string;
  
  /**
   * 模块描述
   */
  description: string;
  
  /**
   * 模块方法列表
   */
  methods: MethodInfo[];
  
  /**
   * 支持的厂商
   */
  manufacturers?: Manufacturer[];
  
  /**
   * 版本要求
   */
  version?: VersionRequirement;
  
  /**
   * 文档链接
   */
  docUrl?: string;
}

// ============ 通用数据接口 ============

/**
 * 通用数据集合
 */
export interface CommonData {
  /**
   * 通用属性
   */
  attributes: AttributeInfo[];
  
  /**
   * 通用样式
   */
  styles: StyleInfo[];
  
  /**
   * 通用事件
   */
  events: EventInfo[];
  
  /**
   * 通用方法
   */
  methods: MethodInfo[];
}
