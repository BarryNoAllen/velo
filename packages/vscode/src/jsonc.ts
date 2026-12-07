/** 去掉 JSON 注释与尾逗号，兼容带注释的配置文件 */
export function normalizeJson(text: string): string {
	let result = '';
	let inString = false;
	let i = 0;
	while (i < text.length) {
		const char = text[i];
		if (inString) {
			result += char;
			if (char === '\\') {
				result += text[i + 1] ?? '';
				i += 2;
				continue;
			}
			if (char === '"') {
				inString = false;
			}
			i++;
			continue;
		}
		if (char === '"') {
			inString = true;
			result += char;
			i++;
			continue;
		}
		if (char === '/' && text[i + 1] === '/') {
			while (i < text.length && text[i] !== '\n') {
				i++;
			}
			continue;
		}
		if (char === '/' && text[i + 1] === '*') {
			i += 2;
			while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) {
				i++;
			}
			i += 2;
			continue;
		}
		result += char;
		i++;
	}
	return result.replace(/,\s*([}\]])/g, '$1');
}
