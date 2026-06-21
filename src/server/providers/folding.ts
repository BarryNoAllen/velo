import {
  Connection,
  TextDocuments,
  FoldingRangeParams,
  FoldingRange,
  FoldingRangeKind
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { UxParser, UxBlock } from '../parser/ux-parser';

const parser = new UxParser();

/**
 * 为 .ux 文件提供代码折叠能力
 * 支持折叠 template、style、script 三大区块
 */
export function setupFolding(connection: Connection, documents: TextDocuments<TextDocument>) {
  connection.onFoldingRanges((params: FoldingRangeParams): FoldingRange[] => {
    try {
      const document = documents.get(params.textDocument.uri);
      if (!document) return [];

      const content = document.getText();
      const blocks = parser.parse(content);

      const ranges: FoldingRange[] = [];

      // 为每个区块生成折叠范围
      blocks.forEach(block => {
        const foldingRange = createFoldingRangeForBlock(block, document);
        if (foldingRange) {
          ranges.push(foldingRange);
        }
      });

      // 额外支持：折叠 template 内的条件渲染块（如 if/for）
      if (blocks.some(b => b.type === 'template')) {
        ranges.push(...extractTemplateFoldingRanges(blocks, document));
      }

      return ranges;
    } catch (error) {
      connection.console.error(`Folding error: ${error}`);
      return [];
    }
  });
}

/**
 * 为单个区块创建折叠范围
 */
function createFoldingRangeForBlock(block: UxBlock, document: TextDocument): FoldingRange | null {
  const startLine = block.range.start.line;
  const endLine = block.range.end.line;

  // 只有当区块内容超过一行时才提供折叠
  if (endLine - startLine < 2) {
    return null;
  }

  let kind: FoldingRangeKind | undefined;
  switch (block.type) {
    case 'template':
      kind = FoldingRangeKind.Region;
      break;
    case 'style':
      kind = FoldingRangeKind.Region;
      break;
    case 'script':
      kind = FoldingRangeKind.Region;
      break;
  }

  return {
    startLine,
    endLine,
    kind,
    collapsedText: `<${block.type}>...</${block.type}>`
  };
}

/**
 * 从 template 区块中提取额外的折叠范围
 * 例如：if/elif/else 块、for 循环块、自定义组件等
 */
function extractTemplateFoldingRanges(blocks: UxBlock[], document: TextDocument): FoldingRange[] {
  const ranges: FoldingRange[] = [];
  const templateBlock = blocks.find(b => b.type === 'template');
  if (!templateBlock) return ranges;

  const content = templateBlock.content;
  const lines = content.split('\n');
  const baseLine = templateBlock.range.start.line;

  // 匹配快应用的条件渲染指令：if / elif / else
  const ifRegex = /if=["'][^"']*["']/;
  const forRegex = /for=["'][^"']*["']/;
  const stack: { line: number; indent: number }[] = [];

  lines.forEach((line, index) => {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('</')) return;

    // 计算缩进层级
    const indent = line.match(/^\s*/)?.[0].length ?? 0;

    // 匹配开始标签且包含 if/for 指令
    if (trimmedLine.startsWith('<') && !trimmedLine.startsWith('</')) {
      if (ifRegex.test(trimmedLine) || forRegex.test(trimmedLine)) {
        stack.push({ line: baseLine + index, indent });
      }
    }

    // 匹配结束标签，弹出栈并生成折叠范围
    if (trimmedLine.startsWith('</')) {
      const matchingStart = stack[stack.length - 1];
      if (matchingStart && indent <= matchingStart.indent) {
        const endLine = baseLine + index;
        if (endLine - matchingStart.line >= 2) {
          ranges.push({
            startLine: matchingStart.line,
            endLine,
            kind: FoldingRangeKind.Region
          });
        }
        stack.pop();
      }
    }
  });

  return ranges;
}