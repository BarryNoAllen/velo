/** `@system` / `@service` 模块的对象参数。 */
export interface ModuleParamData {
	name: string;
	type?: string;
	description?: string;
	optional?: boolean;
}

/** 模块方法数据；params 表示调用时对象字面量中的键。 */
export interface MethodData {
	name: string;
	signature: string;
	description: string;
	version: string;
	params?: ModuleParamData[];
	returns?: string;
	/** 1010+ 在不传递任何回调函数时返回 Promise。 */
	promise?: boolean;
}

export interface ModuleData {
	name: string;
	description: string;
	version: string;
	reference: string;
	methods: MethodData[];
}

const CALLBACKS: ModuleParamData[] = [
	{ name: 'success', type: 'Function', description: '成功回调。', optional: true },
	{ name: 'fail', type: 'Function', description: '失败回调。', optional: true },
	{ name: 'complete', type: 'Function', description: '执行结束后的回调。', optional: true },
];

function callbacks(): ModuleParamData[] {
	return CALLBACKS.map(param => ({ ...param }));
}

/** 首批模块及方法均来自快应用官方文档。 */
export const MODULES: ModuleData[] = [
	{
		name: '@system.router',
		description: '页面路由。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/system/router.html',
		methods: [
			{
				name: 'push',
				signature: 'push(OBJECT)',
				description: '跳转到应用内的某个页面；不能跳转到 tabBar 页面。',
				version: '1000+',
				params: [
					{ name: 'uri', type: 'String', description: '要跳转到的 uri。' },
					{ name: 'params', type: 'Object', description: '跳转时需要传递的数据。', optional: true },
				],
			},
			{
				name: 'replace',
				signature: 'replace(OBJECT)',
				description: '跳转到应用内的某个页面，当前页面无法返回；不能跳转到 tabBar 页面。',
				version: '1000+',
				params: [
					{ name: 'uri', type: 'String', description: '要跳转到的 uri。' },
					{ name: 'params', type: 'Object', description: '跳转时需要传递的数据。', optional: true },
				],
			},
			{
				name: 'back',
				signature: 'back(OBJECT?)',
				description: '返回上一页面或指定页面。',
				version: '1000+',
				params: [
					{ name: 'path', type: 'String', description: '返回目标页面的路径（1020+）。', optional: true },
				],
			},
			{
				name: 'getState',
				signature: 'getState()',
				description: '获取当前页面状态，包括页面栈位置、页面名称和路径。',
				version: '1000+',
				returns: 'Object（index、name、path）',
			},
		],
	},
	{
		name: '@system.prompt',
		description: 'Toast、对话框和上下文菜单。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/system/prompt.html',
		methods: [
			{
				name: 'showToast',
				signature: 'showToast(OBJECT)',
				description: '显示 Toast。',
				version: '1000+',
				params: [
					{ name: 'message', type: 'String', description: '要显示的文本。' },
					{ name: 'duration', type: 'Number', description: '0 为短时，1 为长时，默认 0。', optional: true },
				],
			},
			{
				name: 'showDialog',
				signature: 'showDialog(OBJECT)',
				description: '显示对话框。',
				version: '1000+',
				params: [
					{ name: 'title', type: 'String', description: '标题。', optional: true },
					{ name: 'message', type: 'String', description: '内容。', optional: true },
					{ name: 'buttons', type: 'Array', description: '按钮数组，最多支持 3 个按钮。', optional: true },
					{ name: 'autocancel', type: 'Boolean', description: '点击遮罩时是否关闭对话框，默认 true（1060+）。', optional: true },
					{ name: 'success', type: 'Function', description: '成功回调，返回选中按钮的 index。', optional: true },
					{ name: 'fail', type: 'Function', description: '失败回调。', optional: true },
					{ name: 'cancel', type: 'Function', description: '取消回调。', optional: true },
					{ name: 'complete', type: 'Function', description: '执行结束后的回调。', optional: true },
				],
				promise: true,
			},
			{
				name: 'showContextMenu',
				signature: 'showContextMenu(OBJECT)',
				description: '显示上下文菜单。',
				version: '1000+',
				params: [
					{ name: 'itemList', type: 'Array', description: '按钮的文字数组。' },
					{ name: 'itemColor', type: 'HexColor', description: '按钮颜色。', optional: true },
					{ name: 'success', type: 'Function', description: '成功回调，返回选中按钮的 index。', optional: true },
					{ name: 'fail', type: 'Function', description: '失败回调。', optional: true },
					{ name: 'cancel', type: 'Function', description: '取消回调。', optional: true },
					{ name: 'complete', type: 'Function', description: '执行结束后的回调。', optional: true },
				],
				promise: true,
			},
		],
	},
	{
		name: '@system.fetch',
		description: '获取网络数据。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/system/fetch.html',
		methods: [
			{
				name: 'fetch',
				signature: 'fetch(OBJECT)',
				description: '获取网络数据。',
				version: '1000+',
				params: [
					{ name: 'url', type: 'String', description: '资源 url。' },
					{ name: 'data', type: 'String | Object | ArrayBuffer', description: '请求参数；ArrayBuffer 支持 1030+。', optional: true },
					{ name: 'header', type: 'Object', description: '请求 header。', optional: true },
					{ name: 'method', type: 'String', description: '请求方法，默认 GET；PATCH 支持 1200+。', optional: true },
					{ name: 'responseType', type: 'String', description: '返回类型：text、json、file 或 arraybuffer（1030+）。', optional: true },
					...callbacks(),
				],
				promise: true,
			},
		],
	},
	{
		name: '@system.storage',
		description: '数据存储。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/system/storage.html',
		methods: [
			{
				name: 'get',
				signature: 'get(OBJECT)',
				description: '读取存储内容。',
				version: '1000+',
				params: [
					{ name: 'key', type: 'String', description: '索引。' },
					{ name: 'default', type: 'String', description: 'key 不存在时返回的默认值。', optional: true },
					...callbacks(),
				],
				promise: true,
			},
			{
				name: 'set',
				signature: 'set(OBJECT)',
				description: '修改存储内容。',
				version: '1000+',
				params: [
					{ name: 'key', type: 'String', description: '索引。' },
					{ name: 'value', type: 'String', description: '新值；空字符串会删除对应数据项。', optional: true },
					...callbacks(),
				],
				promise: true,
			},
			{
				name: 'delete',
				signature: 'delete(OBJECT)',
				description: '删除存储内容。',
				version: '1000+',
				params: [{ name: 'key', type: 'String', description: '索引。' }, ...callbacks()],
				promise: true,
			},
			{
				name: 'clear',
				signature: 'clear(OBJECT)',
				description: '清空存储内容。',
				version: '1000+',
				params: callbacks(),
				promise: true,
			},
			{
				name: 'key',
				signature: 'key(OBJECT)',
				description: '返回存储中某个 index 的键名。',
				version: '1050+',
				params: [{ name: 'index', type: 'Number', description: '要查询的键名对应的索引。' }, ...callbacks()],
				promise: true,
			},
		],
	},
	{
		name: '@system.clipboard',
		description: '读写剪贴板内容。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/system/clipboard.html',
		methods: [
			{
				name: 'set',
				signature: 'set(OBJECT)',
				description: '修改剪贴板内容。',
				version: '1000+',
				params: [{ name: 'text', type: 'String', description: '需要放到剪贴板的内容。' }, ...callbacks()],
				promise: true,
			},
			{
				name: 'get',
				signature: 'get(OBJECT)',
				description: '读取剪贴板内容。',
				version: '1000+',
				params: callbacks(),
				promise: true,
			},
		],
	},
	{
		name: '@service.account',
		description: '厂商账号服务。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/service/account.html',
		methods: [
			{
				name: 'getProvider',
				signature: 'getProvider()',
				description: '获取服务提供商；无此服务时返回空字符串。',
				version: '1000+',
				returns: 'String',
			},
			{
				name: 'isLogin',
				signature: 'isLogin(OBJECT)',
				description: '判断账户登录状态。',
				version: '1060+',
				params: callbacks(),
				promise: true,
			},
			{
				name: 'authorize',
				signature: 'authorize(OBJECT)',
				description: '进行 OAuth 授权。',
				version: '1000+',
				params: [
					{ name: 'type', type: 'String', description: '授权码模式为 code，简化模式为 token。' },
					{ name: 'redirectUri', type: 'String', description: '重定向 URI。', optional: true },
					{ name: 'scope', type: 'String', description: '申请的权限范围。', optional: true },
					{ name: 'state', type: 'String', description: '认证服务器原样返回的任意值。', optional: true },
					...callbacks(),
				],
				promise: true,
			},
			{
				name: 'getProfile',
				signature: 'getProfile(OBJECT)',
				description: '根据授权时选择的 scope 获得用户基本信息。',
				version: '1000+',
				params: [{ name: 'token', type: 'String', description: '访问令牌。' }, ...callbacks()],
				promise: true,
			},
		],
	},
	{
		name: '@service.pay',
		description: '支付服务。',
		version: '1000+',
		reference: 'https://doc.quickapp.cn/features/service/pay.html',
		methods: [
			{
				name: 'getProvider',
				signature: 'getProvider()',
				description: '获取服务提供商；无此服务时返回空字符串。',
				version: '1000+',
				returns: 'String',
			},
			{
				name: 'pay',
				signature: 'pay(OBJECT)',
				description: '使用支付完成付款。',
				version: '1000+',
				params: [{ name: 'orderInfo', type: 'String', description: '订单信息。' }, ...callbacks()],
				promise: true,
			},
		],
	},
];

export const MODULE_MAP = new Map(MODULES.map(module => [module.name, module]));
