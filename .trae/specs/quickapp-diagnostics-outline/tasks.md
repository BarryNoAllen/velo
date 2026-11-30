# 任务清单

## T1 事件处理器缺失诊断与 QuickFix
- [x] 新增 `packages/language-service/src/eventHandler.ts`
- [x] 事件属性判定（`@x`、已知 `onx`、修饰符截断）
- [x] 处理器名集合 = `extractComponentFields` + 顶层成员
- [x] 诊断：`Event handler 'x' is not defined in 'methods'.`
- [x] QuickFix：`Declare method 'x'`，按根 URI 编辑 methods 区块

## T2 id 校验
- [x] 新增 `packages/language-service/src/idDiagnostic.ts`
- [x] 模板侧重复 id 诊断
- [x] 脚本侧 `$element` / `$child` 未知 id 诊断
- [x] 跳过动态值与非常规 id

## T3 诊断开关
- [x] 新增 `packages/language-service/src/config.ts`
- [x] 为 script / template / style 诊断插件接入开关
- [x] `packages/language-service/src/index.ts` 导出 config API
- [x] `packages/vscode/package.json` 增加 `contributes.configuration`
- [x] `packages/vscode/src/extension.ts` 增加 `configurationSection`
- [x] `packages/language-server/src/index.ts` 读取/刷新配置并控制 CSS 校验

## T4 class 与样式一致性
- [x] 新增 `packages/language-service/src/classStyle.ts`
- [x] 模板未知 class 告警
- [x] 未使用类选择器 Hint（动态 class 时抑制）
- [x] 导入组件 class 跳过

## T5 脚本文档符号
- [x] 新增 `packages/language-service/src/symbols.ts`
- [x] 顶层成员与一层嵌套成员符号
- [x] 注册到 `createQuickAppServicePlugins()`

## T6 测试
- [x] 新增事件、id、class、脚本大纲、配置回归用例
- [x] `pnpm -r run typecheck`
- [x] `pnpm test`

## T7 发布
- [x] 版本升为 `0.0.37`
- [x] 打包 `velo-quickapp-0.0.37.vsix`
- [x] 删除旧 `velo-quickapp-0.0.36.vsix`
- [x] 汇报结果
