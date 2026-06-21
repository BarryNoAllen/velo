export const manifestSchema = {
	$id: 'https://velo.dev/manifest.schema.json',
	title: 'Quick App Manifest',
	description: '快应用 manifest.json 配置文件',
	type: 'object',
	required: ['package', 'name', 'versionName', 'versionCode', 'minPlatformVersion'],
	properties: {
		package: {
			type: 'string',
			description: '应用包名',
			pattern: '^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z][a-zA-Z0-9_]*)+$',
		},
		name: {
			type: 'string',
			description: '应用名称',
			maxLength: 12,
		},
		versionName: {
			type: 'string',
			description: '版本名称',
		},
		versionCode: {
			type: 'number',
			description: '版本号',
			minimum: 1,
		},
		minPlatformVersion: {
			type: 'number',
			description: '最低平台版本要求',
		},
		icon: {
			type: 'string',
			description: '应用图标路径',
		},
		router: {
			type: 'object',
			description: '路由配置',
			properties: {
				entry: {
					type: 'string',
					description: '入口页面',
				},
				pages: {
					type: 'object',
					description: '页面配置',
					additionalProperties: {
						type: 'object',
						properties: {
							component: {
								type: 'string',
								description: '页面组件名',
							},
						},
					},
				},
			},
		},
		features: {
			type: 'array',
			description: '系统能力声明',
			items: {
				type: 'object',
				properties: {
					name: {
						type: 'string',
						description: '能力名称，如 @system.fetch',
					},
				},
				required: ['name'],
			},
		},
	},
};
