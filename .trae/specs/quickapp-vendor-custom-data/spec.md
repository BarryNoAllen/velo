# 厂商私有扩展数据（spec）

## 背景

Velo 目前的能力数据全部内置在 `packages/language-service/src/data/`（组件、属性、事件、样式、方法）与 `scriptData.ts`（生命周期、实例 API）。厂商/平台常带有私有扩展组件与脚本 API，需要在不改插件源码的前提下，用约定格式的配置文件声明，并被语言服务识别：

- 组件：私有属性、事件、样式、方法（含 `extends` 继承）；
- 公共层：所有组件共用的属性 / 事件 / 样式 / 方法；
- 脚本层：自定义生命周期（page / app）、实例 API（`this.` 上的属性/方法）。

已确认：支持 JSON 与 JS/TS 模块两种格式；脚本侧数据需要参与补全、hover 与「未知组件选项」校验；修改后热更新。

## 范围

1. 定义配置文件格式与文件约定（`.velo/` 目录、`*.velo.json`、`velo.customData` 设置）。
2. 语言服务侧：可变数据仓库 + 合并规则 + 容错规范化，所有消费点实时读取。
3. 语言服务端：初始化时接收配置，新增 `velo/updateCustomData` 通知热更新并刷新诊断。
4. VS Code 扩展：启动前扫描/解析/执行配置，监听文件与设置变更，防抖后推送。
5. JSON Schema 文档 + 最小示例 + LSP 回归测试。

## 非目标

- 不生成 `$element` / 自定义组件的 TypeScript 类型声明（沿用现有方法数据模型）。
- 不做远程拉取、不做配置版本迁移（`version` 仅保留字段）。
- 不改变现有内置数据内容与诊断文案。
- 不支持在配置中声明自定义指令、自定义文件扩展名。

## 设计

### 1. 文件与设置约定

- 工作区 `.velo/` 目录：`*.json`、`*.velo`、`*.js`、`*.cjs`、`*.mjs`、`*.ts`。
- 任意位置的 `*.velo.json`。
- 新设置 `velo.customData: string[]`（默认 `[]`）：glob，相对工作区或绝对路径；与约定目录合并去重。
- 读取顺序按文件路径排序，后读的覆盖先读的。

### 2. 配置格式

```jsonc
{
  "version": 1,
  "common": {
    "attributes": [{ "name": "theme", "type": "enum", "values": ["light", "dark"], "default": "light", "description": "..." }],
    "events": [{ "name": "vchange", "params": "{ value: string }", "description": "..." }],
    "styles": [{ "name": "glow", "type": "string", "description": "..." }],
    "methods": [{ "name": "shake", "params": [{ "name": "duration", "type": "number", "optional": true }], "returns": "void", "description": "..." }],
    "lifecycles": [{ "name": "onVendorReady", "signature": "onVendorReady()", "target": "page", "description": "..." }],
    "apis": [{ "name": "$vendor", "kind": "property", "signature": "$vendor: object", "description": "..." }]
  },
  "components": [{
    "name": "vendor-chip",
    "description": "...",
    "uri": "https://...",
    "extends": "div",
    "attributes": [{ "name": "level", "type": "enum", "values": ["low", "high"], "default": "low" }],
    "events": [{ "name": "change", "params": "MouseEvent" }],
    "styles": [{ "name": "glow", "type": "string" }],
    "methods": [{ "name": "refresh", "params": [], "returns": "void" }]
  }]
}
```

- JS/TS 模块：`module.exports = { ... }` / `export default { ... }` / 具名导出含 `common`、`components` 的对象；导出函数则调用后取返回值；导出数组视作 `components`。
- 容错规范化：非对象条目丢弃，`name` 为空丢弃，`type` 越界回落 `string`，`values` 仅保留字符串；组件名与子项名比较统一小写。
- `lifecycles.target`：`page`（默认）/ `app` / `both`。
- `apis.kind`：`property` / `method`，`signature` 缺省按 `name()` 处理（method）。

### 3. 数据仓库（`packages/language-service/src/data/index.ts`）

把内置数据改为「可变注册表」，保留现有导出名，消费端无需改 import：

- `components: ComponentData[]`、`componentMap: Map<string, ComponentData>`（小写键）、`commonData: CommonData` 改为本地可变对象，初始由 `./components`、`./common` 深拷贝填充。
- 新增 `applyData(list, common)`：原地 `splice`/`clear` 重建，保持对象引用不变。
- 新增 `cloneComponentData(component)`、`cloneCommonData(common)` 供合并使用。
- 保持 `getComponentStyles` 基于实时 `componentMap` 解析 `extends`。

### 4. 合并与访问器（新增 `packages/language-service/src/customData.ts`）

类型：`LifecycleData`、`CustomCommonData extends CommonData { lifecycles?, apis? }`、`CustomDataConfig`。

- `normalizeCustomData(raw): CustomDataConfig | undefined`。
- `updateCustomData(configs: readonly unknown[]): void`：
  1. 从内置快照深拷贝出组件表与公共数据；
  2. 逐份配置合并公共项（按 name 小写覆盖，未命中追加），生命周期/API 单独收集；
  3. 合并组件（按 name 小写）：已存在则字段级合并——`attributes/events/styles/methods` 按子项 name 覆盖、新增追加，`description/uri/extends` 有值时覆盖；不存在则追加；
  4. `applyData(最终组件表, 最终公共数据)`，并更新模块级生命周期/API 覆盖层。
- `getLifecycleMethods(isApp: boolean): ScriptEntry[]`：内置页面/应用生命周期 + 自定义中 `target` 匹配（`both` 两边都含），按 name 去重（自定义优先）。
- `getInstanceApis(): ScriptEntry[]`：`INSTANCE_APIS` + 自定义 apis，按 name 去重（自定义优先）。

### 5. 消费点改造

- `providers.ts`：`tagDataList`、CSS `properties` 由创建时静态计算改为 `provideTags()` / `provideProperties()` 内实时计算；`provideAttributes` 内实时取公共属性与事件。
- `scriptApi.ts`：`INSTANCE_APIS` 的三处使用（hover、签名、`this.` 补全）改读 `getInstanceApis()`；`lifecycleMethodsFor` 改读 `getLifecycleMethods(isApp)`；`elementMethods` 已实时读取 `componentMap`/`commonData`，无需改。
- `scriptRules.ts`：`validateComponentOptions` 的已知项改用 `getLifecycleMethods(isApp)`。
- `language-service/src/index.ts`：导出 `customData.ts` 的公共 API。
- `customComponent.ts`、`tagCompletion.ts`、`tagDiagnostic.ts`、`cssDiagnostic.ts`、`cssCompletion.ts`、`inlineStyle.ts`、`eventHandler.ts` 已直接读取可变导出，原地重建后自动生效。

### 6. 语言服务端（`packages/language-server/src/index.ts`）

- `onInitialize` 中读取 `params.initializationOptions?.velo?.customData`（数组），调用 `updateCustomData` 后再注册服务（保证首个补全即生效）。
- 新增 `connection.onNotification('velo/updateCustomData', (configs) => { updateCustomData(...); void server.languageFeatures.requestRefresh(false); })`，刷新异常时忽略（初始化未完成阶段）。

### 7. VS Code 扩展

新增 `packages/vscode/src/customData.ts`：

- `resolveTsdk()` 从 `extension.ts` 移入并导出（扩展初始化仍用它填 `typescript.tsdk`）。
- `loadCustomData(): Promise<unknown[]>`：
  - 收集文件：`**/.velo/*.{json,velo,js,cjs,mjs,ts}`、`**/*.velo.json`、`velo.customData` 中每个 glob（绝对路径转 `RelativePattern`）；
  - 去重排序后逐个解析：JSON/`.velo` 直接 `JSON.parse`（去 BOM）；`.js/.cjs/.ts` 先清 `require.cache`，`.ts` 用 tsdk `transpileModule`（CommonJS）后经 `Module._compile` 执行；`.mjs`（及 require 失败的 `.js`）用 `import(pathToFileURL + '?t=' + Date.now())`；
  - 导出归一化：函数则调用，`default` 优先，含 `common`/`components` 直接用，数组转 `{ components }`；
  - 单个文件失败 `showWarningMessage` 后跳过，不阻断启动。
- `extension.ts`：`initializationOptions.velo = { customData: await loadCustomData() }`；`client.start()` 后创建 `**/{*.velo.json,.velo/**}` 与各自定义 glob 的 watcher，`onDidChangeConfiguration`（`velo.customData`）重建 watcher；事件经 300ms 防抖调用 `client.sendNotification('velo/updateCustomData', configs)`。

### 8. 文档与示例

- 新增 `packages/vscode/schemas/velo.data.schema.json`：完整 JSON Schema（含 description 作为格式文档）。
- `package.json` 增加 `contributes.jsonValidation: [{ "fileMatch": "*.velo.json", "url": "./schemas/velo.data.schema.json" }]`。
- 新增最小示例 `packages/vscode/samples/vendor.velo.json`（不进 VSIX，`.vscodeignore` 排除）。
- `package.json` 增加 `velo.customData` 设置项（数组，默认 `[]`，说明约定目录与 glob）。

### 9. 回归测试（`packages/vscode/scripts/test-lsp.mjs`）

- `LspClient` 增加 `notify(method, params)`。
- 初始化后发送 `velo/updateCustomData`，配置包含：
  - 组件 `vendor-chip`：属性 `level`（enum `low|high`）、事件 `change`、样式 `glow`、方法 `refresh`；
  - 公共样式 `glow`（或仅组件私有，二选一，按实现取组件私有）；
  - 生命周期 `onVendorReady`（page）、实例 API `$vendor`。
- 断言：
  1. 模板标签补全含 `vendor-chip`；
  2. `level="` 值补全含 `low`/`high`；
  3. 内联 `style="` 补全含 `glow`；
  4. `this.$element('chip').` 补全含 `refresh`；
  5. 组件顶层生命周期补全含 `onVendorReady`；
  6. `this.` 补全含 `$vendor`；
  7. 使用 `onVendorReady` 的脚本不产生 `Unknown component option` 诊断。

## 验证

1. `pnpm -r run typecheck` 通过。
2. `pnpm test` 通过，原 153 项断言不回归，新增上述 7 类断言。
3. 手工验证（可选）：在示例工程放置 `vendor.velo.json`，补全/hover/诊断生效，修改文件后自动刷新。
4. `packages/vscode/package.json` 版本 `0.0.40` → `0.0.41`，`pnpm --filter velo-vscode package` 生成新 VSIX，删除旧 VSIX。
5. 更新项目记忆。

## 风险与约束

- `Module._compile`、`require` 缓存清理与 `.mjs` 动态导入均需容错；配置执行失败不得影响扩展启动。
- 热更新前已打开的文档需依赖 `requestRefresh` 触发重新诊断，刷新失败仅忽略。
- 可变注册表要求所有消费点在请求时读取，不能缓存数组引用内容；已核对 `providers.ts` 需改为实时计算。
- 组件/子项比较统一小写，避免大小写差异导致重复项。
