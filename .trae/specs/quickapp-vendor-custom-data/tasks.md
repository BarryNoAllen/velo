# 任务清单

## T1 数据仓库改造
- [x] `data/index.ts` 改为可变注册表（`components`/`componentMap`/`commonData`），初始由内置数据深拷贝填充
- [x] 新增 `applyData`、`cloneComponentData`、`cloneCommonData`
- [x] 保持 `getComponentStyles` 基于实时 `componentMap`
- [x] 确认现有消费端 import 不变、类型通过

## T2 自定义数据模块
- [x] 新增 `packages/language-service/src/customData.ts`
- [x] 定义 `LifecycleData`、`CustomCommonData`、`CustomDataConfig`
- [x] `normalizeCustomData` 容错规范化（丢弃非法项、类型回落、名称小写）
- [x] `updateCustomData`：公共项/组件字段级合并、`extends` 解析、原地重建
- [x] `getLifecycleMethods(isApp)`、`getInstanceApis()`
- [x] `language-service/src/index.ts` 导出

## T3 消费点改造
- [x] `providers.ts`：`provideTags`/`provideProperties`/`provideAttributes` 实时计算
- [x] `scriptApi.ts`：`INSTANCE_APIS` 改用 `getInstanceApis()`；`lifecycleMethodsFor` 改用访问器
- [x] `scriptRules.ts`：已知组件选项改用 `getLifecycleMethods(isApp)`
- [x] 核对 `customComponent.ts`/`tagCompletion.ts`/`tagDiagnostic.ts`/`cssDiagnostic.ts`/`cssCompletion.ts`/`inlineStyle.ts`/`eventHandler.ts` 自动生效

## T4 语言服务端
- [x] `onInitialize` 读取 `initializationOptions.velo.customData` 并应用
- [x] 注册 `velo/updateCustomData` 通知，应用后 `requestRefresh(true)`

## T5 VS Code 扩展
- [x] 新增 `packages/vscode/src/customData.ts`（`resolveTsdk`、`loadCustomData`、文件解析/执行/归一化）
- [x] `extension.ts`：初始化选项注入、watcher（约定 + 自定义 glob）、配置变更、300ms 防抖推送
- [x] `package.json`：`velo.customData` 设置项
- [x] `package.json`：`jsonValidation` 指向 schema

## T6 文档与示例
- [x] `packages/vscode/schemas/velo.data.schema.json`
- [x] `packages/vscode/samples/vendor.velo.json`
- [x] `.vscodeignore` 排除 samples、确认 schemas 进包

## T7 测试与发布
- [x] `test-lsp.mjs` 增加 `notify` 与 7 类断言
- [x] `pnpm -r run typecheck`
- [x] `pnpm test`（160 项全部通过）
- [x] 版本升至 `0.0.41`，打包（391.6 KB），删除旧 VSIX
- [x] 更新项目记忆
