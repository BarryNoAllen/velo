import type { LanguageServicePlugin } from '@volar/language-service';
import {
	collectThisAssignments,
	findComponentObject,
	inferPropValueType,
	inferValueType,
} from '@velo/language-core';
import type { Diagnostic } from 'vscode-languageserver-types';
import { DiagnosticSeverity } from 'vscode-languageserver-types';
import { isDiagnosticEnabled } from './config';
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

/** 需要比对类型的赋值记录 */
interface AssignmentCheck {
	name: string;
	expected: string;
	actual: string;
	valueStart: number;
	valueEnd: number;
}

/**
 * 脚本类型推断：
 * - data / public / protected / private 的字段按初始值推断类型；
 * - `this.x = ...` 赋值与字段类型不一致时给出提示；
 * - `this.xxx` 动态挂载的字段沿用首次赋值的类型，不会因“属性不存在”误报。
 *
 * 仅处理 javascript 虚拟文档；typescript 由注入的 `ThisType` 交给 TypeScript 检查。
 */
export function createScriptTypesPlugin(): LanguageServicePlugin {
	return {
		name: 'velo-quickapp-script-types',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
		},
		create() {
			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'javascript' || !isDiagnosticEnabled('script')) {
						return undefined;
					}
					const text = document.getText();
					const root = findComponentObject(text);
					if (!root) {
						return undefined;
					}

					const fields = collectFields(text);
					const checks = checkAssignments(text, fields);
					if (!checks.length) {
						return undefined;
					}
					return checks.map(check => {
						const diagnostic: Diagnostic = {
							range: {
								start: document.positionAt(check.valueStart),
								end: document.positionAt(check.valueEnd),
							},
							message: `Type '${check.actual}' is not assignable to type '${check.expected}' for 'this.${check.name}'.`,
							severity: DiagnosticSeverity.Warning,
							source: 'velo-quickapp',
						};
						return diagnostic;
					});
				},
			};
		},
	};
}

/** 收集脚本中赋值过的 `this.xxx` 成员，供成员访问检查跳过动态挂载字段 */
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
			case 'methods': {
				if (char !== '{') {
					break;
				}
				const close = findMatching(text, valueStart);
				if (close < 0) {
					break;
				}
				for (const entry of splitEntries(text, valueStart, close)) {
					add(entry.key, 'methods', true, '(...args: any[]) => any');
				}
				break;
			}
			default:
				// 顶层生命周期函数与过滤器函数
				if (member.method) {
					add(member.key, 'options', true, '(...args: any[]) => any');
				}
				break;
		}
	}

	return fields;
}

function checkAssignments(text: string, fields: Map<string, ScriptField>): AssignmentCheck[] {
	const checks: AssignmentCheck[] = [];
	const dynamic = new Map<string, string>();

	for (const assignment of collectThisAssignments(text)) {
		if (assignment.operator !== '=' || assignment.valueStart === undefined || assignment.valueEnd === undefined) {
			continue;
		}
		if (assignment.name.startsWith('$')) {
			continue;
		}
		const actual = comparableType(assignment.type);
		if (!actual) {
			continue;
		}

		const field = fields.get(assignment.name);
		if (field?.isMethod) {
			continue;
		}
		if (field?.section === 'computed') {
			continue;
		}

		const expected = field ? comparableType(field.type) : comparableType(dynamic.get(assignment.name));
		if (!expected) {
			if (!field && assignment.type) {
				dynamic.set(assignment.name, assignment.type);
			}
			continue;
		}
		if (expected !== actual) {
			checks.push({
				name: assignment.name,
				expected,
				actual,
				valueStart: assignment.valueStart,
				valueEnd: assignment.valueEnd,
			});
		}
	}

	return checks;
}

/**
 * 只比较简单类型，避免结构类型 / 函数类型因字面量差异产生误报。
 * 不可比较或为 any 时返回 undefined。
 */
function comparableType(type: string | undefined): string | undefined {
	if (!type) {
		return undefined;
	}
	const value = type.trim();
	if (!value || value === 'any') {
		return undefined;
	}
	// 仅保留 string / number / boolean / 数组及联合类型，其余类型跳过
	if (!/^[a-z()[\]| ]+$/.test(value)) {
		return undefined;
	}
	return value;
}
