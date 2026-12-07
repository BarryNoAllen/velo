import type { LanguageServicePlugin } from '@volar/language-service';
import { isDiagnosticEnabled } from './config';
import type { CodeAction, Diagnostic } from 'vscode-languageserver-types';
import { CodeActionKind, DiagnosticSeverity } from 'vscode-languageserver-types';
import { URI } from 'vscode-uri';
import * as path from 'node:path';
import { commonData, componentMap } from './data';
import type { AttributeData, ComponentData } from './data';
import { parseTemplateTags } from './templateText';
import { getImportedComponentFields } from './customComponent';
import { getCustomComponentNames } from './customData';

/** 结构化标签：不按组件标签校验 */
const STRUCTURAL_TAGS = new Set(['block', 'slot', 'import', 'template', 'script', 'style']);

/** 未知标签提示，附带当前已加载的厂商组件，便于发现名称写错 */
function unknownTagMessage(name: string): string {
	const vendorNames = getCustomComponentNames();
	const suffix = vendorNames.length ? ` Loaded vendor components: ${vendorNames.join(', ')}.` : '';
	return `Unknown tag '${name}'. Custom components require <import>.${suffix}`;
}

/** 结构性 / 通用属性，始终允许 */
const COMMON_ATTRIBUTES = [
	'class',
	'id',
	'style',
	'slot',
	'ref',
	'key',
	'if',
	'elif',
	'else',
	'for',
	'show',
];

/**
 * 标签诊断：未知组件标签、组件不支持的属性、枚举属性取值、必填属性。
 * 自定义组件（`<import>` 声明）按引入文件的 public / props 校验。
 * 未知标签提供插入 `<import>` 的快速修复。
 */
export function createTagDiagnosticPlugin(): LanguageServicePlugin {
	/** 全局属性与事件，按原样与小写同时登记；每次诊断重新计算，保证厂商数据热更新后生效 */
	const createGlobalAllowed = (): Set<string> => {
		const allowed = new Set<string>();
		const allow = (name: string) => {
			allowed.add(name);
			allowed.add(name.toLowerCase());
		};
		for (const attr of commonData.attributes) {
			allow(attr.name);
		}
		for (const event of commonData.events) {
			allow(`on${event.name}`);
			allow(`@${event.name}`);
		}
		for (const name of COMMON_ATTRIBUTES) {
			allow(name);
		}
		return allowed;
	};

	const allowedForComponent = (component: ComponentData, globalAllowed: Set<string>): Set<string> => {
		const allowed = new Set(globalAllowed);
		for (const attr of component.attributes ?? []) {
			allowed.add(attr.name);
			allowed.add(attr.name.toLowerCase());
		}
		for (const event of component.events ?? []) {
			allowed.add(`on${event.name}`);
			allowed.add(`@${event.name}`);
			allowed.add(`on${event.name}`.toLowerCase());
			allowed.add(`@${event.name}`.toLowerCase());
		}
		return allowed;
	};

	/** 自定义组件：全局属性 + 对外字段 */
	const allowedForCustom = (fields: string[], globalAllowed: Set<string>): Set<string> => {
		const allowed = new Set(globalAllowed);
		for (const field of fields) {
			allowed.add(field);
		}
		return allowed;
	};

	return {
		name: 'velo-quickapp-tag-diagnostic',
		capabilities: {
			diagnosticProvider: {
				interFileDependencies: false,
				workspaceDiagnostics: false,
			},
			codeActionProvider: {
				codeActionKinds: [CodeActionKind.QuickFix],
			},
		},
		create(context) {
			const resolveRootUri = (documentUri: string) => {
				const embedded = URI.parse(documentUri);
				const decoded = context.decodeEmbeddedDocumentUri(embedded);
				return decoded ? decoded[0] : embedded;
			};

			const readRootText = (documentUri: string): string | undefined => {
				const rootUri = resolveRootUri(documentUri);
				const script = context.language.scripts.get(rootUri);
				return script?.snapshot.getText(0, script.snapshot.getLength());
			};

			const getImported = (documentUri: string) => {
				const rootText = readRootText(documentUri);
				if (!rootText) {
					return new Map<string, string[]>();
				}
				const baseDir = path.dirname(resolveRootUri(documentUri).fsPath);
				return getImportedComponentFields(rootText, baseDir);
			};

			return {
				provideDiagnostics(document) {
					if (document.languageId !== 'html' || !isDiagnosticEnabled('template')) {
						return undefined;
					}
					const text = document.getText();
					const tags = parseTemplateTags(text);
					if (!tags.length) {
						return undefined;
					}

					const imported = getImported(document.uri);
					const importedByLower = new Map<string, string[]>();
					for (const [name, fields] of imported) {
						importedByLower.set(name.toLowerCase(), fields);
					}
					const globalAllowed = createGlobalAllowed();

					const diagnostics: Diagnostic[] = [];
					for (const tag of tags) {
						if (tag.closing) {
							continue;
						}
						const lower = tag.name.toLowerCase();
						if (STRUCTURAL_TAGS.has(lower)) {
							continue;
						}

						const component = componentMap.get(lower);
						const customFields = imported.get(tag.name) ?? importedByLower.get(lower);
						if (!component && !customFields) {
							diagnostics.push({
								range: {
									start: document.positionAt(tag.start + 1),
									end: document.positionAt(tag.start + 1 + tag.name.length),
								},
								message: unknownTagMessage(tag.name),
								severity: DiagnosticSeverity.Warning,
								source: 'velo-quickapp',
							});
							continue;
						}

						// 自定义组件未解析到属性时不做属性校验，避免误报
						if (!component && customFields!.length === 0) {
							continue;
						}

						const allowed = component ? allowedForComponent(component, globalAllowed) : allowedForCustom(customFields!, globalAllowed);
						for (const attr of tag.attributes) {
							const attrLower = attr.name.toLowerCase();
							if (
								attrLower.startsWith('data-') ||
								attrLower.startsWith('aria-') ||
								attrLower.startsWith('model:') ||
								attrLower.startsWith('dir:')
							) {
								continue;
							}
							if (!allowed.has(attr.name) && !allowed.has(attrLower)) {
								diagnostics.push({
									range: {
										start: document.positionAt(attr.start),
										end: document.positionAt(attr.end),
									},
									message: `Unknown attribute '${attr.name}' on <${tag.name}>.`,
									severity: DiagnosticSeverity.Warning,
									source: 'velo-quickapp',
								});
								continue;
							}
							const values = attributeValues(component, attr.name);
							if (attr.valueStart === undefined) {
								continue;
							}
							const raw = text.slice(attr.valueStart, attr.valueEnd ?? attr.valueStart).trim();
							if (!raw || raw.includes('{{')) {
								continue;
							}
							if (values) {
								if (values.some(value => value.toLowerCase() === raw.toLowerCase())) {
									continue;
								}
								diagnostics.push({
									range: {
										start: document.positionAt(attr.valueStart),
										end: document.positionAt(attr.valueEnd ?? attr.valueStart),
									},
									message: `'${raw}' is not a valid value for '${attr.name}' on <${tag.name}>. Expected: ${values.join(' | ')}.`,
									severity: DiagnosticSeverity.Warning,
									source: 'velo-quickapp',
								});
								continue;
							}
							// 布尔属性只接受 true/false（兼容 HTML 写法 disabled="disabled"）
							if (findAttributeDefinition(component, attr.name)?.type === 'boolean') {
								const lower = raw.toLowerCase();
								if (lower === 'true' || lower === 'false' || lower === attrLower) {
									continue;
								}
								diagnostics.push({
									range: {
										start: document.positionAt(attr.valueStart),
										end: document.positionAt(attr.valueEnd ?? attr.valueStart),
									},
									message: `'${raw}' is not a valid value for '${attr.name}' on <${tag.name}>. Expected: true | false.`,
									severity: DiagnosticSeverity.Warning,
									source: 'velo-quickapp',
								});
							}
						}

						// 必填属性（数据标记 required 时生效）
						for (const attrData of component?.attributes ?? []) {
							if (!attrData.required) {
								continue;
							}
							const present = tag.attributes.some(
								attr => attr.name.toLowerCase() === attrData.name.toLowerCase()
							);
							if (present) {
								continue;
							}
							diagnostics.push({
								range: {
									start: document.positionAt(tag.start + 1),
									end: document.positionAt(tag.start + 1 + tag.name.length),
								},
								message: `Missing required attribute '${attrData.name}' on <${tag.name}>.`,
								severity: DiagnosticSeverity.Warning,
								source: 'velo-quickapp',
							});
						}
					}
					return diagnostics.length ? diagnostics : undefined;
				},

				provideCodeActions(document, range) {
					if (document.languageId !== 'html') {
						return undefined;
					}
					const text = document.getText();
					const startOffset = document.offsetAt(range.start);
					const endOffset = document.offsetAt(range.end);
					const tag = parseTemplateTags(text).find(item => {
						if (item.closing) {
							return false;
						}
						const nameStart = item.start + 1;
						const nameEnd = nameStart + item.name.length;
						return startOffset <= nameEnd && endOffset >= nameStart;
					});
					if (!tag) {
						return undefined;
					}
					const lower = tag.name.toLowerCase();
					if (STRUCTURAL_TAGS.has(lower) || componentMap.has(lower)) {
						return undefined;
					}
					const imported = getImported(document.uri);
					if (imported.has(tag.name)) {
						return undefined;
					}
					return [
						{
							title: `Declare <import> for '${tag.name}'`,
							kind: CodeActionKind.QuickFix,
							edit: {
								changes: {
									[document.uri]: [
										{
											range: {
												start: { line: 0, character: 0 },
												end: { line: 0, character: 0 },
											},
											newText: `<import name="${tag.name}" src="./${tag.name}.ux"></import>\n`,
										},
									],
								},
							},
						},
					] as CodeAction[];
				},
			};
		},
	};
}

/** 取属性定义的枚举候选值（组件私有优先，其次公共属性） */
function attributeValues(component: ComponentData | undefined, name: string): string[] | undefined {
	const data = findAttributeDefinition(component, name);
	return data?.values?.length ? data.values : undefined;
}

function findAttributeDefinition(
	component: ComponentData | undefined,
	name: string
): AttributeData | undefined {
	const lower = name.toLowerCase();
	const local = (component?.attributes ?? []).find(attr => attr.name.toLowerCase() === lower);
	return local ?? findCommonAttribute(name);
}

function findCommonAttribute(name: string): AttributeData | undefined {
	const lower = name.toLowerCase();
	return commonData.attributes.find(attr => attr.name.toLowerCase() === lower);
}
