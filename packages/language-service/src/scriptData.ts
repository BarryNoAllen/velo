/** 快应用 <script> 相关 API 数据，来源：https://doc.quickapp.cn/framework/script.html */

import type { MethodParamData } from './data';

export interface ScriptEntry {
	name: string;
	/** 属性 or 方法 */
	kind: 'property' | 'method';
	/** 签名说明，如 `$emit(type, data?)` */
	signature?: string;
	description: string;
	/** 支持的版本，如 `1010+` */
	since?: string;
}

/** 组件实例公共对象与方法 */
export const INSTANCE_APIS: ScriptEntry[] = [
	{ name: '$app', kind: 'property', description: '应用对象，可访问 `$app.$def`、`$app.$data`、`$app.exit()`。' },
	{ name: '$page', kind: 'property', description: '页面对象，可访问页面信息与 `setTitleBar` 等页面方法。' },
	{ name: '$valid', kind: 'property', signature: '$valid: boolean', description: '页面对象是否有效。' },
	{ name: '$visible', kind: 'property', signature: '$visible: boolean', description: '页面是否处于用户可见状态。' },
	{ name: '$attrs', kind: 'property', signature: '$attrs: object', description: '与 Vue 的 `$attrs` 类似，用于高阶组件传值。', since: '1090+' },
	{ name: '$listeners', kind: 'property', signature: '$listeners: object', description: '与 Vue 的 `$listeners` 类似，用于高阶组件跨层级事件触发。', since: '1090+' },
	{ name: '$set', kind: 'method', signature: '$set(key: string, value: any)', description: '添加数据属性，等价于 `this.$set(\'key\', value)`。' },
	{ name: '$delete', kind: 'method', signature: '$delete(key: string)', description: '删除数据属性。' },
	{ name: '$element', kind: 'method', signature: '$element(id?: string)', description: '获取指定 id 的组件 dom 对象；不传 id 时返回根组件对象。' },
	{ name: '$root', kind: 'method', signature: '$root()', description: '获取顶层 ViewModel。' },
	{ name: '$parent', kind: 'method', signature: '$parent()', description: '获取父 ViewModel。' },
	{ name: '$child', kind: 'method', signature: '$child(id: string)', description: '获取指定 id 的自定义组件 ViewModel。' },
	{ name: '$nextTick', kind: 'method', signature: '$nextTick(callback: () => void)', description: '在下次 DOM 更新循环结束之后执行回调。' },
	{ name: '$vm', kind: 'method', signature: '$vm(id: string)', description: '已废弃，请使用 `$child(id)` 替代。' },
	{ name: '$rootElement', kind: 'method', signature: '$rootElement()', description: '已废弃，请使用 `$element()` 替代。' },
	{ name: '$forceUpdate', kind: 'method', signature: '$forceUpdate()', description: '立即更新 ViewModel 数据并触发相应 DOM 操作。' },
	{ name: '$on', kind: 'method', signature: '$on(evtName: string, fnHandler: Function)', description: '在当前页面注册自定义事件监听，可监听 `$emit` / `$dispatch` / `$broadcast` 触发的事件；不能用于注册组件节点的事件响应。' },
	{ name: '$off', kind: 'method', signature: '$off(evtName: string, fnHandler?: Function)', description: '移除事件监听；不传 fnHandler 时移除该事件的所有监听。' },
	{ name: '$dispatch', kind: 'method', signature: '$dispatch(type: string)', description: '向上层组件发送事件通知。' },
	{ name: '$broadcast', kind: 'method', signature: '$broadcast(type: string)', description: '向子组件发送事件通知。' },
	{ name: '$emit', kind: 'method', signature: '$emit(evtName: string, evtDetail?: object)', description: '触发当前实例通过 `$on` 监听的自定义事件，与 `$on` 配合使用。' },
	{ name: '$emitElement', kind: 'method', signature: '$emitElement(evtName: string, evtDetail?: object, id?: string)', description: '触发指定 id 原生组件的事件，回调中通过 `evt.detail` 获取参数；对自定义组件无效。' },
	{ name: '$watch', kind: 'method', signature: '$watch(data: string, handler: string)', description: '监听 data 属性变化，属性需在 data 中定义，handler 为方法名。' },
];

/** 事件对象（事件回调的 evt 参数），来源：event-monitoring-and-triggering */
export const EVENT_OBJECT_APIS: ScriptEntry[] = [
	{ name: 'type', kind: 'property', signature: 'type: string', description: '事件类型，如 click、touchstart。' },
	{ name: 'detail', kind: 'property', signature: 'detail: object', description: '事件参数，通过 `$emit` / `$emitElement` 传入的数据。' },
	{ name: 'target', kind: 'property', signature: 'target: object', description: '事件目标节点，可读取 `id`、`attr` 等信息。' },
	{ name: 'currentTarget', kind: 'property', signature: 'currentTarget: object', description: '事件触发节点；1040+ 开启冒泡后与 target 区分。' },
	{ name: 'stopPropagation', kind: 'method', signature: 'stopPropagation()', description: '阻止事件继续冒泡；仅 touch 类事件（touchstart、touchmove、touchcancel、touchend、click、longpress）支持。' },
];

/** `this.$app` 可访问的成员 */
export const APP_APIS: ScriptEntry[] = [
	{ name: '$def', kind: 'property', signature: '$def: object', description: '使用 `this.$app.$def` 获取在 `app.ux` 中暴露的对象。' },
	{ name: '$data', kind: 'property', signature: '$data: object', description: '获取 `manifest.json` 的 `config.data` 中声明的全局数据。' },
	{ name: 'exit', kind: 'method', signature: 'exit()', description: '退出快应用，结束应用生命周期。', since: '1010+' },
];

/** `this.$page` 可访问的成员 */
export const PAGE_APIS: ScriptEntry[] = [
	{ name: 'action', kind: 'property', signature: 'action: string', description: '打开当前页面的 action，仅在通过 filter 匹配打开时有效。' },
	{ name: 'uri', kind: 'property', signature: 'uri: string', description: '打开当前页面的 uri，仅在通过 filter 匹配打开时有效。' },
	{ name: 'name', kind: 'property', signature: 'name: string', description: '当前页面路由名称。', since: '1030+' },
	{ name: 'path', kind: 'property', signature: 'path: string', description: '当前页面路由 path。', since: '1030+' },
	{ name: 'component', kind: 'property', signature: 'component: string', description: '当前页面路由 component。', since: '1030+' },
	{ name: 'orientation', kind: 'property', signature: 'orientation: string', description: '当前页面屏幕方向：portrait / landscape。', since: '1040+' },
	{ name: 'statusBarHeight', kind: 'property', signature: 'statusBarHeight: number', description: '当前页面状态栏高度。', since: '1050+' },
	{ name: 'titleBarHeight', kind: 'property', signature: 'titleBarHeight: number', description: '当前页面标题栏高度。', since: '1050+' },
	{ name: 'windowWidth', kind: 'property', signature: 'windowWidth: number', description: '当前页面可使用窗口宽度。', since: '1050+' },
	{ name: 'windowHeight', kind: 'property', signature: 'windowHeight: number', description: '当前页面可使用窗口高度。', since: '1050+' },
	{ name: 'setTitleBar', kind: 'method', signature: 'setTitleBar(options)', description: '设置当前页面标题栏，支持 text、textColor、backgroundColor、menu 等。' },
	{ name: 'setMeta', kind: 'method', signature: 'setMeta(options)', description: '设置页面用于搜索的标题、摘要、缩略图与关键词。', since: '1090+' },
	{ name: 'finish', kind: 'method', signature: 'finish()', description: '退出本页面，结束页面生命周期。', since: '1010+' },
	{ name: 'exitFullscreen', kind: 'method', signature: 'exitFullscreen()', description: '页面退出全屏模式。', since: '1050+' },
	{ name: 'setStatusBar', kind: 'method', signature: 'setStatusBar(options)', description: '设置状态栏沉浸式、文字样式与背景颜色。', since: '1050+' },
	{ name: 'scrollTo', kind: 'method', signature: 'scrollTo(options)', description: '纵向滚动页面到指定位置，支持 smooth / instant。', since: '1070+' },
	{ name: 'scrollBy', kind: 'method', signature: 'scrollBy(options)', description: '以给定偏移量纵向滚动页面。', since: '1070+' },
	{ name: 'getMenuBarRect', kind: 'method', signature: 'getMenuBarRect()', description: '获取 menuBar 的布局位置信息。', since: '1070+' },
	{ name: 'getMenuBarBoundingRect', kind: 'method', signature: 'getMenuBarBoundingRect()', description: '获取 menuBar 对应设计尺寸的布局位置信息。', since: '1090+' },
	{ name: 'setMenubarData', kind: 'method', signature: 'setMenubarData(options)', description: '设置当前页面 MenubarData（分享标题、图标等）。', since: '1080+' },
	{ name: 'setSecure', kind: 'method', signature: 'setSecure(secure: boolean)', description: '设置页面是否允许截屏和录屏。', since: '1090+' },
	{ name: 'setTabBarItem', kind: 'method', signature: 'setTabBarItem(options)', description: '设置当前页面 tabBarItem。', since: '1200+' },
];

/** `$page` 方法的参数对象字段，来源：官方 script 脚本规范 */
export const PAGE_METHOD_PARAMS: Record<string, MethodParamData[]> = {
	setTitleBar: [
		{ name: 'text', type: 'string', optional: true },
		{ name: 'textColor', type: 'string', optional: true },
		{ name: 'backgroundColor', type: 'string', optional: true },
		{ name: 'backgroundOpacity', type: 'number', optional: true },
		{ name: 'menu', type: 'boolean', optional: true },
	],
	setStatusBar: [
		{ name: 'immersive', type: 'boolean', optional: true },
		{ name: 'textStyle', type: 'string', optional: true },
		{ name: 'backgroundColor', type: 'string', optional: true },
		{ name: 'backgroundOpacity', type: 'number', optional: true },
	],
	setMeta: [
		{ name: 'title', type: 'string', optional: true },
		{ name: 'description', type: 'string', optional: true },
		{ name: 'pic', type: 'string', optional: true },
		{ name: 'keywords', type: 'string', optional: true },
	],
	scrollTo: [
		{ name: 'top', type: 'number', optional: true },
		{ name: 'behavior', type: '"smooth" | "instant" | "auto"', optional: true },
	],
	scrollBy: [
		{ name: 'top', type: 'number', optional: true },
		{ name: 'behavior', type: '"smooth" | "instant" | "auto"', optional: true },
	],
	setMenubarData: [
		{ name: 'shareTitle', type: 'string', optional: true },
		{ name: 'shareDescription', type: 'string', optional: true },
		{ name: 'shareIcon', type: 'string', optional: true },
		{ name: 'shareCurrentPage', type: 'boolean', optional: true },
		{ name: 'shareParams', type: 'object', optional: true },
		{ name: 'shareUrl', type: 'string', optional: true },
		{ name: 'usePageParams', type: 'boolean', optional: true },
	],
	setTabBarItem: [
		{ name: 'index', type: 'number', optional: true },
		{ name: 'text', type: 'string', optional: true },
		{ name: 'iconPath', type: 'string', optional: true },
		{ name: 'selectedIconPath', type: 'string', optional: true },
		{ name: 'pagePath', type: 'string', optional: true },
		{ name: 'pageParams', type: 'string', optional: true },
	],
};

/** 页面生命周期 */
export const LIFECYCLE_METHODS: ScriptEntry[] = [
	{ name: 'onInit', kind: 'method', signature: 'onInit(query?: object)', description: 'ViewModel 的数据已准备好，可以开始使用页面数据。' },
	{ name: 'onReady', kind: 'method', signature: 'onReady()', description: 'ViewModel 模板编译完成，可以获取 DOM 节点。' },
	{ name: 'onShow', kind: 'method', signature: 'onShow()', description: '页面显示时触发。' },
	{ name: 'onHide', kind: 'method', signature: 'onHide()', description: '页面隐藏时触发。' },
	{ name: 'onDestroy', kind: 'method', signature: 'onDestroy()', description: '页面销毁时触发，应在此释放资源。' },
	{ name: 'onBackPress', kind: 'method', signature: 'onBackPress()', description: '点击返回键或返回菜单时触发；返回 true 表示自行处理。' },
	{ name: 'onMenuPress', kind: 'method', signature: 'onMenuPress()', description: '点击标题栏菜单按钮或 menuBar 左侧按钮时触发。' },
	{ name: 'onRefresh', kind: 'method', signature: 'onRefresh(query?: object)', description: '页面重新打开时触发（singleTask / clearTask）。', since: '1050+' },
	{ name: 'onConfigurationChanged', kind: 'method', signature: 'onConfigurationChanged(evt: object)', description: '应用配置发生变化时触发，如系统语言或主题切换。', since: '1060+' },
	{ name: 'onReachTop', kind: 'method', signature: 'onReachTop()', description: '页面滚动到顶部时触发。', since: '1080+' },
	{ name: 'onReachBottom', kind: 'method', signature: 'onReachBottom()', description: '页面滚动到底部时触发。', since: '1080+' },
	{ name: 'onPageScroll', kind: 'method', signature: 'onPageScroll(evt: object)', description: '页面滚动时触发，可通过 evt.scrollTop 获取滚动距离。', since: '1080+' },
];

/** 应用（app.ux）生命周期 */
export const APP_LIFECYCLE_METHODS: ScriptEntry[] = [
	{ name: 'onCreate', kind: 'method', signature: 'onCreate()', description: '应用创建时触发，可在此初始化全局数据。' },
	{ name: 'onRequest', kind: 'method', signature: 'onRequest()', description: '应用收到外部请求时触发。' },
	{ name: 'onShow', kind: 'method', signature: 'onShow()', description: '应用切换到前台时触发。' },
	{ name: 'onHide', kind: 'method', signature: 'onHide()', description: '应用切换到后台时触发。' },
	{ name: 'onDestroy', kind: 'method', signature: 'onDestroy()', description: '应用销毁时触发，应在此释放全局资源。' },
	{ name: 'onError', kind: 'method', signature: 'onError(error: string)', description: '应用发生未捕获异常时触发。' },
	{ name: 'onPageNotFound', kind: 'method', signature: 'onPageNotFound()', description: '页面路由未匹配到任何页面时触发。' },
	{ name: 'onExit', kind: 'method', signature: 'onExit()', description: '应用退出时触发。' },
];
