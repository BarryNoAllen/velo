import {
    Connection,
    TextDocuments,
    CompletionParams,
    CompletionItem,
    CompletionItemKind,
    MarkupKind,
    InsertTextFormat,
} from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { UxParser } from "../parser/ux-parser";
import { components } from "../data/components";
import { allLifecycle } from "../data/lifecycle";
import { apis } from "../data/apis";
import {
    commonAttributes,
    commonStyles,
    thisInstance,
    pageLevelProperties,
    customComponentProperties,
} from "../data/attributes";
import {
    Manufacturer,
    manufacturerNames,
    EnumValue,
    EnumValueInfo,
} from "../data/types";

interface CompletionList {
  isIncomplete: boolean;
  items: CompletionItem[];
}

const parser = new UxParser();

/**
 * 规范化枚举值
 */
function normalizeEnumValue(ev: EnumValue): EnumValueInfo {
  if (typeof ev === "string") {
    return { value: ev };
  }
  return ev;
}

/**
 * 生成厂商支持信息
 */
function getManufacturerInfo(manufacturers?: Manufacturer[]): string {
  if (
    !manufacturers ||
    manufacturers.length === 0 ||
    manufacturers.includes("common")
  ) {
    return "所有厂商支持";
  }
  return `支持: ${manufacturers.map((m) => manufacturerNames[m]).join(", ")}`;
}

/**
 * 生成版本信息
 */
function getVersionInfo(version?: {
  minVersion?: number;
  maxVersion?: number;
  deprecated?: string;
}): string {
  if (!version) return "";
  const parts: string[] = [];
  if (version.minVersion) parts.push(`最低版本: ${version.minVersion}`);
  if (version.maxVersion) parts.push(`最高版本: ${version.maxVersion}`);
  if (version.deprecated) parts.push(`已废弃: ${version.deprecated}`);
  return parts.join(" | ");
}

export function setupCompletion(
  connection: Connection,
  documents: TextDocuments<TextDocument>,
) {
  connection.onCompletion((params: CompletionParams): CompletionList => {
    connection.console.log("onCompletion triggered at line " + params.position.line + ", char " + params.position.character);
    try {
      const document = documents.get(params.textDocument.uri);
      if (!document) return { isIncomplete: false, items: [] };

      const content = document.getText();
      const block = parser.findBlockAtPosition(
        content,
        params.position.line,
        params.position.character,
      );

      if (!block) return { isIncomplete: false, items: [] };

      let items: CompletionItem[] = [];

      // 在 template 区块提供组件和属性补全
      if (block.type === "template") {
        // 检查是否在属性值位置
        const lineText = document.getText({
          start: { line: params.position.line, character: 0 },
          end: {
            line: params.position.line,
            character: params.position.character,
          },
        });

        // 匹配属性值位置，支持以下情况：
        // 1. overflow="| 或 overflow='|  （光标在引号内）
        // 2. overflow=|  （光标在等号后，准备输入值）
        // 3. overflow="hid|  （光标在引号内，已输入部分内容）
        const attrValueMatch = lineText.match(
          /(\w[\w-]*)\s*=\s*(?:"[^"]*|'[^']*|[^"'\s>]*)$/,
        );
        if (attrValueMatch) {
          const attrName = attrValueMatch[1];

          if (attrName === "style") {
            // 内联样式：解析引号内的 CSS 内容
            const matchedPart = attrValueMatch[0];
            const eqIdx = matchedPart.indexOf("=");
            const afterEq = matchedPart.substring(eqIdx + 1);
            const quote = afterEq.charAt(0);
            let cssText =
              quote === '"' || quote === "'" ? afterEq.substring(1) : afterEq;

            // 处理多属性的情况：取最后一个分号之后的内容
            const lastSemiIdx = cssText.lastIndexOf(";");
            const segment =
              lastSemiIdx >= 0
                ? cssText.substring(lastSemiIdx + 1).trimStart()
                : cssText;

            // 判断当前段是"样式值"位置还是"样式名"位置
            const styleValueMatch = segment.match(/([\w-]+)\s*:\s*([^;]*)$/);
            if (styleValueMatch) {
              items = getStyleValueCompletions(styleValueMatch[1]);
            } else {
              items = commonStyles.map((s) => {
                const docs: string[] = [s.description];
                if (s.type) docs.push(`类型: ${s.type}`);
                if (s.defaultValue) docs.push(`默认值: ${s.defaultValue}`);
                docs.push(getManufacturerInfo(s.manufacturers));
                const versionInfo = getVersionInfo(s.version);
                if (versionInfo) docs.push(versionInfo);
                return {
                  label: s.name,
                  kind: CompletionItemKind.Property,
                  detail: s.description,
                  documentation: {
                    kind: MarkupKind.Markdown,
                    value: docs.join("\n\n"),
                  },
                };
              });
            }
          } else {
            items = getAttributeValueCompletions(attrName);
          }
        } else {
          // 匹配属性名位置（排除已在属性值中的情况）
          const attrNameMatch = lineText.match(/<(\w+)[^>]*\s+([\w-]*)$/);
          if (attrNameMatch) {
            const tagName = attrNameMatch[1];
            items = getAttributeCompletions(tagName);
          } else {
            // 组件补全
            items = components.map((c) => {
              const docs: string[] = [c.description];
              docs.push(getManufacturerInfo(c.manufacturers));
              const versionInfo = getVersionInfo(c.version);
              if (versionInfo) docs.push(versionInfo);

              return {
                label: c.name,
                kind: CompletionItemKind.Property,
                detail: c.description,
                documentation: {
                  kind: MarkupKind.Markdown,
                  value: docs.join("\n\n"),
                },
              };
            });
          }
        }
      }

      // 在 style 区块提供样式补全
      if (block.type === "style") {
        const lineText = document.getText({
          start: { line: params.position.line, character: 0 },
          end: {
            line: params.position.line,
            character: params.position.character,
          },
        });

        // 匹配样式值位置
        const styleValueMatch = lineText.match(/([\w-]+)\s*:\s*([^;]*)$/);
        if (styleValueMatch) {
          const styleName = styleValueMatch[1];
          items = getStyleValueCompletions(styleName);
        } else {
          // 样式名补全
          items = commonStyles.map((s) => {
            const docs: string[] = [s.description];
            if (s.type) docs.push(`类型: ${s.type}`);
            if (s.defaultValue) docs.push(`默认值: ${s.defaultValue}`);
            docs.push(getManufacturerInfo(s.manufacturers));
            const versionInfo = getVersionInfo(s.version);
            if (versionInfo) docs.push(versionInfo);

            return {
              label: s.name,
              kind: CompletionItemKind.Property,
              detail: s.description,
              documentation: {
                kind: MarkupKind.Markdown,
                value: docs.join("\n\n"),
              },
            };
          });
        }
      }

      // 在 script 区块提供生命周期和 API 补全
      if (block.type === "script") {
        // 获取当前行内容，用于检测上下文
        const lineText = document.getText({
          start: { line: params.position.line, character: 0 },
          end: {
            line: params.position.line,
            character: params.position.character,
          },
        });

        // --- 1. 检测链式调用 (this.$element().xxx, this.$page.xxx, this.$app.xxx) ---

        // 检测 this.$element('xxx'). 模式
        const elementMatch = lineText.match(
          /this\.\$element\s*\(\s*['"][^'"]*['"]\s*\)\s*\.\s*([\w]*)$/,
        );
        if (elementMatch) {
          items = getDomElementCompletions();
        } else {
          // 检测 this.$page. 模式
          const pageMatch = lineText.match(/this\.\$page\s*\.\s*([\w]*)$/);
          if (pageMatch) {
            items = getPagePropertyCompletions();
          } else {
            // 检测 this.$app. 模式
            const appMatch = lineText.match(/this\.\$app\s*\.\s*([\w]*)$/);
            if (appMatch) {
              items = getAppPropertyCompletions();
            } else {
              // --- 2. 检测 this. 模式（允许 this 和 . 之间有空格） ---
              const thisMatch = lineText.match(/this\s*\.\s*([\w]*)$/);
              if (thisMatch) {
                items = getThisInstanceCompletions();
              } else {
                // --- 构建通用的 生命周期 + API 候选项（多个分支都会用到） ---
                const lifecycleItems = allLifecycle.map((l) => {
                  const docs: string[] = [l.description];
                  if (l.trigger) docs.push(`**触发时机:** ${l.trigger}`);
                  docs.push(getManufacturerInfo(l.manufacturers));
                  const versionInfo = getVersionInfo(l.version);
                  if (versionInfo) docs.push(versionInfo);

                  return {
                    label: l.name,
                    kind: CompletionItemKind.Method,
                    detail: l.description,
                    insertText: `${l.name}() {\n\t$0\n}`,
                    insertTextFormat: InsertTextFormat.Snippet,
                    documentation: {
                      kind: MarkupKind.Markdown,
                      value: docs.join("\n\n"),
                    },
                  };
                });

                const apiItems = apis.flatMap((api) =>
                  api.methods.map((m) => {
                    const docs: string[] = [`${api.fullName}.${m.name}`];
                    docs.push(m.description);
                    docs.push(
                      getManufacturerInfo(m.manufacturers || api.manufacturers),
                    );
                    const versionInfo = getVersionInfo(
                      m.version || api.version,
                    );
                    if (versionInfo) docs.push(versionInfo);

                    return {
                      label: `${api.name}.${m.name}`,
                      kind: CompletionItemKind.Function,
                      detail: m.description,
                      documentation: {
                        kind: MarkupKind.Markdown,
                        value: docs.join("\n\n"),
                      },
                    };
                  }),
                );

                // --- 3. 增强的顶层属性位置检测 ---
                // 即使 isPageLevelPropertyPosition 返回 false，也尝试通过启发式规则判断
                const lineTillCursor = lineText.trim();

                // 启发式判断：如果当前行内容为空，或者以逗号/空格结尾，
                // 或者看起来像对象键值对开头，推测用户想输入顶层属性（包括生命周期）
                const isHeuristicTopLevel =
                  /^[\s,]*$/.test(lineTillCursor) ||
                  lineTillCursor.endsWith(",") ||
                  lineTillCursor.endsWith(" ");

                if (
                  isHeuristicTopLevel ||
                  isPageLevelPropertyPosition(
                    content,
                    params.position.line,
                    lineText,
                  )
                ) {
                  // 在顶层时，合并：页面级属性（已包含生命周期） + API
                  const pageProps = getPageLevelPropertyCompletions();
                  items = [...pageProps, ...apiItems];
                } else {
                  // --- 4. 默认情况：普通 script 代码位置 ---
                  items = [...lifecycleItems, ...apiItems];
                }
              }
            }
          }
        }
      }

      return { isIncomplete: true, items };
    } catch (error) {
      connection.console.error(`Completion error: ${error}`);
      return { isIncomplete: false, items: [] };
    }
  });

  // 处理补全项的额外信息解析
  connection.onCompletionResolve((item: CompletionItem): CompletionItem => {
    try {
      return item;
    } catch (error) {
      connection.console.error(`Completion resolve error: ${error}`);
      return item;
    }
  });
}

/**
 * 获取属性名补全
 */
function getAttributeCompletions(tagName: string): CompletionItem[] {
  const items: CompletionItem[] = [];

  // 通用属性
  commonAttributes.forEach((attr) => {
    const docs: string[] = [attr.description];
    if (attr.type) docs.push(`类型: ${attr.type}`);
    if (attr.defaultValue) docs.push(`默认值: ${attr.defaultValue}`);
    docs.push(getManufacturerInfo(attr.manufacturers));
    const versionInfo = getVersionInfo(attr.version);
    if (versionInfo) docs.push(versionInfo);

    // 根据属性类型决定插入文本
    let insertText: string;
    if (attr.type === "boolean") {
      // 布尔类型属性，提供 true/false 两个选项
      insertText = `${attr.name}="\${1|true,false|}"`;
    } else if (attr.enumValues && attr.enumValues.length > 0) {
      // 有枚举值的属性，提供枚举值选择
      const values = attr.enumValues
        .map((ev) => {
          const enumInfo = normalizeEnumValue(ev);
          return enumInfo.value;
        })
        .join(",");
      insertText = `${attr.name}="\${1|${values}|}"`;
    } else {
      // 普通属性，插入 name="" 并将光标定位在引号内
      insertText = `${attr.name}="$1"`;
    }

    items.push({
      label: attr.name,
      kind: CompletionItemKind.Property,
      detail: attr.description,
      insertText: insertText,
      insertTextFormat: 2, // Snippet format
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    });
  });

  // 组件特定属性
  const component = components.find((c) => c.name === tagName);
  if (component?.attributes) {
    component.attributes.forEach((attr) => {
      const docs: string[] = [attr.description];
      if (attr.type) docs.push(`类型: ${attr.type}`);
      if (attr.defaultValue) docs.push(`默认值: ${attr.defaultValue}`);
      docs.push(getManufacturerInfo(attr.manufacturers));
      const versionInfo = getVersionInfo(attr.version);
      if (versionInfo) docs.push(versionInfo);

      // 根据属性类型决定插入文本
      let insertText: string;
      if (attr.type === "boolean") {
        // 布尔类型属性，提供 true/false 两个选项
        insertText = `${attr.name}="\${1|true,false|}"`;
      } else if (attr.enumValues && attr.enumValues.length > 0) {
        // 有枚举值的属性，提供枚举值选择
        const values = attr.enumValues
          .map((ev) => {
            const enumInfo = normalizeEnumValue(ev);
            return enumInfo.value;
          })
          .join(",");
        insertText = `${attr.name}="\${1|${values}|}"`;
      } else {
        // 普通属性，插入 name="" 并将光标定位在引号内
        insertText = `${attr.name}="$1"`;
      }

      items.push({
        label: attr.name,
        kind: CompletionItemKind.Property,
        detail: attr.description,
        insertText: insertText,
        insertTextFormat: 2, // Snippet format
        documentation: {
          kind: MarkupKind.Markdown,
          value: docs.join("\n\n"),
        },
      });
    });
  }

  return items;
}

/**
 * 获取属性值补全
 */
function getAttributeValueCompletions(attrName: string): CompletionItem[] {
  // 查找属性定义
  const attr = commonAttributes.find((a) => a.name === attrName);
  if (!attr?.enumValues) return [];

  return attr.enumValues.map((ev) => {
    const enumInfo = normalizeEnumValue(ev);
    const docs: string[] = [];
    if (enumInfo.description) docs.push(enumInfo.description);
    docs.push(getManufacturerInfo(enumInfo.manufacturers));
    const versionInfo = getVersionInfo(enumInfo.version);
    if (versionInfo) docs.push(versionInfo);

    return {
      label: enumInfo.value,
      kind: CompletionItemKind.Value,
      detail: enumInfo.description || attrName,
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    };
  });
}

/**
 * 获取样式值补全
 */
function getStyleValueCompletions(styleName: string): CompletionItem[] {
  const style = commonStyles.find((s) => s.name === styleName);
  if (!style) return [];

  // 有 enumValues 的枚举型样式（如 display、flex-direction、align-items）
  if (style.enumValues) {
    return style.enumValues.map((ev) => {
      const enumInfo = normalizeEnumValue(ev);
      const docs: string[] = [];
      if (enumInfo.description) docs.push(enumInfo.description);
      docs.push(getManufacturerInfo(enumInfo.manufacturers));
      const versionInfo = getVersionInfo(enumInfo.version);
      if (versionInfo) docs.push(versionInfo);

      return {
        label: enumInfo.value,
        kind: CompletionItemKind.Value,
        detail: enumInfo.description || styleName,
        documentation: {
          kind: MarkupKind.Markdown,
          value: docs.join("\n\n"),
        },
      };
    });
  }

  // 没有 enumValues 的样式：根据 type 提供通用建议值
  const type = style.type || "string";
  const commonValues: Array<{ value: string; desc?: string }> = [];

  if (type === "length" || type === "percentage") {
    // 长度/百分比类：width、height、padding、margin、border-radius、border-width 等
    commonValues.push(
      { value: "auto", desc: "自动计算" },
      { value: "0", desc: "零值" },
      { value: "10px", desc: "固定像素" },
      { value: "50%", desc: "相对父容器" },
      { value: "100%", desc: "填满父容器" },
      { value: "50vh", desc: "视窗高度 50%" },
      { value: "50vw", desc: "视窗宽度 50%" },
      { value: "inherit", desc: "继承父元素" },
    );
  } else if (type === "number") {
    // 数字类：flex、flex-grow、flex-shrink、opacity、left/top/right/bottom 等
    commonValues.push(
      { value: "0", desc: "零值" },
      { value: "1", desc: "默认值" },
      { value: "auto", desc: "自动计算" },
      { value: "inherit", desc: "继承父元素" },
    );
  } else if (type === "color") {
    // 颜色类：color、background-color、border-color 等
    commonValues.push(
      { value: "#ffffff", desc: "白色" },
      { value: "#000000", desc: "黑色" },
      { value: "#ff0000", desc: "红色" },
      { value: "#00ff00", desc: "绿色" },
      { value: "#0000ff", desc: "蓝色" },
      { value: "transparent", desc: "完全透明" },
      { value: "inherit", desc: "继承父元素" },
    );
  } else {
    // 字符串类：background 等
    commonValues.push(
      { value: "auto", desc: "自动计算" },
      { value: "none", desc: "不设置" },
      { value: "inherit", desc: "继承父元素" },
    );
  }

  // 如果有默认值，把默认值放在最前面
  const items: CompletionItem[] = [];
  if (style.defaultValue) {
    items.push({
      label: style.defaultValue,
      kind: CompletionItemKind.Value,
      detail: `默认值：${style.defaultValue}`,
      documentation: {
        kind: MarkupKind.Markdown,
        value: `${style.description}\n\n**默认值:** \`${style.defaultValue}\``,
      },
    });
  }

  for (const v of commonValues) {
    // 避免默认值重复
    if (style.defaultValue && v.value === style.defaultValue) continue;
    items.push({
      label: v.value,
      kind: CompletionItemKind.Value,
      detail: v.desc || styleName,
      documentation: {
        kind: MarkupKind.Markdown,
        value: `${style.description}\n\n**类型:** ${type}`,
      },
    });
  }

  return items;
}

/**
 * 获取 this 实例补全（this.）
 */
function getThisInstanceCompletions(): CompletionItem[] {
  const items: CompletionItem[] = [];

  // 方法补全
  thisInstance.methods.forEach((method) => {
    const docs: string[] = [method.description];
    if (method.params && method.params.length > 0) {
      docs.push("**参数:**");
      method.params.forEach((p) => {
        docs.push(
          `- \`${p.name}\` (${p.type}): ${p.description}${p.required ? " (必填)" : ""}`,
        );
      });
    }
    if (method.returnType) {
      docs.push(`**返回:** ${method.returnType}`);
      if (method.returnDescription) {
        docs.push(method.returnDescription);
      }
    }
    if (method.deprecated) {
      docs.push(`**已废弃:** ${method.deprecated}`);
    }
    docs.push(getManufacturerInfo(method.manufacturers));
    const versionInfo = getVersionInfo(method.version);
    if (versionInfo) docs.push(versionInfo);
    if (method.example) {
      docs.push("**示例:**");
      docs.push("```javascript\n" + method.example + "\n```");
    }

    items.push({
      label: method.name,
      kind: CompletionItemKind.Method,
      detail: method.description,
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    });
  });

  // 属性补全
  if (thisInstance.properties) {
    thisInstance.properties.forEach((prop) => {
      const docs: string[] = [prop.description];
      if (prop.type) {
        docs.push(`**类型:** ${prop.type}`);
      }
      docs.push(getManufacturerInfo(prop.manufacturers));
      const versionInfo = getVersionInfo(prop.version);
      if (versionInfo) docs.push(versionInfo);
      if (prop.example) {
        docs.push("**示例:**");
        docs.push("```javascript\n" + prop.example + "\n```");
      }

      items.push({
        label: prop.name,
        kind: CompletionItemKind.Property,
        detail: prop.description,
        documentation: {
          kind: MarkupKind.Markdown,
          value: docs.join("\n\n"),
        },
      });
    });
  }

  return items;
}

/**
 * 获取 DOM 元素方法补全（this.$element('id').）
 */
function getDomElementCompletions(): CompletionItem[] {
  // 从 $element 方法的 returnMethods 获取
  const elementMethod = thisInstance.methods.find((m) => m.name === "$element");
  if (!elementMethod?.returnMethods) return [];

  return elementMethod.returnMethods.map((method) => {
    const docs: string[] = [method.description];
    if (method.params && method.params.length > 0) {
      docs.push("**参数:**");
      method.params.forEach((p) => {
        docs.push(
          `- \`${p.name}\` (${p.type}): ${p.description}${p.required ? " (必填)" : ""}`,
        );
      });
    }
    if (method.returnType) {
      docs.push(`**返回:** ${method.returnType}`);
    }
    docs.push(getManufacturerInfo(method.manufacturers));
    const versionInfo = getVersionInfo(method.version);
    if (versionInfo) docs.push(versionInfo);
    if (method.example) {
      docs.push("**示例:**");
      docs.push("```javascript\n" + method.example + "\n```");
    }

    return {
      label: method.name,
      kind: CompletionItemKind.Method,
      detail: method.description,
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    };
  });
}

/**
 * 获取 $page 属性补全（this.$page.）
 */
function getPagePropertyCompletions(): CompletionItem[] {
  const pageProp = thisInstance.properties?.find((p) => p.name === "$page");
  if (!pageProp) return [];

  const items: CompletionItem[] = [];

  // 子属性
  if (pageProp.properties) {
    pageProp.properties.forEach((prop) => {
      items.push({
        label: prop.name,
        kind: CompletionItemKind.Property,
        detail: prop.description,
        documentation: {
          kind: MarkupKind.Markdown,
          value: `**类型:** ${prop.type || "any"}\n\n${prop.description}`,
        },
      });
    });
  }

  // 方法
  if (pageProp.methods) {
    pageProp.methods.forEach((method) => {
      const docs: string[] = [method.description];
      if (method.params && method.params.length > 0) {
        docs.push("**参数:**");
        method.params.forEach((p) => {
          docs.push(
            `- \`${p.name}\` (${p.type}): ${p.description}${p.required ? " (必填)" : ""}`,
          );
        });
      }
      if (method.returnType) {
        docs.push(`**返回:** ${method.returnType}`);
      }
      if (method.example) {
        docs.push("**示例:**");
        docs.push("```javascript\n" + method.example + "\n```");
      }

      items.push({
        label: method.name,
        kind: CompletionItemKind.Method,
        detail: method.description,
        documentation: {
          kind: MarkupKind.Markdown,
          value: docs.join("\n\n"),
        },
      });
    });
  }

  return items;
}

/**
 * 获取 $app 属性补全（this.$app.）
 */
function getAppPropertyCompletions(): CompletionItem[] {
  const appProp = thisInstance.properties?.find((p) => p.name === "$app");
  if (!appProp) return [];

  const items: CompletionItem[] = [];

  // 子属性
  if (appProp.properties) {
    appProp.properties.forEach((prop) => {
      items.push({
        label: prop.name,
        kind: CompletionItemKind.Property,
        detail: prop.description,
        documentation: {
          kind: MarkupKind.Markdown,
          value: `**类型:** ${prop.type || "any"}\n\n${prop.description}`,
        },
      });
    });
  }

  return items;
}

/**
 * 检测是否在页面级属性位置（export default {} 顶层）
 */
function isPageLevelPropertyPosition(
  content: string,
  line: number,
  lineText: string,
): boolean {
  // 检查当前行是否只包含缩进和属性名（表示在对象顶层）
  const trimmed = lineText.trim();
  if (!trimmed || trimmed.startsWith("//") || trimmed.startsWith("/*")) {
    return false;
  }

  // 检查是否在 export default 的对象内
  const lines = content.split("\n");
  let braceCount = 0;
  let inExportDefault = false;

  for (let i = 0; i <= line; i++) {
    const currentLine = lines[i];

    // 检测 export default
    if (currentLine.includes("export default")) {
      inExportDefault = true;
    }

    // 跳过单行注释（// 及其后内容）
    let code = currentLine;
    const lineCommentIdx = code.indexOf("//");
    if (lineCommentIdx >= 0) code = code.substring(0, lineCommentIdx);

    // 计算大括号层级（粗略跳过字符串和模板字符串）
    // 状态: normal | 'str-single' | "str-double" | `template` | block-comment
    let state: "normal" | "single" | "double" | "template" | "block" = "normal";
    for (let j = 0; j < code.length; j++) {
      const ch = code[j];
      const next = code[j + 1];

      if (state === "normal") {
        if (ch === "/" && next === "*") {
          state = "block";
          j++;
          continue;
        }
        if (ch === "'") {
          state = "single";
          continue;
        }
        if (ch === '"') {
          state = "double";
          continue;
        }
        if (ch === "`") {
          state = "template";
          continue;
        }
        if (ch === "{") braceCount++;
        else if (ch === "}") braceCount--;
      } else if (state === "single") {
        if (ch === "\\") {
          j++;
          continue;
        } // 转义字符
        if (ch === "'") state = "normal";
      } else if (state === "double") {
        if (ch === "\\") {
          j++;
          continue;
        }
        if (ch === '"') state = "normal";
      } else if (state === "template") {
        if (ch === "\\") {
          j++;
          continue;
        }
        if (ch === "`") state = "normal";
      } else if (state === "block") {
        if (ch === "*" && next === "/") {
          state = "normal";
          j++;
          continue;
        }
      }
    }
  }

  // 在 export default 后的第一层对象内（braceCount === 1 表示在 export default {} 内）
  return inExportDefault && braceCount === 1;
}

/**
 * 获取页面级属性补全（export default {} 顶层）
 * 合并页面级属性和自定义组件属性
 */
function getPageLevelPropertyCompletions(): CompletionItem[] {
  // 合并两个属性列表，以 name 去重（页面级属性优先）
  const merged = new Map<string, (typeof pageLevelProperties)[0]>();

  // 先添加自定义组件属性
  customComponentProperties.forEach((prop) => merged.set(prop.name, prop));
  // 再添加页面级属性（会覆盖同名的自定义组件属性）
  pageLevelProperties.forEach((prop) => merged.set(prop.name, prop));

  const items: CompletionItem[] = Array.from(merged.values()).map((prop) => {
    const docs: string[] = [prop.description];
    if (prop.version) {
      const versionInfo = getVersionInfo(prop.version);
      if (versionInfo) docs.push(versionInfo);
    }
    if (prop.deprecated) {
      docs.push(`**已废弃:** ${prop.deprecated}`);
    }
    if (prop.example) {
      docs.push("**示例:**");
      docs.push("```javascript\n" + prop.example + "\n```");
    }

    return {
      label: prop.name,
      kind: CompletionItemKind.Property,
      detail: prop.description,
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    };
  });

  // 添加生命周期方法（onInit、onReady、onShow、onHide、onDestroy 等）
  // 这些方法在 export default {} 顶层作为属性使用，必须包含在这里
  const seenLifecycle = new Set<string>();
  for (const l of allLifecycle) {
    if (seenLifecycle.has(l.name)) continue;
    seenLifecycle.add(l.name);

    const docs: string[] = [l.description];
    if (l.trigger) docs.push(`**触发时机:** ${l.trigger}`);
    docs.push(getManufacturerInfo(l.manufacturers));
    const versionInfo = getVersionInfo(l.version);
    if (versionInfo) docs.push(versionInfo);

    items.push({
      label: l.name,
      kind: CompletionItemKind.Method,
      detail: l.description,
      insertText: `${l.name}() {\n\t$0\n}`,
      insertTextFormat: InsertTextFormat.Snippet,
      documentation: {
        kind: MarkupKind.Markdown,
        value: docs.join("\n\n"),
      },
    });
  }

  return items;
}
