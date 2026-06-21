const esbuild = require('esbuild');

// 打包客户端
esbuild.build({
  entryPoints: ['src/main.ts'],
  bundle: true,
  outfile: 'out/main.js',
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  minify: process.argv.includes('--minify'),
}).catch(() => process.exit(1));

// 打包服务端
esbuild.build({
  entryPoints: ['src/server/index.ts'],
  bundle: true,
  outfile: 'out/server/index.js',
  external: [],
  format: 'cjs',
  platform: 'node',
  target: 'node18',
  sourcemap: true,
  minify: process.argv.includes('--minify'),
}).catch(() => process.exit(1));
