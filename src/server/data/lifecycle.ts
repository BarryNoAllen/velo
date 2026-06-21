/**
 * 快应用生命周期数据
 * 用于代码补全和悬浮提示
 */

import { LifecycleInfo } from "./types";

/**
 * 页面生命周期
 */
export const pageLifecycle: LifecycleInfo[] = [
  {
    name: "onInit",
    description: "监听页面初始化。当页面完成初始化时调用，只触发一次",
    trigger: "页面被创建后，数据准备前",
    params: [
      {
        name: "query",
        type: "Object",
        description:
          "通过 deeplink、router.push 等接口传入的 uri 中 query 解析成的对象，或者 router.push 等接口传入的 params 对象",
        version: { minVersion: 1060 },
      },
    ],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onReady",
    description: "监听页面创建完成。当页面完成创建可以显示时触发，只触发一次",
    trigger: "页面完成渲染后",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onShow",
    description: "监听页面显示。当进入页面时触发",
    trigger: "页面从后台切换到前台时",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onHide",
    description: "监听页面隐藏。当页面跳转离开时触发",
    trigger: "页面从前台切换到后台时",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onDestroy",
    description: "监听页面退出。当页面跳转离开（不进入导航栈）时触发",
    trigger: "页面被销毁时",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onBackPress",
    description: "监听返回按钮动作。当用户点击返回按钮时触发",
    trigger: "用户点击返回按钮时",
    params: [],
    returnType: "Boolean",
    example: `onBackPress() {
  // 返回 true 表示页面自己处理返回逻辑
  // 返回 false 表示使用默认的返回逻辑
  return false;
}`,
    manufacturers: ["common"],
  },
  {
    name: "onMenuPress",
    description: "监听菜单按钮动作。当用户点击菜单按钮时触发",
    trigger: "用户点击菜单按钮时",
    params: [],
    returnType: "Boolean",
    example: `onMenuPress() {
  // 返回 true 表示开发者自己处理响应逻辑
  // 返回 false 表示使用系统弹出菜单的逻辑
  return false;
}`,
    manufacturers: ["common"],
  },
  {
    name: "onRefresh",
    description:
      "监听页面重新打开。当页面在 manifest 中 launchMode 标识为 singleTask 时，或打开目标页面时在 push 参数中携带 flag clearTask 且页面实例已经存在时触发",
    trigger: "页面被重新打开时",
    params: [
      {
        name: "query",
        type: "Object",
        description:
          "通过 deeplink、router.push 等接口传入的 uri 中 query 解析成的对象，或者 router.push 等接口传入的 params 对象",
      },
    ],
    returnType: "void",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "onConfigurationChanged",
    description:
      "监听应用配置发生变化。当应用配置发生变化时触发，如系统语言、主题模式、屏幕方向或屏幕大小发生改变",
    trigger: "应用配置发生变化时",
    params: [
      {
        name: "event",
        type: "Object",
        description:
          "应用配置发生变化的事件，包含 type 字段：locale(语言/地区变化)、themeMode(系统主题模式变更,1070+)、orientation(屏幕方向变化,1200+)、screenSize(设备屏幕大小变化,1200+)",
      },
    ],
    returnType: "void",
    version: { minVersion: 1060 },
    example: `onConfigurationChanged(evt) {
  console.log(\`触发生命周期onConfigurationChanged, 配置类型：\${evt.type}\`)
}`,
    manufacturers: ["common"],
  },
  {
    name: "onReachTop",
    description: "监听页面是否触顶。页面滚动位置从不触顶到触顶时触发",
    trigger: "页面滚动到顶部时",
    params: [],
    returnType: "void",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
  {
    name: "onReachBottom",
    description: "监听页面是否触底。页面滚动位置从不触底到触底时触发",
    trigger: "页面滚动到底部时",
    params: [],
    returnType: "void",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
  {
    name: "onPageScroll",
    description: "监听页面滚动。页面发生滚动时触发，内嵌滑动组件的滚动不会触发",
    trigger: "页面发生滚动时",
    params: [
      {
        name: "event",
        type: "Object",
        description:
          "页面发生滚动的事件，包含 scrollTop 字段表示页面在垂直方向已滚动的距离",
      },
    ],
    returnType: "void",
    version: { minVersion: 1080 },
    manufacturers: ["common"],
  },
];

/**
 * 自定义组件生命周期
 */
export const componentLifecycle: LifecycleInfo[] = [
  {
    name: "onInit",
    description: "监听初始化。当数据驱动化完成时触发",
    trigger: "组件数据准备完成时",
    params: [],
    returnType: "void",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "onReady",
    description: "监听模板创建完成。当模板创建完成时触发",
    trigger: "组件模板创建完成时",
    params: [],
    returnType: "void",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
  {
    name: "onDestroy",
    description: "监听组件销毁。当销毁时触发",
    trigger: "组件被销毁时",
    params: [],
    returnType: "void",
    version: { minVersion: 1050 },
    manufacturers: ["common"],
  },
];

/**
 * 应用生命周期
 */
export const appLifecycle: LifecycleInfo[] = [
  {
    name: "onCreate",
    description: "监听应用创建。应用创建时调用",
    trigger: "应用启动时",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onRequest",
    description: "监听应用收到一个外部的打开新页面的请求",
    trigger: "收到外部打开页面请求时",
    params: [],
    returnType: "void",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "onIntentExecute",
    description: "监听应用收到意图框架的意图调用请求",
    trigger: "收到意图框架调用时",
    params: [
      {
        name: "intelligentIntent",
        type: "Object",
        description:
          "意图调用参数，包含 intentName(意图名称)、requestId(本次意图调用的唯一id)、device(触发意图调用的设备信息)、entry(触发意图调用的入口信息)、entityId(多实例场景区分实例信息)、parameters(意图调用参数)、extras(额外的意图参数)",
      },
    ],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onShow",
    description: "监听应用返回前台。应用返回前台时调用",
    trigger: "应用从后台切换到前台时",
    params: [],
    returnType: "void",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "onHide",
    description: "监听应用退到后台。应用退到后台时调用",
    trigger: "应用从前台切换到后台时",
    params: [],
    returnType: "void",
    version: { minVersion: 1070 },
    manufacturers: ["common"],
  },
  {
    name: "onDestroy",
    description: "监听应用销毁。应用销毁时调用",
    trigger: "应用被销毁时",
    params: [],
    returnType: "void",
    manufacturers: ["common"],
  },
  {
    name: "onError",
    description: "监听应用报错。应用捕获异常时调用",
    trigger: "应用发生错误时",
    params: [
      {
        name: "message",
        type: "String",
        description: "错误描述",
      },
      {
        name: "stack",
        type: "String",
        description: "调用栈",
      },
    ],
    returnType: "void",
    version: { minVersion: 1030 },
    manufacturers: ["common"],
  },
  {
    name: "onPageNotFound",
    description:
      "监听页面跳转的异常。当页面跳转异常时触发，需要在 app.ux 中定义",
    trigger: "页面跳转失败时",
    params: [
      {
        name: "uri",
        type: "String",
        description: "跳转失败的页面路径",
      },
    ],
    returnType: "void",
    version: { minVersion: 1060 },
    example: `// 在 app.ux 中定义
export default {
  onPageNotFound(params) {
    const { uri = '' } = params
    console.error('error uri', uri)
  }
}`,
    manufacturers: ["common"],
  },
];

/**
 * 合并所有生命周期（供快速查询）
 */
export const allLifecycle: LifecycleInfo[] = [
  ...pageLifecycle,
  ...componentLifecycle,
  ...appLifecycle,
];
