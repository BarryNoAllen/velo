import type {
	AttributeData,
	CommonData,
	ComponentData,
	EventData,
	MethodData,
	MethodParamData,
	StyleData,
	ValueType,
} from './data/types';
import { applyData, cloneCommonData, cloneComponentData } from './data';
import { components as builtinComponents } from './data/components';
import { commonData as builtinCommonData } from './data/common';
import { APP_LIFECYCLE_METHODS, INSTANCE_APIS, LIFECYCLE_METHODS } from './scriptData';
import type { ScriptEntry } from './scriptData';

/** 厂商自定义生命周期 */
export interface LifecycleData {
	name: string;
	description?: string;
	/** 签名说明，如 `onVendorReady(query?: object)` */
	signature?: string;
	/** 生效范围，默认 page */
	target?: 'page' | 'app' | 'both';
}

/** 厂商扩展的公共数据：在通用数据基础上增加生命周期与实例 API */
export interface CustomCommonData extends CommonData {
	lifecycles?: LifecycleData[];
	apis?: ScriptEntry[];
}

/** 单份厂商扩展配置文件 */
export interface CustomDataConfig {
	version?: number;
	common?: Partial<CustomCommonData>;
	components?: ComponentData[];
}

const VALUE_TYPES = new Set<ValueType>([
	'string',
	'number',
	'boolean',
	'array',
	'object',
	'function',
	'enum',
]);

/** 当前生效的厂商生命周期与实例 API */
let customLifecycles: LifecycleData[] = [];
let customApis: ScriptEntry[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 非空字符串 */
function text(value: unknown): string | undefined {
	return typeof value === 'string' && value.trim() ? value : undefined;
}

/** 仅保留字符串的数组 */
function strings(value: unknown): string[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const result = value.filter((item): item is string => typeof item === 'string');
	return result.length ? result : undefined;
}

/** 容错读取列表，丢弃非法项 */
function normalizeList<T>(value: unknown, normalize: (raw: unknown) => T | undefined): T[] | undefined {
	if (!Array.isArray(value)) {
		return undefined;
	}
	const result: T[] = [];
	for (const raw of value) {
		const item = normalize(raw);
		if (item) {
			result.push(item);
		}
	}
	return result.length ? result : undefined;
}

function normalizeAttribute(raw: unknown): AttributeData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	const type =
		typeof raw.type === 'string' && VALUE_TYPES.has(raw.type as ValueType)
			? (raw.type as ValueType)
			: undefined;
	return {
		name,
		description: text(raw.description),
		type,
		values: strings(raw.values),
		default: text(raw.default),
		required: raw.required === true ? true : undefined,
	};
}

function normalizeEvent(raw: unknown): EventData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	return { name, description: text(raw.description), params: text(raw.params) };
}

function normalizeStyle(raw: unknown): StyleData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	const type =
		typeof raw.type === 'string' && VALUE_TYPES.has(raw.type as ValueType)
			? (raw.type as ValueType)
			: undefined;
	return {
		name,
		description: text(raw.description),
		type,
		values: strings(raw.values),
		default: text(raw.default),
	};
}

function normalizeParam(raw: unknown): MethodParamData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	return {
		name,
		type: text(raw.type),
		optional: raw.optional === true ? true : undefined,
	};
}

function normalizeMethod(raw: unknown): MethodData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	return {
		name,
		description: text(raw.description),
		params: normalizeList(raw.params, normalizeParam),
		returns: text(raw.returns),
	};
}

function normalizeLifecycle(raw: unknown): LifecycleData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	const target =
		raw.target === 'app' || raw.target === 'both' || raw.target === 'page' ? raw.target : undefined;
	return {
		name,
		description: text(raw.description),
		signature: text(raw.signature),
		target,
	};
}

function normalizeApi(raw: unknown): ScriptEntry | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	const kind = raw.kind === 'property' ? 'property' : 'method';
	return {
		name,
		kind,
		signature: text(raw.signature) ?? (kind === 'method' ? `${name}()` : undefined),
		description: text(raw.description) ?? '厂商扩展 API。',
		since: text(raw.since),
	};
}

function normalizeComponent(raw: unknown): ComponentData | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	const name = text(raw.name);
	if (!name) {
		return undefined;
	}
	return {
		name,
		description: text(raw.description),
		uri: text(raw.uri),
		extends: text(raw.extends),
		attributes: normalizeList(raw.attributes, normalizeAttribute),
		events: normalizeList(raw.events, normalizeEvent),
		styles: normalizeList(raw.styles, normalizeStyle),
		methods: normalizeList(raw.methods, normalizeMethod),
	};
}

/**
 * 容错规范化一份配置：非法条目丢弃，名称保持原样（比较时统一小写）。
 * 无法识别为配置对象时返回 undefined。
 */
export function normalizeCustomData(raw: unknown): CustomDataConfig | undefined {
	if (!isRecord(raw)) {
		return undefined;
	}
	if (raw.version !== undefined && typeof raw.version !== 'number') {
		return undefined;
	}
	const common = isRecord(raw.common) ? raw.common : undefined;
	const config: CustomDataConfig = {
		version: typeof raw.version === 'number' ? raw.version : undefined,
		components: normalizeList(raw.components, normalizeComponent),
	};
	if (common) {
		config.common = {
			attributes: normalizeList(common.attributes, normalizeAttribute),
			events: normalizeList(common.events, normalizeEvent),
			styles: normalizeList(common.styles, normalizeStyle),
			methods: normalizeList(common.methods, normalizeMethod),
			lifecycles: normalizeList(common.lifecycles, normalizeLifecycle),
			apis: normalizeList(common.apis, normalizeApi),
		};
	}
	return config;
}

/** 按名称（不区分大小写）覆盖或追加 */
function mergeNamed<T extends { name: string }>(target: T[], source: T[] | undefined): void {
	for (const item of source ?? []) {
		const lower = item.name.toLowerCase();
		const index = target.findIndex(existing => existing.name.toLowerCase() === lower);
		if (index >= 0) {
			target[index] = item;
		} else {
			target.push(item);
		}
	}
}

/** 字段级合并组件：子项按名称覆盖，description / uri / extends 有值时覆盖 */
function mergeComponent(target: ComponentData[], incoming: ComponentData): void {
	const lower = incoming.name.toLowerCase();
	const index = target.findIndex(item => item.name.toLowerCase() === lower);
	if (index < 0) {
		target.push(incoming);
		return;
	}
	const current = target[index];
	const attributes = [...(current.attributes ?? [])];
	const events = [...(current.events ?? [])];
	const styles = [...(current.styles ?? [])];
	const methods = [...(current.methods ?? [])];
	mergeNamed(attributes, incoming.attributes);
	mergeNamed(events, incoming.events);
	mergeNamed(styles, incoming.styles);
	mergeNamed(methods, incoming.methods);
	target[index] = {
		...current,
		description: incoming.description ?? current.description,
		uri: incoming.uri ?? current.uri,
		extends: incoming.extends ?? current.extends,
		attributes: attributes.length ? attributes : undefined,
		events: events.length ? events : undefined,
		styles: styles.length ? styles : undefined,
		methods: methods.length ? methods : undefined,
	};
}

/**
 * 以内置数据为基底重建生效数据。
 * 传入的是各配置文件导出的原始对象数组，解析失败的文件应被客户端提前过滤。
 */
export function updateCustomData(configs: readonly unknown[]): void {
	const mergedComponents = builtinComponents.map(cloneComponentData);
	const mergedCommon = cloneCommonData(builtinCommonData);
	const lifecycles: LifecycleData[] = [];
	const apis: ScriptEntry[] = [];
	const vendorNames: string[] = [];

	for (const raw of configs) {
		const config = normalizeCustomData(raw);
		if (!config) {
			continue;
		}
		const common = config.common;
		if (common) {
			mergeNamed(mergedCommon.attributes, common.attributes);
			mergeNamed(mergedCommon.events, common.events);
			mergeNamed(mergedCommon.styles, common.styles);
			mergeNamed(mergedCommon.methods, common.methods);
			mergeNamed(lifecycles, common.lifecycles);
			mergeNamed(apis, common.apis);
		}
		for (const component of config.components ?? []) {
			vendorNames.push(component.name);
			mergeComponent(mergedComponents, component);
		}
	}

	customComponentNames = [...new Set(vendorNames)];
	customLifecycles = lifecycles;
	customApis = apis;
	applyData(mergedComponents, mergedCommon);
}

let customComponentNames: string[] = [];

/** 当前已加载的厂商组件名，用于诊断提示 */
export function getCustomComponentNames(): string[] {
	return customComponentNames;
}

/** 页面 / 应用生命周期：内置 + 厂商自定义（自定义优先） */
export function getLifecycleMethods(isApp: boolean): ScriptEntry[] {
	const entries = [...(isApp ? APP_LIFECYCLE_METHODS : LIFECYCLE_METHODS)];
	for (const lifecycle of customLifecycles) {
		const target = lifecycle.target ?? 'page';
		if (target !== 'both' && (target === 'app') !== isApp) {
			continue;
		}
		const entry: ScriptEntry = {
			name: lifecycle.name,
			kind: 'method',
			signature: lifecycle.signature ?? `${lifecycle.name}()`,
			description: lifecycle.description ?? '厂商私有生命周期。',
		};
		const index = entries.findIndex(item => item.name === entry.name);
		if (index >= 0) {
			entries[index] = entry;
		} else {
			entries.push(entry);
		}
	}
	return entries;
}

/** 组件实例 API（`this.`）：内置 + 厂商自定义（自定义优先） */
export function getInstanceApis(): ScriptEntry[] {
	const entries = [...INSTANCE_APIS];
	for (const api of customApis) {
		const index = entries.findIndex(item => item.name === api.name);
		if (index >= 0) {
			entries[index] = api;
		} else {
			entries.push(api);
		}
	}
	return entries;
}
