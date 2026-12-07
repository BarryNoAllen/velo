import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// 输出文件名跟随 package.json 的版本号，避免升版后仍生成旧名字的 VSIX
const packageJsonPath = fileURLToPath(new URL('../package.json', import.meta.url));
const { version } = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const out = `velo-quickapp-${version}.vsix`;

execFileSync(
	'vsce',
	['package', '--no-dependencies', '--allow-missing-repository', '--out', out],
	{ cwd: fileURLToPath(new URL('..', import.meta.url)), stdio: 'inherit', shell: true }
);
