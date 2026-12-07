import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { syncManifestRouter } = require(join(packageDir, 'out/routeSync.js'));

const root = mkdtempSync(join(tmpdir(), 'velo-route-sync-'));
const failures = [];

function check(name, condition, detail = '') {
	console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${!condition && detail ? ` :: ${detail}` : ''}`);
	if (!condition) {
		failures.push(name);
	}
}

function write(relative) {
	const file = join(root, relative);
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, '<template><div></div></template>');
}

// 目录现状：pages/New（由 pages/Old 改名）、pages/Other（index.ux 改名为 home.ux）、cards/NewCard（由 cards/OldCard 改名）
write('src/pages/New/index.ux');
write('src/pages/Other/home.ux');
write('src/cards/NewCard/index.ux');
// 草稿目录（尾随 _）：自身及其子目录都不参与路由
write('src/pages/Draft_/index.ux');
write('src/pages/Draft_/Sub/index.ux');
// 已声明页面被改成草稿目录，应移除配置
write('src/pages/Archived_/index.ux');

const manifest = {
	router: {
		entry: 'pages/Old',
		errorPage: 'pages/Gone',
		pages: {
			'pages/Old': { component: 'index', launchMode: 'singleTask' },
			'pages/Gone': { component: 'index' },
			'pages/Other': { component: 'index' },
			'pages/Archived': { component: 'index' },
			'custom/Keep': { component: 'index' },
		},
		widgets: {
			'cards/OldCard': { name: 'Old', component: 'index', path: '/cards/OldCard', sizes: ['2x2'] },
			'cards/GoneCard': { name: 'Gone', component: 'index', path: '/cards/GoneCard' },
		},
	},
	display: {
		pages: {
			'pages/Old': { titleBar: false },
			'pages/Gone': { titleBar: true },
		},
	},
};

const result = syncManifestRouter(manifest, join(root, 'src'));
const pages = manifest.router.pages;
const widgets = manifest.router.widgets;

check('页面改名保留原配置', pages['pages/New']?.launchMode === 'singleTask', JSON.stringify(pages));
check('页面目录删除后移除条目', !('pages/Gone' in pages), JSON.stringify(pages));
check('component 文件名变化后修正', pages['pages/Other']?.component === 'home', JSON.stringify(pages));
check('非约定前缀的自定义 key 保留', !!pages['custom/Keep'], JSON.stringify(pages));
check('新增页面目录补条目', Object.keys(pages).sort().join(',') === 'custom/Keep,pages/New,pages/Other', Object.keys(pages).join(','));
check('entry 随改名迁移', manifest.router.entry === 'pages/New', manifest.router.entry);
check('失效 errorPage 被移除', !('errorPage' in manifest.router), JSON.stringify(manifest.router));
check('display.pages 随改名迁移', !!manifest.display.pages['pages/New'] && !('pages/Gone' in manifest.display.pages), JSON.stringify(manifest.display.pages));
check('卡片改名替换 key', !!widgets['cards/NewCard'] && !('cards/OldCard' in widgets), JSON.stringify(widgets));
check('卡片改名同步 path', widgets['cards/NewCard']?.path === '/cards/NewCard', JSON.stringify(widgets));
check('卡片目录删除后移除条目', !('cards/GoneCard' in widgets), JSON.stringify(widgets));
check('改名明细正确', result.renamed.some(item => item.from === 'pages/Old' && item.to === 'pages/New'), JSON.stringify(result.renamed));
check('草稿目录不新增且不映射改名', !('pages/Draft_' in pages) && !('pages/Archived_' in pages), JSON.stringify(pages));
check('已声明页面改成草稿目录后移除', !('pages/Archived' in pages) && result.removed.includes('pages/Archived'), JSON.stringify(result.removed));
check(
	'草稿目录整棵跳过',
	result.skipped.length === 2 &&
		result.skipped.includes('pages/Draft_') &&
		!result.skipped.some(key => key.startsWith('pages/Draft_/')),
	JSON.stringify(result.skipped)
);

// 草稿后缀可配置
const suffixRoot = mkdtempSync(join(tmpdir(), 'velo-route-sync-suffix-'));
for (const name of ['Off.off', 'On']) {
	const file = join(suffixRoot, 'src/pages', name, 'index.ux');
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, '<template><div></div></template>');
}
const suffixManifest = { router: { pages: {} } };
const suffixResult = syncManifestRouter(suffixManifest, join(suffixRoot, 'src'), '.off');
check(
	'自定义草稿后缀生效',
	Object.keys(suffixManifest.router.pages).join(',') === 'pages/On' &&
		suffixResult.skipped.includes('pages/Off.off'),
	JSON.stringify(suffixManifest.router.pages)
);
const emptySuffixManifest = { router: { pages: {} } };
syncManifestRouter(emptySuffixManifest, join(suffixRoot, 'src'), '');
check('后缀留空关闭草稿识别', Object.keys(emptySuffixManifest.router.pages).length === 2, JSON.stringify(emptySuffixManifest.router.pages));

// 无法唯一匹配时不猜测：旧条目删除，新目录按新增处理
const ambiguousRoot = mkdtempSync(join(tmpdir(), 'velo-route-sync-ambiguous-'));
for (const name of ['A', 'B']) {
	const file = join(ambiguousRoot, 'src/pages', name, 'index.ux');
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(file, '<template><div></div></template>');
}
const ambiguous = { router: { entry: 'pages/Old', pages: { 'pages/Old': { component: 'index' } } } };
const ambiguousResult = syncManifestRouter(ambiguous, join(ambiguousRoot, 'src'));
check('歧义改名不误猜', ambiguousResult.renamed.length === 0 && Object.keys(ambiguous.router.pages).length === 2, JSON.stringify(ambiguous.router.pages));
check('歧义时 entry 回退到首个页面', ['pages/A', 'pages/B'].includes(ambiguous.router.entry), String(ambiguous.router.entry));

rmSync(root, { recursive: true, force: true });
rmSync(ambiguousRoot, { recursive: true, force: true });
rmSync(suffixRoot, { recursive: true, force: true });

if (failures.length) {
	console.log(`\n${failures.length} 项路由同步断言失败。`);
	process.exit(1);
}
console.log('\n路由同步测试全部通过。');
