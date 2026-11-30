# 快应用样式能力完善（spec）

## 背景

语言插件已具备：模板 class 未定义诊断、样式类选择器未使用诊断、`<style>` 属性/枚举值补全及组件私有样式作用域过滤（`classStyle.ts`、`cssCompletion.ts`）。剩余样式相关能力尚未实现：

- 模板 `class="..."` 内没有类名补全、hover、定义跳转；
- `<style>` 中选择器没有基于模板已用 class/id 的补全；
- 没有 CSS 诊断（未知属性、非法枚举值、重复属性、重复选择器）；
- JS 相对路径导入的“点击跳转到源文件”没有回归测试；现有实现仅依赖 Volar 内置 TypeScript 服务。

## 范围

按用户已确认的四项依次实现，并补 LSP 回归测试：

1. 模板 class 补全 + hover + 定义跳转
2. `<style>` 选择器补全（输入 `.` / `#` 时）
3. CSS 诊断
4. JS 导入跳转的回归验证（必要时补最小实现）

## 非目标

- 不处理动态 `class="{{ ... }}"` 的补全/hover/跳转（保持现有诊断的跳过策略）。
- 不处理 `<style lang="less/scss">`，仅处理根 `.ux` 的 `<style>` 区块。
- 不展开 `@media` / `@supports` 等嵌套规则内部的选择器补全与属性诊断。
- 不新增文档，不修改现有诊断文案与开关语义。

## 设计

### 1. 共享 CSS 文本解析（新增 `packages/language-service/src/cssText.ts`）

- `stripCssComments(text)`：把注释替换为等长空白，保证偏移不变。
- `parseCssRules(text)`：解析顶层规则，返回 `{ selector, selectorStart, selectorEnd, bodyStart, bodyEnd, nested }`；遇到嵌套 `{}` 时整体跳过内部规则，仅标记 `nested: true`。
- `parseCssDeclarations(text, rule)`：解析规则体内声明，返回 `{ name, nameStart, nameEnd, value, valueStart, valueEnd }`；`nested` 规则返回空数组。
- `parseSelectorList(rule, text)`：按逗号切分选择器并保留原始偏移。
- 解析需跳过字符串与注释，保证偏移可直接用于 `document.positionAt`。

### 2. class 补全 / hover / 定义（修改 `classStyle.ts`）

`createClassStylePlugin` 的能力与返回对象扩展：

- capabilities 增加 `completionProvider: { triggerCharacters: ['.', '#'] }`、`hoverProvider: true`、`definitionProvider: true`。
- 服务对象增加 `isAdditionalCompletion: true`，与 HTML 服务补全并列返回。

模板侧（`document.languageId === 'html'`）：

- 用现有 `findAttributeValueContext` 定位 `class` 属性；值含 `{{`/`}}` 时直接返回。
- 以空白分词取光标所在 class token 与已输入前缀。
- `provideCompletionItems`：补全 `<style>` 中定义的类名，`CompletionItemKind.Value`，`detail` 标注来源，`textEdit` 仅替换当前前缀，返回 `{ isIncomplete: true, items }`。
- `provideHover`：当 token 命中样式类选择器时，返回 Markdown（`**\\`.name\\`**` + 完整 CSS 规则代码块）并设置 token 范围。
- `provideDefinition`：返回 `LocationLink[]`，`targetUri` 为根 `.ux`，`targetRange` 为规则区间，`targetSelectionRange` 为 `.name` 中 name 的区间（从根文本偏移换算）。
- 复用 `collectStyleRules(rootText)`（新增）与现有 `importNames`/`parseTemplateTags`；导入组件上的 class 不参与。

样式侧（`document.languageId === 'css'`）：

- 与 `cssCompletion.ts` 相同：读取根文本并以 `<style>` 内容与当前 CSS 文本全等作为作用域判定。
- 仅当光标处于顶层选择器位置（自上一个 `}`/`;` 之后、且其后没有 `{`）时生效。
- 匹配 `/[.#]([-\w]*)$/` 取前缀；从模板静态 `class` / `id` 属性收集候选，跳过动态值。
- 已存在同名 `.name` / `#name` 规则的候选不返回，避免重复选择器。
- 类名 `CompletionItemKind.Class`（`sortText` 前缀 `0_`），id 使用 `CompletionItemKind.Reference`（`1_`）；`textEdit` 只替换 `./#` 之后的名称。

### 3. CSS 诊断（新增 `cssDiagnostic.ts` 并在 `index.ts` 注册）

插件名 `velo-quickapp-css-diagnostic`，`diagnosticProvider`；仅处理 `languageId === 'css'` 且 `isDiagnosticEnabled('style')`，并确认当前 CSS 文本等于根 `.ux` 的 `<style>` 内容。

允许属性集合：

- `commonData.styles`；
- 当前文件模板中出现的组件标签的私有样式（`supportedStyles(tag)` / `getComponentStyles`），同名属性合并枚举值。

检查项（均为 `DiagnosticSeverity.Warning`，`source: 'velo-quickapp'`）：

- 未知属性：`Unknown style property 'foo'.`；跳过 `--*`、无法识别的属性名、`@` 规则与嵌套规则体。
- 非法枚举值：属性存在枚举值时校验单个字母/连字符值；跳过 `var()`、函数、引号、`{{ }}`、多值；文案 `Invalid value 'x' for 'flex-direction'.`。
- 重复属性：同一规则体内第二次及以后出现：`Duplicate style property 'color'.`。
- 重复选择器：同文件同名选择器第二处起：`Duplicate selector '.box'.`；按选择器列表逐项比较，归一化空白。

### 4. JS 导入跳转

先在 `test-lsp.mjs` 增加 fixture：

- `js-import.ux`：脚本中 `import { helper } from './helper';` 并调用 `helper()`；
- `helper.js`：`export function helper() { return 1; }`。

请求 `textDocument/definition`：

- 若 Volar/TypeScript 已能返回 `helper.js` 位置，仅保留断言，不新增插件。
- 若无法跳转，则新增 `jsImport.ts`（最小实现）并注册：
  - 仅处理 `.ux` 内嵌脚本中的相对路径 `import ... from './x'`、`import './x'`、`require('./x')`；
  - 依次尝试 `x`、`x.js`、`x.ts`、`x.json`、`x/index.js`、`x/index.ts`；
  - 命名导入定位到目标文件对应 `export function/const/let/var/class` 声明，默认导入定位到 `export default`，否则定位文件开头；
  - 返回 `LocationLink`，`targetUri` 为目标文件。

## 验证

1. `pnpm -r run typecheck` 通过。
2. `pnpm test` 通过，新增断言覆盖：
   - 模板 class 补全（含前缀过滤）；
   - class hover 内容与范围；
   - class 定义跳转到 `<style>` 规则；
   - `<style>` 中输入 `.` / `#` 的选择器补全；
   - 未知 CSS 属性、非法枚举值、重复属性、重复选择器四类诊断；
   - JS 相对导入定义跳转到源文件。
3. 不破坏现有 113 项断言。

## 风险与约束

- CSS 诊断需要保守跳过动态/函数值，避免把 `var()`、`url()`、计算值误报。
- 选择器补全仅在能确认 CSS 属于某个 `.ux` 的 `<style>` 时启用，避免影响独立 CSS 文件。
- 所有新增诊断遵循现有 `velo.diagnostics.style` 开关。
