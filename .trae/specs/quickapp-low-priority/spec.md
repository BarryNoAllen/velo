# 快应用插件：低优先级语言能力（定义跳转、事件名校验、选项校验、模块校验、内联提示/语义高亮）

## 背景

在已完成脚本诊断、模板事件/ID/class 诊断、脚本文档符号与诊断开关的基础上，落地剩余五项低优先级能力。约定保持不变：诊断文案英文、`source: 'velo-quickapp'`、`DiagnosticSeverity.Warning`、代码注释中文、最小改动、不新增文档（本 Spec 除外）。

## 关键事实

- Volar 2.4.31 的服务插件接口：`provideDefinition`、`provideInlayHints(document, range, token)`、`provideDocumentSemanticTokens(document, range, legend, token)`，语义 token 为 `[line, character, length, tokenTypes, tokenModifiers]`。
- 多插件 `semanticTokensProvider.legend` 会按插件顺序拼接并去重；插件内必须用 `legend.tokenTypes.indexOf(...)` 计算类型索引。
- `packages/language-service/src/scriptRules.ts`、`idDiagnostic.ts` 已有局部 `codeMask(text): Uint8Array`（跳过字符串/注释），模块校验需自备同款掩码工具。
- `scriptApi.ts` 的 `templateIds(rootText)` 目前只返回 `{ id, tag }`，不含偏移，需要扩展偏移信息。
- `scriptData.ts` 导出 `LIFECYCLE_METHODS`（page）与 `APP_LIFECYCLE_METHODS`（app）。
- `scriptTypes.ts` 导出 `collectFields(text): Map<string, { name, section, isMethod, type }>`。
- `moduleData.ts` 导出 `MODULE_MAP`（`Map<name, ModuleData>`）与 `MODULES`。
- 测试入口 `packages/vscode/scripts/test-lsp.mjs`，已有 `fixture`、`positionAt`、`check`、`checkLabels`、`client.open/request/completion/diagnostics`。

## 功能 1：`this.$element('id').method` 定义跳转

文件：`packages/language-service/src/scriptApi.ts`

1. 扩展 `templateIds(rootText)` 返回值：每项增加 `offset`（`id` 属性值的绝对偏移，去掉前导空白）。
2. 新增 `templateIdOffset(rootText, id): number | undefined`，复用扩展后的 `templateIds`。
3. 在 `provideDefinition` 中，先判断光标前的成员访问上下文：
   - 用 `/this\s*\.\s*\$element\s*\(\s*(['"])([^'"]*)\1\s*\)\s*\.\s*$/` 匹配 `before`（与 hover 一致）；
   - 命中时取 `elementMethods(resolved.rootText, elementCall[2])`，方法名等于当前 word 且列表非空；
   - 返回 `LocationLink`：`targetUri = resolved.rootUri`，`targetRange` / `targetSelectionRange` 为模板中该 id 值区间（`offset` 到 `offset + id.length`）。
4. 保持原有 `this.<field>` 分支不变（`this.` 判断需在 `$element` 分支之后）。

## 功能 2：事件名一致性校验

文件：`packages/language-service/src/eventHandler.ts`

在 `provideDiagnostics` 中追加事件名校验（与处理器缺失校验共存）：

1. 跳过 closing 与 `STRUCTURAL_TAGS`。
2. 对每个属性（`valueStart` 存在）：
   - `base = attr.name.toLowerCase().split('.')[0]`；空值、含 `{{`/`}}` 跳过。
   - `base.startsWith('@')`：事件名 = `base.slice(1)`，始终校验。
   - `base.startsWith('on') && base.length > 2`：仅当事件名不在“已知组件属性集合”且不在全局允许列表时才校验（避免 `once` 等误报）。
   - 其余属性跳过。
3. 已知组件属性集合 = `commonData.attributes` 名称 ∪ `componentMap.get(tag)` 的 `attributes` 名称（小写）。
4. 全局允许列表：`['once', 'only-child', 'on', 'ontouchstart']` 等非事件 `on*` 常见属性（以代码内常量 `NON_EVENT_ON_ATTRIBUTES` 维护）。
5. 事件名不在 `knownEventsFor(tag.name, importedEvents)` 时，在属性名区间报 Warning：
   `Event 'foo' is not supported by <tag>.`

## 功能 3：未知顶层组件选项校验

文件：`packages/language-service/src/scriptRules.ts`

1. 在 `provideDiagnostics` 中新增 `validateComponentOptions(document, text, rootText, rootUri, diagnostics)` 调用。
2. 定位 `componentObject(text)`；无则跳过。
3. 已知集合：
   - `MODEL_SECTIONS`（data/public/protected/private/props/computed）；
   - `methods`、`directives`、`filters`、`externalClasses`；
   - 页面生命周期 `LIFECYCLE_METHODS` 名称；当根 URI 匹配 `/app\.ux$/i` 时改用 `APP_LIFECYCLE_METHODS` 名称；
   - 顶层函数值成员（`member.method === true` 或 `valueStart === undefined` 的简写方法）一律视为已知。
4. 仅对“非函数值”的未知顶层成员报 Warning：
   `Unknown component option 'datas'.`
   （函数值 / 简写方法视为用户自定义方法，不报）。
5. `rootUri` 由 `readRootText` 的解析结果或 `context.decodeEmbeddedDocumentUri(URI.parse(document.uri))?.[0]` 取得；取不到时按 page 生命周期处理。

## 功能 4：模块导入完整性校验

文件：`packages/language-service/src/moduleApi.ts`

1. 插件能力新增 `diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false }`。
2. 新增 `provideDiagnostics(document)`，仅 `isVirtualScript` 且 `document.languageId === 'javascript'`。
3. 已知模块：`MODULE_MAP`。
4. 未知模块：扫描原文本 `\b(?:from|require\s*\()\s*(['"])(@(?:system|service)\.[\w$]+)\1`，模块名不在 `MODULE_MAP` → Warning：
   `Unknown quick app module '@system.foo'.`（区间为字符串内容）。
5. 未知成员：用 `codeMask(text)`（局部实现，屏蔽字符串与注释）后匹配 `(?:^|[^\w$.])([A-Za-z_$][\w$]*)\s*\.\s*([A-Za-z_$][\w$]*)`：
   - 别名位于 `moduleBindings(text)`；
   - 跳过赋值目标（成员后紧跟 `=` 且不是 `==` / `=>`）；
   - 成员不在 `module.methods` → Warning：
     `'@system.router' has no member 'navigateTo'.`（区间为成员名）。
6. 掩码工具 `codeMask(text): Uint8Array` 与 `scriptRules.ts` 同款：字符串内容、注释位置置 1，换行保留。

## 功能 5：内联类型提示与语义高亮

新增 `packages/language-service/src/inlayHints.ts`：

- 插件名 `velo-quickapp-inlay-hints`，能力 `inlayHintProvider: { resolveProvider: false }`。
- `provideInlayHints(document, range)`：仅 `javascript` 虚拟文档。
- 用 `findComponentObject` + `splitEntries` 遍历 `data` / `public` / `protected` / `private` 区块（`text[valueStart] === '{'`，`findMatching` 得 close）。
- 对每个键值成员（`entry.key` 且非方法）：`inferValueType(text.slice(valueStart, valueEnd))` 有值且不为 `any` 时，在 `valueEnd` 位置生成 `{ label: ': ' + type, kind: InlayHintKind.Type, paddingLeft: false }`。
- 仅返回落在请求 `range` 内的提示。

新增 `packages/language-service/src/semanticTokens.ts`：

- 插件名 `velo-quickapp-semantic-tokens`，能力 `semanticTokensProvider: { legend: { tokenTypes: ['variable', 'property', 'method', 'function'], tokenModifiers: [] } }`。
- `provideDocumentSemanticTokens(document, range, legend)`：仅 `javascript` / `typescript` 虚拟文档。
- `codeMask` 后匹配 `this\s*\.\s*([A-Za-z_$][\w$]*)`：
  - `collectFields(text)` 的 section 为 `data` / `public` / `protected` / `private` → `variable`；
  - `computed` → `property`；
  - `methods` 或 `options` → `method`；
  - `INSTANCE_APIS` 名称 → `function`；
  - 其余跳过。
- token 类型索引用 `legend.tokenTypes.indexOf(type)`（<0 跳过），按行、列升序返回 `[line, character, length, typeIndex, 0]`。

注册：`packages/language-service/src/index.ts` 的 `createQuickAppServicePlugins()` 末尾加入两个新插件。

## 功能 6：回归测试

文件：`packages/vscode/scripts/test-lsp.mjs`

新增 fixture / 断言：
1. `$element('native1').getBoundingClientRect` 定义跳转指向模板 `id="native1"`。
2. `@foo="onFoo"` 报 `Event 'foo' is not supported by <tag>.`；合法 `@click` 与 `onclick` 不报。
3. `export default { datas: {} }` 报 `Unknown component option 'datas'.`；`methods` 与生命周期不报。
4. `import x from '@system.foo'` 报 unknown module；`router.navigateTo` 报 no member；`router.push` 不报。
5. `textDocument/inlayHint` 返回 `: string` / `: number` 类型提示。
6. `textDocument/semanticTokens/full` 返回非空 data（data 字段为 variable、methods 为 method）。

## 验证步骤

1. `pnpm -r run typecheck`
2. `pnpm test`（构建 + LSP 回归），全部通过。
3. 汇报五项能力、诊断文案与测试用例数。

## 不做的事

- 不改动既有诊断语义与文案；不引入新依赖；不新增发布/打包步骤。
- 不为模板侧新增语义 token（仅脚本）。
