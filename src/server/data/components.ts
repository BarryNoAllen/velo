/**
 * 快应用组件数据
 * 用于代码补全和悬浮提示
 */

import { ComponentInfo } from './types';

export const components: ComponentInfo[] = [
  {
    name: 'div',
    description: '基本容器，用作页面结构的根节点或将内容进行分组',
    category: 'layout',
    manufacturers: ['common'],
    attributes: [],
    styles: [
      {
        name: 'flex-direction',
        type: 'enum',
        defaultValue: 'row',
        description: 'flex容器主轴方向',
        enumValues: [
          { value: 'column', description: '垂直方向从上到下' },
          { value: 'row', description: '水平方向从左到右（默认）' },
          { value: 'column-reverse', description: '垂直方向从下到上', version: { minVersion: 1040 } },
          { value: 'row-reverse', description: '水平方向从右到左', version: { minVersion: 1040 } },
        ],
        manufacturers: ['common'],
      },
      {
        name: 'flex-wrap',
        type: 'enum',
        defaultValue: 'nowrap',
        description: 'flex容器是单行还是多行显示',
        enumValues: [
          { value: 'nowrap', description: '不换行，单行显示' },
          { value: 'wrap', description: '换行，多行显示' },
          { value: 'wrap-reverse', description: '换行，多行显示，方向相反' },
        ],
        manufacturers: ['common'],
      },
      {
        name: 'justify-content',
        type: 'enum',
        defaultValue: 'flex-start',
        description: 'flex容器当前行的主轴对齐格式',
        enumValues: [
          { value: 'flex-start', description: '项目位于容器的开头' },
          { value: 'flex-end', description: '项目位于容器的结尾' },
          { value: 'center', description: '项目位于容器的中心' },
          { value: 'space-between', description: '项目位于各行之间留有空白的容器内' },
          { value: 'space-around', description: '项目位于各行之前、之间、之后都留有空白的容器内' },
        ],
        manufacturers: ['common'],
      },
      {
        name: 'align-items',
        type: 'enum',
        defaultValue: 'stretch',
        description: 'flex容器当前行的交叉轴对齐格式',
        enumValues: [
          { value: 'stretch', description: '弹性元素在交叉轴方向被拉伸到与容器相同的高度或宽度' },
          { value: 'flex-start', description: '元素向交叉轴起点对齐' },
          { value: 'flex-end', description: '元素向交叉轴终点对齐' },
          { value: 'center', description: '元素在交叉轴居中' },
        ],
        manufacturers: ['common'],
      },
      {
        name: 'align-content',
        type: 'enum',
        defaultValue: 'stretch',
        description: '交叉轴中有额外的空间时，多行内容对齐格式',
        enumValues: [
          { value: 'stretch', description: '拉伸填满' },
          { value: 'flex-start', description: '所有行从交叉轴起点开始填充' },
          { value: 'flex-end', description: '所有行从交叉轴末尾开始填充' },
          { value: 'center', description: '所有行朝向容器的中心填充' },
          { value: 'space-between', description: '所有行在容器中平均分布，相邻两行间距相等' },
          { value: 'space-around', description: '所有行在容器中平均分布，相邻两行间距相等，首尾有半间距' },
        ],
        manufacturers: ['common'],
      },
      {
        name: 'align-self',
        type: 'enum',
        defaultValue: 'auto',
        description: '单个项目的交叉轴对齐方式，覆盖父元素的 align-items',
        version: { minVersion: 1010 },
        enumValues: [
          { value: 'auto', description: '继承父元素的 align-items 值' },
          { value: 'stretch', description: '拉伸填满' },
          { value: 'flex-start', description: '元素向交叉轴起点对齐' },
          { value: 'flex-end', description: '元素向交叉轴终点对齐' },
          { value: 'center', description: '元素在交叉轴居中' },
          { value: 'baseline', description: '元素在交叉轴基线对齐' },
        ],
        manufacturers: ['common'],
      },
    ],
    events: [],
    children: [],
  },
];
