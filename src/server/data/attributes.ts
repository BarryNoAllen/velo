/**
 * 通用属性数据
 * 所有组件都支持的属性
 */

import { AttributeInfo, StyleInfo, EventInfo, ThisInstance } from "./types";

/**
 * 通用属性（所有组件都支持）
 */
export const commonAttributes: AttributeInfo[] = [
  {
    name: "id",
    description: "唯一标识",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "style",
    description: "样式声明",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "class",
    description: "引用样式表",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "disabled",
    description: "表明当前组件是否可用",
    type: "boolean",
    defaultValue: "false",
    manufacturers: ["common"],
  },
  {
    name: "aria-label",
    description: "当前元素的标签描述，接受字符串作为参数",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "aria-unfocusable",
    description:
      "无障碍模式下是否能够获取焦点，设置 true 时，该组件 aria-label 属性在无障碍模式下不会生效",
    type: "boolean",
    defaultValue: "false",
    manufacturers: ["common"],
  },
  {
    name: "forcedark",
    description:
      "组件级别的夜间模式自动反色开关（仅 Android 10+ 系统支持），非必填，默认值为 true（开启自动反色）",
    type: "boolean",
    defaultValue: "true",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "autofocus",
    description:
      "默认获取焦点，一个页面存在多个组件配置 autofocus 时，会以最后一个组件的 autofocus 生效",
    type: "boolean",
    defaultValue: "false",
    version: { minVersion: 1100 },
    manufacturers: ["common"],
  },
  {
    name: "overflow",
    description:
      "子节点是否能够超出父节点显示，不会被父节点裁剪。visible 表示子节点可以超过父节点显示，hidden 表示子节点超出父节点会被裁剪",
    type: "enum",
    enumValues: [
      { value: "visible", description: "子节点可以超出父节点显示" },
      { value: "hidden", description: "子节点超出父节点会被裁剪" },
    ],
    defaultValue: "hidden",
    version: { minVersion: 1100 },
    manufacturers: ["common"],
  },
  {
    name: "for",
    description: "根据数据列表，循环展开当前标签",
    type: "array",
    manufacturers: ["common"],
  },
  {
    name: "if",
    description: "根据数据 boolean 值，添加或移除当前标签",
    type: "boolean",
    manufacturers: ["common"],
  },
  {
    name: "show",
    description:
      "根据数据 boolean 值，显示或隐藏当前标签，相当于控制 { display: flex | none }",
    type: "boolean",
    manufacturers: ["common"],
  },
  {
    name: "data-*",
    description:
      "给组件绑定 data 属性，运行时通过 dataset 获取。例如 data-person-name 在 JavaScript 中通过 dataset.personName 访问",
    type: "string",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
    example:
      '<div id="elNode1" data-person-name="Jack"></div>\n// JavaScript: this.$element("elNode1").dataset.personName',
  },
];

/**
 * 通用样式（所有组件都支持）
 */
export const commonStyles: StyleInfo[] = [
  // ============ 尺寸 ============
  {
    name: "width",
    description: "组件宽度，未设置时使用组件自身内容需要的宽度",
    type: "length",
    manufacturers: ["common"],
  },
  {
    name: "height",
    description: "组件高度，未设置时使用组件自身内容需要的高度",
    type: "length",
    manufacturers: ["common"],
  },
  {
    name: "min-width",
    description:
      "指定元素的最小宽度，该属性不能为负值。默认值 auto 为弹性元素的默认最小宽度",
    type: "length",
    defaultValue: "auto",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
  {
    name: "min-height",
    description: "指定元素的最小高度，该属性不能为负值",
    type: "length",
    defaultValue: "auto",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
  {
    name: "max-width",
    description:
      "指定元素的最大宽度，该属性不能为负值。默认值 none 表示不做限制",
    type: "length",
    defaultValue: "none",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
  {
    name: "max-height",
    description:
      "指定元素的最大高度，该属性不能为负值。默认值 none 表示不做限制",
    type: "length",
    defaultValue: "none",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },

  // ============ 内边距 ============
  {
    name: "padding",
    description:
      "简写属性，在一个声明中设置所有的内边距属性，可以有 1 到 4 个值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "padding-left",
    description: "设置元素左侧的内边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "padding-top",
    description: "设置元素上侧的内边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "padding-right",
    description: "设置元素右侧的内边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "padding-bottom",
    description: "设置元素下侧的内边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },

  // ============ 外边距 ============
  {
    name: "margin",
    description:
      "简写属性，在一个声明中设置所有的外边距属性，可以有 1 到 4 个值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "margin-left",
    description: "设置元素左侧的外边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "margin-top",
    description: "设置元素上侧的外边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "margin-right",
    description: "设置元素右侧的外边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "margin-bottom",
    description: "设置元素下侧的外边距，不能为负值",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },

  // ============ 边框 ============
  {
    name: "border",
    description:
      "简写属性，在一个声明中设置所有的边框属性，可以按顺序设置 width style color",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-left",
    description:
      "简写属性，设置左侧的所有边框属性，可以按顺序设置 width style color",
    defaultValue: "0",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "border-top",
    description:
      "简写属性，设置上侧的所有边框属性，可以按顺序设置 width style color",
    defaultValue: "0",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "border-right",
    description:
      "简写属性，设置右侧的所有边框属性，可以按顺序设置 width style color",
    defaultValue: "0",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "border-bottom",
    description:
      "简写属性，设置下侧的所有边框属性，可以按顺序设置 width style color",
    defaultValue: "0",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "border-style",
    description: "暂时仅支持 1 个值，为元素的所有边框设置样式",
    type: "enum",
    enumValues: [
      { value: "dotted", description: "点状边框" },
      { value: "dashed", description: "虚线边框" },
      { value: "solid", description: "实线边框" },
    ],
    defaultValue: "solid",
    manufacturers: ["common"],
  },
  {
    name: "border-width",
    description: "简写属性，在一个声明中设置元素的所有边框宽度",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-left-width",
    description: "为元素左侧边框设置边框宽度",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-top-width",
    description: "为元素上侧边框设置边框宽度",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-right-width",
    description: "为元素右侧边框设置边框宽度",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-bottom-width",
    description: "为元素下侧边框设置边框宽度",
    type: "length",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "border-color",
    description: "简写属性，在一个声明中设置元素的所有边框颜色",
    type: "color",
    defaultValue: "black",
    manufacturers: ["common"],
  },
  {
    name: "border-left-color",
    description: "设置元素左侧边框颜色",
    type: "color",
    defaultValue: "black",
    manufacturers: ["common"],
  },
  {
    name: "border-top-color",
    description: "设置元素上侧边框颜色",
    type: "color",
    defaultValue: "black",
    manufacturers: ["common"],
  },
  {
    name: "border-right-color",
    description: "设置元素右侧边框颜色",
    type: "color",
    defaultValue: "black",
    manufacturers: ["common"],
  },
  {
    name: "border-bottom-color",
    description: "设置元素下侧边框颜色",
    type: "color",
    defaultValue: "black",
    manufacturers: ["common"],
  },
  {
    name: "border-radius",
    description:
      "设置元素的外边框圆角。需要同时设置 border-width 和 border-color，单独设置各边时 border-radius 无效",
    type: "length",
    defaultValue: "0",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "border-top-left-radius",
    description: "设置左上角的圆角弧度",
    type: "length",
    defaultValue: "0",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "border-top-right-radius",
    description: "设置右上角的圆角弧度",
    type: "length",
    defaultValue: "0",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "border-bottom-left-radius",
    description: "设置左下角的圆角弧度",
    type: "length",
    defaultValue: "0",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "border-bottom-right-radius",
    description: "设置右下角的圆角弧度",
    type: "length",
    defaultValue: "0",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },

  // ============ 背景 ============
  {
    name: "background",
    description:
      "支持渐变样式，暂时不能与 background-color、background-image 同时使用",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "background-color",
    description: "背景颜色",
    type: "color",
    manufacturers: ["common"],
  },
  {
    name: "background-image",
    description:
      "背景图片。支持本地图片资源；1030+ 支持网络图片资源；1010+ 支持 9-patch 图",
    type: "string",
    manufacturers: ["common"],
  },
  {
    name: "background-size",
    description: "设置背景图片大小",
    type: "enum",
    enumValues: [
      { value: "contain", description: "缩放图片以完全包含在容器内" },
      { value: "cover", description: "缩放图片以完全覆盖容器" },
      { value: "auto", description: "保持图片原始大小" },
    ],
    defaultValue: "100% 100% (1000+) | auto auto (1080+)",
    manufacturers: ["common"],
  },
  {
    name: "background-repeat",
    description: "设置是否及如何重复绘制背景图像",
    type: "enum",
    enumValues: [
      { value: "repeat", description: "水平和垂直方向重复" },
      { value: "repeat-x", description: "仅水平方向重复" },
      { value: "repeat-y", description: "仅垂直方向重复" },
      { value: "no-repeat", description: "不重复" },
    ],
    defaultValue: "repeat",
    manufacturers: ["common"],
  },
  {
    name: "background-position",
    description: "描述背景图片在容器中绘制的位置，支持 1-4 个参数",
    type: "length",
    defaultValue: "0px 0px",
    version: { minVersion: 1010 },
    manufacturers: ["common"],
  },

  // ============ 颜色与透明度 ============
  {
    name: "color",
    description: "文本颜色",
    type: "color",
    manufacturers: ["common"],
  },
  {
    name: "opacity",
    description: "指定元素的透明度",
    type: "number",
    defaultValue: "1",
    manufacturers: ["common"],
  },

  // ============ 布局与显示 ============
  {
    name: "display",
    description: "快应用只支持 flex 布局；设置为 none 时不渲染此元素",
    type: "enum",
    enumValues: [
      { value: "flex", description: "使用 flex 布局渲染" },
      { value: "none", description: "不渲染此元素" },
    ],
    defaultValue: "flex",
    manufacturers: ["common"],
  },
  {
    name: "visibility",
    description: "控制显示或隐藏元素而不更改文档的布局",
    type: "enum",
    enumValues: [
      { value: "visible", description: "元素可见" },
      { value: "hidden", description: "元素隐藏，不改变文档布局" },
    ],
    defaultValue: "visible",
    manufacturers: ["common"],
  },

  // ============ Flex 布局 ============
  {
    name: "flex",
    description: "设置弹性布局比例，父容器为 div、list-item、tabs 时生效",
    type: "number",
    manufacturers: ["common"],
  },
  {
    name: "flex-grow",
    description: "设置弹性增长比例，父容器为 div、list-item 时生效",
    type: "number",
    defaultValue: "0",
    manufacturers: ["common"],
  },
  {
    name: "flex-shrink",
    description: "设置弹性收缩比例，父容器为 div、list-item 时生效",
    type: "number",
    defaultValue: "1",
    manufacturers: ["common"],
  },
  {
    name: "flex-basis",
    description: "设置弹性基准大小，父容器为 div、list-item 时生效",
    type: "number",
    defaultValue: "-1",
    manufacturers: ["common"],
  },
  {
    name: "flex-direction",
    description: "设置主轴方向，默认为横向 row，父容器为 div、list-item 时生效",
    type: "enum",
    enumValues: [
      { value: "row", description: "从左到右的横向布局（默认）" },
      { value: "row-reverse", description: "从右到左的横向布局" },
      { value: "column", description: "从上到下的纵向布局" },
      { value: "column-reverse", description: "从下到上的纵向布局" },
    ],
    defaultValue: "row",
    manufacturers: ["common"],
  },
  {
    name: "align-items",
    description: "定义伸缩项目在侧轴上的对齐方式",
    type: "enum",
    enumValues: [
      {
        value: "flex-start",
        description: "伸缩项目在侧轴起点边的外边距紧靠住该行在侧轴起始的边",
      },
      {
        value: "flex-end",
        description: "伸缩项目在侧轴终点边的外边距靠住该行在侧轴终点的边",
      },
      {
        value: "center",
        description: "伸缩项目的外边距盒在该行的侧轴上居中放置",
      },
      { value: "baseline", description: "伸缩项目根据他们的基线对齐" },
      {
        value: "stretch",
        description:
          "伸缩项目拉伸填充整个伸缩容器，在遵照 min/max-width/height 属性的限制下尽可能接近所在行的尺寸",
      },
    ],
    defaultValue: "flex-start",
    manufacturers: ["common"],
  },
  {
    name: "justify-content",
    description: "定义伸缩项目沿主轴线的对齐方式",
    type: "enum",
    enumValues: [
      { value: "flex-start", description: "伸缩项目向一行的起始位置靠齐" },
      { value: "flex-end", description: "伸缩项目向一行的结束位置靠齐" },
      { value: "center", description: "伸缩项目向一行的中间位置靠齐" },
      {
        value: "space-between",
        description:
          "伸缩项目平均分布在行里，第一个在起始位置，最后一个在终点位置",
      },
      {
        value: "space-around",
        description: "伸缩项目平均分布在行里，两端保留一半的空间",
      },
    ],
    defaultValue: "flex-start",
    manufacturers: ["common"],
  },

  // ============ 定位 ============
  {
    name: "position",
    description:
      "定位方式。1060+ 支持 relative 和 absolute，默认值为 relative；父容器为 list、swiper 时不生效",
    type: "enum",
    enumValues: [
      { value: "fixed", description: "固定定位，相对于屏幕" },
      {
        value: "absolute",
        description: "绝对定位，相对于最近的定位祖先元素",
        version: { minVersion: 1060 },
      },
      {
        value: "relative",
        description: "相对定位，相对于元素正常位置",
        version: { minVersion: 1060 },
      },
    ],
    defaultValue: "relative",
    version: { minVersion: 1060 },
    manufacturers: ["common"],
  },
  {
    name: "left",
    description: "左侧偏移量，一般配合 fixed 或 absolute 布局使用",
    type: "number",
    manufacturers: ["common"],
  },
  {
    name: "top",
    description: "上侧偏移量，一般配合 fixed 或 absolute 布局使用",
    type: "number",
    manufacturers: ["common"],
  },
  {
    name: "right",
    description: "右侧偏移量，一般配合 fixed 或 absolute 布局使用",
    type: "number",
    manufacturers: ["common"],
  },
  {
    name: "bottom",
    description: "下侧偏移量，一般配合 fixed 或 absolute 布局使用",
    type: "number",
    manufacturers: ["common"],
  },
];

/**
 * this 实例（组件实例）
 * 提供 this 上的所有方法和属性
 */
export const thisInstance: ThisInstance = {
  description: "组件实例，通过 this 访问",
  methods: [
    {
      name: "$element",
      description:
        "获取指定 id 的组件 DOM 对象，如果没有指定 id，则返回根组件 DOM 对象",
      params: [
        {
          name: "id",
          type: "string",
          description: "组件的 id 属性值",
          required: false,
        },
      ],
      returnType: "DomElement",
      returnDescription: "DOM 元素对象",
      returnMethods: [
        {
          name: "getBoundingClientRect",
          description: "返回元素的大小及其相对于视窗的位置",
          version: { minVersion: 1070 },
          params: [
            {
              name: "success",
              type: "function",
              description:
                "接口调用成功的回调函数，参数包含 top、bottom、left、right、width、height",
              required: false,
            },
            {
              name: "fail",
              type: "function",
              description: "接口调用失败的回调函数",
              required: false,
            },
            {
              name: "complete",
              type: "function",
              description: "接口调用结束的回调函数（成功、失败都会执行）",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$element('box1').getBoundingClientRect({
  success: function(data) {
    const { top, bottom, left, right, width, height } = data;
    console.info(\`width: \${width}, height: \${height}, top: \${top}, left: \${left}\`);
  },
  fail: (errorData, errorCode) => {
    console.error(\`错误：\${JSON.stringify(errorData)}\`);
  }
})`,
          manufacturers: ["common"],
        },
        {
          name: "toTempFilePath",
          description:
            "将组件当前的实际绘制区域的内容导出生成图片，保存到临时文件夹。video、camera 组件不支持；组件中存在 video、camera、map、canvas 时，这些组件的绘制区域将显示黑色",
          version: { minVersion: 1070 },
          params: [
            {
              name: "fileType",
              type: "string",
              description: "目标文件的类型",
              defaultValue: "png",
              required: false,
            },
            {
              name: "quality",
              type: "number",
              description: "图片的质量，仅对 jpg 有效。取值范围为 (0, 1]",
              defaultValue: "1.0",
              required: false,
            },
            {
              name: "success",
              type: "function",
              description: "接口调用成功的回调函数，参数包含 tempFilePath",
              required: false,
            },
            {
              name: "fail",
              type: "function",
              description: "接口调用失败的回调函数",
              required: false,
            },
            {
              name: "complete",
              type: "function",
              description: "接口调用结束的回调函数（成功、失败都会执行）",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$element('box1').toTempFilePath({
  fileType: 'png',
  success: function(res) {
    console.info(\`临时路径：\${res.tempFilePath}\`);
  }
})`,
          manufacturers: ["common"],
        },
        {
          name: "focus",
          description:
            "使组件获得或者失去焦点。1080 以前仅 input 和 textarea 支持，1080 开始所有组件支持",
          version: { minVersion: 1080 },
          params: [
            {
              name: "focus",
              type: "boolean",
              description: "true 表示获得焦点，false 表示失去焦点",
              defaultValue: "true",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$element('box1').focus();           // 聚焦
this.$element('box1').focus({ focus: true });   // 聚焦
this.$element('box2').focus({ focus: false });  // 失焦`,
          manufacturers: ["common"],
        },
      ],
      example: `// 获取指定 id 的元素
const el = this.$element('box1');
el.getBoundingClientRect({
  success: (data) => {
    console.info(\`width: \${data.width}, height: \${data.height}\`);
  }
})

// 获取根组件
const root = this.$element();`,
      manufacturers: ["common"],
    },
    {
      name: "$forceUpdate",
      description:
        "更新 ViewModel 数据，可能会触发 DOM 操作。这些 DOM 操作不一定在数据更新时立即执行，而是在业务代码执行后触发。若期望数据更新时立即执行相应的 DOM 操作，可使用此方法",
      params: [],
      returnType: "void",
      example: `this.$forceUpdate();`,
      manufacturers: ["common"],
    },
    {
      name: "$watch",
      description:
        "动态添加属性/事件绑定。属性必须在 data 中定义，handler 函数必须在 <script> 中定义。当属性值发生变化时事件才被触发",
      params: [
        {
          name: "data",
          type: "string",
          description: '属性名，支持 "a.b.c" 格式，不支持数组索引',
          required: true,
        },
        {
          name: "handler",
          type: "string",
          description:
            "事件句柄函数名，函数的第一个参数为新的属性值，第二个参数为旧的属性值",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.$watch('a', 'handler')
this.$watch('user.name', 'onNameChange')`,
      manufacturers: ["common"],
    },
    {
      name: "$on",
      description: "添加事件处理句柄",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
        {
          name: "handler",
          type: "function",
          description: "事件句柄函数",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.$on('xxxx', this.fn)`,
      manufacturers: ["common"],
    },
    {
      name: "$off",
      description: "删除事件处理句柄",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
        {
          name: "handler",
          type: "function",
          description: "事件句柄函数（不传则删除该事件的所有处理句柄）",
          required: false,
        },
      ],
      returnType: "void",
      example: `this.$off('xxxx', this.fn)  // 删除指定句柄
this.$off('xxx')            // 删除该事件的所有处理句柄`,
      manufacturers: ["common"],
    },
    {
      name: "$dispatch",
      description:
        "向上层组件发送事件通知。正常情况下会一直向上传递事件（冒泡），要停止冒泡可在事件句柄函数中调用 evt.stop()",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
      ],
      returnType: "void",
      example: `this.$dispatch('xxx')`,
      manufacturers: ["common"],
    },
    {
      name: "$broadcast",
      description:
        "向子组件发送事件通知。正常情况下会一直向下传递事件，要停止传递可在事件句柄函数中调用 evt.stop()",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
      ],
      returnType: "void",
      example: `this.$broadcast('xxx')`,
      manufacturers: ["common"],
    },
    {
      name: "$emit",
      description:
        "触发事件，对应的句柄函数被调用。传递的事件参数可在事件回调函数中通过 evt.detail 来访问",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
        {
          name: "data",
          type: "object",
          description: "事件参数，通过 evt.detail 访问",
          required: false,
        },
      ],
      returnType: "void",
      example: `this.$emit('xxx')
this.$emit('xxx', { a: 1 })
// 回调中通过 evt.detail.a 访问`,
      manufacturers: ["common"],
    },
    {
      name: "$emitElement",
      description:
        "触发组件事件，对应的句柄函数被调用。传递的事件参数可在事件回调函数中通过 evt.detail 来访问",
      params: [
        { name: "type", type: "string", description: "事件名", required: true },
        {
          name: "data",
          type: "object",
          description: "事件参数，通过 evt.detail 访问",
          required: false,
        },
        {
          name: "id",
          type: "string",
          description: "组件 id，默认为 -1 代表根元素",
          required: false,
        },
      ],
      returnType: "void",
      example: `this.$emitElement('xxx', null, 'id')
this.$emitElement('xxx', { a: 1 })`,
      manufacturers: ["common"],
    },
    {
      name: "$unwatch",
      description: "取消监听 ViewModel 数据变化",
      params: [
        {
          name: "prop",
          type: "string",
          description: "要取消监听的属性名",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.$unwatch('name');`,
      manufacturers: ["common"],
    },
    {
      name: "$set",
      description: "设置 ViewModel 数据，用于动态添加响应式属性",
      params: [
        {
          name: "prop",
          type: "string",
          description: "要设置的属性名",
          required: true,
        },
        {
          name: "value",
          type: "any",
          description: "要设置的值",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.$set('newProp', 'value');`,
      manufacturers: ["common"],
    },
    {
      name: "$delete",
      description: "删除 ViewModel 数据中的属性",
      params: [
        {
          name: "prop",
          type: "string",
          description: "要删除的属性名",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.$delete('propName');`,
      manufacturers: ["common"],
    },
    {
      name: "$canIUse",
      description: "查询接口、组件、属性是否支持",
      version: { minVersion: 1030 },
      params: [
        {
          name: "feature",
          type: "string",
          description:
            "要查询的能力，格式：@featureName.method 或 componentName.type.name",
          required: true,
        },
      ],
      returnType: "boolean",
      returnDescription: "返回是否支持该能力",
      example: `// 查询接口
if (this.$canIUse('@system.router.push')) {
  // 可以使用 @system.router.push
}

// 查询组件
if (this.$canIUse('scroll')) {
  // 可以使用 scroll 组件
}

// 查询组件属性
if (this.$canIUse('scroll.attr.scroll-x')) {
  // 可以使用 scroll 组件的 scroll-x 属性
}`,
      manufacturers: ["common"],
    },
    {
      name: "$vm",
      description: "获取指定 id 的自定义组件的 ViewModel",
      deprecated: "建议使用 $child 替代",
      params: [
        {
          name: "id",
          type: "string",
          description: "组件的 id 属性值",
          required: true,
        },
      ],
      returnType: "ComponentInstance",
      returnDescription: "组件实例对象",
      example: `const vm = this.$vm('myComponent');`,
      manufacturers: ["common"],
    },
    {
      name: "$root",
      description: "获取顶层 ViewModel",
      params: [],
      returnType: "ComponentInstance",
      returnDescription: "顶层组件实例对象",
      example: `const root = this.$root;`,
      manufacturers: ["common"],
    },
    {
      name: "$parent",
      description: "获取父亲 ViewModel",
      params: [],
      returnType: "ComponentInstance",
      returnDescription: "父组件实例对象",
      example: `const parent = this.$parent;`,
      manufacturers: ["common"],
    },
    {
      name: "$child",
      description: "获取指定 id 的自定义组件的 ViewModel",
      params: [
        {
          name: "id",
          type: "string",
          description: "组件的 id 属性值",
          required: true,
        },
      ],
      returnType: "ComponentInstance",
      returnDescription: "组件实例对象",
      example: `const child = this.$child('myComponent');`,
      manufacturers: ["common"],
    },
    {
      name: "$nextTick",
      description:
        "在下次 DOM 更新循环结束之后执行延迟回调。在修改数据之后立即使用这个方法，可以获取更新后的 DOM",
      params: [
        {
          name: "callback",
          type: "function",
          description: "回调函数，在 DOM 更新后执行",
          required: true,
        },
      ],
      returnType: "void",
      example: `this.message = 'updated'
this.$nextTick(function() {
  // DOM 已更新
  console.log(this.$element('text').text)
})`,
      manufacturers: ["common"],
    },
    {
      name: "$rootElement",
      description: "获取根组件 DOM 对象",
      deprecated: "建议使用 $element() 替代",
      params: [],
      returnType: "DomElement",
      returnDescription: "根组件 DOM 对象",
      example: `const root = this.$rootElement();`,
      manufacturers: ["common"],
    },
  ],
  properties: [
    {
      name: "$page",
      description: "页面对象，可以获取页面相关信息和调用页面方法",
      type: "PageObject",
      properties: [
        { name: "path", description: "页面路径", type: "string" },
        { name: "query", description: "页面参数", type: "object" },
      ],
      methods: [
        {
          name: "setTitleBar",
          description: "设置当前页面的标题栏",
          params: [
            {
              name: "text",
              type: "string",
              description: "标题栏文字",
              required: true,
            },
            {
              name: "textColor",
              type: "string",
              description: "文字颜色",
              required: false,
            },
            {
              name: "backgroundColor",
              type: "string",
              description: "背景颜色",
              required: false,
            },
            {
              name: "backgroundOpacity",
              type: "number",
              description: "背景透明度",
              required: false,
              version: { minVersion: 1000 },
            },
            {
              name: "menu",
              type: "boolean",
              description: "是否在标题栏右上角显示菜单按钮",
              required: false,
              version: { minVersion: 1000 },
            },
          ],
          returnType: "void",
          example: `this.$page.setTitleBar({
  text: 'Hello',
  textColor: '#FF0000',
  backgroundColor: '#FFFFFF',
  backgroundOpacity: 0.5,
  menu: true
});`,
          manufacturers: ["common"],
        },
        {
          name: "setMeta",
          description:
            "设置页面元数据，用于搜索。注意：setMeta 设置的标题仅用于搜索，页面 titleBar 标题请通过 setTitleBar 设置",
          version: { minVersion: 1090 },
          params: [
            {
              name: "title",
              type: "string",
              description: "当前页面用于搜索的标题",
              required: false,
            },
            {
              name: "description",
              type: "string",
              description: "当前页面内容摘要",
              required: false,
            },
            {
              name: "pic",
              type: "string",
              description: "当前页面缩略图的在线地址",
              required: false,
            },
            {
              name: "keywords",
              type: "string",
              description: "描述页面内容的关键词，多个可用逗号隔开",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$page.setMeta({
  title: '页面标题',
  description: '页面描述',
  keywords: '关键词1,关键词2'
});`,
          manufacturers: ["common"],
        },
        {
          name: "finish",
          description: "从本页面退出，结束页面生命周期",
          version: { minVersion: 1010 },
          params: [],
          returnType: "void",
          example: `this.$page.finish();`,
          manufacturers: ["common"],
        },
        {
          name: "exitFullscreen",
          description: "页面退出全屏模式",
          version: { minVersion: 1050 },
          params: [],
          returnType: "void",
          example: `this.$page.exitFullscreen();`,
          manufacturers: ["common"],
        },
        {
          name: "setStatusBar",
          description: "设置当前页面的状态栏",
          version: { minVersion: 1050 },
          params: [
            {
              name: "immersive",
              type: "boolean",
              description: "是否开启状态栏沉浸式",
              required: false,
            },
            {
              name: "textStyle",
              type: "string",
              description: "文字样式",
              required: false,
            },
            {
              name: "backgroundColor",
              type: "string",
              description: "状态栏背景颜色",
              required: false,
            },
            {
              name: "backgroundOpacity",
              type: "number",
              description: "状态栏背景不透明度",
              required: false,
              version: { minVersion: 1000 },
            },
          ],
          returnType: "void",
          example: `this.$page.setStatusBar({
  immersive: true,
  textStyle: 'dark',
  backgroundColor: '#FFFFFF',
  backgroundOpacity: 0.5
});`,
          manufacturers: ["common"],
        },
        {
          name: "scrollTo",
          description: "纵向滚动页面到指定的纵坐标",
          version: { minVersion: 1070 },
          params: [
            {
              name: "top",
              type: "number",
              description: "要滚动到的纵坐标，单位：px",
              required: true,
            },
            {
              name: "behavior",
              type: "string",
              description:
                "滚动行为，支持 smooth(平滑滚动)、instant(瞬间滚动)，默认值 auto",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$page.scrollTo({ top: 1000, behavior: 'smooth' });`,
          manufacturers: ["common"],
        },
        {
          name: "scrollBy",
          description: "以给定的偏移量纵向滚动页面",
          version: { minVersion: 1070 },
          params: [
            {
              name: "top",
              type: "number",
              description: "滚动的纵轴偏移量，单位：px",
              required: true,
            },
            {
              name: "behavior",
              type: "string",
              description:
                "滚动行为，支持 smooth(平滑滚动)、instant(瞬间滚动)，默认值 auto",
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$page.scrollBy({ top: 100 });`,
          manufacturers: ["common"],
        },
        {
          name: "getMenuBarRect",
          description:
            "获取 menuBar 的布局位置信息（手机当前分辨率下的像素值）。坐标信息以页面内容区左上角为原点",
          version: { minVersion: 1070 },
          params: [],
          returnType:
            "Promise<{left: number, top: number, right: number, bottom: number, width: number, height: number}>",
          example: `this.$page.getMenuBarRect().then(rect => {
  console.log(rect);
});`,
          manufacturers: ["common"],
        },
        {
          name: "getMenuBarBoundingRect",
          description:
            "获取 menuBar 对应 designWidth 设计尺寸的布局位置信息。坐标信息以页面内容区左上角为原点，单位 px",
          version: { minVersion: 1090 },
          params: [],
          returnType:
            "Promise<{left: number, top: number, right: number, bottom: number, width: number, height: number}>",
          example: `this.$page.getMenuBarBoundingRect().then(rect => {
  console.log(rect);
});`,
          manufacturers: ["common"],
        },
        {
          name: "setMenubarData",
          description: "设置当前页面 MenubarData",
          version: { minVersion: 1080 },
          params: [
            {
              name: "shareTitle",
              type: "string",
              description: "分享标题",
              required: false,
            },
            {
              name: "shareDescription",
              type: "string",
              description: "分享描述",
              required: false,
              version: { minVersion: 1070 },
            },
            {
              name: "shareIcon",
              type: "string",
              description: "分享图片",
              required: false,
              version: { minVersion: 1070 },
            },
            {
              name: "shareCurrentPage",
              type: "boolean",
              description: "当前页面是否支持分享，默认 false",
              required: false,
            },
            {
              name: "shareParams",
              type: "object",
              description: "分享当前页面时的透传参数",
              required: false,
            },
            {
              name: "shareUrl",
              type: "string",
              description: "不支持跳转快应用设备时，分享跳转使用此链接",
              required: false,
            },
            {
              name: "usePageParams",
              type: "boolean",
              description: "是否添加当前页面参数到分享参数中，默认 false",
              required: false,
              version: { minVersion: 1100 },
            },
          ],
          returnType: "void",
          example: `this.$page.setMenubarData({
  shareTitle: '分享标题',
  shareDescription: '分享描述',
  shareIcon: 'https://example.com/icon.png',
  shareCurrentPage: true,
  shareUrl: 'https://example.com',
  shareParams: '{"key":"1","id":0}'
});`,
          manufacturers: ["common"],
        },
        {
          name: "setSecure",
          description:
            "设置页面是否可以截屏和录屏。默认为 false，允许截屏和录屏，为 true 时不允许截屏和录屏。注意：小米快应用、vivo、OPPO 快应用暂不支持此特性",
          version: { minVersion: 1090 },
          params: [
            {
              name: "secure",
              type: "boolean",
              description: "是否允许截屏和录屏",
              required: true,
            },
          ],
          returnType: "void",
          example: `this.$page.setSecure(true);`,
          manufacturers: ["huawei"],
        },
        {
          name: "setTabBarItem",
          description: "设置当前页面 tabBarItem",
          version: { minVersion: 1200 },
          params: [
            {
              name: "index",
              type: "number",
              description: "序号",
              required: true,
            },
            {
              name: "text",
              type: "string",
              description: "文字内容",
              required: false,
            },
            {
              name: "iconPath",
              type: "string",
              description: "图片链接",
              required: false,
            },
            {
              name: "selectedIconPath",
              type: "string",
              description: "选中图片链接",
              required: false,
            },
            {
              name: "pagePath",
              type: "string",
              description: "页面路由路径",
              required: false,
            },
            {
              name: "pageParams",
              type: "string",
              description: '页面参数，示例 {"key":value} 类型',
              required: false,
            },
          ],
          returnType: "void",
          example: `this.$page.setTabBarItem({
  index: 0,
  text: '文字内容',
  iconPath: 'https://example.com/icon.png',
  selectedIconPath: 'https://example.com/selected.png',
  pagePath: 'pages/index',
  pageParams: '{"key":"1","id":0}'
});`,
          manufacturers: ["common"],
        },
      ],
      example: `// 获取页面路径
const path = this.$page.path;

// 获取页面参数
const params = this.$page.query;

// 返回上一页
this.$page.back();`,
      manufacturers: ["common"],
    },
    {
      name: "$app",
      description: "应用对象，可以获取应用相关信息和调用应用方法",
      type: "AppObject",
      properties: [
        {
          name: "$def",
          description: "在 app.ux 中暴露的对象",
          type: "object",
        },
      ],
      methods: [
        {
          name: "exit",
          description: "退出快应用，结束应用生命周期",
          version: { minVersion: 1010 },
          params: [],
          returnType: "void",
          example: `this.$app.exit();`,
          manufacturers: ["common"],
        },
      ],
      example: `// 获取应用信息
const appInfo = this.$app.$def;

// 获取全局数据
const globalData = this.$app.$def.globalData;

// 退出快应用
this.$app.exit();`,
      manufacturers: ["common"],
    },
    {
      name: "$valid",
      description: "页面对象是否有效",
      type: "boolean",
      example: `if (this.$valid) {
  // 页面对象有效
}`,
      manufacturers: ["common"],
    },
    {
      name: "$visible",
      description: "页面是否处于用户可见状态",
      type: "boolean",
      example: `if (this.$visible) {
  // 页面可见
}`,
      manufacturers: ["common"],
    },
    {
      name: "$attrs",
      description: "与 Vue 中 $attrs 类似，用于高阶组件传值。包含父组件传递但未在 props 中声明的属性",
      type: "Object",
      version: { minVersion: 1090 },
      example: `// 父组件 comp.ux
<template>
  <div class="demo-page">
    <child name="{{ name }}" gender="{{ gender }}" age="{{ age }}"></child>
  </div>
</template>

// 子组件 child.ux
<text>父亲name为：{{ name }}</text>
<grandson $attrs></grandson>

<script>
export default {
  props: ['name'],
}
</script>

// 孙子组件 grandson.ux
<text>高阶comp组件gender为： {{ $attrs.gender }}</text>`,
      manufacturers: ["common"],
    },
    {
      name: "$listeners",
      description: "与 Vue 中 $listeners 类似，用于高阶组件跨层级事件触发。包含父组件传递的事件监听器",
      type: "Object",
      version: { minVersion: 1090 },
      example: `// 父组件 comp.ux
<template>
  <div class="demo-page">
    <child onevent1="handleEvent1"></child>
  </div>
</template>

<script>
export default {
  handleEvent1(evt) {
    // do something!
  }
}
</script>

// 子组件 child.ux
<grandson $listeners></grandson>

// 孙子组件 grandson.ux
<input type="button" value="grandson触发高阶组件comp中的event1事件" onclick="emitEvent1"/>

<script>
export default {
  emitEvent1() {
    this.$emit('event1', {childName: 'grandson'})
  }
}
</script>`,
      manufacturers: ["common"],
    },
  ],
};

/**
 * 页面级组件属性（在 script 中声明的数据模型）
 */
export interface PageLevelProperty {
  name: string;
  description: string;
  type: string;
  version?: { minVersion?: number; maxVersion?: number; deprecated?: string };
  deprecated?: string;
  example?: string;
}

export const pageLevelProperties: PageLevelProperty[] = [
  {
    name: 'data',
    description: '页面级组件的数据模型，能够转换为 JSON 对象。属性名不能以 $ 或 _ 开头，不要使用 for, if, show, tid 等保留字。如果是函数，返回结果必须是对象。注意：使用 data 方式声明的属性会被外部数据覆盖，存在一定安全风险，推荐使用 public、protected、private 来声明属性（注意：它们不能与 data 同时声明）',
    type: 'Object | Function',
    deprecated: '推荐使用 public、protected、private 替代',
    example: `export default {
  data: {
    message: 'Hello'
  }
}

// 或使用函数
export default {
  data() {
    return {
      message: 'Hello'
    }
  }
}`,
  },
  {
    name: 'public',
    description: '页面级组件的数据模型。public 内定义的属性允许被传入的数据覆盖，如果外部传入数据的某个属性未被声明，在 public 中不会新增这个属性',
    type: 'Object',
    version: { minVersion: 1000 },
    example: `export default {
  public: {
    message: 'Hello'
  }
}`,
  },
  {
    name: 'protected',
    description: '页面级组件的数据模型。protected 内定义的属性，允许被应用内部页面请求传递的数据覆盖，不允许被应用外部请求传递的数据覆盖',
    type: 'Object',
    version: { minVersion: 1000 },
    example: `export default {
  protected: {
    message: 'Hello'
  }
}`,
  },
  {
    name: 'private',
    description: '页面级组件的数据模型。private 内定义的属性不允许被覆盖',
    type: 'Object',
    version: { minVersion: 1000 },
    example: `export default {
  private: {
    message: 'Hello'
  }
}`,
  },
  {
    name: 'computed',
    description: '计算属性，属性名不能以 $ 或 _ 开头，不要使用 for, if, show, tid 等保留字',
    type: 'Object',
    version: { minVersion: 1050 },
    example: `export default {
  private: {
    firstName: 'John',
    lastName: 'Doe'
  },
  computed: {
    fullName() {
      return this.firstName + ' ' + this.lastName
    }
  }
}`,
  },
];

/**
 * 自定义组件属性（在 script 中声明的数据模型）
 */
export const customComponentProperties: PageLevelProperty[] = [
  {
    name: 'data',
    description: '自定义组件的数据模型，能够转换为 JSON 对象。属性名不能以 $ 或 _ 开头，不要使用 for, if, show, tid 等保留字。如果是函数，返回结果必须是对象，在组件初始化时会执行函数获取结果作为 data 的值',
    type: 'Object | Function',
    example: `export default {
  data: {
    message: 'Hello'
  }
}

// 或使用函数
export default {
  data() {
    return {
      message: 'Hello'
    }
  }
}`,
  },
  {
    name: 'props',
    description: '定义组件外部可传入的所有属性。属性名不能以 $ 或 _ 开头，不要使用 for, if, show, tid 等保留字。在模板代码中，请使用短横线分隔命名代替驼峰命名。如，属性定义 props: [\'propA\']，可通过 <tag prop-a=\'xx\'> 方式传递到组件内部。支持 prop 验证（1010+）',
    type: 'Array | Object',
    example: `// 数组形式
export default {
  props: ['propA', 'propB']
}

// 对象形式（带验证）
export default {
  props: {
    propA: Number,  // 单一类型检查
    propB: [String, Number],  // 多种可能类型
    propC: {
      type: String,
      required: true
    },
    propD: {
      type: Number,
      default: 100
    },
    propE: {
      type: Object,
      default() {
        return { message: 'hello' }
      }
    },
    propF: {
      validator(value) {
        return value === 'hello'
      }
    }
  }
}`,
  },
  {
    name: 'computed',
    description: '计算属性，属性名不能以 $ 或 _ 开头，不要使用 for, if, show, tid 等保留字。计算属性的结果会被缓存，除非依赖的响应式属性变化才会重新计算。所有 getter 和 setter 的 this 上下文自动地绑定为 Vm 实例',
    type: 'Object',
    version: { minVersion: 1050 },
    example: `export default {
  data: {
    firstName: 'Quick',
    lastName: 'App'
  },
  computed: {
    fullName: {
      get() {
        return \`\${this.firstName} \${this.lastName}\`
      },
      set(value) {
        const names = value.split(' ')
        this.firstName = names[0]
        this.lastName = names[names.length - 1]
      }
    }
  }
}`,
  },
  {
    name: 'externalClasses',
    description: '外部样式属性，定义外部传入的样式名。若传递的样式名在自定义组件中已有定义，则优先级：外部样式 > 自定义组件中定义的样式。若在 props 中定义了同名属性，则在 externalClasses 中无法再使用该属性',
    type: 'Array',
    version: { minVersion: 1100 },
    example: `// 子组件定义
export default {
  externalClasses: ['my-class']
}

// 父组件使用
// <custom-component my-class="color-class font-class"></custom-component>`,
  },
];

/**
 * 通用事件（所有组件都支持）
 */
export const commonEvents: EventInfo[] = [
  {
    name: 'ontouchstart',
    description: '手指刚触摸组件时触发',
    eventType: 'TouchEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1030 },
    example: `<template>
  <div ontouchstart="handleTouchStart"></div>
</template>

<script>
export default {
  handleTouchStart(event) {
    console.log("touches:", JSON.stringify(event.touches))
    console.log("changedTouches:", JSON.stringify(event.changedTouches))
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'ontouchmove',
    description: '手指触摸后移动时触发',
    eventType: 'TouchEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1030 },
    example: `<template>
  <div ontouchmove="handleTouchMove"></div>
</template>

<script>
export default {
  handleTouchMove(event) {
    console.log("touches:", JSON.stringify(event.touches))
    console.log("changedTouches:", JSON.stringify(event.changedTouches))
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'ontouchend',
    description: '手指触摸动作结束时触发',
    eventType: 'TouchEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1030 },
    example: `<template>
  <div ontouchend="handleTouchEnd"></div>
</template>

<script>
export default {
  handleTouchEnd(event) {
    console.log("touches:", JSON.stringify(event.touches))
    console.log("changedTouches:", JSON.stringify(event.changedTouches))
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'ontouchcancel',
    description: '手指触摸动作被打断时触发。如：来电、弹窗',
    eventType: 'TouchEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1030 },
    example: `<template>
  <div ontouchcancel="handleTouchCancel"></div>
</template>

<script>
export default {
  handleTouchCancel(event) {
    console.log("touches:", JSON.stringify(event.touches))
    console.log("changedTouches:", JSON.stringify(event.changedTouches))
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onclick',
    description: '组件被点击时触发',
    eventType: 'MouseEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1050 },
    example: `<template>
  <div onclick="handleClick"></div>
</template>

<script>
export default {
  handleClick(event) {
    console.log("click event fired")
    console.log("clientX:", event.clientX)
    console.log("clientY:", event.clientY)
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onlongpress',
    description: '组件被长按时触发',
    eventType: 'MouseEvent',
    bubbles: true,
    bubblesVersion: { minVersion: 1040 },
    version: { minVersion: 1050 },
    example: `<template>
  <div onlongpress="handleLongPress"></div>
</template>

<script>
export default {
  handleLongPress(event) {
    console.log("long press event fired")
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onfocus',
    description: '组件获得焦点时触发',
    eventType: 'FocusEvent',
    bubbles: false,
    example: `<template>
  <input onfocus="handleFocus" />
</template>

<script>
export default {
  handleFocus(event) {
    console.log("focus event fired")
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onblur',
    description: '组件失去焦点时触发',
    eventType: 'FocusEvent',
    bubbles: false,
    example: `<template>
  <input onblur="handleBlur" />
</template>

<script>
export default {
  handleBlur(event) {
    console.log("blur event fired")
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onappear',
    description: '组件出现时触发',
    bubbles: false,
    example: `<template>
  <div onappear="handleAppear"></div>
</template>

<script>
export default {
  handleAppear() {
    console.log("component appeared")
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'ondisappear',
    description: '组件消失时触发',
    bubbles: false,
    example: `<template>
  <div ondisappear="handleDisappear"></div>
</template>

<script>
export default {
  handleDisappear() {
    console.log("component disappeared")
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onswipe',
    description: '组件上快速滑动后触发。参数 direction 支持：left（向左滑动）、right（向右滑动）、up（向上滑动）、down（向下滑动）',
    bubbles: false,
    version: { minVersion: 1000 },
    example: `<template>
  <div onswipe="handleSwipe"></div>
</template>

<script>
export default {
  handleSwipe(event) {
    console.log("swipe direction:", event.direction)
  }
}
</script>`,
    manufacturers: ['common'],
  },
  {
    name: 'onresize',
    description: '组件大小改变后触发',
    bubbles: false,
    version: { minVersion: 1050 },
    example: `<template>
  <div onresize="handleResize"></div>
</template>

<script>
export default {
  handleResize(event) {
    console.log("offsetWidth:", event.offsetWidth)
    console.log("offsetHeight:", event.offsetHeight)
    console.log("offsetLeft:", event.offsetLeft)
    console.log("offsetTop:", event.offsetTop)
  }
}
</script>`,
    manufacturers: ['common'],
  },
];
