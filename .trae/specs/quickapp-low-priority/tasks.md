# 任务清单

## T1 `$element(id).method` 定义跳转
- [x] `scriptApi.ts`：`templateIds` 增加 `offset`
- [x] 新增 `templateIdOffset(rootText, id)`
- [x] `provideDefinition` 增加 `$element('id').method` 分支
- [x] 仅当 `elementMethods` 命中时返回模板 id 区间

## T2 事件名一致性校验
- [x] `eventHandler.ts`：新增事件名校验，`@x` 始终校验、`onx` 排除已知属性
- [x] 组件属性集合 + 非事件 `on*` 允许列表
- [x] 诊断文案 `Event 'x' is not supported by <tag>.`

## T3 未知顶层组件选项
- [x] `scriptRules.ts`：新增 `validateComponentOptions`
- [x] 按 `/app\.ux$/i` 选择页面/应用生命周期
- [x] 函数值成员放行，未知非函数值报 `Unknown component option 'x'.`

## T4 模块导入完整性
- [x] `moduleApi.ts`：新增 `diagnosticProvider` 与 `provideDiagnostics`
- [x] 未知 `@system.*` / `@service.*` 模块告警
- [x] 未知成员（跳过赋值目标）告警
- [x] 局部 `codeMask` 屏蔽字符串/注释

## T5 内联提示与语义高亮
- [x] 新增 `inlayHints.ts`（data/public/protected/private 类型提示）
- [x] 新增 `semanticTokens.ts`（this 字段按区块着色）
- [x] `index.ts` 注册两个插件

## T6 测试与验证
- [x] `test-lsp.mjs` 新增 6 类断言
- [x] `pnpm -r run typecheck`
- [x] `pnpm test`
- [x] 汇报完成项与用例数
