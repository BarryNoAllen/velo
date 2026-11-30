# 快应用插件：模板事件/ID 诊断、诊断开关、class 校验与脚本大纲

## 背景

项目为基于 Volar 的快应用 (`.ux`) VS Code 插件。上一轮已完成脚本侧诊断（重复声明、缺失逗号、未定义 `this` 成员）。本 Spec 落地剩余功能：

1. 模板事件处理器缺失诊断 + QuickFix
2. id 校验（重复 id、`$element` / `$child` 引用不存在 id）
3. 诊断开关配置（script / template / style）
4. class 与样式选择器一致性校验
5. 脚本侧文档符号（大纲）

约定：诊断 `source` 统一为 `velo-quickapp`；面向用户的诊断文案一律英文；补全 `sortText` 前缀 `0_`；保持包体积。

## 关键约束与已验证事实

- 根虚拟文档 `languageId=quickapp`，其 mapping 未开启 `structure`，`provideDocumentSymbols` 对根文档不会被调用；需在 `html` / `javascript` 虚拟文档上实现。
- 模板大纲已由 `volar-service-html` 提供，本 Spec 只补**脚本大纲**，避免重复。
- Volar 的 `transformWorkspaceEdit` 对非嵌入式 URI 的编辑原样保留，故模板侧 QuickFix 可用根 `.ux` URI 编辑 script 区块。
- `page.ux` 中 `onchanged="onChanged"` 的处理器为组件顶层方法（不在 `methods`），事件校验必须纳入顶层成员。
- 测试客户端对 `workspace/configuration` 返回 `[null]`，配置模块需将空值视为默认开启。

## 功能 1：模板事件处理器缺失诊断

新增 `packages/language-service/src/eventHandler.ts`，插件名 `velo-quickapp-event-handler`。

能力：
- `diagnosticProvider`（html 虚拟文档）
- `codeActionProvider`：`[CodeActionKind.QuickFix]`

判定逻辑（`provideDiagnostics`，仅 `document.languageId === 'html'`）：
1. `parseTemplateTags(document.getText())`，跳过 closing 与结构化标签 `block/slot/import/template/script/style`。
2. 事件属性判定：
   - 取属性名小写，按 `.` 截断修饰符：`base = name.toLowerCase().split('.')[0]`。
   - `base` 以 `@` 开头且长度 > 1：视为事件，事件名 = `base.slice(1)`。
   - `base` 以 `on` 开头且长度 > 2：仅当事件名属于该标签已知事件集合时才视为事件（避免 `once` 等误判）。已知事件集合 = `commonData.events` + 内置组件 `componentMap` 的 `events` + 导入组件事件属性名（来自 `getImportedComponentFields` 的 `@x` / `onx`）。
3. 取值 `raw = text.slice(valueStart, valueEnd).trim()`：
   - 空值、包含 `{{` 或 `}}`、非 `/^[A-Za-z_$][\w$]*$/`（如 `foo()`、`a + b`）一律跳过。
4. 合法处理器名集合：若根文本无 `script` 或无 `export default`，整体跳过；否则收集：
   - `extractComponentFields(rootText)` 全部字段名；
   - `export default { ... }` 顶层成员名（用 `findMatching` + `splitEntries` 遍历）。
5. 名称不在集合内时，在值区间报 Warning：
   `Event handler 'foo' is not defined in 'methods'.`

QuickFix（`provideCodeActions`，仅 html）：
- 根据 `range` 定位所在事件属性，且其值满足上述“裸标识符 + 未定义”条件。
- 计算根文本中 `methods: {` 的 `{` 偏移（`/\bmethods\s*:\s*\{/` + `findMatching`）：
  - 存在：插入 `\n    <name>() {}\n` 到 `{` 之后；
  - 不存在：在 `export default {` 的 `{` 之后插入 `\n  methods: {\n    <name>() {}\n  },\n`。
- 编辑以 `resolveRootUri(document.uri).toString()` 为 key，title：`Declare method '<name>'`，kind `QuickFix`。

## 功能 2：id 校验

新增 `packages/language-service/src/idDiagnostic.ts`，插件名 `velo-quickapp-id`，仅 `diagnosticProvider`。

模板侧（html）：
- 解析标签的 `id` 静态值（跳过空值、含 `{{`）。
- 重复 id 在后续出现处报 Warning：
  `Duplicate id 'dup'. Ids must be unique within a component.`

脚本侧（javascript / typescript）：
- 读取根文本，解析 `template` 区块；收集全部静态 `id` 与导入组件标签上的静态 `id`（导入名通过 `<import name="...">` 正则获取）。
- 用 `codeMask` 跳过字符串/注释后匹配字面量调用：
  - `this.$element('x')` / `this.$child('x')`，仅处理引号字符串字面量。
  - 仅校验形如 `/^[A-Za-z_$][\w$-]*$/` 的 id（规避测试标记与非常规 id）。
- `$element`：id 不在全部 id 集合中 → Warning：
  `Element id 'native1' referenced by '$element' is not defined in the template.`
- `$child`：id 不在导入组件 id 集合中 → Warning：
  `Component id 'dup' referenced by '$child' is not defined on an imported component.`
- 根文本无 `template` 区块时跳过脚本侧检查。

## 功能 3：诊断开关

新增 `packages/language-service/src/config.ts`：
- 导出 `DiagnosticSettings { script; template; style }`
- 导出 `updateDiagnosticSettings(value: unknown): void`：`value` 非对象时恢复默认全开；否则 `!== false` 视为开启。
- 导出 `isDiagnosticEnabled(kind): boolean`。

在以下插件 `provideDiagnostics` 开头增加开关判断：
- script：`scriptRules.ts`、`propsDiagnostic.ts`、`computed.ts`
- template：`tagDiagnostic.ts`、`customComponent.ts`、`emptyAttribute.ts`、`directiveDiagnostic.ts`、`directives.ts`、`templateExpression.ts`、`modelDirective.ts`、`resourcePath.ts`、`slot.ts`、`eventHandler.ts`、`idDiagnostic.ts`（html 分支）、`classStyle.ts`（html 分支）
- style：`classStyle.ts`（css 分支）

从 `packages/language-service/src/index.ts` 导出上述 config 函数。

`packages/vscode/package.json` 增加 `contributes.configuration`：
- `velo.diagnostics.script`、`velo.diagnostics.template`、`velo.diagnostics.style`，均为 `boolean`，默认 `true`，英文 description。

`packages/vscode/src/extension.ts`：`clientOptions.synchronize` 增加 `configurationSection: 'velo'`。

`packages/language-server/src/index.ts`：
- `onInitialize` 中异步调用 `refreshSettings()`（内部 `connection.workspace.getConfiguration('velo.diagnostics')` → `updateDiagnosticSettings`）。
- `connection.onDidChangeConfiguration(() => void refreshSettings())`。
- CSS 服务 `getLanguageSettings` 的 `validate` 改为 `isDiagnosticEnabled('style')`。

## 功能 4：class 与样式选择器一致性

新增 `packages/language-service/src/classStyle.ts`，插件名 `velo-quickapp-class-style`，仅 `diagnosticProvider`。

工具：
- `parseClassSelectors(text, baseOffset)`：按 `}` 分段，取每段 `{` 前的选择器文本，正则 `/\.([A-Za-z_][\w-]*)/g` 收集类名与绝对偏移（用于 css 文档）。
- `collectTemplateClasses(rootText)`：定位 `template` 区块，遍历标签 `class` 属性：
  - 含 `{{` → 标记 `hasDynamic = true` 并跳过；
  - 否则按空白切分，记录类名与偏移；
  - 记录标签名，导入组件通过 `<import name>` 集合判定。
- `collectStyleClassNames(rootText)`：定位全部 `style` 区块，复用 `parseClassSelectors` 取类名集合。

诊断：
- html 分支：对每个非导入组件标签的静态 class token，若根文本存在 `style` 区块且类名不在样式类名集合中：
  Warning `Class 'missing' is not defined in <style>.`
- css 分支：对当前 style 文档中的每个类选择器，若 `template` 存在且无动态 class，且类名未被模板使用：
  `DiagnosticSeverity.Hint`，`Class selector '.unused' is not used in the template.`
- 无 `style` 区块（html 分支）或无 `template` 区块（css 分支）时跳过，避免误报。

## 功能 5：脚本文档符号（大纲）

新增 `packages/language-service/src/symbols.ts`，插件名 `velo-quickapp-script-symbols`，能力 `documentSymbolProvider: true`，仅处理 `javascript` / `typescript`。

逻辑：
1. 定位 `export default {`，`findMatching` 得对象区间。
2. `splitEntries(document.getText(), open, close)` 取顶层成员：
   - 符号名 = 成员 key；`range` = `keyStart..valueEnd`（无值时到 key 末尾）；`selectionRange` = 成员名区间。
   - 类型：方法 → `SymbolKind.Method`；对象区块（data/public/protected/private/props/computed/methods）→ `SymbolKind.Object`；数组 → `SymbolKind.Array`；其余 `SymbolKind.Property`。
3. 对值为 `{` 的区块递归一层 `splitEntries`，子成员作为 `children`（方法 `Method`，其余 `Property`）。
4. 空 key 跳过；递归深度 1，避免大纲膨胀。

## 功能 6：测试与发布

`packages/vscode/scripts/test-lsp.mjs` 新增：
- 事件处理器：缺失告警、合法/动态/调用表达式不误报、QuickFix 标题断言。
- id：重复 id、`$element` / `$child` 未知 id、合法与动态不误报。
- class/样式：未知 class 告警、未使用选择器 Hint、动态 class 抑制未使用检查、导入组件 class 跳过。
- 脚本大纲：`textDocument/documentSymbol` 返回包含 `data`、`methods`、方法名。
- 配置：读取 `packages/vscode/package.json`，断言三个配置项存在且默认 `true`。

发布：
- `packages/vscode/package.json` `version` 升为 `0.0.37`，`package` 脚本输出改为 `velo-quickapp-0.0.37.vsix`。
- 打包后删除旧 `velo-quickapp-0.0.36.vsix`（若存在）。

## 验证步骤

1. `pnpm -r run typecheck`
2. `pnpm test`（根脚本：`pnpm build` + `test:lsp`），全部用例通过。
3. `pnpm --filter velo-vscode run package`，确认生成 `velo-quickapp-0.0.37.vsix`。
4. 删除旧 vsix。
5. 汇报新增能力、诊断文案与测试数量。

## 不做的事

- 不实现模板大纲（保留 `volar-service-html` 现成能力，避免重复符号）。
- 不改变现有诊断语义与文案；新诊断沿用 `velo-quickapp` source 与英文文案。
- 不引入新依赖。
