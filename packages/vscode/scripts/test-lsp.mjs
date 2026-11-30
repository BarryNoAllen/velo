import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = resolve(packageDir, '../..');
const require = createRequire(import.meta.url);
const tsdk = dirname(require.resolve('typescript', { paths: [repoRoot] }));
const fixtureRoot = mkdtempSync(join(tmpdir(), 'velo-lsp-regression-'));
const documents = new Map();
const failures = [];

function fixture(name, text) {
	const filePath = join(fixtureRoot, name);
	mkdirSync(dirname(filePath), { recursive: true });
	writeFileSync(filePath, text);
	const uri = pathToFileURL(filePath).toString();
	documents.set(uri, text);
	return uri;
}

function positionAt(uri, marker, delta = 0) {
	const text = documents.get(uri);
	if (!text) {
		throw new Error(`Document not found: ${uri}`);
	}
	const index = text.indexOf(marker);
	if (index < 0) {
		throw new Error(`Marker not found: ${marker}`);
	}
	const offset = index + delta;
	const before = text.slice(0, offset).split('\n');
	return { line: before.length - 1, character: before[before.length - 1].length };
}

function check(name, condition, detail = '') {
	console.log(`${condition ? 'PASS' : 'FAIL'} ${name}${!condition && detail ? ` :: ${detail}` : ''}`);
	if (!condition) {
		failures.push(name);
	}
}

function itemLabels(items) {
	return items.map(item => String(item.label));
}

function collectSymbolNames(items, names = []) {
	for (const item of items ?? []) {
		names.push(String(item.name));
		collectSymbolNames(item.children, names);
	}
	return names;
}

function checkLabels(name, items, expected) {
	const labels = itemLabels(items);
	check(name, expected.every(label => labels.includes(label)), JSON.stringify(labels.filter(label => /^[$a-z]/i.test(label)).slice(0, 80)));
}

class LspClient {
	constructor() {
		this.child = spawn(process.execPath, [join(packageDir, 'dist/server.js'), '--stdio'], {
			stdio: ['pipe', 'pipe', 'pipe'],
		});
		this.buffer = Buffer.alloc(0);
		this.pending = new Map();
		this.nextId = 1;
		this.stderr = '';
		// workspace/configuration 的返回值，用于模拟客户端侧 velo.diagnostics 配置
		this.configuration = null;
		this.child.stderr.on('data', chunk => {
			this.stderr += chunk.toString();
		});
		this.child.stdout.on('data', chunk => this.receive(chunk));
	}

	receive(chunk) {
		this.buffer = Buffer.concat([this.buffer, chunk]);
		while (true) {
			const headerEnd = this.buffer.indexOf('\r\n\r\n');
			if (headerEnd < 0) {
				return;
			}
			const match = /Content-Length: (\d+)/i.exec(this.buffer.slice(0, headerEnd).toString());
			if (!match) {
				throw new Error('Invalid LSP response header');
			}
			const bodyStart = headerEnd + 4;
			const length = Number(match[1]);
			if (this.buffer.length < bodyStart + length) {
				return;
			}
			const message = JSON.parse(this.buffer.slice(bodyStart, bodyStart + length).toString());
			this.buffer = this.buffer.slice(bodyStart + length);
			if (message.id !== undefined && message.method) {
				const result = message.method === 'workspace/configuration'
					? message.params.items.map(() => this.configuration)
					: null;
				this.send({ id: message.id, result });
				continue;
			}
			const pending = this.pending.get(message.id);
			if (pending) {
				this.pending.delete(message.id);
				pending(message);
			}
		}
	}

	send(message) {
		const body = JSON.stringify({ jsonrpc: '2.0', ...message });
		this.child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
	}

	request(method, params) {
		const id = this.nextId++;
		return new Promise((resolveRequest, reject) => {
			const timer = setTimeout(() => {
				this.pending.delete(id);
				reject(new Error(`Timeout: ${method}\n${this.stderr}`));
			}, 30000);
			this.pending.set(id, message => {
				clearTimeout(timer);
				if (message.error) {
					reject(new Error(`${method}: ${JSON.stringify(message.error)}`));
				} else {
					resolveRequest(message.result);
				}
			});
			this.send({ id, method, params });
		});
	}

	async initialize() {
		const rootUri = pathToFileURL(fixtureRoot).toString();
		const result = await this.request('initialize', {
			processId: process.pid,
			rootUri,
			workspaceFolders: [{ uri: rootUri, name: 'velo-lsp-regression' }],
			capabilities: {
				workspace: { workspaceFolders: true },
				textDocument: {
					completion: { completionItem: { snippetSupport: true } },
					hover: { contentFormat: ['markdown', 'plaintext'] },
					definition: { linkSupport: true },
				},
			},
			initializationOptions: { typescript: { tsdk } },
		});
		this.capabilities = result?.capabilities;
		this.send({ method: 'initialized', params: {} });
	}

	open(uri) {
		this.send({
			method: 'textDocument/didOpen',
			params: { textDocument: { uri, languageId: 'quickapp', version: 1, text: documents.get(uri) } },
		});
	}

	/** 更新 workspace/configuration 返回值并通知服务端配置变化 */
	updateConfiguration(configuration) {
		this.configuration = configuration;
		this.send({ method: 'workspace/didChangeConfiguration', params: { settings: {} } });
	}

	async completion(uri, marker, delta = 0) {
		const result = await this.request('textDocument/completion', {
			textDocument: { uri },
			position: positionAt(uri, marker, delta),
			context: { triggerKind: 1 },
		});
		return result?.items ?? result ?? [];
	}

	async diagnostics(uri) {
		const result = await this.request('textDocument/diagnostic', { textDocument: { uri } });
		return result?.items ?? [];
	}

	async dispose() {
		if (this.child.exitCode !== null || this.child.signalCode !== null) {
			return;
		}
		await new Promise(resolveExit => {
			const timer = setTimeout(resolveExit, 2000);
			this.child.once('exit', () => {
				clearTimeout(timer);
				resolveExit();
			});
			this.child.kill();
		});
	}
}

const appText = [
	'<script>',
	'export default {',
	'  directives: {',
	'    globalTrack: {',
	'      mounted() {}',
	'    }',
	'  },',
	'  /*APP_LIFECYCLE*/',
	'};',
	'</script>',
].join('\n');
const appUri = fixture('app.ux', appText);

const childText = [
	'<template>',
	'  <div>',
	'    <slot></slot>',
	'    <slot name="header"></slot>',
	'    <text onclick="send">Child</text>',
	'  </div>',
	'</template>',
	'<script>',
	'export default {',
	'  props: {',
	'    title: { required: true, default: "" },',
	'    subtitle: { default: "" }',
	'  },',
	'  public: { childValue: "" },',
	'  protected: { childProtected: "" },',
	'  methods: {',
	'    focusChild() {},',
	'    send() { this.$emit("changed", { value: 1 }); }',
	'  }',
	'};',
	'</script>',
].join('\n');
fixture('child.ux', childText);

const pageText = [
	'<template>',
	'  <import name="child-card" src="../child.ux"></import>',
	'  <div>',
	'    <child-card id="custom1" title="Welcome" onchanged="onChanged"></child-card>',
	'    <child-card id="customWithoutTitle"></child-card>',
	'    <child-card title="Prefix" on/*EVENT*/></child-card>',
	'    <child-card title="Prefix" @/*AT_EVENT*/></child-card>',
	'    <text dir:/*GLOBAL_DIRECTIVE*/></text>',
	'    <marquee id="native1"></marquee>',
	'    <component is=""></component>',
	'    <component is="child-card"></component>',
	'    <component is="div"></component>',
	'    <component is="unknown-card"></component>',
	'    <component is="{{ currentComponent }}"></component>',
	'    <input model:value="{{ title }}"></input>',
	'    <input model:value="title"></input>',
	'    <input model:value="prefix {{ title }}"></input>',
	'    <input model:value=""></input>',
	'    <child-card title="Slots">',
	'      <div slot=""></div>',
	'      <div slot="header"></div>',
	'      <div slot="missing"></div>',
	'      <div slot="{{ slotName }}"></div>',
	'      <div><text slot="nestedUnknown"></text></div>',
	'    </child-card>',
	'  </div>',
	'</template>',
	'<script>',
	"import router from '@system.router';",
	"import prompt from '@system.prompt';",
	"const fetchModule = require('@system.fetch');",
	"const promptRequire = require('@system.prompt');",
	'export default {',
	'  data: { currentComponent: "child-card", title: "", slotName: "header" },',
	'  computed: {},',
	'  onReady() {',
	'    this.$page.setTitleBar({ /*PAGE_ARG*/ });',
	'    this.$element("native1").getBoundingClientRect({ /*ELEMENT_ARG*/ });',
	'    this.$element("native1").getBoundingClientRect({ fa/*FAIL_PREFIX*/ });',
	'    this.$element("native1").getBoundingClientRect({ success(res) { fa/*FAIL_IN_CALLBACK*/ } });',
	"    this.$element('/*ELEMENT_ID*/');",
	'    this.$element("native1")./*NATIVE_MEMBER*/',
	'    this.$element("custom1")./*CUSTOM_ELEMENT_MEMBER*/',
	"    this.$child('/*CHILD_ID*/');",
	'    this.$child("custom1")./*CHILD_MEMBER*/',
	'    router./*ROUTER_MEMBER*/',
	'    router.push({ /*ROUTER_ARG*/ });',
	'    fetchModule.fetch({ /*FETCH_ARG*/ });',
	'    prompt.showToast({ message: "Ready" });',
	'  },',
	'  onChanged() {}',
	'};',
	'</script>',
].join('\n');
const pageUri = fixture('pages/page.ux', pageText);
const sectionsUri = fixture('sections.ux', [
	'<template><div></div></template>',
	'<script>',
	'export default {',
	'  com/*COMPUTED*/',
	'  onSh/*LIFECYCLE*/',
	'};',
	'</script>',
].join('\n'));
const expressionsUri = fixture('expressions.ux', [
	'<template>',
	'  <div>',
	'    <text>{{ user./*USER_MEMBER*/ }}</text>',
	'    <text>{{ user.address./*NESTED_MEMBER*/ }}</text>',
	'    <text>{{ users[0]./*ARRAY_MEMBER*/ }}</text>',
	'    <text>{{ users.slice(0)[0]./*SLICE_MEMBER*/ }}</text>',
	'    <text>{{ getUser()./*METHOD_MEMBER*/ }}</text>',
	'    <text>{{ userFromComputed./*COMPUTED_MEMBER*/ }}</text>',
	'    <text>{{ title./*STRING_MEMBER*/ }}</text>',
	'    <text>{{ user.name }}</text>',
	'    <text>{{ user["name"] }}</text>',
	'    <text>{{ users.slice(0)[0].name }}</text>',
	'    <text>{{ user.missingMember }}</text>',
	'    <text>{{ dynamicValue.anyMember }}</text>',
	'  </div>',
	'</template>',
	'<script>',
	'export default {',
	'  data: {',
	'    user: { name: "Ada", address: { city: "Shanghai" } },',
	'    users: [{ name: "Ada", profile: { active: true } }],',
	'    title: "Hello",',
	'    dynamicValue: this.getUser()',
	'  },',
	'  computed: {',
	'    userFromComputed() { return { label: "ok" }; }',
	'  },',
	'  methods: {',
	'    getUser() { return { name: "Method", score: 1 }; }',
	'  }',
	'};',
	'</script>',
].join('\n'));
const stylesUri = fixture('styles.ux', [
	'<template>',
	'  <div>',
	'    <list class="list"></list>',
	'    <text class="label">Label</text>',
	'  </div>',
	'</template>',
	'<style>',
	'.list { /*LIST_PROPERTY*/ }',
	'.label { flex-direction: row; /*TEXT_PROPERTY*/ }',
	'.label { flex-direction: row; text-align: /*TEXT_ALIGN*/ }',
	'.unmatched { /*COMMON_PROPERTY*/ }',
	'</style>',
].join('\n'));
// script 侧诊断探针：重复声明、缺失逗号与未定义成员访问
const probeUri = fixture('probe.ux', [
	'<template><div><text id="native1"></text></div></template>',
	'<script>',
	'export default {',
	'  data: { title: "x", user: { name: "" } },',
	'  data: { dup: 1 },',
	'  props: ["label"],',
	'  methods: {',
	'    foo() {},',
	'    foo() {},',
	'    bar() {',
	'      this.notDefinedField;',
	'      this.notDefinedMethod();',
	'      this.title;',
	'      this.foo();',
	'      this.$element("native1").notExistMethod();',
	'      this.$page.notExist();',
	'    }',
	'    baz() {}',
	'  }',
	'};',
	'</script>',
].join('\n'));

// 模板事件处理器诊断探针
const eventsUri = fixture('events.ux', [
	'<template>',
	'  <div>',
	'    <text @click="missingHandler">A</text>',
	'    <text onclick="onReadyHandler">B</text>',
	'    <text @click="knownHandler">C</text>',
	'    <text @click="{{ dynamicHandler }}">D</text>',
	'    <text @click="missingHandler($event)">E</text>',
	'    <text @click.stop="missingHandler">F</text>',
	'  </div>',
	'</template>',
	'<script>',
	'export default {',
	'  onReadyHandler() {},',
	'  methods: {',
	'    knownHandler() {}',
	'  }',
	'};',
	'</script>',
].join('\n'));

// id 校验探针
const idsUri = fixture('ids.ux', [
	'<template>',
	'  <import name="child-card" src="child.ux"></import>',
	'  <div>',
	'    <text id="dup"></text>',
	'    <text id="dup"></text>',
	'    <marquee id="native1"></marquee>',
	'    <child-card id="custom1" title="x"></child-card>',
	'  </div>',
	'</template>',
	'<script>',
	'export default {',
	'  onReady() {',
	'    this.$element("native1");',
	'    this.$element("unknownNative");',
	'    this.$child("custom1");',
	'    this.$child("dup");',
	'    this.$element(dynamicId);',
	'  }',
	'};',
	'</script>',
].join('\n'));

// 低优先级能力探针：事件名、未知选项、模块成员、内联提示与语义高亮
const lowPriorityUri = fixture('low-priority.ux', [
	'<template>',
	'  <div>',
	'    <text @foo="onFoo">A</text>',
	'    <text @click="onFoo">B</text>',
	'    <text onclick="onFoo">C</text>',
	'    <marquee id="native1"></marquee>',
	'  </div>',
	'</template>',
	'<script>',
	"import router from '@system.router';",
	"import bad from '@system.foo';",
	'export default {',
	'  datas: {},',
	'  data: { count: 0, label: "" },',
	'  onReady() {',
	'    this.$element("native1").getBoundingClientRect();',
	'  },',
	'  methods: {',
	'    onFoo() {},',
	'    run() {',
	'      router.navigateTo({});',
	'      router.push({});',
	'      this.count = 1;',
	'      this.run();',
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

// class / 样式选择器一致性探针：静态模板
const classStaticUri = fixture('class-static.ux', [
	'<template>',
	'  <div class="box">',
	'    <text class="label">T</text>',
	'  </div>',
	'</template>',
	'<style>',
	'.box { width: 100px; }',
	'.label { color: red; }',
	'.unused { height: 10px; }',
	'</style>',
].join('\n'));

// class / 样式选择器一致性探针：未知类名与导入组件
const classUnknownUri = fixture('class-unknown.ux', [
	'<template>',
	'  <import name="child-card" src="child.ux"></import>',
	'  <div class="box">',
	'    <text class="missing">T</text>',
	'    <child-card title="x" class="external"></child-card>',
	'  </div>',
	'</template>',
	'<style>',
	'.box { width: 100px; }',
	'</style>',
].join('\n'));

// class / 样式选择器一致性探针：动态 class 抑制反向检查
const classDynamicUri = fixture('class-dynamic.ux', [
	'<template>',
	'  <div class="{{ cls }}">',
	'    <text class="label">T</text>',
	'  </div>',
	'</template>',
	'<style>',
	'.label { color: red; }',
	'.foo { height: 10px; }',
	'</style>',
].join('\n'));

// 样式选择器补全探针：模板已用 class/id + 已定义选择器
const selectorUri = fixture('selector.ux', [
	'<template>',
	'  <div class="box panel" id="rootId">',
	'    <text class="label">T</text>',
	'  </div>',
	'</template>',
	'<style>',
	'  .box { width: 100px; }',
	'  .',
	'  #',
	'</style>',
].join('\n'));

// 样式选择器反向跳转探针：<style> 选择器 -> 模板使用处
const reverseStyleUri = fixture('reverse-style.ux', [
	'<template>',
	'  <div class="box panel" id="rootId">',
	'    <text class="label">T</text>',
	'  </div>',
	'</template>',
	'<style>',
	'  .box { color: red; }',
	'  #rootId { width: 10px; }',
	'</style>',
].join('\n'));

// CSS 诊断探针：未知属性、非法值、重复属性、重复选择器
const cssDiagnosticUri = fixture('css-diagnostic.ux', [
	'<template>',
	'  <div class="box"></div>',
	'</template>',
	'<style>',
	'  .box { color: red; foo: 1px; color: blue; flex-direction: sideways; }',
	'  .box { height: 10px; }',
	'</style>',
].join('\n'));

// JS 相对导入跳转探针
fixture('helper.js', [
	'export function helper() {',
	'  return 1;',
	'}',
].join('\n'));
const jsImportUri = fixture('js-import.ux', [
	'<script>',
	"import { helper } from './helper';",
	'export default {',
	'  onReady() {',
	'    helper();',
	'  }',
	'};',
	'</script>',
].join('\n'));

// 类型推断与动态 this 探针（JavaScript）
const jsTypesUri = fixture('js-types.ux', [
	'<script>',
	'export default {',
	'  data: { count: 0, label: "" },',
	'  props: { title: { type: String } },',
	'  methods: {',
	'    run() {',
	'      this.count = "text";',
	'      this.label = 1;',
	'      this.title = 2;',
	'      this.cache = 1;',
	'      this.cache = "one";',
	'      this.cache;',
	'      this.count = 3;',
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

// TypeScript 类型注入探针
const typedUri = fixture('typed.ux', [
	'<script lang="ts">',
	'export default {',
	'  data: { a: "aaa" },',
	'  methods: {',
	'    foo() {',
	'      this.a = 1;',
	'      this.cache = "x";',
	'      this.cache;',
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

// $watch 数据字段与处理方法校验探针
const watchUri = fixture('watch.ux', [
	'<script>',
	'export default {',
	'  data: { a: 1 },',
	'  methods: {',
	'    handler() {},',
	'    run() {',
	"      this.$watch('a', 'handler');",
	"      this.$watch('missing', 'handler');",
	"      this.$watch('a', 'missingHandler');",
	"      this.$watch('a', 'notDefined');",
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

// 用户方法签名提示探针
const signatureUri = fixture('signature.ux', [
	'<script>',
	'export default {',
	'  methods: {',
	'    greet(name, count) {},',
	'    run() {',
	'      this.greet("a", /*SIGNATURE*/);',
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

// 诊断开关刷新探针：脚本侧 $watch 诊断
const configUri = fixture('config.ux', [
	'<script>',
	'export default {',
	'  data: { a: 1 },',
	'  methods: {',
	'    handler() {},',
	'    run() {',
	"      this.$watch('missing', 'handler');",
	'    }',
	'  }',
	'};',
	'</script>',
].join('\n'));

let client;
try {
	client = new LspClient();
	await client.initialize();
	client.open(appUri);
	client.open(pageUri);
	client.open(sectionsUri);
	client.open(expressionsUri);
	client.open(stylesUri);
	client.open(probeUri);
	client.open(eventsUri);
	client.open(idsUri);
	client.open(classStaticUri);
	client.open(classUnknownUri);
	client.open(classDynamicUri);
	client.open(selectorUri);
	client.open(reverseStyleUri);
	client.open(cssDiagnosticUri);
	client.open(jsImportUri);
	client.open(jsTypesUri);
	client.open(typedUri);
	client.open(watchUri);
	client.open(signatureUri);
	client.open(configUri);
	// TypeScript 项目首次创建需要等待虚拟文档与诊断服务就绪。
	await new Promise(resolveWait => setTimeout(resolveWait, 8000));

	const pageArgs = await client.completion(pageUri, '/*PAGE_ARG*/');
	checkLabels('$page 对象参数补全', pageArgs, ['text', 'textColor', 'backgroundColor', 'backgroundOpacity', 'menu']);

	const elementArgs = await client.completion(pageUri, '/*ELEMENT_ARG*/');
	checkLabels('$element 对象参数与回调补全', elementArgs, ['success', 'fail', 'complete']);
	const success = elementArgs.find(item => item.label === 'success' && /^0_/.test(item.sortText ?? ''));
	const fail = elementArgs.find(item => item.label === 'fail' && /^0_/.test(item.sortText ?? ''));
	check('success 使用箭头函数片段', success?.textEdit?.newText === 'success: (res) => {\n\t$0\n},', JSON.stringify(success?.textEdit));
	check('fail 使用双参数箭头函数片段', fail?.textEdit?.newText === 'fail: (msg, code) => {\n\t$0\n},', JSON.stringify(fail?.textEdit));
	const failPrefix = await client.completion(pageUri, '/*FAIL_PREFIX*/');
	checkLabels('输入 fa 可补全 fail', failPrefix, ['fail']);
	const failInCallback = await client.completion(pageUri, '/*FAIL_IN_CALLBACK*/');
	check('回调函数体内不误提示对象参数', !itemLabels(failInCallback).includes('fail'));

	const elementIds = await client.completion(pageUri, '/*ELEMENT_ID*/');
	check('$element 保留原生组件 id', itemLabels(elementIds).includes('native1'), JSON.stringify(itemLabels(elementIds)));
	check('$element 排除自定义组件 id', !itemLabels(elementIds).includes('custom1'), JSON.stringify(itemLabels(elementIds)));
	const nativeMembers = await client.completion(pageUri, '/*NATIVE_MEMBER*/');
	checkLabels('$element 原生组件成员', nativeMembers, ['getBoundingClientRect']);
	const customElementMembers = await client.completion(pageUri, '/*CUSTOM_ELEMENT_MEMBER*/');
	const quickCustomElementMembers = customElementMembers.filter(item => /^0_/.test(item.sortText ?? ''));
	check('$element 不为自定义组件提供 DOM 成员', !itemLabels(quickCustomElementMembers).includes('getBoundingClientRect'));

	const childIds = await client.completion(pageUri, '/*CHILD_ID*/');
	checkLabels('$child 自定义组件 id', childIds, ['custom1', 'customWithoutTitle']);
	check('$child 排除原生组件 id', !itemLabels(childIds).includes('native1'), JSON.stringify(itemLabels(childIds)));
	const childMembers = await client.completion(pageUri, '/*CHILD_MEMBER*/');
	checkLabels('$child 跨文件实例成员', childMembers, ['focusChild', 'childValue', 'childProtected']);

	const events = await client.completion(pageUri, '/*EVENT*/');
	checkLabels('自定义组件 on 事件补全', events, ['onchanged']);
	const atEvents = await client.completion(pageUri, '/*AT_EVENT*/');
	checkLabels('自定义组件 @ 事件补全', atEvents, ['@changed']);
	const eventHover = await client.request('textDocument/hover', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'onchanged="onChanged"', 2),
	});
	check('自定义组件事件 hover', JSON.stringify(eventHover?.contents ?? '').includes('$emit'), JSON.stringify(eventHover));
	const eventDefinitions = await client.request('textDocument/definition', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'onchanged="onChanged"', 2),
	});
	check('自定义组件事件定义跳转', eventDefinitions?.some(link => (link.targetUri ?? link.uri ?? '').endsWith('/child.ux')), JSON.stringify(eventDefinitions));
	const globalDirectives = await client.completion(pageUri, '/*GLOBAL_DIRECTIVE*/');
	checkLabels('app.ux 全局指令补全', globalDirectives, ['globalTrack']);
	const dynamicComponents = await client.completion(pageUri, '<component is=""></component>', '<component is="'.length);
	checkLabels('动态组件 is 补全', dynamicComponents, ['child-card', 'div']);
	const slots = await client.completion(pageUri, '<div slot=""></div>', '<div slot="'.length);
	checkLabels('自定义组件插槽名补全', slots, ['header']);
	check('不虚构 default 插槽补全项', !itemLabels(slots).includes('default'));
	const slotHover = await client.request('textDocument/hover', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'slot="header"', 'slot="'.length),
	});
	check('插槽名 hover', JSON.stringify(slotHover?.contents ?? '').includes('header'), JSON.stringify(slotHover));
	const slotDefinitions = await client.request('textDocument/definition', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'slot="header"', 'slot="'.length),
	});
	check('插槽名定义跳转', slotDefinitions?.some(link => (link.targetUri ?? link.uri ?? '').endsWith('/child.ux')), JSON.stringify(slotDefinitions));

	const modulePaths = await client.completion(pageUri, '@system.router', '@system.'.length);
	checkLabels('@system 模块路径补全', modulePaths, ['@system.router', '@system.prompt', '@system.fetch']);
	const requirePaths = await client.completion(pageUri, "require('@system.prompt')", "require('@system.".length);
	checkLabels('require 模块路径补全', requirePaths, ['@system.prompt', '@system.storage']);
	const routerMembers = await client.completion(pageUri, '/*ROUTER_MEMBER*/');
	checkLabels('模块成员补全', routerMembers, ['push', 'replace', 'back', 'getState']);
	const routerArgs = await client.completion(pageUri, '/*ROUTER_ARG*/');
	checkLabels('模块对象参数补全', routerArgs, ['uri', 'params']);
	const fetchArgs = await client.completion(pageUri, '/*FETCH_ARG*/');
	checkLabels('require 别名参数与回调', fetchArgs, ['url', 'success', 'fail', 'complete']);
	const fetchSuccess = fetchArgs.find(item => item.label === 'success' && /^0_/.test(item.sortText ?? ''));
	check('模块回调使用箭头函数片段', fetchSuccess?.textEdit?.newText === 'success: (res) => {\n\t$0\n},', JSON.stringify(fetchSuccess?.textEdit));

	const routerHover = await client.request('textDocument/hover', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'router.push', 'router.'.length),
	});
	check('模块方法 hover', JSON.stringify(routerHover?.contents ?? '').includes('跳转到应用内的某个页面'), JSON.stringify(routerHover));
	const fetchHover = await client.request('textDocument/hover', {
		textDocument: { uri: pageUri },
		position: positionAt(pageUri, 'fetchModule.fetch', 'fetchModule.'.length),
	});
	check('模块 Promise 说明', JSON.stringify(fetchHover?.contents ?? '').includes('Promise'), JSON.stringify(fetchHover));

	const computedItems = await client.completion(sectionsUri, '/*COMPUTED*/');
	checkLabels('组件顶层 computed 补全', computedItems, ['computed']);
	const lifecycleItems = await client.completion(sectionsUri, '/*LIFECYCLE*/');
	checkLabels('页面生命周期补全', lifecycleItems, ['onShow']);

	const appLifecycleItems = await client.completion(appUri, '/*APP_LIFECYCLE*/');
	checkLabels('app.ux 应用生命周期补全', appLifecycleItems, ['onCreate', 'onShow', 'onExit']);
	check(
		'app.ux 不提示页面专属生命周期',
		!itemLabels(appLifecycleItems).includes('onInit'),
		JSON.stringify(itemLabels(appLifecycleItems))
	);

	const objectMembers = await client.completion(expressionsUri, '/*USER_MEMBER*/');
	checkLabels('模板对象成员补全', objectMembers, ['name', 'address']);
	check('对象成员不混入其他根字段', !itemLabels(objectMembers).includes('title'));
	const nestedMembers = await client.completion(expressionsUri, '/*NESTED_MEMBER*/');
	checkLabels('模板嵌套对象成员补全', nestedMembers, ['city']);
	const arrayMembers = await client.completion(expressionsUri, '/*ARRAY_MEMBER*/');
	checkLabels('模板数组元素成员补全', arrayMembers, ['name', 'profile']);
	const sliceMembers = await client.completion(expressionsUri, '/*SLICE_MEMBER*/');
	checkLabels('数组链式调用后成员补全', sliceMembers, ['name', 'profile']);
	const methodMembers = await client.completion(expressionsUri, '/*METHOD_MEMBER*/');
	checkLabels('方法返回值成员补全', methodMembers, ['name', 'score']);
	const computedMembers = await client.completion(expressionsUri, '/*COMPUTED_MEMBER*/');
	checkLabels('computed 返回值成员补全', computedMembers, ['label']);
	const stringMembers = await client.completion(expressionsUri, '/*STRING_MEMBER*/');
	checkLabels('字符串内建成员补全', stringMembers, ['toUpperCase', 'slice']);
	const memberHover = await client.request('textDocument/hover', {
		textDocument: { uri: expressionsUri },
		position: positionAt(expressionsUri, 'user.name', 'user.'.length),
	});
	check('模板对象成员 hover', JSON.stringify(memberHover?.contents ?? '').includes('**name**'), JSON.stringify(memberHover));
	const expressionDiagnostics = await client.diagnostics(expressionsUri);
	const expressionMessages = expressionDiagnostics.map(diagnostic => diagnostic.message);
	check('确定缺失的对象成员诊断', expressionMessages.includes("Property 'missingMember' is not defined on object 'user'."), JSON.stringify(expressionMessages));
	check('有效深层成员与动态值不误报', !expressionMessages.some(message => /Property '(?:name|city|anyMember)'/.test(message)), JSON.stringify(expressionMessages));

	const listProperties = await client.completion(stylesUri, '/*LIST_PROPERTY*/');
	const listDirection = listProperties.find(item => item.label === 'flex-direction');
	check('list 私有样式默认枚举值优先', listDirection?.textEdit?.newText === 'flex-direction: ${1|column,row,column-reverse,row-reverse|};', JSON.stringify(listDirection?.textEdit));
	const textProperties = await client.completion(stylesUri, '/*TEXT_PROPERTY*/');
	checkLabels('text 私有与公共样式补全', textProperties, ['lines', 'width']);
	check('text 不混入 list 私有样式', !itemLabels(textProperties).includes('columns'), JSON.stringify(itemLabels(textProperties)));
	const textAlignValues = await client.completion(stylesUri, '/*TEXT_ALIGN*/');
	checkLabels('多声明后的当前属性枚举值补全', textAlignValues, ['left', 'center', 'right']);
	check('枚举值不沿用前一条属性', !itemLabels(textAlignValues).includes('row'), JSON.stringify(itemLabels(textAlignValues)));
	const commonProperties = await client.completion(stylesUri, '/*COMMON_PROPERTY*/');
	checkLabels('未匹配选择器保留公共样式', commonProperties, ['width']);
	check('未匹配选择器不提示组件私有样式', !itemLabels(commonProperties).some(label => label === 'lines' || label === 'columns'), JSON.stringify(itemLabels(commonProperties)));

	const diagnostics = await client.diagnostics(pageUri);
	const messages = diagnostics.map(diagnostic => diagnostic.message);
	check('必填 props 跨文件诊断', messages.some(message => message === "Missing required prop 'title' on <child-card>."), JSON.stringify(messages));
	check('动态组件未知 is 诊断', messages.some(message => message.includes("Unknown component 'unknown-card'")), JSON.stringify(messages));
	check('已导入与内置 is 不误报', !messages.some(message => /Unknown component '(?:child-card|div)'/.test(message)), JSON.stringify(messages));
	check('动态 is 表达式不误报', !messages.some(message => message.includes('currentComponent') && message.includes('Unknown component')), JSON.stringify(messages));
	const modelDiagnostics = messages.filter(message => message.startsWith("The value of 'model:value'"));
	check('model 静态值与混合文本诊断', modelDiagnostics.length === 2, JSON.stringify(modelDiagnostics));
	check('未知插槽名诊断', messages.some(message => message.includes("Unknown slot 'missing'")), JSON.stringify(messages));
	const unknownSlotMessages = messages.filter(message => message.includes('Unknown slot'));
	check('动态、默认与非直接子节点插槽不误报', unknownSlotMessages.every(message => message.startsWith("Unknown slot 'missing'")), JSON.stringify(unknownSlotMessages));

	const probeDiagnostics = await client.diagnostics(probeUri);
	const probeMessages = probeDiagnostics.map(diagnostic => diagnostic.message);
	check('重复声明状态区块诊断', probeMessages.includes("Duplicate declaration 'data' in component options."), JSON.stringify(probeMessages));
	check('重复声明方法诊断', probeMessages.includes("Duplicate declaration 'foo' in 'methods'."), JSON.stringify(probeMessages));
	check('方法之间缺少逗号诊断', probeMessages.includes("Missing comma before 'baz'."), JSON.stringify(probeMessages));
	check('未定义状态访问诊断', probeMessages.includes("'notDefinedField' is not defined on 'this'."), JSON.stringify(probeMessages));
	check('未定义方法访问诊断', probeMessages.includes("'notDefinedMethod' is not defined on 'this'."), JSON.stringify(probeMessages));
	check('未定义 $element 成员诊断', probeMessages.includes("'notExistMethod' is not defined on component 'native1'."), JSON.stringify(probeMessages));
	check('未定义 $page 成员诊断', probeMessages.includes("'notExist' is not defined on '$page'."), JSON.stringify(probeMessages));
	check('已声明状态与方法不误报', !probeMessages.some(message => /'(?:title|foo)' is not defined/.test(message)), JSON.stringify(probeMessages));

	const commaRange = positionAt(probeUri, 'baz() {}');
	const commaActions = await client.request('textDocument/codeAction', {
		textDocument: { uri: probeUri },
		range: { start: commaRange, end: commaRange },
		context: { diagnostics: probeDiagnostics.filter(diagnostic => diagnostic.code === 'velo-quickapp/missing-comma') },
	});
	check(
		'缺失逗号快速修复',
		Array.isArray(commaActions)
			&& commaActions.some(action => action.title === 'Add missing comma' && Object.values(action.edit?.changes ?? {}).some(edits => edits?.[0]?.newText === ',')),
		JSON.stringify(commaActions)
	);

	// 脚本类型推断（JavaScript）
	const jsTypeMessages = (await client.diagnostics(jsTypesUri)).map(diagnostic => diagnostic.message);
	check(
		'data 字段赋值类型不一致诊断',
		jsTypeMessages.includes("Type 'string' is not assignable to type 'number' for 'this.count'."),
		JSON.stringify(jsTypeMessages)
	);
	check(
		'props 字段赋值类型不一致诊断',
		jsTypeMessages.includes("Type 'number' is not assignable to type 'string' for 'this.title'."),
		JSON.stringify(jsTypeMessages)
	);
	check(
		'动态 this 成员沿用首次赋值类型',
		jsTypeMessages.includes("Type 'string' is not assignable to type 'number' for 'this.cache'."),
		JSON.stringify(jsTypeMessages)
	);
	check(
		'动态 this 成员不报属性不存在',
		!jsTypeMessages.some(message => message === "'cache' is not defined on 'this'."),
		JSON.stringify(jsTypeMessages)
	);

	// 脚本字段引用与重命名（JavaScript）
	const countReferences = await client.request('textDocument/references', {
		textDocument: { uri: jsTypesUri },
		position: positionAt(jsTypesUri, 'this.count = "text"', 'this.'.length),
		context: { includeDeclaration: true },
	});
	check('脚本字段引用包含声明与使用', countReferences?.length === 3, JSON.stringify(countReferences));

	const countRename = await client.request('textDocument/rename', {
		textDocument: { uri: jsTypesUri },
		position: positionAt(jsTypesUri, 'this.count = "text"', 'this.'.length),
		newName: 'total',
	});
	const countRenameEdits = Object.values(countRename?.changes ?? {}).flat();
	check(
		'脚本字段重命名覆盖全部出现',
		countRenameEdits.length === 3 && countRenameEdits.every(edit => edit.newText === 'total'),
		JSON.stringify(countRename)
	);

	// 用户方法签名提示
	const userMethodSignature = await client.request('textDocument/signatureHelp', {
		textDocument: { uri: signatureUri },
		position: positionAt(signatureUri, '/*SIGNATURE*/'),
	});
	check(
		'用户方法签名提示',
		userMethodSignature?.signatures?.[0]?.label === 'greet(name, count)',
		JSON.stringify(userMethodSignature)
	);

	// TypeScript 类型注入
	const typedMessages = (await client.diagnostics(typedUri)).map(diagnostic => diagnostic.message);
	check(
		'TypeScript 检查 data 字段赋值类型',
		typedMessages.some(message => message.includes("Type 'number' is not assignable to type 'string'")),
		JSON.stringify(typedMessages)
	);
	check(
		'TypeScript 动态 this 成员不误报',
		!typedMessages.some(message => message.includes("Property 'cache' does not exist")),
		JSON.stringify(typedMessages)
	);
	check(
		'TypeScript 已声明 this 字段不误报',
		!typedMessages.some(message => message.includes("Property 'a' does not exist")),
		JSON.stringify(typedMessages)
	);

	// $watch 校验
	const watchMessages = (await client.diagnostics(watchUri)).map(diagnostic => diagnostic.message);
	check(
		'$watch 数据字段校验',
		watchMessages.includes("Watched property 'missing' is not defined in 'data'."),
		JSON.stringify(watchMessages)
	);
	check(
		'$watch 处理方法校验',
		watchMessages.includes("Watch handler 'missingHandler' is not defined as a method."),
		JSON.stringify(watchMessages)
	);
	check(
		'$watch 合法字段与方法不误报',
		!watchMessages.some(message => /'(?:a|handler)'/.test(message)),
		JSON.stringify(watchMessages)
	);

	// 未定义成员快速修复
	const propFixRange = {
		start: positionAt(probeUri, 'notDefinedField'),
		end: positionAt(probeUri, 'notDefinedField', 'notDefinedField'.length),
	};
	const propFixes = await client.request('textDocument/codeAction', {
		textDocument: { uri: probeUri },
		range: propFixRange,
		context: {
			diagnostics: probeDiagnostics.filter(diagnostic => diagnostic.message === "'notDefinedField' is not defined on 'this'."),
		},
	});
	check(
		'未定义属性快速修复',
		Array.isArray(propFixes) && propFixes.some(action => action.title === "Declare 'notDefinedField' in 'data'"),
		JSON.stringify(propFixes)
	);
	const methodFixRange = {
		start: positionAt(probeUri, 'notDefinedMethod'),
		end: positionAt(probeUri, 'notDefinedMethod', 'notDefinedMethod'.length),
	};
	const methodFixes = await client.request('textDocument/codeAction', {
		textDocument: { uri: probeUri },
		range: methodFixRange,
		context: {
			diagnostics: probeDiagnostics.filter(diagnostic => diagnostic.message === "'notDefinedMethod' is not defined on 'this'."),
		},
	});
	check(
		'未定义方法快速修复',
		Array.isArray(methodFixes) && methodFixes.some(action => action.title === "Declare method 'notDefinedMethod' in 'methods'"),
		JSON.stringify(methodFixes)
	);

	// 事件处理器缺失诊断与快速修复
	const eventDiagnostics = await client.diagnostics(eventsUri);
	const eventMessages = eventDiagnostics.map(diagnostic => diagnostic.message);
	const missingHandlerMessages = eventMessages.filter(message => message === "Event handler 'missingHandler' is not defined in 'methods'.");
	check('事件处理器缺失诊断', missingHandlerMessages.length === 2, JSON.stringify(eventMessages));
	check(
		'事件处理器合法/动态/调用表达式不误报',
		!eventMessages.some(message => /Event handler '(?:onReadyHandler|knownHandler|dynamicHandler)'/.test(message)),
		JSON.stringify(eventMessages)
	);
	const handlerRange = { start: positionAt(eventsUri, 'missingHandler'), end: positionAt(eventsUri, 'missingHandler', 'missingHandler'.length) };
	const eventActions = await client.request('textDocument/codeAction', {
		textDocument: { uri: eventsUri },
		range: handlerRange,
		context: { diagnostics: eventDiagnostics.filter(diagnostic => diagnostic.message.includes("Event handler 'missingHandler'")) },
	});
	check(
		'事件处理器快速修复',
		Array.isArray(eventActions) && eventActions.some(action => action.title === "Declare method 'missingHandler'"),
		JSON.stringify(eventActions)
	);

	// id 校验
	const idMessages = (await client.diagnostics(idsUri)).map(diagnostic => diagnostic.message);
	check(
		'重复 id 诊断',
		idMessages.includes("Duplicate id 'dup'. Ids must be unique within a component."),
		JSON.stringify(idMessages)
	);
	check(
		'$element 未知 id 诊断',
		idMessages.includes("Element id 'unknownNative' referenced by '$element' is not defined in the template."),
		JSON.stringify(idMessages)
	);
	check(
		'$child 未知 id 诊断',
		idMessages.includes("Component id 'dup' referenced by '$child' is not defined on an imported component."),
		JSON.stringify(idMessages)
	);
	check(
		'合法与动态 id 引用不误报',
		!idMessages.some(message => /'(?:native1|custom1|dynamicId)'/.test(message)),
		JSON.stringify(idMessages)
	);

	// class 与样式选择器一致性
	const staticClassMessages = (await client.diagnostics(classStaticUri)).map(diagnostic => diagnostic.message);
	check(
		'未使用类选择器诊断',
		staticClassMessages.includes("Class selector '.unused' is not used in the template."),
		JSON.stringify(staticClassMessages)
	);
	check(
		'已使用类选择器不误报',
		!staticClassMessages.some(message => /Class selector '\.(?:box|label)'/.test(message)),
		JSON.stringify(staticClassMessages)
	);

	const unknownClassMessages = (await client.diagnostics(classUnknownUri)).map(diagnostic => diagnostic.message);
	check(
		'未知 class 诊断',
		unknownClassMessages.includes("Class 'missing' is not defined in <style>."),
		JSON.stringify(unknownClassMessages)
	);
	check(
		'导入组件 class 跳过',
		!unknownClassMessages.some(message => message.includes("'external'")),
		JSON.stringify(unknownClassMessages)
	);
	check(
		'样式已定义 class 不误报',
		!unknownClassMessages.some(message => message.includes("'box'")),
		JSON.stringify(unknownClassMessages)
	);

	const dynamicClassMessages = (await client.diagnostics(classDynamicUri)).map(diagnostic => diagnostic.message);
	check(
		'动态 class 抑制未使用检查',
		!dynamicClassMessages.some(message => message.startsWith('Class ')),
		JSON.stringify(dynamicClassMessages)
	);

	// 模板 class 补全 / hover / 定义跳转
	const classCompletions = await client.completion(classStaticUri, 'class="box"', 'class="'.length);
	checkLabels('模板 class 补全', classCompletions, ['box', 'label']);
	const classPrefixCompletions = await client.completion(classStaticUri, 'class="box"', 'class="bo'.length);
	check(
		'class 补全按前缀过滤',
		itemLabels(classPrefixCompletions).includes('box') && !itemLabels(classPrefixCompletions).includes('label'),
		JSON.stringify(itemLabels(classPrefixCompletions))
	);
	const classHover = await client.request('textDocument/hover', {
		textDocument: { uri: classStaticUri },
		position: positionAt(classStaticUri, 'class="box"', 'class="b'.length),
	});
	const classHoverText = JSON.stringify(classHover?.contents ?? '');
	check(
		'class hover 展示样式规则',
		classHoverText.includes('.box') && classHoverText.includes('width: 100px'),
		classHoverText
	);
	const classDefinition = await client.request('textDocument/definition', {
		textDocument: { uri: classStaticUri },
		position: positionAt(classStaticUri, 'class="box"', 'class="b'.length),
	});
	const classDefinitionStart = classDefinition?.[0]?.targetSelectionRange?.start;
	check(
		'class 定义跳转到 <style> 规则',
		(classDefinition?.[0]?.targetUri ?? '').endsWith('/class-static.ux') &&
			classDefinitionStart?.line === 6 &&
			classDefinitionStart?.character === 1,
		JSON.stringify(classDefinition)
	);

	// <style> 选择器补全
	const classSelectors = await client.completion(selectorUri, '  .\n  #', 3);
	checkLabels('选择器补全模板 class', classSelectors, ['panel', 'label']);
	check(
		'已定义 class 不重复补全',
		!itemLabels(classSelectors).includes('box'),
		JSON.stringify(itemLabels(classSelectors))
	);
	const idSelectors = await client.completion(selectorUri, '  #\n</style>', 3);
	checkLabels('选择器补全模板 id', idSelectors, ['rootId']);

	// <style> 选择器反向跳转到模板
	const reverseClassDefinitions = await client.request('textDocument/definition', {
		textDocument: { uri: reverseStyleUri },
		position: positionAt(reverseStyleUri, '.box {', 1),
	});
	const reverseClassStart = reverseClassDefinitions?.[0]?.targetSelectionRange?.start;
	check(
		'样式 .class 反向跳转到模板',
		(reverseClassDefinitions?.[0]?.targetUri ?? '').endsWith('/reverse-style.ux') &&
			reverseClassStart?.line === 1 &&
			reverseClassStart?.character === 14,
		JSON.stringify(reverseClassDefinitions)
	);
	const reverseIdDefinitions = await client.request('textDocument/definition', {
		textDocument: { uri: reverseStyleUri },
		position: positionAt(reverseStyleUri, '#rootId {', 1),
	});
	const reverseIdStart = reverseIdDefinitions?.[0]?.targetSelectionRange?.start;
	check(
		'样式 #id 反向跳转到模板',
		(reverseIdDefinitions?.[0]?.targetUri ?? '').endsWith('/reverse-style.ux') &&
			reverseIdStart?.line === 1 &&
			reverseIdStart?.character === 29,
		JSON.stringify(reverseIdDefinitions)
	);

	// CSS 诊断
	const cssMessages = (await client.diagnostics(cssDiagnosticUri)).map(diagnostic => diagnostic.message);
	check('未知样式属性诊断', cssMessages.includes("Unknown style property 'foo'."), JSON.stringify(cssMessages));
	check(
		'非法枚举值诊断',
		cssMessages.includes("Invalid value 'sideways' for 'flex-direction'."),
		JSON.stringify(cssMessages)
	);
	check('重复样式属性诊断', cssMessages.includes("Duplicate style property 'color'."), JSON.stringify(cssMessages));
	check('重复选择器诊断', cssMessages.includes("Duplicate selector '.box'."), JSON.stringify(cssMessages));

	// JS 相对导入跳转
	const importDefinitions = await client.request('textDocument/definition', {
		textDocument: { uri: jsImportUri },
		position: positionAt(jsImportUri, "./helper", 3),
	});
	check(
		'JS 相对导入跳转到源文件',
		importDefinitions?.some(link => (link.targetUri ?? link.uri ?? '').endsWith('/helper.js')),
		JSON.stringify(importDefinitions)
	);

	// 脚本大纲
	const symbols = await client.request('textDocument/documentSymbol', { textDocument: { uri: probeUri } });
	const symbolNames = collectSymbolNames(symbols);
	check(
		'脚本大纲包含区块与方法',
		['data', 'methods', 'bar', 'baz'].every(name => symbolNames.includes(name)),
		JSON.stringify(symbolNames)
	);
	check(
		'脚本大纲包含嵌套对象与数组项',
		['user', 'name', 'label'].every(name => symbolNames.includes(name)),
		JSON.stringify(symbolNames)
	);

	// 低优先级语言能力：定义跳转、事件名、选项、模块、内联提示与语义高亮
	const elementDefinition = await client.request('textDocument/definition', {
		textDocument: { uri: lowPriorityUri },
		position: positionAt(lowPriorityUri, 'getBoundingClientRect', 2),
	});
	const idPosition = positionAt(lowPriorityUri, 'native1');
	const definitionStart = elementDefinition?.[0]?.targetSelectionRange?.start ?? elementDefinition?.[0]?.range?.start;
	check(
		'$element 成员定义跳转到模板 id',
		!!definitionStart && definitionStart.line === idPosition.line && definitionStart.character === idPosition.character,
		JSON.stringify(elementDefinition)
	);

	const lowMessages = (await client.diagnostics(lowPriorityUri)).map(diagnostic => diagnostic.message);
	check(
		'未知事件名诊断',
		lowMessages.includes("Event 'foo' is not supported by <text>."),
		JSON.stringify(lowMessages)
	);
	check(
		'合法事件名不误报',
		!lowMessages.some(message => message.includes("Event 'click'")),
		JSON.stringify(lowMessages)
	);
	check(
		'未知组件选项诊断',
		lowMessages.includes("Unknown component option 'datas'."),
		JSON.stringify(lowMessages)
	);
	check(
		'已知选项与生命周期不误报',
		!lowMessages.some(message => /Unknown component option '(?:data|methods|onReady)'/.test(message)),
		JSON.stringify(lowMessages)
	);
	check(
		'未知模块诊断',
		lowMessages.includes("Unknown quick app module '@system.foo'."),
		JSON.stringify(lowMessages)
	);
	check(
		'未知模块成员诊断',
		lowMessages.includes("'@system.router' has no member 'navigateTo'."),
		JSON.stringify(lowMessages)
	);
	check(
		'已声明模块成员不误报',
		!lowMessages.some(message => message.includes("has no member 'push'")),
		JSON.stringify(lowMessages)
	);

	const inlayHints = await client.request('textDocument/inlayHint', {
		textDocument: { uri: lowPriorityUri },
		range: { start: { line: 0, character: 0 }, end: positionAt(lowPriorityUri, '</script>') },
	});
	const inlayLabels = (inlayHints ?? []).map(hint => String(hint.label));
	check(
		'状态字段类型内联提示',
		inlayLabels.includes(': number') && inlayLabels.includes(': string'),
		JSON.stringify(inlayLabels)
	);

	const semanticTokens = await client.request('textDocument/semanticTokens/full', {
		textDocument: { uri: lowPriorityUri },
	});
	const legendTypes = client.capabilities?.semanticTokensProvider?.legend?.tokenTypes ?? [];
	const tokenData = semanticTokens?.data ?? [];
	const tokenTypes = new Set();
	let tokenLine = 0;
	let tokenChar = 0;
	for (let i = 0; i + 4 < tokenData.length; i += 5) {
		if (tokenData[i] === 0) {
			tokenChar += tokenData[i + 1];
		} else {
			tokenLine += tokenData[i];
			tokenChar = tokenData[i + 1];
		}
		tokenTypes.add(legendTypes[tokenData[i + 3]]);
	}
	check(
		'语义高亮返回状态与方法 token',
		tokenData.length > 0 && tokenTypes.has('variable') && tokenTypes.has('method'),
		JSON.stringify([...tokenTypes])
	);

	// 诊断开关配置
	const packageJson = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
	const configProperties = packageJson.contributes?.configuration?.properties ?? {};
	check(
		'诊断开关配置项',
		['velo.diagnostics.script', 'velo.diagnostics.template', 'velo.diagnostics.style'].every(
			key => configProperties[key]?.type === 'boolean' && configProperties[key]?.default === true
		),
		JSON.stringify(configProperties)
	);

	// 配置变更后主动刷新诊断
	const configBefore = (await client.diagnostics(configUri)).map(diagnostic => diagnostic.message);
	check(
		'关闭诊断开关前存在脚本诊断',
		configBefore.includes("Watched property 'missing' is not defined in 'data'."),
		JSON.stringify(configBefore)
	);
	client.updateConfiguration({ script: false });
	await new Promise(resolveWait => setTimeout(resolveWait, 600));
	const configOffMessages = (await client.diagnostics(configUri)).map(diagnostic => diagnostic.message);
	check('关闭 script 诊断后不再返回诊断', configOffMessages.length === 0, JSON.stringify(configOffMessages));
	client.updateConfiguration({ script: true });
	await new Promise(resolveWait => setTimeout(resolveWait, 600));
	const configOnMessages = (await client.diagnostics(configUri)).map(diagnostic => diagnostic.message);
	check(
		'恢复 script 诊断后重新返回诊断',
		configOnMessages.includes("Watched property 'missing' is not defined in 'data'."),
		JSON.stringify(configOnMessages)
	);

	if (failures.length) {
		throw new Error(`${failures.length} 项回归测试失败：${failures.join('、')}`);
	}
	console.log('\n全部 LSP 回归测试通过。');
} catch (error) {
	console.error(error instanceof Error ? error.stack : error);
	process.exitCode = 1;
} finally {
	await client?.dispose();
	rmSync(fixtureRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
