import type { ComponentData } from './types';

/**
 * 快应用内置组件清单。
 * 私有属性 / 事件 / 样式 / 方法待按官方组件文档逐页补充。
 */
export const components: ComponentData[] = [
	{
		name: 'div',
		description: '基本容器组件，用于布局，支持子组件。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/div.html',
		attributes: [
			{
				name: 'enablevideofullscreencontainer',
				type: 'boolean',
				default: 'false',
				description:
					'若 video 组件的直接父组件为 div 且该值为 true，则开启全屏显示自定义组件特性（1080+）',
			},
		],
		styles: [
			{
				name: 'flex-direction',
				type: 'enum',
				values: ['row', 'column', 'column-reverse', 'row-reverse'],
				default: 'row',
			},
			{
				name: 'flex-wrap',
				type: 'enum',
				values: ['nowrap', 'wrap', 'wrap-reverse'],
				default: 'nowrap',
			},
			{
				name: 'justify-content',
				type: 'enum',
				values: ['flex-start', 'flex-end', 'center', 'space-between', 'space-around'],
				default: 'flex-start',
			},
			{
				name: 'align-items',
				type: 'enum',
				values: ['stretch', 'flex-start', 'flex-end', 'center'],
				default: 'stretch',
			},
			{
				name: 'align-content',
				type: 'enum',
				values: ['stretch', 'flex-start', 'flex-end', 'center', 'space-between', 'space-around'],
				default: 'stretch',
			},
			{
				name: 'align-self',
				type: 'enum',
				values: ['auto', 'stretch', 'flex-start', 'flex-end', 'center', 'baseline'],
				default: 'auto',
				description: '1010+',
			},
		],
	},
	{
		name: 'text',
		description: '文本组件，文本内容写在标签内容区，支持子组件 `a`、`span`、`image`（1100+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/text.html',
		styles: [
			{ name: 'lines', type: 'number', default: '-1', description: '文本行数，-1 表示不限定行数' },
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.54)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '30px', description: '文本尺寸' },
			{ name: 'font-style', type: 'enum', values: ['normal', 'italic'], default: 'normal' },
			{
				name: 'font-weight',
				type: 'string',
				default: 'normal',
				description: 'normal | bold | lighter | border | number（1050+），数字低于 550 为 normal，否则 bold',
			},
			{ name: 'font-family', type: 'string', description: '文本字体（1030+）' },
			{
				name: 'text-decoration',
				type: 'enum',
				values: ['underline', 'line-through', 'none'],
				default: 'none',
			},
			{
				name: 'text-align',
				type: 'enum',
				values: ['left', 'center', 'right'],
				default: 'left',
			},
			{ name: 'text-indent', type: 'string', description: '文本块首行缩进（1040+）' },
			{ name: 'line-height', type: 'string', description: '文本行高' },
			{
				name: 'text-overflow',
				type: 'enum',
				values: ['clip', 'ellipsis'],
				default: 'clip',
				description: '设置行数后生效',
			},
			{ name: 'letter-spacing', type: 'string', default: 'normal', description: '字间距（1100+）' },
		],
	},
	{
		name: 'image',
		description: '图片组件，src 同时支持本地和云端路径（png/jpg/gif/svg/heic）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/image.html',
		attributes: [
			{ name: 'src', type: 'string', description: '图片 uri，支持本地与云端路径' },
			{
				name: 'alt',
				type: 'string',
				description: '加载时显示的占位图，仅支持本地资源；可传 blank 表示不使用占位图（1060+）',
			},
			{
				name: 'autoplay',
				type: 'boolean',
				default: 'true',
				description: '控制 gif/webp 是否自动播放动画（1080+）',
			},
		],
		styles: [
			{
				name: 'resize-mode',
				type: 'enum',
				values: ['cover', 'contain', 'stretch', 'center'],
				default: 'cover',
				description: '图片缩放类型（已废弃）',
			},
			{
				name: 'object-fit',
				type: 'enum',
				values: ['contain', 'cover', 'fill', 'none', 'scale-down'],
				default: 'cover',
				description: '图片缩放类型（1040+）',
			},
			{ name: 'filter', type: 'string', default: '0', description: '图片滤镜，目前仅支持 blur（1090+）' },
			{
				name: 'alt-object-fit',
				type: 'enum',
				values: ['contain', 'cover', 'fill', 'none', 'scale-down'],
				default: 'cover',
				description: '占位图缩放类型，仅设置 alt 时生效（1090+）',
			},
		],
		events: [
			{ name: 'complete', params: '{ width, height }', description: '图片加载完成时触发（1030+）' },
			{ name: 'error', description: '图片加载失败时触发（1030+）' },
		],
		methods: [
			{ name: 'startAnimation', description: '启动 gif/webp 动画播放（1080+）' },
			{ name: 'stopAnimation', description: '停止 gif/webp 动画播放（1080+）' },
		],
	},
	{
		name: 'list',
		description: '列表视图容器，子组件仅支持 `list-item`。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/list.html',
		attributes: [
			{
				name: 'scrollpage',
				type: 'boolean',
				default: 'false',
				description: '是否将 list 顶部页面中非 list 部分随 list 一起滑出可视区域',
			},
		],
		styles: [
			{
				name: 'flex-direction',
				type: 'enum',
				values: ['column', 'row', 'column-reverse', 'row-reverse'],
				default: 'column',
				description: '设置列表的滚动以及子元素的排列方向',
			},
			{ name: 'columns', type: 'number', default: '1', description: 'list 显示列数' },
			{
				name: 'layout-type',
				type: 'enum',
				values: ['grid', 'stagger'],
				default: 'grid',
				description: 'grid：网格展示；stagger：交错显示（瀑布流），1070+',
			},
		],
		events: [
			{
				name: 'scroll',
				params: '{ scrollX, scrollY, scrollState }',
				description: '列表滑动，scrollState：0 停止、1 手势滑动中、2 松手滑动中（1010+）',
			},
			{ name: 'scrollbottom', description: '列表滑动到底部' },
			{ name: 'scrolltop', description: '列表滑动到顶部' },
			{ name: 'scrollend', description: '列表滑动结束（1040+）' },
			{ name: 'scrolltouchup', description: '列表滑动过程中手指抬起（1040+）' },
		],
		methods: [
			{
				name: 'scrollTo',
				description: 'list 滚动到指定 item 位置',
				params: [
					{ name: 'index', type: 'number', optional: true },
					{ name: 'smooth', type: 'boolean', optional: true },
					{ name: 'behavior', type: '"smooth" | "instant" | "auto"', optional: true },
				],
			},
			{
				name: 'scrollBy',
				description: '使 list 的内容滑动一定距离（1070+）',
				params: [
					{ name: 'left', type: 'number', optional: true },
					{ name: 'top', type: 'number', optional: true },
					{ name: 'behavior', type: '"smooth" | "instant" | "auto"', optional: true },
				],
			},
		],
	},
	{
		name: 'list-item',
		description: '`list` 的子组件，用来展示列表具体 item，宽度默认充满 list 组件。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/list-item.html',
		extends: 'div',
		attributes: [
			{
				name: 'type',
				type: 'string',
				description:
					'list-item 类型，值为自定义字符串（如 loadMore）。相同 type 的 list-item 必须具有完全一致的 DOM 结构',
			},
			{
				name: 'disallowintercept',
				type: 'boolean',
				default: 'false',
				description: '不允许 list 组件拦截点击事件，true 为不允许（1100+）',
			},
		],
		styles: [
			{
				name: 'column-span',
				type: 'number',
				default: '1',
				description: 'list-item 在 list 中所占列数，一般用于多列显示',
			},
		],
	},
	{
		name: 'swiper',
		description: '滑块视图容器。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/swiper.html',
		attributes: [
			{ name: 'index', type: 'number', default: '0', description: '当前显示的子组件索引' },
			{ name: 'autoplay', type: 'boolean', default: 'false', description: '渲染完成后是否自动播放' },
			{ name: 'interval', type: 'number', default: '3000', description: '自动播放时间间隔，单位毫秒' },
			{ name: 'indicator', type: 'boolean', default: 'true', description: '是否启用 indicator' },
			{ name: 'loop', type: 'boolean', default: 'true', description: '是否开启循环模式（1010+）' },
			{ name: 'duration', type: 'number', description: '滑动动画时长（1040+）' },
			{ name: 'vertical', type: 'boolean', default: 'false', description: '滑动方向是否为纵向（1040+）' },
			{ name: 'previousmargin', type: 'string', default: '0px', description: '前边距，支持 px 和 %（1040+）' },
			{ name: 'nextmargin', type: 'string', default: '0px', description: '后边距，支持 px 和 %（1040+）' },
			{ name: 'enableswipe', type: 'boolean', default: 'true', description: '是否支持手势滑动（1080+）' },
		],
		styles: [
			{ name: 'indicator-color', type: 'string', default: 'rgba(0, 0, 0, 0.5)', description: 'indicator 填充颜色' },
			{ name: 'indicator-selected-color', type: 'string', default: '#33b4ff', description: 'indicator 选中时的颜色' },
			{ name: 'indicator-size', type: 'string', default: '20px', description: 'indicator 直径大小' },
			{ name: 'indicator-top', type: 'string', description: 'indicator 距顶部的距离（1040+）' },
			{ name: 'indicator-left', type: 'string', description: 'indicator 距左侧的距离（1040+）' },
			{ name: 'indicator-right', type: 'string', description: 'indicator 距右侧的距离（1040+）' },
			{ name: 'indicator-bottom', type: 'string', description: 'indicator 距底部的距离（1040+）' },
			{ name: 'page-animation-name', type: 'string', description: 'swiper 过渡动画名，对应 @keyframes（1080+）' },
			{
				name: 'page-transform-origin',
				type: 'string',
				default: '0px 0px',
				description: '变换原点位置，单位仅支持 px，如 50px 100px（1080+）',
			},
			{
				name: 'animation-timing-function',
				type: 'enum',
				values: ['linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out'],
				default: 'ease',
				description: '切换滑动动画类型（1080+）',
			},
		],
		events: [{ name: 'change', params: '{ index }', description: '当前显示的组件索引变化时触发' }],
		methods: [
			{
				name: 'swipeTo',
				description: 'swiper 滚动到 index 位置',
				params: [{ name: 'index', type: 'number' }],
			},
		],
	},
	{
		name: 'stack',
		description: '基本容器，子组件层叠排列，后一个覆盖前一个。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/stack.html',
		extends: 'div',
		events: [
			{ name: 'fullscreenchange', params: '{ fullscreen }', description: '进入和退出全屏时触发（1050+）' },
		],
		methods: [
			{
				name: 'requestFullscreen',
				description: '请求进入全屏模式（1050+）',
				params: [{ name: 'screenOrientation', type: '"portrait" | "landscape"', optional: true }],
			},
		],
	},
	{
		name: 'popup',
		description: '气泡容器，点击控件或区域后浮出气泡引导用户，子组件仅支持 `text`（1000+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/popup.html',
		attributes: [
			{ name: 'target', type: 'string', description: '目标元素选择器' },
			{
				name: 'placement',
				type: 'enum',
				values: [
					'left',
					'right',
					'top',
					'bottom',
					'topLeft',
					'topRight',
					'bottomLeft',
					'bottomRight',
				],
				default: 'bottom',
				description: '弹出窗口位置',
			},
		],
		styles: [
			{
				name: 'mask-color',
				type: 'string',
				default: 'rgba(0,0,0,0)',
				description: '遮罩背景层颜色，不设置时为全透明',
			},
		],
		events: [
			{
				name: 'visibilitychange',
				params: '{ visibility }',
				description: '显隐状态变化时回调，true 显示，false 隐藏',
			},
		],
	},
	{
		name: 'refresh',
		description: '下拉刷新容器。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/refresh.html',
		attributes: [
			{ name: 'offset', type: 'string', default: '132px', description: '刷新组件静止时距离顶部距离' },
			{ name: 'refreshing', type: 'boolean', default: 'false', description: '刷新组件是否正在刷新' },
			{
				name: 'type',
				type: 'enum',
				values: ['auto', 'pulldown'],
				default: 'auto',
				description: 'auto：默认效果；pulldown：可继续下拉并有回弹效果（1040+，不可动态修改）',
			},
			{
				name: 'enable-refresh',
				type: 'boolean',
				default: 'true',
				description: '是否允许刷新组件下拉刷新（1080+）',
			},
		],
		styles: [
			{ name: 'background-color', type: 'string', default: 'white', description: '刷新组件背景颜色' },
			{ name: 'progress-color', type: 'string', default: 'black', description: '刷新组件 loading 颜色' },
		],
		events: [{ name: 'refresh', params: '{ refreshing }', description: '下拉 refresh 组件触发刷新' }],
	},
	{
		name: 'richtext',
		description: '富文本容器，内容写在标签内容区，只支持静态内容。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/richtext.html',
		extends: 'div',
		attributes: [
			{ name: 'type', type: 'string', description: '渲染方式，目前为 html' },
			{ name: 'scene', type: 'string', description: '设置为 book 可实现图文翻页效果' },
		],
		events: [
			{ name: 'start', description: '开始加载时触发（1070+）' },
			{ name: 'complete', description: '加载完成时触发（1070+）' },
			{
				name: 'pagechanged',
				params: '{ curpage, totalpage }',
				description: '页面翻页后返回当前页数和总页数（1100+）',
			},
			{ name: 'splitpage', params: '{ totalpage }', description: '加载内容完成后返回总页数（1100+）' },
		],
		methods: [
			{
				name: 'addContent',
				description: '在指定页面加载内容（1100+）',
				params: [
					{ name: 'value', type: 'string' },
					{ name: 'index', type: 'number' },
				],
			},
		],
	},
	{
		name: 'input',
		description: '提供可交互界面接收用户输入，默认为单行。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/input.html',
		attributes: [
			{
				name: 'type',
				type: 'enum',
				values: [
					'button',
					'checkbox',
					'radio',
					'text',
					'email',
					'date',
					'time',
					'number',
					'password',
					'tel',
				],
				default: 'text',
				description: '输入类型，1030+ 支持动态修改',
			},
			{ name: 'checked', type: 'boolean', default: 'false', description: 'checked 状态，type 为 checkbox 时生效' },
			{ name: 'name', type: 'string', description: '组件名称' },
			{ name: 'value', type: 'string', description: '组件的值' },
			{
				name: 'model:value',
				type: 'string',
				description:
					'双向绑定指令（1100+，hap-toolkit 1.9.5+），值必须为动态数据变量，如 `model:value="{{ value }}"`；不要再同时绑定 change 事件',
			},
			{
				name: 'true-value',
				type: 'string',
				default: 'true',
				description: 'type 为 checkbox 且使用 model 时，选中状态下绑定的值（1100+）',
			},
			{
				name: 'false-value',
				type: 'string',
				default: 'false',
				description: 'type 为 checkbox 且使用 model 时，未选中状态下绑定的值（1100+）',
			},
			{ name: 'placeholder', type: 'string', description: '提示文本，type 为 text/email/date/time 时生效' },
			{ name: 'maxlength', type: 'number', description: '可输入字符最大长度（1010+）' },
			{
				name: 'enterkeytype',
				type: 'enum',
				values: ['default', 'send', 'search', 'next', 'go', 'done'],
				default: 'default',
				description: '软键盘 Enter 按钮的显示文本或图标（1010+）',
			},
			{
				name: 'autocomplete',
				type: 'enum',
				values: ['on', 'off'],
				default: 'on',
				description: '是否开启自动提示，type 为 tel 时生效（1050+）',
			},
		],
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.87)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '37.5px', description: '文本尺寸' },
			{ name: 'placeholder-color', type: 'string', default: 'rgba(0, 0, 0, 0.38)', description: '提示文本颜色' },
			{ name: 'width', type: 'string', description: 'type 为 button 时默认 128px' },
			{ name: 'height', type: 'string', description: 'type 为 button 时默认 70px' },
			{ name: 'caret-color', type: 'string', default: 'auto', description: '光标颜色（1060+）' },
		],
		events: [
			{ name: 'change', description: '值或状态改变时触发，type 为 button 时无 change 事件' },
			{ name: 'enterkeyclick', params: '{ value }', description: '软键盘 Enter 键点击事件（1010+）' },
			{ name: 'selectionchange', description: '选中文本改变和光标移动时触发（1030+）' },
		],
		methods: [
			{
				name: 'focus',
				description: '使组件获得或失去焦点，可弹出或收起输入法',
				params: [{ name: 'focus', type: 'boolean', optional: true }],
			},
			{ name: 'select', description: '选中文本框的全部文本（1010+）' },
			{
				name: 'setSelectionRange',
				description: '设置文本框的选中区域（1010+）',
				params: [
					{ name: 'start', type: 'number' },
					{ name: 'end', type: 'number' },
				],
			},
			{
				name: 'getSelectionRange',
				description: '获取文本的选中区域（1010+）',
				params: [{ name: 'callback', type: '(start: number, end: number) => void' }],
			},
		],
	},
	{
		name: 'textarea',
		description: '提供可交互界面接收用户输入，默认为多行。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/textarea.html',
		attributes: [
			{ name: 'placeholder', type: 'string', description: '提示文本的内容' },
			{ name: 'maxlength', type: 'number', description: '可输入字符最大长度（1010+）' },
			{
				name: 'model:value',
				type: 'string',
				description:
					'双向绑定指令（1100+，hap-toolkit 1.9.5+），值必须为动态数据变量，如 `model:value="{{ value }}"`',
			},
		],
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.87)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '37.5px', description: '文本尺寸' },
			{ name: 'placeholder-color', type: 'string', default: 'rgba(0, 0, 0, 0.38)', description: '提示文本颜色' },
			{ name: 'caret-color', type: 'string', default: 'auto', description: '光标颜色（1060+）' },
		],
		events: [
			{ name: 'change', params: '{ text }', description: '输入内容发生变化时触发' },
			{ name: 'selectionchange', description: '选中文本改变和光标移动时触发（1030+）' },
			{
				name: 'linechange',
				params: '{ height, lineCount }',
				description: '输入框行数变化时触发（1060+）',
			},
		],
		methods: [
			{
				name: 'focus',
				description: '使组件获得或失去焦点，可弹出或收起输入法',
				params: [{ name: 'focus', type: 'boolean', optional: true }],
			},
			{ name: 'select', description: '选中文本框的全部文本（1010+）' },
			{
				name: 'setSelectionRange',
				description: '设置文本框的选中区域（1010+）',
				params: [
					{ name: 'start', type: 'number' },
					{ name: 'end', type: 'number' },
				],
			},
			{
				name: 'getSelectionRange',
				description: '获取文本的选中区域（1010+）',
				params: [{ name: 'callback', type: '(start: number, end: number) => void' }],
			},
		],
	},
	{
		name: 'label',
		description: '为 input、textarea 组件定义标注。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/label.html',
		extends: 'text',
		attributes: [{ name: 'target', type: 'string', description: '目标 input 组件 id' }],
	},
	{
		name: 'option',
		description: '`select` 的子组件，展示下拉选择的具体项目（1000+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/option.html',
		attributes: [
			{ name: 'selected', type: 'boolean', default: 'false', description: '是否为下拉列表的默认项' },
			{ name: 'value', type: 'string', description: '选择项的值' },
		],
	},
	{
		name: 'picker',
		description: '滚动选择器，支持普通、日期、时间、多列文本四种类型。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/picker.html',
		attributes: [
			{
				name: 'type',
				type: 'enum',
				values: ['text', 'date', 'time', 'multi-text'],
				description: '选择器类型，不支持动态修改',
			},
			{ name: 'range', type: 'array', description: '选择器的取值范围（multi-text 为二维数组）' },
			{ name: 'selected', type: 'string', description: '默认取值，普通选择器为 range 索引' },
			{ name: 'value', type: 'string', description: '选择器的值' },
			{ name: 'start', type: 'string', default: '1970-1-1', description: '日期选择器起始时间 yyyy-MM-dd' },
			{ name: 'end', type: 'string', default: '2100-12-31', description: '日期选择器结束时间 yyyy-MM-dd' },
		],
		events: [
			{ name: 'change', description: '选择值后确定时触发，参数随类型不同' },
			{ name: 'cancel', description: '用户取消' },
			{ name: 'columnchange', params: '{ column, newValue, newSelected }', description: '多列选择器某一列改变时触发（1010+）' },
		],
		methods: [{ name: 'show', description: '显示 picker' }],
	},
	{
		name: 'select',
		description: '下拉选择按钮，子组件仅支持 `option`（1000+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/select.html',
		attributes: [
			{
				name: 'model:value',
				type: 'string',
				description:
					'双向绑定指令（1100+，hap-toolkit 1.9.5+），值必须为动态数据变量，如 `model:value="{{ value }}"`',
			},
		],
		events: [{ name: 'change', params: '{ newValue }', description: '下拉选择器选择值后触发，不支持 click' }],
	},
	{
		name: 'switch',
		description: '开关选择。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/switch.html',
		attributes: [
			{ name: 'checked', type: 'boolean', default: 'false', description: 'checked 状态，可触发 checked 伪类' },
		],
		styles: [
			{ name: 'thumb-color', type: 'string', default: '#009385', description: '滑块颜色（1070+）' },
			{ name: 'track-color', type: 'string', default: '#009385', description: '滑轨颜色（1070+）' },
		],
		events: [{ name: 'change', params: '{ checked }', description: 'checked 状态改变时触发' }],
	},
	{
		name: 'slider',
		description: '滑动选择器。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/slider.html',
		attributes: [
			{ name: 'min', type: 'number', default: '0' },
			{ name: 'max', type: 'number', default: '100' },
			{ name: 'step', type: 'number', default: '1' },
			{ name: 'value', type: 'number', default: '0' },
		],
		styles: [
			{ name: 'color', type: 'string', default: '#f0f0f0', description: '背景条颜色' },
			{ name: 'selected-color', type: 'string', default: '#009688', description: '已选择颜色' },
			{ name: 'block-color', type: 'string', description: '滑块颜色（1050+）' },
			{ name: 'padding-left', type: 'string', default: '32px', description: '左侧边距' },
			{ name: 'padding-right', type: 'string', default: '32px', description: '右侧边距' },
		],
		events: [
			{
				name: 'change',
				params: '{ progress, isFromUser }',
				description: '完成一次拖动后触发（isFromUser 为 1080+）',
			},
		],
	},
	{
		name: 'progress',
		description: '进度条。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/progress.html',
		attributes: [
			{ name: 'percent', type: 'number', default: '0', description: '当前进度，type 为 circular 时不生效' },
			{
				name: 'type',
				type: 'enum',
				values: ['horizontal', 'circular'],
				default: 'horizontal',
				description: '进度条类型，不支持动态修改',
			},
		],
		styles: [
			{ name: 'color', type: 'string', default: '#33b4ff', description: '进度条颜色' },
			{ name: 'stroke-width', type: 'string', default: '32px', description: '进度条宽度，type 为 circular 时不生效' },
			{ name: 'layer-color', type: 'string', default: '#f0f0f0', description: '进度条背景颜色（1070+）' },
		],
	},
	{
		name: 'video',
		description: '视频播放器组件，1080+ 支持全屏显示自定义组件。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/video.html',
		attributes: [
			{ name: 'src', type: 'string', description: '视频播放内容的 uri' },
			{ name: 'autoplay', type: 'boolean', default: 'false', description: '渲染后是否自动播放' },
			{ name: 'poster', type: 'string', description: '视频预览海报' },
			{ name: 'controls', type: 'boolean', default: 'true', description: '是否显示默认控件（1010+）' },
			{ name: 'muted', type: 'boolean', default: 'false', description: '是否静音播放（1030+）' },
			{
				name: 'orientation',
				type: 'enum',
				values: ['landscape', 'portrait'],
				default: 'landscape',
				description: '点击全屏按钮时的全屏方向（1070+）',
			},
			{ name: 'titlebar', type: 'boolean', default: 'true', description: '全屏播放时是否显示顶栏（1070+）' },
			{ name: 'title', type: 'string', description: '全屏播放时顶栏标题（1070+）' },
			{
				name: 'playcount',
				type: 'string',
				default: '1',
				description: '循环播放次数，可设为 infinite（1080+）',
			},
		],
		styles: [
			{
				name: 'object-fit',
				type: 'enum',
				values: ['contain', 'cover', 'fill', 'none', 'scale-down'],
				default: 'contain',
				description: '视频源缩放类型（1040+）',
			},
		],
		events: [
			{ name: 'prepared', params: '{ duration }', description: '视频连接成功时触发，duration 单位秒' },
			{ name: 'start', description: '开始播放时触发' },
			{ name: 'pause', description: '暂停时触发' },
			{ name: 'finish', description: '播放结束时触发' },
			{ name: 'error', description: '播放失败时触发' },
			{ name: 'seeking', params: '{ currenttime }', description: '进度条滑动时触发' },
			{ name: 'seeked', params: '{ currenttime }', description: '进度条滑动放开时触发' },
			{ name: 'timeupdate', params: '{ currenttime }', description: '播放进度变化时触发，频率 4HZ' },
			{ name: 'fullscreenchange', params: '{ fullscreen }', description: '进入和退出全屏时触发' },
		],
		methods: [
			{ name: 'start', description: '开始播放视频' },
			{ name: 'pause', description: '暂停播放视频' },
			{
				name: 'setCurrentTime',
				description: '指定视频播放位置',
				params: [{ name: 'currenttime', type: 'number' }],
			},
			{
				name: 'requestFullscreen',
				description: '请求进入全屏模式',
				params: [{ name: 'screenOrientation', type: '"portrait" | "landscape"', optional: true }],
			},
			{ name: 'exitFullscreen', description: '退出全屏' },
			{
				name: 'snapshot',
				description: '截取当前视频帧（1100+）',
				params: [
					{ name: 'success', type: 'Function' },
					{ name: 'fail', type: 'Function' },
				],
			},
		],
	},
	{
		name: 'camera',
		description: '相机组件，同一页面只能插入一个（1040+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/camera.html',
		attributes: [
			{
				name: 'deviceposition',
				type: 'enum',
				values: ['front', 'back'],
				default: 'back',
				description: '前置或后置摄像头',
			},
			{
				name: 'flash',
				type: 'enum',
				values: ['auto', 'on', 'off', 'torch'],
				default: 'auto',
				description: '闪光灯模式，torch 为手电筒常亮',
			},
			{
				name: 'framesize',
				type: 'enum',
				values: ['low', 'normal', 'high'],
				default: 'normal',
				description: '相机帧数据尺寸（1080+）',
			},
			{ name: 'autoexposurelock', type: 'boolean', default: 'false', description: '曝光锁定（1080+）' },
			{ name: 'autowhitebalancelock', type: 'boolean', default: 'false', description: '白平衡锁定（1080+）' },
		],
		events: [
			{ name: 'error', description: '用户不允许使用摄像头时触发' },
			{ name: 'cameraframe', params: '{ data, width, height }', description: '返回相机帧数据（1080+）' },
			{ name: 'camerainitdone', description: '相机初始化完成时触发（1080+）' },
		],
		methods: [
			{
				name: 'takePhoto',
				description: '拍照，成功返回图片 uri',
				params: [{ name: 'quality', type: '"high" | "normal" | "low"', optional: true }],
			},
			{
				name: 'startRecord',
				description: '开始录制视频（1090+）',
				params: [
					{ name: 'quality', type: 'string', optional: true },
					{ name: 'compressed', type: 'boolean', optional: true },
					{ name: 'maxduration', type: 'number', optional: true },
				],
			},
			{ name: 'stopRecord', description: '停止录制视频（1090+）' },
			{
				name: 'setSceneMode',
				description: '设置场景模式（1080+）',
				params: [{ name: 'scenemode', type: 'string' }],
			},
			{
				name: 'setPreviewFpsRange',
				description: '设置预览帧率最大和最小值（1080+）',
				params: [{ name: 'previewfpsrange', type: '{ min: number; max: number }' }],
			},
			{ name: 'getSupportedPreviewFpsRange', description: '获取支持的预览帧率范围（1080+）' },
			{ name: 'getPreviewFpsRange', description: '获取设置的预览帧率范围（1080+）' },
			{
				name: 'setExposureCompensation',
				description: '设置曝光值（1080+）',
				params: [{ name: 'exposurecompensation', type: 'number' }],
			},
			{ name: 'getExposureCompensationRange', description: '获取曝光值范围（1080+）' },
			{ name: 'getExposureCompensation', description: '获取当前曝光值（1080+）' },
		],
	},
	{
		name: 'canvas',
		description: '画布组件，可通过脚本绘制图形、制作照片、创建动画（1020+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/canvas.html',
		methods: [
			{
				name: 'toTempFilePath',
				description: '导出画布指定区域生成图片（1050+）',
				params: [
					{ name: 'x', type: 'number', optional: true },
					{ name: 'y', type: 'number', optional: true },
					{ name: 'width', type: 'number', optional: true },
					{ name: 'height', type: 'number', optional: true },
					{ name: 'destWidth', type: 'number', optional: true },
					{ name: 'destHeight', type: 'number', optional: true },
					{ name: 'fileType', type: 'string', optional: true },
					{ name: 'quality', type: 'number', optional: true },
				],
			},
			{ name: 'getContext', description: '获取绘图上下文' },
		],
	},
	{
		name: 'web',
		description: '用于显示在线 html 页面，需声明「打开网页」接口权限。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/web.html',
		attributes: [
			{ name: 'src', type: 'string', description: '需要加载的页面地址' },
			{ name: 'trustedurl', type: 'array', description: '可信任的网址，支持正则（1020+）' },
			{
				name: 'allowthirdpartycookies',
				type: 'boolean',
				default: 'false',
				description: '是否支持第三方 cookies（1030+）',
			},
			{ name: 'showloadingdialog', type: 'boolean', default: 'false', description: '是否展示默认加载框（1070+）' },
			{ name: 'supportzoom', type: 'boolean', default: 'true', description: '网页是否支持放大缩小（1070+）' },
			{
				name: 'useragent',
				type: 'string',
				default: 'default',
				description: '设置 UA，system 为系统默认 UA（1091+）',
			},
			{ name: 'intercepturl', type: 'array', description: '拦截页面内跳转的网址，支持正则（1200+）' },
		],
		events: [
			{ name: 'pagestart', params: '{ url, canBack, canForward }', description: '开始加载网页时触发' },
			{ name: 'pagefinish', params: '{ url, canBack, canForward }', description: '网页加载完成时触发' },
			{ name: 'titlreceive', params: '{ title }', description: '收到网页标题时触发' },
			{ name: 'error', params: '{ errorMsg, url, errorType, code, description }', description: '网页加载出错时触发' },
			{ name: 'message', params: '{ message, url }', description: '接收到网页发来的消息（1020+）' },
			{ name: 'progress', params: '{ progress }', description: '当前加载进度 0~100（1070+）' },
			{ name: 'intercepturl', params: '{ url }', description: '拦截到配置的跳转网址时触发（1200+）' },
		],
		methods: [
			{ name: 'reload', description: '重新加载页面' },
			{ name: 'forward', description: '浏览历史页面中的前一个页面' },
			{ name: 'back', description: '浏览历史页面中的后一个页面' },
			{ name: 'canForward', description: '是否可以向前浏览', params: [{ name: 'callback', type: 'Function' }] },
			{ name: 'canBack', description: '是否可以向后浏览', params: [{ name: 'callback', type: 'Function' }] },
			{
				name: 'postMessage',
				description: '向网页发送消息（1020+）',
				params: [{ name: 'message', type: 'string' }],
			},
			{ name: 'isSupportWebRTC', description: '是否支持 webrtc（1080+）', params: [{ name: 'callback', type: 'Function' }] },
			{ name: 'setCookie', description: '设置本地 Cookie（1100+）', params: [{ name: 'options', type: 'Object' }] },
		],
	},
	{
		name: 'reader-div',
		description: '小说组件容器，内部支持添加单个 div 用于广告展示（1200+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/reader-div.html',
		attributes: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.54)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '42px', description: '文本尺寸，最小 36px，最大 60px' },
			{ name: 'sectionbreak', type: 'string', description: '分段符，用于章节内容分段' },
			{
				name: 'movemode',
				type: 'enum',
				values: ['horizontal', 'vertical'],
				description: '阅读模式：horizontal 左右滑，vertical 上下阅读',
			},
		],
		events: [
			{
				name: 'pagechange',
				params: '{ isForward, isReverse, readerIndex, totalPages, curIndex, preIndex, isPreAd }',
				description: '小说翻页回调',
			},
			{ name: 'chapterstart', params: '{ movemode }', description: '章节开头右滑回调' },
			{ name: 'chapterend', params: '{ movemode }', description: '章节末尾左滑回调' },
		],
		methods: [
			{
				name: 'setContent',
				description: '设置当前章节小说文本内容',
				params: [
					{ name: 'title', type: 'string' },
					{ name: 'content', type: 'string' },
					{ name: 'forward', type: 'boolean', optional: true },
				],
			},
			{
				name: 'getPageContent',
				description: '获取指定页面的小说文本内容',
				params: [{ name: 'pageIndex', type: 'number', optional: true }],
			},
			{ name: 'setPageColor', description: '设置页面背景颜色', params: [{ name: 'pagecolor', type: 'string' }] },
			{ name: 'goNextPage', description: '前进翻页' },
			{ name: 'goPrePage', description: '后退翻页' },
			{
				name: 'preLoadPage',
				description: '在当前页预加载下一页',
				params: [{ name: 'forward', type: 'boolean', optional: true }],
			},
			{
				name: 'setLineSpace',
				description: '设置行间距，可选 low/normal/high',
				params: [{ name: 'type', type: 'string', optional: true }],
			},
		],
	},
	{
		name: 'a',
		description: '超链接（默认不带下划线），文本内容写在标签内容区，支持子组件 `span`、`image`（1100+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/a.html',
		extends: 'text',
		attributes: [
			{
				name: 'href',
				type: 'string',
				description: '页面路由 uri，可带 ?param1=value1 参数，也支持 http/https 网址',
			},
		],
		styles: [
			{ name: 'font-family', type: 'string', description: '文本字体（1030+）' },
			{ name: 'letter-spacing', type: 'string', default: 'normal', description: '字间距（1100+）' },
		],
	},
	{
		name: 'tabs',
		description: 'tab 容器，子组件最多一个 `tab-bar` 和一个 `tab-content`。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/tabs.html',
		attributes: [
			{ name: 'index', type: 'number', default: '0', description: '当前 active tab 索引' },
		],
		events: [{ name: 'change', params: '{ index }', description: 'tabs 子组件 active 变化时触发' }],
	},
	{
		name: 'tab-bar',
		description: '`tabs` 的子组件，展示 tab 标签区，子组件横向排列。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/tab-bar.html',
		attributes: [
			{
				name: 'mode',
				type: 'enum',
				values: ['scrollable', 'fixed'],
				default: 'fixed',
				description: 'scrollable：可横向滚动；fixed：子组件均分宽度',
			},
		],
		styles: [{ name: 'height', type: 'string', default: '100px', description: 'tab-bar 高度' }],
	},
	{
		name: 'tab-content',
		description: '`tabs` 的子组件，展示 tab 内容区，高度默认充满 tabs 剩余空间。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/tab-content.html',
		attributes: [
			{
				name: 'scrollable',
				type: 'boolean',
				default: 'true',
				description: '是否可以通过滑动切换页面（1040+）',
			},
		],
	},
	{
		name: 'rating',
		description: '星级评分（1000+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/rating.html',
		attributes: [
			{ name: 'numstars', type: 'number', default: '5', description: '星级总数' },
			{ name: 'rating', type: 'number', default: '0', description: '评星数' },
			{ name: 'stepsize', type: 'number', default: '0.5', description: '评星步长' },
			{ name: 'indicator', type: 'boolean', default: 'false', description: '是否作为指示器（用户不可操作）' },
		],
		styles: [
			{ name: 'star-background', type: 'string', description: '未选中时的背景图片，仅支持本地路径' },
			{ name: 'star-secondary', type: 'string', description: '部分选中时的次背景图片，仅支持本地路径' },
			{ name: 'star-foreground', type: 'string', description: '选中时的前景图片，仅支持本地路径' },
		],
		events: [
			{
				name: 'change',
				params: '{ rating, isFromUser }',
				description: '评星数改变时触发，不支持 click、longpress',
			},
		],
	},
	{
		name: 'span',
		description: '格式化文本，只能作为 `text`、`a`、`span` 的子组件。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/span.html',
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.54)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '30px', description: '文本尺寸' },
			{ name: 'font-style', type: 'enum', values: ['normal', 'italic'], default: 'normal' },
			{
				name: 'font-weight',
				type: 'string',
				default: 'normal',
				description: 'normal | bold | lighter | border | number（1050+）',
			},
			{ name: 'font-family', type: 'string', description: '文本字体（1030+）' },
			{
				name: 'text-decoration',
				type: 'enum',
				values: ['underline', 'line-through', 'none'],
				default: 'none',
			},
		],
	},
	{
		name: 'marquee',
		description: '跑马灯，插入一段滚动的文字，默认单行（1060+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/marquee.html',
		attributes: [
			{ name: 'scrollamount', type: 'number', default: '6', description: '每次滚动移动的长度，单位 px' },
			{ name: 'loop', type: 'number', default: '-1', description: '滚动次数，-1 表示连续滚动' },
			{
				name: 'direction',
				type: 'enum',
				values: ['left', 'right'],
				default: 'left',
				description: '文字滚动方向',
			},
		],
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.54)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '30px', description: '文本尺寸' },
			{ name: 'font-family', type: 'string', description: '文本字体' },
		],
		events: [
			{ name: 'bounce', description: '滚动到结尾时触发' },
			{ name: 'finish', description: '完成 loop 设置次数时触发（loop > 0）' },
			{ name: 'start', description: '开始滚动时触发' },
		],
		methods: [
			{ name: 'start', description: '开始滚动 marquee' },
			{ name: 'stop', description: '停止滚动 marquee' },
		],
	},
	{
		name: 'drawer',
		description: '抽屉容器，默认隐藏，可通过侧边滑动或 API 显示（1080+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/drawer.html',
		attributes: [
			{ name: 'enableswipe', type: 'boolean', default: 'true', description: '能否通过手势滑出或滑入抽屉' },
		],
		events: [
			{
				name: 'change',
				params: '{ direction, state }',
				description: '抽屉打开关闭时回调，direction 为 start/end，state 0 关闭 1 打开',
			},
			{
				name: 'scroll',
				params: '{ direction, slideOffset, state }',
				description: '抽屉滑动过程回调，slideOffset 范围 0.0-1.0',
			},
		],
		methods: [
			{
				name: 'openDrawer',
				description: '打开指定方向的抽屉',
				params: [{ name: 'direction', type: '"start" | "end"', optional: true }],
			},
			{
				name: 'closeDrawer',
				description: '关闭指定方向的抽屉',
				params: [{ name: 'direction', type: '"start" | "end"', optional: true }],
			},
		],
	},
	{
		name: 'drawer-navigation',
		description: '`drawer` 的子组件，用来展示具体的抽屉内容（1080+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/drawer-navigation.html',
		attributes: [
			{
				name: 'direction',
				type: 'enum',
				values: ['start', 'end'],
				default: 'start',
				description: '滑出方向，start 左边，end 右边',
			},
		],
	},
	{
		name: 'lottie',
		description: 'lottie 高质量动画组件，通过 Bodymovin 导出的 json 绘制动画（1100+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/lottie.html',
		attributes: [
			{
				name: 'source',
				type: 'string',
				description: 'lottie json 源文件，本地需放在 src/lottie 目录或使用 http/https 地址',
			},
			{ name: 'progress', type: 'number', default: '0', description: '播放进度 0~1，仅播放前或暂停后可改' },
			{ name: 'speed', type: 'number', default: '1', description: '播放倍速，负数倒放，0 不播放' },
			{ name: 'loop', type: 'boolean', default: 'true', description: '是否循环播放' },
			{ name: 'autoplay', type: 'boolean', default: 'false', description: '是否自动播放' },
			{
				name: 'rendermode',
				type: 'enum',
				values: ['AUTOMATIC', 'HARDWARE', 'SOFTWARE'],
				default: 'AUTOMATIC',
				description: '渲染加速模式',
			},
		],
		events: [
			{ name: 'change', params: '{ progress }', description: '播放过程中实时触发，progress 范围 0~1' },
			{ name: 'error', params: '{ error }', description: '播放异常时触发' },
			{ name: 'complete', description: '播放完毕后触发，仅 loop 为 false 时生效' },
		],
		methods: [
			{
				name: 'play',
				description: '播放动画，可指定起始/终止帧',
				params: [
					{ name: 'startFrame', type: 'number', optional: true },
					{ name: 'endFrame', type: 'number', optional: true },
				],
			},
			{ name: 'pause', description: '暂停播放动画' },
			{ name: 'reset', description: '停止播放并重置到第 0 帧' },
			{ name: 'resume', description: '继续播放动画' },
		],
	},
	{
		name: 'refresh2',
		description: '下拉刷新增强容器，支持 refresh-header / refresh-footer（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/refresh2.html',
		attributes: [
			{ name: 'pulldownrefreshing', type: 'boolean', default: 'false', description: '是否正在下拉刷新' },
			{ name: 'pulluprefreshing', type: 'boolean', default: 'false', description: '是否正在上拉刷新' },
			{ name: 'animationduration', type: 'number', default: '300', description: 'header/footer 移动动画时长 ms' },
			{ name: 'enablepulldown', type: 'boolean', default: 'true', description: '是否允许下拉刷新' },
			{ name: 'enablepullup', type: 'boolean', default: 'false', description: '是否允许上拉刷新' },
			{ name: 'reboundable', type: 'boolean', default: 'false', description: '是否允许越界回弹' },
			{ name: 'gesture', type: 'boolean', default: 'true', description: '是否允许手势滑动刷新' },
			{ name: 'offset', type: 'string', default: '132px', description: '静止时距离顶部距离，仅作用于 header' },
			{ name: 'refreshing', type: 'boolean', default: 'false', description: '是否正在刷新' },
			{
				name: 'type',
				type: 'enum',
				values: ['auto', 'pulldown'],
				default: 'auto',
				description: '刷新效果，不可动态修改',
			},
		],
		styles: [
			{ name: 'background-color', type: 'string', default: 'white', description: '刷新组件背景颜色' },
			{ name: 'progress-color', type: 'string', default: 'black', description: 'loading 颜色' },
		],
		events: [
			{ name: 'pulldownrefresh', params: '{ refreshing }', description: '下拉刷新触发' },
			{ name: 'pulluprefresh', params: '{ refreshing }', description: '上拉刷新触发' },
			{ name: 'refresh', params: '{ refreshing }', description: '下拉刷新触发，兼容 refresh 组件' },
		],
		methods: [
			{ name: 'startPullDownRefresh', description: '开始下拉刷新' },
			{ name: 'stopPullDownRefresh', description: '停止下拉刷新' },
			{ name: 'startPullUpRefresh', description: '开始上拉刷新' },
			{ name: 'stopPullUpRefresh', description: '停止上拉刷新' },
		],
	},
	{
		name: 'refresh-header',
		description: 'refresh2 下拉刷新顶部容器（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/refresh-header.html',
		attributes: [
			{ name: 'dragrate', type: 'number', default: '0.5', description: 'header 移动距离 / 手势移动距离' },
			{ name: 'triggerratio', type: 'number', default: '0.7', description: '触发刷新距离 = triggerratio * header 高度' },
			{ name: 'triggersize', type: 'number', default: '0', description: '触发刷新距离 px，大于 0 时优先于 triggerratio' },
			{ name: 'maxdragratio', type: 'number', default: '1', description: '最大移动距离 = maxdragratio * header 高度' },
			{ name: 'maxdragsize', type: 'number', default: '0', description: '最大移动距离 px，大于 0 时优先' },
			{ name: 'refreshdisplayratio', type: 'number', default: '0.7', description: '刷新时显示高度比例' },
			{ name: 'refreshdisplaysize', type: 'number', default: '0', description: '刷新时显示高度 px，大于 0 时优先' },
			{
				name: 'spinnerstyle',
				type: 'enum',
				values: ['translation', 'front', 'behind'],
				default: 'translation',
				description: 'header 显示风格',
			},
			{ name: 'autorefresh', type: 'boolean', default: 'false', description: '滑动到顶部是否自动加载' },
			{ name: 'translationwithcontent', type: 'boolean', default: 'false', description: 'header 是否随内容移动' },
		],
		events: [
			{
				name: 'move',
				params: '{ scrollY, percent, isDrag, refreshing }',
				description: 'header 移动时回调，percent >= 1 触发刷新',
			},
		],
	},
	{
		name: 'refresh-footer',
		description: 'refresh2 下拉刷新底部容器（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/refresh-footer.html',
		attributes: [
			{ name: 'dragrate', type: 'number', default: '0.5', description: 'footer 移动距离 / 手势移动距离' },
			{ name: 'triggerratio', type: 'number', default: '0.7', description: '触发刷新距离 = triggerratio * footer 高度' },
			{ name: 'triggersize', type: 'number', default: '0', description: '触发刷新距离 px，大于 0 时优先' },
			{ name: 'maxdragratio', type: 'number', default: '1', description: '最大移动距离比例' },
			{ name: 'maxdragsize', type: 'number', default: '0', description: '最大移动距离 px，大于 0 时优先' },
			{ name: 'refreshdisplayratio', type: 'number', default: '0.7', description: '刷新时显示高度比例' },
			{ name: 'refreshdisplaysize', type: 'number', default: '0', description: '刷新时显示高度 px，大于 0 时优先' },
			{
				name: 'spinnerstyle',
				type: 'enum',
				values: ['translation', 'front', 'behind'],
				default: 'translation',
				description: 'footer 显示风格',
			},
			{ name: 'autorefresh', type: 'boolean', default: 'false', description: '滑动到底部是否自动加载' },
			{ name: 'translationwithcontent', type: 'boolean', default: 'false', description: 'footer 是否随内容移动' },
		],
		events: [
			{
				name: 'move',
				params: '{ scrollY, percent, isDrag, refreshing }',
				description: 'footer 移动时回调，percent >= 1 触发刷新',
			},
		],
	},
	{
		name: 'section-list',
		description: '分组列表容器，子组件仅支持 `section-group` 和 `section-item`（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/section-list.html',
		events: [
			{
				name: 'scroll',
				params: '{ scrollX, scrollY, scrollState }',
				description: '列表滑动，scrollState 0 停止 / 1 手势滑动 / 2 松手滑动',
			},
			{ name: 'scrollend', description: '列表滑动结束' },
			{ name: 'scrolltouchup', description: '滑动过程中手指抬起' },
			{ name: 'scrolltop', description: '列表滑动到顶部' },
			{ name: 'scrollbottom', description: '列表滑动到底部' },
		],
		methods: [
			{
				name: 'scrollTo',
				description: '滚动到指定位置',
				params: [
					{ name: 'index', type: 'number', optional: true },
					{ name: 'behavior', type: '"smooth" | "instant"', optional: true },
				],
			},
		],
	},
	{
		name: 'section-group',
		description: '`section-list` 的子组件，支持 section-header / section-item 分组折叠（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/section-group.html',
		attributes: [
			{ name: 'expand', type: 'boolean', default: 'false', description: '内容是否展开显示，默认折叠' },
		],
		events: [{ name: 'change', params: '{ state }', description: '折叠-展开时回调，state 1 折叠 2 展开' }],
		methods: [
			{
				name: 'expand',
				description: '是否展开显示，父节点折叠时不生效',
				params: [{ name: 'expand', type: 'boolean' }],
			},
			{
				name: 'scrollTo',
				description: '滚动到指定位置',
				params: [
					{ name: 'index', type: 'number' },
					{ name: 'behavior', type: '"smooth" | "instant"', optional: true },
				],
			},
		],
	},
	{
		name: 'section-header',
		description: '`section-group` 的分组头部，点击可显示/隐藏对应分组内容（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/section-header.html',
	},
	{
		name: 'section-item',
		description: '每个分组的子元素选项（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/section-item.html',
	},
	{
		name: 'share-button',
		description: '分享按钮组件（1100+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/share-button.html',
		attributes: [
			{ name: 'value', type: 'string', description: '分享按钮的文本' },
			{ name: 'title', type: 'string', description: '分享标题' },
			{ name: 'description', type: 'string', description: '分享描述' },
			{ name: 'icon', type: 'string', description: '分享图片的 url' },
			{ name: 'url', type: 'string', description: '不支持跳转快应用设备时的跳转链接' },
			{ name: 'path', type: 'string', description: '分享路径，为空则使用当前页面路径' },
			{ name: 'params', type: 'object', description: '自定义参数' },
			{
				name: 'platforms',
				type: 'array',
				description: '分享平台：WEIBO、QQ、WEIXIN、WEIXIN_CIRCLE、SYSTEM，不填则全部',
			},
			{ name: 'usepageparams', type: 'boolean', default: 'false', description: '是否使用页面参数' },
		],
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.87)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '37.5px', description: '文本尺寸' },
			{ name: 'width', type: 'string', default: '128px', description: '组件宽度' },
			{ name: 'height', type: 'string', default: '70px', description: '组件高度' },
		],
		events: [
			{ name: 'success', params: '{ code, content }', description: '分享成功，code 0' },
			{ name: 'fail', params: '{ code, content }', description: '分享失败，code 200' },
			{ name: 'cancel', params: '{ code, content }', description: '分享取消，code 100' },
		],
	},
	{
		name: 'shortcut-button',
		description: '添桌按钮组件（1100+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/shortcut-button.html',
		attributes: [{ name: 'value', type: 'string', description: '添桌按钮的文本' }],
		styles: [
			{ name: 'color', type: 'string', default: 'rgba(0, 0, 0, 0.87)', description: '文本颜色' },
			{ name: 'font-size', type: 'string', default: '37.5px', description: '文本尺寸' },
			{ name: 'width', type: 'string', default: '128px', description: '组件宽度' },
			{ name: 'height', type: 'string', default: '70px', description: '组件高度' },
		],
		events: [
			{
				name: 'click',
				params: '{ eventStatusCode, eventMessage }',
				description: '组件被点击时触发，eventStatusCode 0 成功 200 失败（1100+）',
			},
		],
	},
	{
		name: 'slide-view',
		description: '侧滑操作容器（1090+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/slide-view.html',
		attributes: [
			{
				name: 'edge',
				type: 'enum',
				values: ['left', 'right'],
				default: 'right',
				description: '按钮组区域位于哪一侧',
			},
			{ name: 'enableslide', type: 'boolean', default: 'true', description: '是否允许侧滑' },
			{ name: 'isopen', type: 'boolean', default: 'false', description: '按钮区域是否打开' },
			{
				name: 'layer',
				type: 'enum',
				values: ['same', 'above'],
				default: 'above',
				description: '按钮组与主体的层级关系',
			},
			{ name: 'buttons', type: 'array', description: '按钮组，不超过三个，总宽度不超过容器宽度的 2/3' },
		],
		events: [
			{ name: 'open', description: '按钮组区域打开时触发' },
			{ name: 'close', description: '按钮组区域关闭时触发' },
			{ name: 'slide', params: '{ offset }', description: '按钮组区域滑动时触发' },
			{
				name: 'buttonclick',
				params: '{ id, isSecondaryConfirm }',
				description: '按钮组被点击时触发',
			},
		],
		methods: [
			{
				name: 'open',
				description: '打开按钮组区域',
				params: [{ name: 'animation', type: 'boolean', optional: true }],
			},
			{
				name: 'close',
				description: '关闭按钮组区域',
				params: [{ name: 'animation', type: 'boolean', optional: true }],
			},
			{ name: 'hideSecondaryConfirm', description: '隐藏二次确认区域' },
		],
	},
	{
		name: 'map',
		description: '地图组件，子组件仅支持 `custommarker`（1020+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/map.html',
		attributes: [
			{ name: 'latitude', type: 'number', description: '中心纬度，默认当前位置或北京' },
			{ name: 'longitude', type: 'number', description: '中心经度，默认当前位置或北京' },
			{ name: 'coordtype', type: 'string', description: '中心坐标坐标系，为空则不做转换' },
			{ name: 'scale', type: 'number', default: '11', description: '缩放级别 4-20' },
			{ name: 'rotate', type: 'number', default: '0', description: '逆时针旋转角度' },
			{ name: 'markers', type: 'array', description: '标记地图上的点' },
			{ name: 'showmylocation', type: 'boolean', default: 'false', description: '显示带方向的当前定位点' },
			{ name: 'polylines', type: 'array', description: '折线' },
			{ name: 'polygons', type: 'array', description: '多边形（1050+）' },
			{ name: 'circles', type: 'array', description: '地图上显示的圆' },
			{ name: 'controls', type: 'array', description: '控件' },
			{ name: 'groundoverlays', type: 'array', description: '贴图' },
			{ name: 'heatmaplayer', type: 'object', description: '热力图（1070+）' },
			{ name: 'includepoints', type: 'array', description: '缩放视野以包含所有给定坐标点' },
			{ name: 'showcompass', type: 'boolean', default: 'true', description: '是否显示指南针（1040+）' },
			{ name: 'showscale', type: 'boolean', default: 'false', description: '是否显示比例尺（1070+）' },
			{ name: 'showzoom', type: 'boolean', default: 'false', description: '是否显示缩放控件（1070+）' },
			{ name: 'enableoverlooking', type: 'boolean', default: 'false', description: '是否启用俯视 3D（1040+）' },
			{ name: 'enablezoom', type: 'boolean', default: 'true', description: '是否支持缩放（1040+）' },
			{ name: 'enablescroll', type: 'boolean', default: 'true', description: '是否支持拖动（1040+）' },
			{ name: 'enablerotate', type: 'boolean', default: 'true', description: '是否支持旋转（1040+）' },
		],
		events: [
			{ name: 'loaded', description: '地图渲染更新完成时触发' },
			{ name: 'regionchange', params: '{ southwest, northeast }', description: '视野变化时触发' },
			{ name: 'tap', params: '{ latitude, longitude }', description: '点击地图时触发' },
			{ name: 'markertap', params: '{ markerId }', description: '点击地图标记点时触发' },
			{ name: 'callouttap', params: '{ markerId }', description: '点击标记点弹窗时触发' },
			{ name: 'controltap', params: '{ controlId }', description: '点击控件时触发' },
			{ name: 'poitap', params: '{ poiId }', description: '点击地图 poi 点时触发（1050+）' },
		],
		methods: [
			{ name: 'getCenterLocation', description: '获取地图中心点坐标' },
			{ name: 'translateMarker', description: '在地图上移动 marker' },
			{ name: 'getRegion', description: '获取当前地图视野范围' },
			{ name: 'getScale', description: '获取地图放大级别' },
			{ name: 'getSupportedCoordTypes', description: '获取地图当前支持的坐标系' },
		],
	},
	{
		name: 'custommarker',
		description: '`map` 的子组件，将自定义 view 固定到地图某一经纬度点（1060+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/widgets/custommarker.html',
		extends: 'div',
		attributes: [
			{ name: 'custommarkerattr', type: 'object', description: 'custommarker 的位置信息' },
		],
	},
	{
		name: 'slot',
		description:
			'内容分发出口，用于自定义组件中渲染父组件传入的内容；可通过 `name` 定义具名插槽，未传入分发内容时渲染默认内容（1050+）。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/tutorial/framework/slot.html',
		attributes: [
			{
				name: 'name',
				type: 'string',
				description: '具名插槽名称，默认 default（1050+ 支持，不支持动态数据）',
			},
		],
	},
	{
		name: 'block',
		description:
			'逻辑区块组件，没有对应的 Native 组件，仅用于包裹子组件，可在其上使用 for / if 等指令实现列表或条件渲染。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/tutorial/framework/block.html',
	},
	{
		name: 'component',
		description:
			'动态组件，通过 `is` 指定要渲染的组件名，可在运行时动态切换已 import 的组件，减少模板中的重复条件分支。',
		uri: 'https://www.aiservhub.com/document/%E6%89%8B%E6%9C%BA%E5%BF%AB%E5%BA%94%E7%94%A8/tutorial/framework/dynamic-component.html',
		attributes: [
			{
				name: 'is',
				type: 'string',
				required: true,
				description: '要渲染的组件名，通常为 import 引入的组件 name，如 `is="{{ \'part\' + status }}"`',
			},
		],
	},
];

export const componentMap = new Map(components.map(component => [component.name, component]));
