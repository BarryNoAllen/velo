import { Connection, TextDocuments, HoverParams, Hover, MarkupKind, Range } from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { components } from '../data/components';
import { allLifecycle } from '../data/lifecycle';
import { apis } from '../data/apis';
import { commonAttributes, commonStyles } from '../data/attributes';
import { Manufacturer, manufacturerNames, EnumValue, EnumValueInfo } from '../data/types';

function getWordAtPosition(document: TextDocument, position: { line: number; character: number }): { word: string; range: Range } | null {
  const text = document.getText();
  const offset = document.offsetAt(position);
  
  // 向前查找单词起始
  let start = offset;
  while (start > 0 && /[\w$]/.test(text[start - 1])) start--;
  
  // 向后查找单词结束
  let end = offset;
  while (end < text.length && /[\w$]/.test(text[end])) end++;
  
  if (start === end) return null;
  
  return {
    word: text.slice(start, end),
    range: {
      start: document.positionAt(start),
      end: document.positionAt(end)
    }
  };
}

/**
 * 规范化枚举值
 */
function normalizeEnumValue(ev: EnumValue): EnumValueInfo {
  if (typeof ev === 'string') {
    return { value: ev };
  }
  return ev;
}

/**
 * 生成厂商支持信息
 */
function getManufacturerInfo(manufacturers?: Manufacturer[]): string {
  if (!manufacturers || manufacturers.length === 0 || manufacturers.includes('common')) {
    return '所有厂商支持';
  }
  return `**支持厂商:** ${manufacturers.map(m => manufacturerNames[m]).join(', ')}`;
}

/**
 * 生成版本信息
 */
function getVersionInfo(version?: { minVersion?: number; maxVersion?: number; deprecated?: string; replacedBy?: string }): string {
  if (!version) return '';
  const parts: string[] = [];
  if (version.minVersion) parts.push(`最低版本: ${version.minVersion}`);
  if (version.maxVersion) parts.push(`最高版本: ${version.maxVersion}`);
  if (version.deprecated) parts.push(`已废弃: ${version.deprecated}`);
  if (version.replacedBy) parts.push(`替代方案: ${version.replacedBy}`);
  return parts.length > 0 ? `**版本信息:** ${parts.join(' | ')}` : '';
}

export function setupHover(connection: Connection, documents: TextDocuments<TextDocument>) {
  connection.onHover((params: HoverParams): Hover | null => {
    const document = documents.get(params.textDocument.uri);
    if (!document) return null;

    const result = getWordAtPosition(document, params.position);
    if (!result) return null;

    const word = result.word;

    // 查找组件
    const component = components.find(c => c.name === word);
    if (component) {
      const sections: string[] = [];
      sections.push(`## ${component.name}`);
      sections.push(component.description);
      sections.push(getManufacturerInfo(component.manufacturers));
      
      const versionInfo = getVersionInfo(component.version);
      if (versionInfo) sections.push(versionInfo);
      
      if (component.attributes && component.attributes.length > 0) {
        sections.push('### 属性');
        component.attributes.forEach(attr => {
          let attrLine = `- \`${attr.name}\`: ${attr.description}`;
          if (attr.type) attrLine += ` (${attr.type})`;
          if (attr.required) attrLine += ' **必填**';
          if (attr.defaultValue) attrLine += ` 默认: \`${attr.defaultValue}\``;
          if (attr.enumValues) {
            const values = attr.enumValues.map(ev => {
              const info = normalizeEnumValue(ev);
              let valStr = `\`${info.value}\``;
              if (info.version?.minVersion) valStr += ` (${info.version.minVersion}+)`;
              return valStr;
            });
            attrLine += `\n  可选值: ${values.join(', ')}`;
          }
          sections.push(attrLine);
        });
      }
      
      if (component.events && component.events.length > 0) {
        sections.push('### 事件');
        component.events.forEach(event => {
          sections.push(`- \`${event.name}\`: ${event.description}`);
        });
      }
      
      if (component.example) {
        sections.push('### 示例');
        sections.push('```html\n' + component.example + '\n```');
      }
      
      if (component.docUrl) {
        sections.push(`[查看文档](${component.docUrl})`);
      }

      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: sections.join('\n\n')
        }
      };
    }

    // 查找通用属性
    const attr = commonAttributes.find(a => a.name === word);
    if (attr) {
      const sections: string[] = [];
      sections.push(`## 属性: ${attr.name}`);
      sections.push(attr.description);
      
      if (attr.type) sections.push(`**类型:** ${attr.type}`);
      if (attr.defaultValue) sections.push(`**默认值:** \`${attr.defaultValue}\``);
      if (attr.required) sections.push('**必填**');
      
      sections.push(getManufacturerInfo(attr.manufacturers));
      
      const versionInfo = getVersionInfo(attr.version);
      if (versionInfo) sections.push(versionInfo);
      
      if (attr.enumValues) {
        sections.push('### 可选值');
        attr.enumValues.forEach(ev => {
          const info = normalizeEnumValue(ev);
          let valLine = `- \`${info.value}\``;
          if (info.description) valLine += ` - ${info.description}`;
          if (info.version?.minVersion) valLine += ` *(版本 ${info.version.minVersion}+)*`;
          if (info.manufacturers && !info.manufacturers.includes('common')) {
            valLine += ` [${info.manufacturers.map(m => manufacturerNames[m]).join(', ')}]`;
          }
          sections.push(valLine);
        });
      }
      
      if (attr.example) {
        sections.push('### 示例');
        sections.push('```html\n' + attr.example + '\n```');
      }
      
      if (attr.docUrl) {
        sections.push(`[查看文档](${attr.docUrl})`);
      }

      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: sections.join('\n\n')
        }
      };
    }

    // 查找通用样式
    const style = commonStyles.find(s => s.name === word);
    if (style) {
      const sections: string[] = [];
      sections.push(`## 样式: ${style.name}`);
      sections.push(style.description);
      
      if (style.type) sections.push(`**类型:** ${style.type}`);
      if (style.defaultValue) sections.push(`**默认值:** \`${style.defaultValue}\``);
      
      sections.push(getManufacturerInfo(style.manufacturers));
      
      const versionInfo = getVersionInfo(style.version);
      if (versionInfo) sections.push(versionInfo);
      
      if (style.enumValues) {
        sections.push('### 可选值');
        style.enumValues.forEach(ev => {
          const info = normalizeEnumValue(ev);
          let valLine = `- \`${info.value}\``;
          if (info.description) valLine += ` - ${info.description}`;
          if (info.version?.minVersion) valLine += ` *(版本 ${info.version.minVersion}+)*`;
          if (info.manufacturers && !info.manufacturers.includes('common')) {
            valLine += ` [${info.manufacturers.map(m => manufacturerNames[m]).join(', ')}]`;
          }
          sections.push(valLine);
        });
      }
      
      if (style.example) {
        sections.push('### 示例');
        sections.push('```css\n' + style.example + '\n```');
      }
      
      if (style.docUrl) {
        sections.push(`[查看文档](${style.docUrl})`);
      }

      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: sections.join('\n\n')
        }
      };
    }

    // 查找生命周期
    const lifecycle = allLifecycle.find(l => l.name === word);
    if (lifecycle) {
      const sections: string[] = [];
      sections.push(`## ${lifecycle.name}()`);
      sections.push(lifecycle.description);
      
      if (lifecycle.trigger) {
        sections.push(`**触发时机:** ${lifecycle.trigger}`);
      }
      
      sections.push(getManufacturerInfo(lifecycle.manufacturers));
      
      const versionInfo = getVersionInfo(lifecycle.version);
      if (versionInfo) sections.push(versionInfo);
      
      if (lifecycle.params && lifecycle.params.length > 0) {
        sections.push('### 参数');
        lifecycle.params.forEach(p => {
          sections.push(`- \`${p.name}\` (${p.type}): ${p.description}`);
        });
      }
      
      if (lifecycle.returnType) {
        sections.push(`**返回:** \`${lifecycle.returnType}\``);
      }
      
      if (lifecycle.example) {
        sections.push('### 示例');
        sections.push('```javascript\n' + lifecycle.example + '\n```');
      }
      
      if (lifecycle.docUrl) {
        sections.push(`[查看文档](${lifecycle.docUrl})`);
      }

      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: sections.join('\n\n')
        }
      };
    }

    // 查找 API
    for (const api of apis) {
      const method = api.methods.find(m => `${api.name}.${m.name}` === word || m.name === word);
      if (method) {
        const sections: string[] = [];
        sections.push(`## ${api.fullName}.${method.name}()`);
        sections.push(method.description);
        
        sections.push(getManufacturerInfo(method.manufacturers || api.manufacturers));
        
        const versionInfo = getVersionInfo(method.version || api.version);
        if (versionInfo) sections.push(versionInfo);
        
        if (method.params && method.params.length > 0) {
          sections.push('### 参数');
          method.params.forEach(p => {
            let paramLine = `- \`${p.name}\` (${p.type}): ${p.description}`;
            if (p.required) paramLine += ' **必填**';
            if (p.defaultValue) paramLine += ` 默认: \`${p.defaultValue}\``;
            sections.push(paramLine);
          });
        }
        
        if (method.returnType) {
          sections.push(`**返回:** \`${method.returnType}\``);
        }
        
        if (method.example) {
          sections.push('### 示例');
          sections.push('```javascript\n' + method.example + '\n```');
        }
        
        // 优先使用方法级别的文档链接，其次使用模块级别的
        const docUrl = method.docUrl || api.docUrl;
        if (docUrl) {
          sections.push(`[查看文档](${docUrl})`);
        }

        return {
          contents: {
            kind: MarkupKind.Markdown,
            value: sections.join('\n\n')
          }
        };
      }
    }

    return null;
  });
}