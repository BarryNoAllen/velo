import { join, resolve, dirname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { FEATURE_OPTIONS, declaredFeatures, applyEntryFeatures, resolveFeatureScope } = require(
	join(packageDir, 'out/featureList.js')
);

const failures = [];
function check(name, condition, detail = '') {
	console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${!condition && detail ? ` :: ${detail}` : ''}`);
	if (!condition) {
		failures.push(name);
	}
}

const names = FEATURE_OPTIONS.map(option => option.name);
check('接口列表无重复', new Set(names).size === names.length, names.join(','));
check('接口名不带 @ 前缀', names.every(name => !name.startsWith('@')), names.join(','));
check('接口列表包含常用系统接口', ['system.router', 'system.fetch', 'system.storage'].every(name => names.includes(name)));

const entry = {
	features: ['@system.router', { name: 'system.fetch' }, { name: 'vendor.custom' }],
};
check(
	'回显已声明接口（兼容字符串与对象）',
	declaredFeatures(entry).join(',') === 'system.router,system.fetch,vendor.custom',
	JSON.stringify(declaredFeatures(entry))
);
check('无 features 时返回空数组', declaredFeatures({}).length === 0);
check('非法条目被忽略', declaredFeatures({ features: [null, 1, '', { name: '' }] }).length === 0);

const target = { features: [{ name: 'system.router' }] };
applyEntryFeatures(target, ['system.router', 'system.fetch']);
check(
	'勾选后写入 { name } 结构',
	JSON.stringify(target.features) === JSON.stringify([{ name: 'system.router' }, { name: 'system.fetch' }]),
	JSON.stringify(target.features)
);
applyEntryFeatures(target, []);
check('取消全部勾选后移除 features 字段', !('features' in target), JSON.stringify(target));

// 卡片与快应用的声明范围区分
const sourceRoot = join('D:', 'app', 'src');
const manifest = {
	router: {
		widgets: {
			'widgets/CardDemo': { name: 'CardDemo', component: 'index', features: [{ name: 'system.fetch' }] },
		},
	},
};
const widgetScope = resolveFeatureScope(manifest, sourceRoot, join(sourceRoot, 'widgets', 'CardDemo'));
check('卡片目录命中 router.widgets', widgetScope.kind === 'widget' && widgetScope.key === 'widgets/CardDemo', JSON.stringify(widgetScope));
const nestedScope = resolveFeatureScope(manifest, sourceRoot, join(sourceRoot, 'widgets', 'CardDemo', 'components'));
check('卡片子目录仍归属该卡片', nestedScope.kind === 'widget' && nestedScope.key === 'widgets/CardDemo');
const pageScope = resolveFeatureScope(manifest, sourceRoot, join(sourceRoot, 'pages', 'Home'));
check('快应用页面目录使用全局 features', pageScope.kind === 'global', JSON.stringify(pageScope));
const pagesRootScope = resolveFeatureScope(manifest, sourceRoot, join(sourceRoot, 'pages'));
check('pages 根节点使用全局 features', pagesRootScope.kind === 'global', JSON.stringify(pagesRootScope));
const undeclaredScope = resolveFeatureScope(manifest, sourceRoot, join(sourceRoot, 'widgets', 'NewCard'));
check('卡片根目录下未声明目录提示先修复路由', undeclaredScope.kind === 'unmatched', JSON.stringify(undeclaredScope));
const noWidgetsScope = resolveFeatureScope({ router: {} }, sourceRoot, join(sourceRoot, 'widgets', 'Anything'));
check('没有 widgets 时一律视为全局', noWidgetsScope.kind === 'global', JSON.stringify(noWidgetsScope));

if (failures.length) {
	console.log(`\n${failures.length} 项接口管理断言失败。`);
	process.exit(1);
}
console.log('\n接口管理测试全部通过。');
