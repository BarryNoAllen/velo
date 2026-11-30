# 任务清单

## T1 共享 CSS 解析
- [x] 新增 `packages/language-service/src/cssText.ts`
- [x] `stripCssComments` / `parseCssRules` / `parseCssDeclarations` / `parseSelectorList`
- [x] 保证偏移与原文一致，跳过注释和字符串

## T2 模板 class 补全 / hover / 定义
- [x] `classStyle.ts` 扩展 capabilities（completion/hover/definition）
- [x] `collectStyleRules(rootText)` 收集规则与选择器偏移
- [x] 静态 class token 定位与前缀替换
- [x] class 补全（仅 `<style>` 已定义类名）
- [x] class hover 展示对应 CSS 规则
- [x] class 定义跳转到首个 `.name` 规则
- [x] 动态 class 跳过

## T3 `<style>` 选择器补全
- [x] 识别顶层选择器上下文与 `/[.#]([-\w]*)$/` 前缀
- [x] 收集模板静态 class/id
- [x] 已定义选择器去重
- [x] `.` 补全 `CompletionItemKind.Class`，`#` 补全 `Reference`

## T4 CSS 诊断
- [x] 新增 `cssDiagnostic.ts` 并在 `index.ts` 注册
- [x] 允许属性集合 = 公共样式 ∪ 模板相关组件私有样式
- [x] 未知属性 `Unknown style property 'x'.`
- [x] 非法枚举值 `Invalid value 'x' for 'prop'.`
- [x] 重复属性 `Duplicate style property 'x'.`
- [x] 重复选择器 `Duplicate selector '.x'.`
- [x] 受 `isDiagnosticEnabled('style')` 控制并校验 `<style>` 作用域

## T5 JS 导入跳转
- [x] 新增 `js-import.ux` 与 `helper.js` fixture
- [x] 断言 `helper` 导入可跳转到 `helper.js`
- [x] 若 Volar 不支持，新增 `jsImport.ts` 并注册最小相对路径解析

## T6 测试与验证
- [x] `test-lsp.mjs` 新增上述断言
- [x] `pnpm -r run typecheck`
- [x] `pnpm test`
- [x] 汇报新增断言数与完成项
