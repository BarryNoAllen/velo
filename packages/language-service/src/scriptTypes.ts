import {
	collectThisAssignments,
	findComponentObject,
	inferPropValueType,
	inferValueType,
} from '@velo/language-core';
import { findMatching, splitEntries } from './propsDiagnostic';

/** 组件实例上可访问的字段 */
export interface ScriptField {
	name: string;
	/** 所属区块，例如 data / props / methods */
	section: string;
	isMethod: boolean;
	/** 推断出的类型；无法确定时为空 */
	type?: string;
}

/** 收集脚本中赋值过的 `this.xxx` 成员（TypeScript 模式下沿用宽松策略，避免与注入类型重复报错） */
export function collectDynamicThisMembers(text: string): Set<string> {
	const names = new Set<string>();
	for (const assignment of collectThisAssignments(text)) {
		if (!assignment.name.startsWith('$')) {
			names.add(assignment.name);
		}
	}
	return names;
}

/** 从 script 文本解析组件字段及其类型 */
export function collectFields(text: string): Map<string, ScriptField> {
	const fields = new Map<string, ScriptField>();
	const root = findComponentObject(text);
	if (!root) {
		return fields;
	}

	const add = (name: string, section: string, isMethod: boolean, type?: string) => {
		if (name && !fields.has(name)) {
			fields.set(name, { name, section, isMethod, type });
		}
	};

	for (const member of splitEntries(text, root.open, root.close)) {
		if (!member.key) {
			continue;
		}
		const valueStart = member.valueStart;
		const char = text[valueStart];
		switch (member.key) {
			case 'data':
			case 'public':
			case 'protected':
			case 'private': {
				if (char !== '{') {
					break;
				}
				const close = findMatching(text, valueStart);
				if (close < 0) {
					break;
				}
				for (const entry of splitEntries(text, valueStart, close)) {
					if (!entry.key) {
						continue;
					}
					add(
						entry.key,
						member.key,
						entry.method,
						entry.method ? '(...args: any[]) => any' : inferValueType(text.slice(entry.valueStart, entry.valueEnd))
					);
				}
				break;
			}
			case 'props': {
				if (char === '[') {
					const close = findMatching(text, valueStart);
					if (close < 0) {
						break;
					}
					for (const entry of splitEntries(text, valueStart, close)) {
						const literal = /^(['"`])(.*)\1$/s.exec(text.slice(entry.valueStart, entry.valueEnd).trim());
						if (literal) {
							add(literal[2], 'props', false, 'any');
						}
					}
					break;
				}
				if (char !== '{') {
					break;
				}
				const close = findMatching(text, valueStart);
				if (close < 0) {
					break;
				}
				for (const entry of splitEntries(text, valueStart, close)) {
					if (!entry.key) {
						continue;
					}
					add(entry.key, 'props', false, inferPropValueType(text.slice(entry.valueStart, entry.valueEnd)) ?? 'any');
				}
				break;
			}
			case 'computed': {
				if (char !== '{') {
					break;
				}
				const close = findMatching(text, valueStart);
				if (close < 0) {
					break;
				}
				for (const entry of splitEntries(text, valueStart, close)) {
					add(entry.key, 'computed', false, 'any');
				}
				break;
			}
			default:
				// 顶层生命周期与自定义方法（快应用没有 methods 区块）
				if (member.method) {
					add(member.key, 'options', true, '(...args: any[]) => any');
				}
				break;
		}
	}

	return fields;
}
