export interface UxBlock {
  type: 'template' | 'style' | 'script';
  content: string;
  range: {
    start: { line: number; column: number };
    end: { line: number; column: number };
  };
}

export class UxParser {
  /**
   * 解析 .ux 文件，提取三个区块
   */
  parse(content: string): UxBlock[] {
    const blocks: UxBlock[] = [];
    const blockTypes: Array<'template' | 'style' | 'script'> = ['template', 'style', 'script'];

    for (const type of blockTypes) {
      // 匹配开始标签，支持属性如 lang="ts"
      const openTag = new RegExp(`<${type}(\\s[^>]*)?>`, 'i');
      const closeTag = new RegExp(`</${type}>`, 'i');
      
      const openMatch = openTag.exec(content);
      if (!openMatch) continue;
      
      // 从开始标签结束位置之后查找闭合标签
      const afterOpenTag = openMatch.index + openMatch[0].length;
      const closeMatch = closeTag.exec(content.slice(afterOpenTag));
      if (!closeMatch) continue;

      const contentStart = afterOpenTag;
      const contentEnd = afterOpenTag + closeMatch.index;

      blocks.push({
        type,
        content: content.slice(contentStart, contentEnd),
        range: {
          start: this.offsetToPosition(content, contentStart),
          end: this.offsetToPosition(content, contentEnd)
        }
      });
    }

    return blocks;
  }

  /**
   * 根据光标位置，判断在哪个区块内
   */
  findBlockAtPosition(content: string, line: number, column: number): UxBlock | null {
    const blocks = this.parse(content);
    for (const block of blocks) {
      const { start, end } = block.range;
      if (
        (line > start.line && line < end.line) ||
        (line === start.line && column >= start.column) ||
        (line === end.line && column <= end.column)
      ) {
        return block;
      }
    }
    return null;
  }

  private offsetToPosition(text: string, offset: number): { line: number; column: number } {
    let line = 0;
    let lastNewline = -1;
    for (let i = 0; i < offset; i++) {
      if (text[i] === '\n') {
        line++;
        lastNewline = i;
      }
    }
    return { line, column: offset - lastNewline - 1 };
  }
}