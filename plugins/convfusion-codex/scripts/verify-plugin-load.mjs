#!/usr/bin/env node
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'

const PKG = resolve(process.argv[2] || 'packages/dsh-convfusion')
const PLUGIN = await import(pathToFileURL(join(PKG, 'lib', 'index.js')).href)

let passed = 0, failed = 0
const failures = []
const assert = (c, l) => { if (c) { passed++; console.log(`  ✓ ${l}`) } else { failed++; failures.push(l); console.log(`  ✗ FAIL ${l}`) } }
const assertEq = (a, b, l) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) console.log(`    actual: ${JSON.stringify(a)}\n    expect: ${JSON.stringify(b)}`); assert(ok, l) }

const withProfileEntry = (ctx, config) => {
  ctx.fiber.entry = { options: { id: 'convfusion' } }
  return PLUGIN.apply(ctx, config)
}


async function buildRoot({ provided, cwd, registerFailures = 0 } = {}) {
  const { createRequire } = await import('node:module')
  const req = createRequire(join(PKG, 'package.json'))
  const cordisPath = req.resolve('@deepseek-ai/cordis')
  const { Context } = await import(pathToFileURL(cordisPath).href)
  const root = new Context()
  const recorded = {
    sections: [], contexts: [], providers: [], tools: [],
    listeners: [], effects: [], commands: 0, commandNames: [], services: {},
    settingsWrites: [], settingsPresents: [], webRoutes: [], webRouteHandler: null,
  }

  const services = provided ?? [...PLUGIN.inject, 'commands', 'settings', 'connection', 'webServer']
  const has = (n) => services.includes(n)

  root.plugin({
    name: 'cf-test-services',
    apply(c) {
      if (has('tools')) {
        c.provide('tools', {
          register: (t) => { recorded.tools.push(t.name); return () => {} },
        })
      }
      if (has('systemPrompt')) {
        c.provide('systemPrompt', {
          section: (x) => { recorded.sections.push(x); return () => {} },
          context: (x) => { recorded.contexts.push(x); return () => {} },
          getSectionOrder: () => 0,
          getContextOrder: () => 0,
        })
      }
      if (has('skills')) {
        c.provide('skills', {
          registerProvider: (create) => { recorded.providers.push(create); return () => {} },
        })
      }
      if (has('commands')) {
        c.provide('commands', {
          register: (def) => { recorded.commands += 1; recorded.commandNames.push(def.name); return () => {} },
        })
      }
      if (has('settings')) {
        c.provide('settings', {
          update: async (ns, patch) => {
            recorded.settingsWrites.push({ ns, patch })
          },
          configure: (presentation) => {
            recorded.settingsPresents.push(presentation)
            return () => {}
          },
        })
      }
      if (has('connection')) {
        c.provide('connection', { requestRejection: () => undefined })
      }
      if (has('webServer')) {
        let failuresLeft = registerFailures
        c.provide('webServer', {
          register: (route) => {
            if (failuresLeft > 0) {
              failuresLeft -= 1
              throw new Error(`webserver: duplicate prefix route "${route.path}"`)
            }
            recorded.webRoutes.push(route.path)
            recorded.webRouteHandler = route.handler
            return () => {}
          },
          registerUpgrade: () => () => {},
          registerFallback: () => () => {},
        })
      }
      if (cwd) c.provide('session', { header: { cwd } })
    },
  })

  const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }

  return { root, recorded, settle }
}

const makeReq = ({ method = 'POST', url = '/dsh-convfusion/state' } = {}) => {
  const buf = Buffer.from(JSON.stringify({ payload: {} }))
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3080', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      yield buf
    },
  }
}
const makeRes = () => ({
  statusCode: 0,
  body: undefined,
  setHeader() {},
  writeHead(code) {
    this.statusCode = code
  },
  end(payload) {
    this.body = payload
  },
  on() {},
  writableEnded: false,
})

const ws = mkdtempSync(join(tmpdir(), 'cf-load-'))

console.log('\n[1] 声明齐全时插件正常装配')
{
  assertEq(PLUGIN.inject, ['tools', 'systemPrompt', 'skills'], 'inject 声明了三个核心服务')
  assertEq(typeof PLUGIN.apply, 'function', '导出 apply()')
  assertEq(PLUGIN.name, 'dsh-convfusion', '导出插件名')

  const { root, recorded } = await buildRoot()
  const ctx = root
  let threw = null
  let fiber = null
  try {
    fiber = await root.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
  } catch (e) {
    threw = e
  }
  Object.assign(ctx, { __registered: recorded })
  assert(threw === null, `装配不抛错${threw ? `（实际：${threw.message}）` : ''}`)
  assert(ctx.__registered.sections.length === 1 && ctx.__registered.tools.length >= 6, '插件被激活（产生了实际注册行为）')

  assertEq(ctx.__registered.sections.length, 1, '注册了 1 个 prompt section（Research Guide）')
  assertEq(ctx.__registered.contexts.length, 1, '注册了 1 个 dynamic context（Research Context）')
  const guide = ctx.__registered.sections[0]
  const snapshot = ctx.__registered.contexts[0]
  assertEq(guide.interpolate, false, '科研指引不做模板插值')
  assertEq(snapshot.interpolate, false, '科研快照不做模板插值')
  assertEq(snapshot.required, true, '支持 required 的宿主不能丢弃科研快照')
  assertEq(snapshot.order, 205, '科研快照不占用宿主保留的 200 排序位')
  assert(guide && typeof guide.name === 'string' && guide.name.startsWith('convfusion:'), 'section 名带插件前缀（避免冲突）')
  assert(snapshot && typeof snapshot.text === 'function', 'context.text 是函数（每次组装求值 —— Stage 1 §6）')
  assert(snapshot.order !== guide.order, 'section 与 context 使用不同 order')

  assertEq(ctx.__registered.providers.length, 1, '注册了 1 个 Skill provider')
  assert(ctx.__registered.tools.length >= 8, `注册了研究资产工具（${ctx.__registered.tools.length} 个）`)
  for (const want of ['research_evidence', 'research_claim', 'research_state_propose', 'research_paper', 'research_output', 'research_literature_search']) {
    assert(ctx.__registered.tools.includes(want), `注册了 ${want}`)
  }
  const indexSrc = readFileSync(join(PKG, 'src', 'index.ts'), 'utf8')
  assert(indexSrc.includes("ctx.on('agent/pre-step'"), '插件订阅了 agent/pre-step（同步会话 cwd）')
  assert(indexSrc.includes('return next()'), 'waterfall 必须放行（否则会阻断 Agent）')
  assert((ctx.__registered.commands ?? 0) >= 1, '注册了 /research 命令')
  const handle = root.get('convfusion')
  assert(handle !== undefined && handle !== null, 'ctx.provide("convfusion") 后服务可解析')
  assert(typeof handle === 'object' && handle.research && handle.events, '句柄含 research / events')
  assert(typeof handle.customizationStore === 'object', '句柄含 customizationStore（设置面用）')
  assert(typeof handle.systemLibrary === 'object', '句柄含 systemLibrary 状态')

  let disposeThrew = null
  try {
    await fiber.dispose()
    assertEq(root.get('convfusion'), undefined, '卸载后 convfusion 服务被回收（provide 由 fiber 持有）')
    assertEq(root.get('convfusionResearch'), undefined, '卸载后 ResearchContextService 也被回收')
    const fiber2 = await root.plugin({ name: 'dsh-convfusion-2', apply: withProfileEntry, inject: PLUGIN.inject })
    assert(root.get('convfusion') !== undefined, '卸载后可重新装配（DHS 热重载路径）')
    await fiber2.dispose()
    assertEq(root.get('convfusion'), undefined, '第二次卸载同样干净')
  } catch (e) {
    disposeThrew = e
  }
  assert(disposeThrew === null, `卸载路径不抛错${disposeThrew ? `（实际：${disposeThrew.message}）` : ''}`)
}

console.log('\n[2] 任一核心依赖缺失 → 明确失败（不静默半装配）')
{
  for (const missing of ['systemPrompt', 'skills', 'tools']) {
    const provided = PLUGIN.inject.filter((s) => s !== missing)
    const { root, settle } = await buildRoot({ provided })
    let err = null
    try {
      root.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
      await settle()
      const active = root.get('convfusion') !== undefined
      if (!active) err = new Error(`missing ${missing}: plugin did not activate`)
    } catch (e) {
      err = e
    }
    assert(err !== null, `缺少 ${missing} 时插件不激活（依赖不满足不静默半装配）`)
  }
}

console.log('\n[2b] 设置面：settings 命名空间 + /dsh-convfusion 路由')
{
  const ws2 = mkdtempSync(join(tmpdir(), 'cf-load-settings-'))
  const { root, recorded } = await buildRoot({ cwd: ws2 })
  let err = null
  try {
    await root.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
  } catch (e) {
    err = e
  }
  assert(err === null, '带 settings + connection 的 profile 装配不抛错')
  assertEq(recorded.settingsPresents, [{ auto: false }], '登记了自带设置页策略（auto: false）')
  assertEq(recorded.settingsWrites.length, 0, '装配阶段不写配置（写入只发生在登录等显式动作）')

  assertEq(recorded.webRoutes, ['/dsh-convfusion'], '注册了 /dsh-convfusion 路由')
  assert(typeof recorded.webRouteHandler === 'function', '路由有可调用的处理器')
  if (typeof recorded.webRouteHandler === 'function') {
    const res = makeRes()
    await recorded.webRouteHandler(
      makeReq({ url: '/dsh-convfusion/state' }),
      res,
    )
    assertEq(res.statusCode, 200, 'POST /state 返回 200')
    const parsed = JSON.parse(String(res.body))
    assert(parsed.ok === true, 'RPC state 端点可调用')
    assert(
      Array.isArray(parsed.value?.categories) && parsed.value.categories.length > 0,
      'RPC 返回类别 → 研究方法 → 章节',
    )
  }

  for (const missing of ['settings', 'connection', 'webServer']) {
    const only = [...PLUGIN.inject, 'commands', 'settings', 'connection', 'webServer'].filter((s) => s !== missing)
    const r = await buildRoot({ provided: only })
    let e2 = null
    try {
      await r.root.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
    } catch (e) {
      e2 = e
    }
    assert(e2 === null, `缺少可选服务 ${missing} 时仍能装配（设置面降级，不是加载失败）`)
    assert(r.recorded.tools.length >= 8, `缺少 ${missing} 时核心能力照常注册（${r.recorded.tools.length} 个工具）`)
  }
  rmSync(ws2, { recursive: true, force: true })
}

console.log('\n[3] 静态检查：访问的服务 ⊆ inject 声明')
{
  const declared = new Set(PLUGIN.inject)
  const files = []
  ;(function walk(dir) {
    for (const e of readdirSync(join(PKG, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`
      if (e.isDirectory()) walk(rel)
      else if (e.name.endsWith('.ts')) files.push(rel)
    }
  })('src')
  assert(files.length >= 20, `扫到 ${files.length} 个源文件（全量静态检查）`)
  const PLUGIN_API = new Set([
    'logger', 'effect', 'on', 'inject', 'set', 'get', 'tools', 'systemPrompt', 'skills',
    'commands', 'agents', 'session', 'llm', 'webServer', 'connection', 'settings',
    'provide', 'logger',
  ])
  const accessed = new Set()
  for (const f of files) {
    const src = readFileSync(join(PKG, f), 'utf8')
    for (const m of src.matchAll(/(?:this\.)?ctx\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
      const name = m[1]
      if (PLUGIN_API.has(name)) accessed.add(name)
    }
  }
  for (const f of files) {
    const src = readFileSync(join(PKG, f), 'utf8')
    for (const m of src.matchAll(/(?:this|self)\.ctx\.([a-zA-Z][a-zA-Z0-9]*)/g)) {
      if (PLUGIN_API.has(m[1])) accessed.add(m[1])
    }
  }
  for (const s of ['tools', 'systemPrompt', 'skills']) {
    if (accessed.has(s)) {
      assert(declared.has(s), `代码访问了 ctx.${s} 且已声明 inject`)
    }
  }
  assert(!declared.has('commands'), 'commands 作为可选能力，不在 inject 里（用 ctx.inject 挂载）')
  assert(!declared.has('webServer'), 'webServer 作为可选能力，不在 inject 里')
  assert(!declared.has('settings'), 'settings 作为可选能力，不在 inject 里（用 ctx.inject 挂载）')
  assert(!declared.has('connection'), 'connection 作为可选能力，不在 inject 里（用 ctx.inject 挂载）')

  const allSrc = files.map((f) => readFileSync(join(PKG, f), 'utf8')).join('\n')
  const setCalls = [...allSrc.matchAll(/ctx\.set\(\s*'([^']+)'/g)].map((m) => m[1])
  assertEq(setCalls, [], '不使用 ctx.set() 发布服务（必须用 ctx.provide()）')
  assert(/ctx\.provide\(\s*'convfusion'/.test(allSrc), '插件用 ctx.provide("convfusion") 发布服务')
}

console.log('\n[4] 装配安全性与 workspace 语义')
{
  const plainDir = mkdtempSync(join(tmpdir(), 'cf-load-plain-'))
  const cwdBefore = process.cwd()
  let ctx = null
  let recorded = null
  let err = null
  try {
    process.chdir(plainDir)
    const built = await buildRoot({ cwd: plainDir })
    ctx = built.root
    recorded = built.recorded
    await ctx.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
  } catch (e) {
    err = e
  } finally {
    process.chdir(cwdBefore)
  }
  ctx.__registered = recorded
  assert(err === null, '装配不抛错（workspace 尚无 project.md）')

  const guide = ctx.__registered.sections[0]
  const textAtRoot = typeof guide.text === 'function' ? guide.text({}) : guide.text
  assertEq(textAtRoot, '', '非研究 workspace → Guide 文本为空（不污染普通对话）')
  rmSync(plainDir, { recursive: true, force: true })

  const researchDir = mkdtempSync(join(tmpdir(), 'cf-load-research-'))
  writeFileSync(join(researchDir, 'project.md'), '# Research Project\n\n## Research Statement\n\nLoad test research\n')
  const prevCwd = process.cwd()
  try {
    process.chdir(researchDir)
    const { root: r2, recorded: rec2, settle: settle2 } = await buildRoot()
    r2.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
    await settle2()
    const guide2 = rec2.sections[0]
    const text2 = typeof guide2.text === 'function' ? guide2.text({}) : guide2.text
    assert(typeof text2 === 'string' && text2.length > 0, '研究工作区 → Guide 文本非空')
    assert(/research project/i.test(text2), 'Guide 文本内容正确（说明科研模式与边界）')
    assert(!/step 1|next step|先做/i.test(text2), 'Guide 不规定流程（Stage 1 §12）')
  } finally {
    process.chdir(prevCwd)
    rmSync(researchDir, { recursive: true, force: true })
  }
}

console.log('\n[5] 配置（设置里只有文件名）')
{
  const cfgPath = join(ws, 'cfg')
  mkdirSync(cfgPath, { recursive: true })
  const { root: ctx, settle } = await buildRoot()
  let err = null
  try {
    await ctx.plugin({
      name: 'dsh-convfusion',
      apply: (c, cfg) => PLUGIN.apply(c, cfg),
      inject: PLUGIN.inject,
      config: { customizationFile: 'my.json', customizationDir: cfgPath },
    })
  } catch (e) {
    err = e
  }
  assert(err === null, '带配置的装配不抛错')
  const cfgMod = await import(pathToFileURL(join(PKG, 'lib', 'config.js')).href)
  const resolvedPath = cfgMod.resolveCustomizationPath({ customizationFile: 'my.json', customizationDir: cfgPath })
  assertEq(resolvedPath, join(cfgPath, 'my.json'), '定制文件路径按配置解析')
  const libMod = await import(pathToFileURL(join(PKG, 'lib', 'research', 'skill-customization.js')).href)
  const store = libMod.createFileCustomizationStore(() => resolvedPath)
  store.set('patent-drafting', 'Research Method', 'my method')
  assert(store.load()['patent-drafting']['Research Method'] === 'my method', '定制可写入配置指定的文件')
  assert(store.description.includes(join(cfgPath, 'my.json')), 'store 指向配置指定的文件')
}

console.log('\n[6] webServer 撞上 duplicate（插件重挂载竞态）→ 退避重试后注册成功')
{
  const { root, recorded } = await buildRoot({ registerFailures: 2 })
  let err = null
  try {
    await root.plugin({ name: 'dsh-convfusion', apply: withProfileEntry, inject: PLUGIN.inject })
  } catch (e) {
    err = e
  }
  assert(err === null, 'duplicate 时装配不抛错（注册失败不升级成加载失败）')
  assertEq(recorded.webRoutes.length, 0, '首次 register 抛 duplicate → 暂未登记路由')
  await new Promise((r) => setTimeout(r, 900))
  assertEq(recorded.webRoutes.length, 1, '退避重试后路由注册成功（且只注册一次）')
  assertEq(recorded.webRoutes[0], '/dsh-convfusion', '注册的是设置数据通道前缀')
}

rmSync(ws, { recursive: true, force: true })
console.log(`\n${failed === 0 ? '✅' : '❌'} plugin-load: ${passed} passed, ${failed} failed`)
if (failed > 0) { console.log('failures:\n' + failures.map((f) => `  - ${f}`).join('\n')); process.exit(1) }
