import type { CodeInformation, CodeMapping, IScriptSnapshot, VirtualCode } from '@volar/language-core';
import { parseUxBlocks, type UxBlock } from './parse';
import { injectThisType } from './scriptTypeInjection';

export const LANGUAGE_ID = 'quickapp';

/** 嵌入代码上开放的语言特性能力 */
const CODE_INFORMATION: CodeInformation = {
	verification: true,
	completion: true,
	semantic: true,
	navigation: true,
	structure: true,
	format: true,
};

/**
 * `.ux` 文件的根虚拟代码，持有完整源文件快照，
 * 并把 template / style / script 拆分为内嵌虚拟代码。
 */
export class UxVirtualCode implements VirtualCode {
	id = 'root';
	languageId = LANGUAGE_ID;
	snapshot: IScriptSnapshot;
	mappings: CodeMapping[] = [];
	embeddedCodes: VirtualCode[] = [];

	constructor(snapshot: IScriptSnapshot) {
		this.snapshot = snapshot;
		const text = snapshot.getText(0, snapshot.getLength());
		const length = text.length;

		if (length > 0) {
			// 根虚拟代码与源文件一一对应，供结构类特性（如折叠、格式化）使用；
			// verification 用于让插件能在根文档上产出诊断（如 `<style>` 起始标签检查），
			// completion 用于 `<style>` / `<script>` 起始标签的属性补全
			this.mappings.push({
				sourceOffsets: [0],
				generatedOffsets: [0],
				lengths: [length],
				data: { verification: true, completion: true },
			});
		}

		const blockCounters = new Map<string, number>();
		for (const block of parseUxBlocks(text)) {
			const index = blockCounters.get(block.tag) ?? 0;
			blockCounters.set(block.tag, index + 1);
			const code = createEmbeddedCode(block, text, index);
			if (code) {
				this.embeddedCodes.push(code);
			}
		}
	}
}

function createEmbeddedCode(block: UxBlock, text: string, index: number): VirtualCode | undefined {
	const content = text.slice(block.contentStart, block.contentEnd);
	const { languageId, extension } = getBlockLanguage(block);

	// 空区块没有可映射内容，交给常规区块语言服务也没有意义
	if (content.length === 0) {
		if (block.tag === 'script') {
			// 空的 script 仍然需要存在，否则 TypeScript 无法为该文件提供服务
			return {
				id: `script_${index}`,
				languageId,
				snapshot: createSnapshot(''),
				mappings: [],
			};
		}
		return undefined;
	}

	// TypeScript 脚本注入 `this` 类型，让 data / props 字段参与类型检查。
	// 注入文本没有对应源码，需要把映射拆成两段，保证用户代码偏移仍能正确回溯。
	if (languageId === 'typescript') {
		const injection = injectThisType(content);
		if (injection) {
			const tailLength = content.length - injection.insertAt;
			const mappings: CodeMapping[] = [
				{
					sourceOffsets: [block.contentStart],
					generatedOffsets: [0],
					lengths: [injection.insertAt],
					data: CODE_INFORMATION,
				},
			];
			if (tailLength > 0) {
				mappings.push({
					sourceOffsets: [block.contentStart + injection.insertAt],
					generatedOffsets: [injection.insertAt + injection.insertedLength],
					lengths: [tailLength],
					data: CODE_INFORMATION,
				});
			}
			return {
				id: `${extension}_${index}`,
				languageId,
				snapshot: createSnapshot(injection.text),
				mappings,
			};
		}
	}

	return {
		id: `${extension}_${index}`, 
		languageId,
		snapshot: createSnapshot(content),
		mappings: [
			{
				sourceOffsets: [block.contentStart],
				generatedOffsets: [0],
				lengths: [content.length],
				data: CODE_INFORMATION,
			},
		],
	};
}

function getBlockLanguage(block: UxBlock): { languageId: string; extension: string } {
	switch (block.tag) {
		case 'template':
			return { languageId: 'html', extension: 'template' };
		case 'style': {
			// 样式区块支持 less / scss / sass / stylus 预处理器
			const lang = block.lang?.toLowerCase();
			if (lang === 'less') {
				return { languageId: 'less', extension: 'style' };
			}
			if (lang === 'scss' || lang === 'sass') {
				return { languageId: lang, extension: 'style' };
			}
			if (lang === 'styl' || lang === 'stylus') {
				return { languageId: 'stylus', extension: 'style' };
			}
			return { languageId: 'css', extension: 'style' };
		}
		case 'script': {
			const lang = block.lang?.toLowerCase();
			if (lang === 'ts' || lang === 'typescript') {
				return { languageId: 'typescript', extension: 'script' };
			}
			return { languageId: 'javascript', extension: 'script' };
		}
	}
}

function createSnapshot(text: string): IScriptSnapshot {
	return {
		getText: (start, end) => text.slice(start, end),
		getLength: () => text.length,
		getChangeRange: () => undefined,
	};
}
