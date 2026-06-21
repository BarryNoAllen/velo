import { Position, Range } from 'vscode-languageserver/node';

/**
 * 位置工具类
 * 提供 Position 和 Range 相关的计算与转换能力
 */
export class PositionUtils {
  /**
   * 判断一个位置是否在指定范围内（包含边界）
   */
  static isInRange(position: Position, range: Range): boolean {
    return (
      PositionUtils.isAfterOrEqual(position, range.start) &&
      PositionUtils.isBeforeOrEqual(position, range.end)
    );
  }

  /**
   * 判断位置 a 是否在位置 b 之后或相等
   */
  static isAfterOrEqual(a: Position, b: Position): boolean {
    if (a.line > b.line) return true;
    if (a.line < b.line) return false;
    return a.character >= b.character;
  }

  /**
   * 判断位置 a 是否在位置 b 之前或相等
   */
  static isBeforeOrEqual(a: Position, b: Position): boolean {
    if (a.line < b.line) return true;
    if (a.line > b.line) return false;
    return a.character <= b.character;
  }

  /**
   * 判断两个位置是否相等
   */
  static isEqual(a: Position, b: Position): boolean {
    return a.line === b.line && a.character === b.character;
  }

  /**
   * 计算两个位置之间的距离（字符数）
   * 注意：仅当两位置在同一行时结果准确
   */
  static distance(a: Position, b: Position): number {
    if (a.line !== b.line) {
      return Math.abs(a.line - b.line);
    }
    return Math.abs(a.character - b.character);
  }

  /**
   * 将偏移量转换为 Position
   */
  static offsetToPosition(content: string, offset: number): Position {
    const textBeforeOffset = content.substring(0, offset);
    const lines = textBeforeOffset.split('\n');
    const line = lines.length - 1;
    const character = lines[lines.length - 1].length;
    return { line, character };
  }

  /**
   * 将 Position 转换为偏移量
   */
  static positionToOffset(content: string, position: Position): number {
    const lines = content.split('\n');
    let offset = 0;
    for (let i = 0; i < position.line; i++) {
      offset += lines[i].length + 1; // +1 for newline
    }
    offset += position.character;
    return offset;
  }

  /**
   * 获取某行的范围
   */
  static getLineRange(lineNumber: number, lineLength: number): Range {
    return {
      start: { line: lineNumber, character: 0 },
      end: { line: lineNumber, character: lineLength }
    };
  }

  /**
   * 合并多个范围为一个最小包围范围
   */
  static unionRanges(ranges: Range[]): Range | null {
    if (ranges.length === 0) return null;
    if (ranges.length === 1) return ranges[0];

    let start = ranges[0].start;
    let end = ranges[0].end;

    ranges.forEach(range => {
      if (PositionUtils.isBefore(range.start, start)) {
        start = range.start;
      }
      if (PositionUtils.isAfter(range.end, end)) {
        end = range.end;
      }
    });

    return { start, end };
  }

  /**
   * 判断位置 a 是否在位置 b 之前
   */
  static isBefore(a: Position, b: Position): boolean {
    if (a.line < b.line) return true;
    if (a.line > b.line) return false;
    return a.character < b.character;
  }

  /**
   * 判断位置 a 是否在位置 b 之后
   */
  static isAfter(a: Position, b: Position): boolean {
    if (a.line > b.line) return true;
    if (a.line < b.line) return false;
    return a.character > b.character;
  }

  /**
   * 创建一个 Position 实例
   */
  static create(line: number, character: number): Position {
    return { line, character };
  }

  /**
   * 创建一个 Range 实例
   */
  static createRange(startLine: number, startChar: number, endLine: number, endChar: number): Range {
    return {
      start: { line: startLine, character: startChar },
      end: { line: endLine, character: endChar }
    };
  }
}