/**
 * 文本处理工具类
 * 提供文本解析、提取、转换等通用能力
 */
export class TextUtils {
  /**
   * 判断字符串是否为空或仅包含空白
   */
  static isBlank(str: string | null | undefined): boolean {
    return !str || str.trim().length === 0;
  }

  /**
   * 获取指定行号的内容
   */
  static getLine(content: string, lineNumber: number): string {
    const lines = content.split('\n');
    return lines[lineNumber] || '';
  }

  /**
   * 获取指定行范围的内容
   */
  static getLines(content: string, startLine: number, endLine: number): string {
    const lines = content.split('\n');
    return lines.slice(startLine, endLine + 1).join('\n');
  }

  /**
   * 获取文本总行数
   */
  static getLineCount(content: string): number {
    if (content.length === 0) return 0;
    return content.split('\n').length;
  }

  /**
   * 计算某行的缩进层级（以空格数计）
   */
  static getIndent(line: string, tabSize: number = 2): number {
    const match = line.match(/^(\s*)/);
    if (!match) return 0;
    const spaces = match[1].replace(/\t/g, ' '.repeat(tabSize));
    return spaces.length;
  }

  /**
   * 去除行首缩进
   */
  static dedent(line: string): string {
    return line.replace(/^\s+/, '');
  }

  /**
   * 提取两个位置之间的文本
   */
  static getTextBetween(content: string, startOffset: number, endOffset: number): string {
    return content.substring(startOffset, endOffset);
  }

  /**
   * 查找文本中所有匹配的起始位置
   */
  static findAllMatches(content: string, regex: RegExp): number[] {
    const positions: number[] = [];
    let match;
    while ((match = regex.exec(content)) !== null) {
      positions.push(match.index);
    }
    return positions;
  }

  /**
   * 查找文本中所有匹配的分组内容
   */
  static extractGroups(content: string, regex: RegExp, groupIndex: number = 1): string[] {
    const groups: string[] = [];
    let match;
    while ((match = regex.exec(content)) !== null) {
      if (match[groupIndex]) {
        groups.push(match[groupIndex]);
      }
    }
    return groups;
  }

  /**
   * 查找指定位置所在的单词
   */
  static getWordAt(content: string, offset: number): { word: string; start: number; end: number } {
    const before = content.slice(0, offset);
    const after = content.slice(offset);

    const beforeMatch = before.match(/[\w$-]*$/);
    const afterMatch = after.match(/^[\w$-]*/);

    const start = beforeMatch ? offset - beforeMatch[0].length : offset;
    const end = afterMatch ? offset + afterMatch[0].length : offset;
    const word = content.slice(start, end);

    return { word, start, end };
  }

  /**
   * 判断文本是否包含指定子串（忽略大小写）
   */
  static containsIgnoreCase(content: string, search: string): boolean {
    return content.toLowerCase().includes(search.toLowerCase());
  }

  /**
   * 转义正则表达式特殊字符
   */
  static escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * 将多行文本统一缩进到指定层级
   */
  static indentMultiline(text: string, level: number, tabSize: number = 2): string {
    const indent = ' '.repeat(level * tabSize);
    return text.split('\n').map(line => indent + line).join('\n');
  }

  /**
   * 去除多行文本的公共最小缩进
   */
  static dedentMultiline(text: string): string {
    const lines = text.split('\n').filter(line => line.trim().length > 0);
    if (lines.length === 0) return text;

    const minIndent = Math.min(...lines.map(line => TextUtils.getIndent(line)));
    if (minIndent === 0) return text;

    return text
      .split('\n')
      .map(line => line.length >= minIndent ? line.slice(minIndent) : line)
      .join('\n');
  }

  /**
   * 判断行是否为注释行
   */
  static isCommentLine(line: string, commentPrefix: string = '//'): boolean {
    return line.trim().startsWith(commentPrefix);
  }

  /**
   * 移除行内注释
   */
  static removeInlineComment(line: string, commentPrefix: string = '//'): string {
    const index = line.indexOf(commentPrefix);
    return index === -1 ? line : line.slice(0, index).trimEnd();
  }

  /**
   * 获取文本的 MIME 类型（基于文件扩展名）
   */
  static getMimeType(extname: string): string {
    const mimeMap: Record<string, string> = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.ts': 'application/typescript',
      '.json': 'application/json',
      '.ux': 'text/plain'
    };
    return mimeMap[extname.toLowerCase()] || 'text/plain';
  }
}