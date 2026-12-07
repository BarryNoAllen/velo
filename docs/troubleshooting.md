# Velo 快应用插件：问题排查与修复记录

记录排查过程中定位到的根因与对应修复，便于后续遇到同类现象时快速对照。
每个条目按「现象 → 根因 → 修复 → 验证」组织。

---

## 一、通用排查流程

1. **先确认版本真的装上了**
   打开输出面板「Velo 快应用」，第一行会打印当前扩展版本。
   若版本号不是最新的，说明 VSIX 没装成功或被旧版本覆盖，功能表现会与代码完全不同。

2. **安装后必须重载窗口**
   `language-configuration.json`、`package.json` 中的语言/配置贡献点只有在窗口加载时读取，仅重装 VSIX 不生效，必须 `Developer: Reload Window`。

3. **确认文件语言模式**
   只有语言 ID 为 `quickapp` 的 `.ux` 文件才会挂载语言服务；被别的扩展抢注为 `html`/`plaintext` 时所有功能都会消失。

4. **看服务端日志**
   语言服务通过 `process.stderr.write` 输出内部日志，可在输出面板或调试控制台查看数据加载、自定义数据识别等情况。

5. **用 LSP 回归测试复现，而不是只看编辑器**
   `packages/vscode/scripts/test-lsp.mjs` 直接启动 `dist/server.js` 发 LSP 请求，用 `/*MARKER*/` 定位光标。
   服务端能返回正确结果、编辑器里却不行时，问题一定在客户端（`packages/vscode/src/extension.ts`）。

6. **改完重新走一遍完整链路**
   `pnpm -r run typecheck` → `pnpm test` → 修改 `packages/vscode/package.json` 版本 → `pnpm --filter velo-vscode package`。
   打包后确认 VSIX 体积和文件列表（应包含 `schemas/velo.data.schema.json`、`language-configuration.json`）。

---

## 二、能力归属原则

| 能力 | 位置 | 原因 |
| --- | --- | --- |
| 补全、hover、诊断、跳转、重命名 | 语言服务（Volar 插件） | 需要解析 `.ux` 结构与跨文件信息 |
| 主动弹出补全、补括号、插入片段 | VS Code 客户端 | 服务端只返回候选，无法触发 UI 行为 |
| 格式化 | 服务端声明能力 + 客户端 Prettier | 需 `documentFormattingProvider: true` 才会注册 |
| 项目脚手架、右键菜单、自定义数据加载 | VS Code 客户端 | 依赖 VS Code API 与文件系统 |

判断口诀：**“返回什么”在服务端，“什么时候弹/改文本”在客户端。**

---

## 三、问题记录

### 1. 功能整体没生效 / 仍表现为旧版本

- 现象：代码提示、诊断时有时无，日志版本停在旧号。
- 根因：VSIX 未真正安装，或安装后未重载窗口。
- 修复：确认输出面板版本；重新安装并 `Reload Window`；必要时删除旧 VSIX 再装。
- 参考：`packages/vscode/package.json` 的 `version` 与打包产物必须一致。

### 2. 格式化时跳转扩展商店

- 现象：执行格式化提示搜索 `category:formatters quickapp`。
- 根因：`templateFormat.ts` 的 `capabilities` 为空，Volar 不会向客户端注册格式化能力。
- 修复：声明 `capabilities: { documentFormattingProvider: true }`；客户端 middleware 优先使用项目内的 `prettier` + `prettier-plugin-ux`，失败再回退服务端格式化。
- 文件：`packages/language-service/src/templateFormat.ts`、`packages/vscode/src/prettierFormat.ts`、`packages/vscode/src/extension.ts`
- 验证：初始化结果里 `documentFormattingProvider` 为真；LSP 直接调用 `textDocument/formatting` 会绕过注册，不能作为唯一依据。

### 3. 布尔属性引号内没有取值提示（如 `forcedark=""`）

- 现象：`overflow=""` 有 `visible/hidden`，`forcedark=""` 什么都没有。
- 根因：布尔属性数据只有 `type: 'boolean'`，没有 `values`，而补全只读取 `values`。
- 修复：`providers.ts` 的 `attributeValueNames` 统一出口——有 `values` 用枚举，布尔回退 `['true','false']`。所有属性共用，不是逐属性补丁。
- 文件：`packages/language-service/src/providers.ts`
- 验证：断言「布尔属性值补全 true/false」「公共枚举属性值补全 visible/hidden」。

### 4. 输入 `="` 后不主动弹补全

- 现象：候选数据存在，但必须手动 `Ctrl+Space`。
- 根因：服务端只返回候选，是否弹窗由编辑器决定。
- 修复：客户端在文本变更 / 光标移动后判断光标是否位于属性值引号内，调用 `editor.action.triggerSuggest`。
- 文件：`packages/vscode/src/extension.ts`（`triggerAttributeValueSuggestions`、`triggerAttributeValueSuggestionsOnSelection`）
- 注意：候选仍会被已输入前缀过滤，例如 `overflow="f"` 时 `visible/hidden` 不匹配而不显示，这是 VS Code 行为，不是数据缺失。

### 5. 输入属性名后选中补全项，光标在引号内仍无提示

- 现象：输入 `o` 选中 `overflow=""`，光标在引号中没有任何候选。
- 根因：属性名补全是一次性插入整段 `overflow=""`，不产生“输入引号”事件，只监听引号输入的触发器从未执行。
- 修复：文本变更时额外识别 `=(""|'')` 整体插入；并新增光标移动监听，光标进入空属性值也会触发。
- 文件：`packages/vscode/src/extension.ts`

### 6. `{{li}}` 里没有字段补全

- 现象：光标停在 `}}` 之前时无任何补全。
- 根因：判断表达式是否闭合使用 `text.lastIndexOf('}}', offset)`，紧贴光标的 `}}` 起始位置正好等于 `offset`，被误判为“表达式已结束”。
- 修复：改为 `lastIndexOf('}}', offset - 1)`，只把光标之前结束的 `}}` 视为闭合。
- 文件：`packages/language-service/src/templateExpression.ts`

### 7. `{{ }}` 不自动补 `}}`

- 现象：`<text>{{</text>` 只出现 `{{`；换行写法正常。
- 根因：VS Code 在 `languageDefined` 模式下，只有光标后字符属于 `autoCloseBefore` 时才会自动闭合，默认集合不含 `<`；而 HTML 文本节点里 `{` 后面通常正是 `</text>` 的 `<`。
- 修复：
  - `language-configuration.json` 增加 `"autoCloseBefore": ";:.,=}])>< \n\t</>"`；
  - 客户端 `ensureTemplateBraces` 在光标稳定后保证 `{{` 后有 `}}`（单个 `}` 扩成 `}}`，没有则插入）。
- 踩坑记录：曾在文本变更事件里直接插入 `}`，与编辑器原生自动闭合叠加，偏移错位产生 `{}{}}`。**同一时刻只能有一个角色改括号**：单个 `{` 交给编辑器，`{{` 后的 `}}` 交给扩展。
- 文件：`packages/vscode/language-configuration.json`、`packages/vscode/src/extension.ts`

### 8. `for="{{list}}"` 里提示了生命周期方法

- 现象：表达式补全出现 `onInit`、`onShow` 等。
- 根因：顶层方法解析未排除生命周期函数。
- 修复：复用 `LIFECYCLE_METHODS` / `APP_LIFECYCLE_METHODS` 建立排除集合，表达式补全与事件处理器补全都不再出现生命周期方法。
- 文件：`packages/language-service/src/templateExpression.ts`

### 9. 模板引用了不存在的字段只给警告

- 现象：`{{ tex1t }}` 是黄色警告，但会导致渲染异常。
- 修复：未定义标识符、缺失成员、未定义过滤器三类诊断统一改为 `DiagnosticSeverity.Error`。
- 文件：`packages/language-service/src/templateExpression.ts`
- 注意：无 `<script>` 或解析不到字段时整体跳过校验，避免误报。

### 10. `lang="scss"` 里的非法样式不报错

- 现象：`.btn { aa: cc; }` 写在嵌套规则里完全没有提示。
- 根因：样式诊断只处理 `languageId === 'css'`，且遇到嵌套规则直接跳过。
- 修复：支持 css/less/scss/sass/stylus；递归展开嵌套规则，组合完整选择器，支持 `&` 与 `@media`，跳过 `@keyframes`。
- 文件：`packages/language-service/src/cssDiagnostic.ts`、`packages/language-service/src/cssText.ts`

### 11. 组件私有样式写错组件不提示（如 `div` 上写 `lines`）

- 修复：选择器归属校验——标签选择器按标签名判断；class/id 选择器按模板中实际使用位置反查组件；目标无法确定时回退为“公共样式 ∪ 模板已用组件样式”，避免误报。
- 提示示例：`Style property 'lines' is only supported by <text>, <label>, <a>, not by <div>.`
- 文件：`packages/language-service/src/cssDiagnostic.ts`

### 12. 内联 `style="..."` 没有校验

- 修复：新增内联样式诊断，校验未知属性、组件私有样式归属、枚举非法值；含 `{{ }}` 的动态样式整体跳过；自定义组件只报“任何组件都没有的属性”。
- 文件：`packages/language-service/src/inlineStyle.ts`

### 13. JS 里 `this.text = 9` 报类型错误

- 现象：非 TS 项目提示不能赋值为 number。
- 根因：来自 Velo 自己的 `scriptTypes` 启发式检查，不是 TypeScript。
- 修复：删除赋值类型检查，JS 不做静态类型推断；TS 交由 TypeScript 的 `ThisType` 校验。
- 文件：`packages/language-service/src/scriptTypes.ts`

### 14. 未使用的 `import` / 未定义的函数调用没有提示

- 结论：这类检查放在 Velo 而不是 ESLint——ESLint 无法直接解析 `.ux`，需要自定义 processor；纯 `.js/.ts` 仍建议 ESLint。
- 实现：`scriptLint.ts` 对脚本虚拟文档做轻量 lint，两条诊断均为 Error：
  - `Import 'a' is declared but never used.`（带快速修复）
  - `Function 'c' is not defined.`
- 宽松策略（用漏报换零误报）：先掩码字符串/注释/模板字符串；只检查裸调用；跳过成员调用、`new`、关键字、内置全局、`$` 开头；`)` 后紧跟 `{` 视为方法定义；名字全文出现次数多于调用次数视为已声明。
- 文件：`packages/language-service/src/scriptLint.ts`

### 15. `data` 与 `public/protected/private` 同时出现

- 结论：这种写法会直接导致编译失败，因此把原有警告升级为 Error。
- 文件：`packages/language-service/src/scriptRules.ts`

### 16. 厂商私有组件提示 Unknown tag

- 现象：加载了 `.velo` 私有数据后仍报 `Unknown tag 'vendor-chip'`。
- 根因：早期版本诊断只认内置组件与 `<import>`；且旧版本未真正加载。
- 修复：诊断允许集合纳入厂商数据；报错信息追加“已加载的厂商组件”便于发现名称拼写；私有数据支持 `.velo/` 目录与 `*.velo.json`、JSON 注释容错、热更新。
- 文件：`packages/language-service/src/customData.ts`、`packages/language-service/src/tagDiagnostic.ts`、`packages/vscode/src/customData.ts`

### 17. 资源路径补全 / 跳转

- 规则：以 `/` 开头时，向上查找名为 `src` 的祖先目录作为根；否则相对当前 `.ux` 所在目录。
- 目录补全不追加结尾 `/`，避免选中后无法继续补全子路径。
- 覆盖：`src`、`href`、`background-image`、CSS `url()`、Lottie 等。
- 文件：`packages/language-service/src/resourcePaths.ts`、`resourcePath.ts`、`cssResource.ts`

### 18. 接口导入补全（`import fetch from '@system.fetch'`）

- 现象：输入 `import f` 无候选，`import fetch from '@f'` 也不提示。
- 修复：空 `import`、`import f`、`import fetch from` 三种形态都给出模块列表；`@f` 关联到 `@system.fetch`；本地脚本路径补全按目录分组排序。
- 文件：`packages/language-service/src/moduleApi.ts`、`localModules.ts`

---

## 四、容易复发的坑

1. **不要把“服务端返回了候选”等同于“编辑器会弹窗”**——两者之间隔着客户端触发。
2. **不要在两个地方同时改同一段文本**（自动闭合 + 扩展插入），会因偏移产生错乱字符。
3. **`language-configuration.json` 改动必须重载窗口**，热重载扩展不生效。
4. **LSP 测试绕过客户端注册**：格式化能力、触发字符、补括号行为都测不到，需要人工或集成测试补充。
5. **诊断严格程度要以“是否导致编译/渲染失败”为依据**：编译失败或渲染异常用 Error，可疑写法用 Warning。
6. **新增诊断先想误报成本**：无法确定的场景（自定义组件、动态表达式、无 `<script>`）宁可不报。
7. **测试夹具集中在 `packages/vscode/scripts/test-lsp.mjs`**，新增能力时同步补 `/*MARKER*/` 与断言，避免回归。
8. **诊断文案保持单句、自解释**：只说明“哪里的什么错了”，不附带排查指引（如“请检查 data/props”），需要解释时放到 hover 或文档里。
9. **样式高亮与变量值不要依赖 CSS 语法**：`.ux` 的 `<style lang="scss/less/sass">` 必须切到对应 scope（`source.css.scss` / `source.css.less` / `source.sass`），否则嵌套选择器与 `$var` 都是灰色；变量值（含 `@import` 引入）用 Inlay Hint 展示，解析失败时宁可不显示。
