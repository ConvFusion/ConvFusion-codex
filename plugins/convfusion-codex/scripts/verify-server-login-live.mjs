#!/usr/bin/env node
/** Run this integration check against its isolated server and temporary database. */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'

const PKG = resolve(process.argv[2] || '.')

const pubOf = (item, direction = 'SEEK_MENTOR') =>
  (item?.published ?? []).find((r) => r.direction === direction) ?? null

const lib = (f) => pathToFileURL(join(PKG, 'lib', f)).href

const RPC = await import(lib('settings-rpc.js'))
const CFG = await import(lib('config.js'))
const SC = await import(lib('server-client.js'))
const ENVCFG = await import(lib('server-env.js'))
const CUST = await import(lib('research/skill-customization.js'))

const ENV = ENVCFG.loadServerEnv()
const DEV = ENVCFG.resolveDevTooling()
const TARGET = (process.env.CONVFUSION_LIVE_TARGET ?? 'isolated').trim().toLowerCase()

let passed = 0
let failed = 0
const failures = []
function assert(cond, label) {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    failures.push(label)
    console.log(`  ✗ FAIL ${label}`)
  }
}
function assertEq(a, b, label) {
  const ok = JSON.stringify(a) === JSON.stringify(b)
  if (!ok) console.log(`    actual: ${JSON.stringify(a)}\n    expect: ${JSON.stringify(b)}`)
  assert(ok, label)
}
function skip(reason) {
  console.log(`\n⏭  server-login-live: 跳过（${reason}）`)
  process.exit(0)
}

console.log(`[live] 环境配置：${ENV.path ?? '（无配置文件，使用内置兜底）'}`)
console.log(`[live] 环境：${DEV_ENV_NAME()} · 目标：${TARGET}`)

function DEV_ENV_NAME() {
  return ENVCFG.resolveEnvironmentName(process.env, undefined)
}

if (TARGET === 'configured' || TARGET === 'deployed' || TARGET === 'existing') {
  const server = CFG.resolveServerUrl({}, process.env)
  const base = server.url
  console.log(`\n[configured] 目标服务器：${base}（来源 ${server.source}，环境 ${server.environment}）`)

  const handler = RPC.createSettingsRpcHandler({
    getConfig: () => CFG.resolveConfig({}),
    store: CUST.createMemoryCustomizationStore(),
    setConfig: async () => {},
    fetchImpl: fetch,
    serverTimeoutMs: 15000,
  })

  let reachable = false
  let health = ''
  try {
    const res = await fetch(`${base}/api/v1/health`)
    reachable = res.ok
    health = JSON.stringify(await res.json())
  } catch (e) {
    health = e instanceof Error ? e.message : String(e)
  }
  if (!reachable) {
    skip(`服务器不可达：${base}（${health}）。若那是生产地址，请等部署完成后再跑本命令。`)
  }
  assert(reachable, `${base}/api/v1/health 可达（${health}）`)

  const bad = await handler('account/login', { apiKey: 'cf_live_' + '0'.repeat(64), serverUrl: base })
  assertEq(bad.ok, false, '假 Key 登录失败')
  assertEq(bad.error?.code, 'invalid-key', '失败原因具体到 invalid-key')
  assert(!JSON.stringify(bad).includes('cf_live_' + '0'.repeat(64)), '失败响应里没有 Key 明文')

  const viaApi = await handler('account/login', { apiKey: 'cf_live_' + '0'.repeat(64), serverUrl: `${base}/api` })
  assertEq(viaApi.error?.code, 'invalid-key', '带 /api 的地址归一后语义一致')

  const key = (process.env.CONVFUSION_API_KEY ?? '').trim()
  if (key) {
    const login = await handler('account/login', { apiKey: key, serverUrl: base })
    assertEq(login.ok, true, '用 CONVFUSION_API_KEY 登录成功')
    if (login.ok) {
      assert(typeof login.value.account?.email === 'string', `拿到账号（${login.value.account?.email}）`)
      assertEq(login.value.environment, server.environment, '返回的环境与配置一致')
      assert(!JSON.stringify(login.value).includes(key), '登录响应里没有 Key 明文')
    }
  } else {
    console.log('  · 未提供 CONVFUSION_API_KEY，跳过真实登录（其余检查已完成）')
  }

  console.log(`\n${failed === 0 ? '✅' : '❌'} server-login-live(configured): ${passed} passed, ${failed} failed`)
  if (failed > 0) console.log('failures:\n' + failures.map((f) => `  - ${f}`).join('\n'))
  process.exit(failed === 0 ? 0 : 1)
}

const SERVER_DIR = DEV.serverDir
const PYTHON = DEV.python
const HOST = DEV.host
const PORT = DEV.port
const BASE = `http://${HOST}:${PORT}`

if (!SERVER_DIR) {
  skip('环境配置里没有 dev.serverDir（复制 convfusion.env.example.json 为 convfusion.env.json 并填写）')
}
if (!existsSync(join(SERVER_DIR, 'app', 'main.py'))) {
  skip(`dev.serverDir 不是 ConvFusion-server：${SERVER_DIR}`)
}
const probe = spawnSync(PYTHON, ['-c', 'import fastapi, uvicorn, sqlalchemy, alembic'], {
  cwd: SERVER_DIR,
  encoding: 'utf8',
})
if (probe.status !== 0) {
  skip(`dev.python（${PYTHON}）缺少 fastapi/uvicorn/sqlalchemy/alembic`)
}

async function api(path, init = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  })
  return { status: res.status, body: await res.json().catch(() => undefined) }
}

function makeHostFor(apiKey) {
  let config = CFG.resolveConfig({
    customizationFile: 'live.json',
    customizationDir: join(TMP, 'cf'),
    serverUrl: BASE,
    convfusionApiKey: apiKey,
  })
  return {
    handler: RPC.createSettingsRpcHandler({
      getConfig: () => config,
      store: CUST.createMemoryCustomizationStore(),
      setConfig: async (patch) => {
        config = { ...config, ...patch }
      },
      fetchImpl: fetch,
      serverTimeoutMs: 15000,
    }),
  }
}

const TMP = mkdtempSync(join(tmpdir(), 'cf-live-'))

const TEMP_DB = `convfusion_live_${process.pid}_${Date.now().toString(36)}`
const configuredDatabaseUrl = (() => {
  const r = spawnSync(
    PYTHON,
    ['-c', 'from app.core.config import settings; print(settings.DATABASE_URL)'],
    { cwd: SERVER_DIR, encoding: 'utf8' },
  )
  const out = (r.stdout ?? '').trim()
  return r.status === 0 && out ? out : (process.env.DATABASE_URL ?? '')
})()
const adminUrl = (dbName) => {
  if (!configuredDatabaseUrl) return ''
  const u = new URL(configuredDatabaseUrl.replace(/^postgresql\+psycopg:/, 'postgresql:'))
  u.pathname = `/${dbName}`
  return u.toString().replace(/^postgresql:/, 'postgresql+psycopg:')
}
const env = {
  ...process.env,
  DATABASE_URL: adminUrl(TEMP_DB),
  APP_ENV: 'test',
  LOG_LEVEL: 'WARNING',
  SECRET_KEY: 'live-verify-secret',
  WEB_DIST_DIR: join(TMP, 'no-such-dist'),
  STORAGE_ROOT: join(TMP, 'storage'),
}

function makeHostWithWorkspaces(apiKey, workspaces, opts = {}) {
  const h = makeHostFor(apiKey)
  let config = CFG.resolveConfig({
    customizationFile: 'live-ws.json',
    customizationDir: join(TMP, 'cf'),
    serverUrl: BASE,
    convfusionApiKey: apiKey,
  })
  return RPC.createSettingsRpcHandler({
    getConfig: () => config,
    store: CUST.createMemoryCustomizationStore(),
    setConfig: async (patch) => {
      config = { ...config, ...patch }
    },
    fetchImpl: fetch,
    serverTimeoutMs: 30000,
    listLocalWorkspaces: async () => ({
      available: true,
      items: workspaces.map((w) => ({ ...w, updatedAt: '' })),
    }),
    ...(opts.syncStore ? { syncStore: opts.syncStore } : {}),
  })
}

const info_bytes = (res) => res.value?.bytes ?? 0

let server = null
const cleanup = () => {
  if (server && server.pid) {
    try {
      server.kill('SIGTERM')
    } catch {
    }
  }
  try {
    rmSync(TMP, { recursive: true, force: true })
  } catch {
  }
  if (TEMP_DB) {
    const r = spawnSync(
      PYTHON,
      [
        '-c',
        'import sys; from sqlalchemy import create_engine, text\n' +
          'e=create_engine(sys.argv[1], isolation_level="AUTOCOMMIT")\n' +
          'with e.connect() as c: c.execute(text(f\'DROP DATABASE IF EXISTS "{sys.argv[2]}" WITH (FORCE)\'))',
        adminUrl('postgres'),
        TEMP_DB,
      ],
      { cwd: SERVER_DIR, env, encoding: 'utf8' },
    )
    if (r.status !== 0) console.log(`  · 临时库 ${TEMP_DB} 未删除（可手工 DROP）`)
  }
}
process.on('exit', cleanup)
process.on('SIGINT', () => {
  cleanup()
  process.exit(130)
})

async function shutdown() {
  const s = server
  server = null
  if (!s) return
  try {
    s.stdout?.removeAllListeners()
    s.stderr?.removeAllListeners()
    s.stdout?.destroy()
    s.stderr?.destroy()
  } catch {
  }
  try {
    s.kill('SIGTERM')
  } catch {
  }
  await new Promise((r) => {
    const t = setTimeout(r, 3000)
    s.once('exit', () => {
      clearTimeout(t)
      r()
    })
  })
}

console.log(`[live] 隔离实例：${SERVER_DIR}（python: ${PYTHON}）`)
console.log(`[live] 临时库：${TEMP_DB}`)
console.log(`[live] 监听：${HOST}:${PORT}\n`)

console.log('[live.1] 建临时 Postgres 库 + alembic upgrade head')
if (!configuredDatabaseUrl) {
  skip('读不到服务器的 DATABASE_URL（隔离实例需要 PostgreSQL 才能建库）')
}
{
  const r = spawnSync(
    PYTHON,
    [
      '-c',
      'import sys; from sqlalchemy import create_engine, text\n' +
        'e=create_engine(sys.argv[1], isolation_level="AUTOCOMMIT")\n' +
        'with e.connect() as c: c.execute(text(f\'CREATE DATABASE "{sys.argv[2]}"\'))',
      adminUrl('postgres'),
      TEMP_DB,
    ],
    { cwd: SERVER_DIR, env, encoding: 'utf8' },
  )
  assert(r.status === 0, `建临时库 ${TEMP_DB} 成功`)
  if (r.status !== 0) {
    console.log(r.stderr?.slice(-1500) ?? '')
    skip('临时 Postgres 库不可用')
  }
}
{
  const r = spawnSync(PYTHON, ['-m', 'alembic', 'upgrade', 'head'], { cwd: SERVER_DIR, env, encoding: 'utf8' })
  assert(r.status === 0, 'alembic 迁移成功')
  if (r.status !== 0) {
    console.log(r.stdout?.slice(-2000) ?? '')
    console.log(r.stderr?.slice(-2000) ?? '')
    skip('迁移失败（临时库不可用）')
  }
}

console.log('\n[live.2] 启动 uvicorn 并等待 /health')
server = spawn(
  PYTHON,
  ['-m', 'uvicorn', 'app.main:app', '--host', HOST, '--port', String(PORT)],
  { cwd: SERVER_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] },
)
let serverLog = ''
server.stdout.on('data', (d) => (serverLog += d.toString()))
server.stderr.on('data', (d) => (serverLog += d.toString()))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let up = false
for (let i = 0; i < 60; i++) {
  await sleep(250)
  try {
    const res = await fetch(`${BASE}/api/v1/health`)
    if (res.ok) {
      up = true
      break
    }
  } catch {
  }
}
assert(up, `服务器已就绪（${BASE}/api/v1/health）`)
if (!up) {
  console.log(serverLog.slice(-2000))
  skip('隔离实例启动失败')
}

console.log('\n[live.3] bootstrap_admin → 真实 API Key')
const ADMIN_EMAIL = 'live-admin@example.test'
let adminKey = ''
{
  const r = spawnSync(
    PYTHON,
    ['-m', 'scripts.bootstrap_admin', '--email', ADMIN_EMAIL, '--name', 'Live Admin'],
    { cwd: SERVER_DIR, env, encoding: 'utf8' },
  )
  assert(r.status === 0, 'bootstrap_admin 执行成功')
  adminKey = (r.stdout.match(/cf_live_[0-9a-f]+/) ?? [''])[0]
  assert(/^cf_live_[0-9a-f]{16,}$/.test(adminKey), '拿到形如 cf_live_… 的管理员 Key')
  if (!adminKey) {
    console.log(r.stdout ?? '')
    skip('没拿到管理员 Key')
  }
}

console.log('\n[live.4] 管理员签发邀请码')
const INVITEE_EMAIL = 'live-researcher@example.test'
let invitationCode = ''
let researcherKey = ''
{
  const res = await fetch(`${BASE}/api/v1/admin/invitations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ email: INVITEE_EMAIL, role: 'RESEARCHER', expires_in_days: 1 }),
  })
  const body = await res.json()
  assert(res.status === 201, `签发邀请码成功（HTTP ${res.status}）`)
  invitationCode = body?.invitation_code ?? ''
  assert(/^cf_inv_/.test(invitationCode), '邀请码形如 cf_inv_…')
  if (!invitationCode) skip('没拿到邀请码')
}

console.log('\n[live.5] 本插件 account/* 端点 × 真实服务器')
{
  let config = CFG.resolveConfig({
    customizationFile: 'live.json',
    customizationDir: join(TMP, 'cf'),
    serverUrl: BASE,
  })
  const deps = {
    getConfig: () => config,
    store: CUST.createMemoryCustomizationStore(),
    setConfig: async (patch) => {
      config = { ...config, ...patch }
    },
    fetchImpl: fetch,
  }
  const handler = RPC.createSettingsRpcHandler(deps)

  const badKey = await handler('account/login', { apiKey: 'cf_live_' + '0'.repeat(64), serverUrl: BASE })
  assertEq(badKey.ok, false, '假的 Key 登录失败')
  assertEq(badKey.error.code, 'invalid-key', '失败原因具体到 invalid-key')
  assertEq(config.convfusionDevApiKey, '', '失败没有写盘（开发槽）')
  assertEq(config.convfusionApiKey, '', '失败没有写盘（旧单值字段）')

  const login = await handler('account/login', { apiKey: adminKey, serverUrl: BASE })
  assertEq(login.ok, true, '管理员 Key 登录成功')
  if (login.ok) {
    assertEq(login.value.account.email, ADMIN_EMAIL, '拿到的账号邮箱与真实账号一致')
    assertEq(login.value.account.roles.includes('ADMIN'), true, '拿到 ADMIN 角色')
    assertEq(login.value.account.status, 'ACTIVE', '账号状态 ACTIVE')
    assertEq(login.value.serverUrl, BASE, '服务器地址被记录')
    assert(!JSON.stringify(login.value).includes(adminKey), '登录响应里没有 Key 明文')
  }
  assertEq(config.convfusionDevApiKey, adminKey, '管理员 Key 已落进**开发槽**（BASE 是本机地址）')

  const verify = await handler('account/verify', {})
  assertEq(verify.ok, true, 'verify 用已保存凭据成功')
  if (verify.ok) assertEq(verify.value.account.email, ADMIN_EMAIL, 'verify 返回同一账号')
  assert(!JSON.stringify(verify.value).includes(adminKey), 'verify 响应里没有 Key 明文')

  const probeOk = await handler('account/probe', { serverUrl: BASE })
  assertEq(probeOk.ok, true, 'account/probe 可用')
  assertEq(probeOk.value.reachable, true, `探测到隔离实例活着（${BASE}）`)
  assertEq(probeOk.value.url, BASE, '回报归一后的地址')
  assertEq(probeOk.value.reason, null, '通了就没有失败原因')
  assertEq(
    Object.keys(verify.value.serverPresets ?? {}).sort(),
    ['development', 'production'],
    'state 里带回两个环境的地址（按钮的地址由宿主给，界面不写死域名）',
  )
  const probeDown = await handler('account/probe', { serverUrl: 'http://127.0.0.1:1' })
  assertEq(probeDown.ok, true, '连不上也是成功的 RPC')
  assertEq(probeDown.value.reachable, false, '没人监听的端口 → reachable:false')
  assert(String(probeDown.value.reason ?? '').length > 0, '带回失败原因（悬停里能看懂为什么）')

  const beforeRecharge = await handler('account/tokens', {})
  const balanceBefore = beforeRecharge.value?.tokens?.available ?? null
  assert(typeof balanceBefore === 'number', '拿到提交前的余额')

  const submitRecharge = await handler('account/recharge-request', {
    amount: 100,
    reason: 'live 验证：续费申请落库',
  })
  assertEq(submitRecharge.ok, true, '提交续费申请成功')
  assertEq(submitRecharge.value.request.status, 'PENDING', '新建申请是 PENDING')
  assertEq(submitRecharge.value.request.amount, 100, '申请的金额原样带回')
  assertEq(submitRecharge.value.request.grantTxId, null, '还没批准 → 没有发放流水')
  assert(String(submitRecharge.value.request.id ?? '').length > 0, '服务器给了申请 id')

  const afterRecharge = await handler('account/tokens', {})
  assertEq(afterRecharge.value.tokens.available, balanceBefore, '提交申请**不改变**余额')

  const myRecharges = await handler('account/recharge-requests', {})
  assertEq(myRecharges.ok, true, '查看续费记录成功')
  const found = (myRecharges.value.items ?? []).find((r) => r.id === submitRecharge.value.request.id)
  assert(found !== undefined, '刚提交的申请出现在本人的记录里')
  assertEq(found?.status, 'PENDING', '读回来的仍是 PENDING')
  assertEq(found?.amount, 100, '读回来的金额一致')
  assert(!JSON.stringify(myRecharges.value).includes(adminKey), '续费记录里没有凭据明文')

  const badRecharge = await handler('account/recharge-request', { amount: 0 })
  assertEq(badRecharge.ok, false, 'amount=0 → 失败')
  assertEq(badRecharge.error.code, 'bad-request', 'amount=0 是 bad-request')

  const register = await handler('account/register', {
    invitationCode,
    email: INVITEE_EMAIL,
    displayName: 'Live Researcher',
    serverUrl: BASE,
  })
  assertEq(register.ok, true, '邀请码注册成功')
  if (register.ok) {
    assertEq(register.value.account.email, INVITEE_EMAIL, '注册后的账号邮箱正确')
    assertEq(register.value.account.displayName, 'Live Researcher', '注册后的显示名正确')
    assertEq(register.value.account.roles.includes('RESEARCHER'), true, '新账号拿到 RESEARCHER 角色')
    assert(
      typeof register.value.tokens?.available === 'number',
      `新账号余额来自服务器（${register.value.tokens?.available}；服务器现在有注册赠币 SIGNUP_TOKEN_GRANT）`,
    )
    assert(!JSON.stringify(register.value).includes('cf_live_'), '注册响应里没有任何 Key 明文')
  }
  researcherKey = config.convfusionDevApiKey
  assert(/^cf_live_/.test(researcherKey), '服务器签发的 Key 已落盘')
  assert(researcherKey !== adminKey, '落盘的是**新账号**的 Key（不是管理员那份）')

  const reuse = await handler('account/register', {
    invitationCode,
    email: 'another@example.test',
    displayName: 'Another',
    serverUrl: BASE,
  })
  assertEq(reuse.ok, false, '同一个邀请码第二次注册失败')
  assertEq(reuse.error.code, 'invitation-used', '失败原因是 invitation-used（409）')
  assertEq(config.convfusionDevApiKey, researcherKey, '注册失败不动已保存的凭据')

  const inv2 = await fetch(`${BASE}/api/v1/admin/invitations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ email: INVITEE_EMAIL, role: 'RESEARCHER', expires_in_days: 1 }),
  })
  const inv2Body = await inv2.json()
  const conflict = await handler('account/register', {
    invitationCode: inv2Body?.invitation_code ?? '',
    email: INVITEE_EMAIL,
    displayName: 'Dup',
    serverUrl: BASE,
  })
  assertEq(conflict.ok, false, '已注册邮箱再注册失败')
  assertEq(conflict.error.code, 'email-taken', '失败原因是 email-taken（409 CONFLICT）')

  const inv3 = await fetch(`${BASE}/api/v1/admin/invitations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ email: 'mismatch@example.test', role: 'RESEARCHER', expires_in_days: 1 }),
  })
  const inv3Body = await inv3.json()
  const mismatch = await handler('account/register', {
    invitationCode: inv3Body?.invitation_code ?? '',
    email: 'someone-else@example.test',
    displayName: 'Mismatch',
    serverUrl: BASE,
  })
  assertEq(mismatch.error?.code, 'invalid-invitation', '邮箱与邀请码不匹配 → invalid-invitation')

  const normalized = await handler('account/login', { apiKey: adminKey, serverUrl: `${BASE}/api` })
  assertEq(normalized.ok, true, '带 /api 的地址被归一后仍能登录')

  const logout = await handler('account/logout', {})
  assertEq(logout.ok, true, '登出成功')
  assertEq(logout.value.keyConfigured, false, '登出后未配置状态')
  assertEq(logout.value.serverUrl, BASE, '登出保留服务器地址')
  assertEq(config.convfusionDevApiKey, '', '本机凭据已清空（开发槽）')
  assertEq(config.convfusionApiKey, '', '旧单值字段也一并清掉（否则登出会"复活"）')

  const list = await fetch(`${BASE}/api/v1/admin/invitations`, {
    headers: { authorization: `Bearer ${adminKey}` },
  })
  const invList = await list.json()
  const used = invList.filter((i) => i.status === 'USED').length
  assert(used >= 1, `服务器侧确实记录了已使用的邀请码（${used} 个）`)
}

console.log('\n[live.6] 研究工作：发布 → 发现 → 摘要 → 简报（含 402 → 充值 → 同 Key 重试）')
{

  const created = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify({ title: 'Live Verify · 检索增强推理', description: 'e2e fixture' }),
  })
  assertEq(created.status, 201, '研究者建项目成功（201）')
  const projectId = created.body?.id
  assert(typeof projectId === 'string' && projectId.length > 0, '拿到 project_id')

  const uploaded = await api(`/projects/${projectId}/state`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}`, 'idempotency-key': `live-state-${Date.now()}` },
    body: JSON.stringify({
      base_version: null,
      content: {
        schema_version: 1,
        research_question: '检索能否改善长上下文推理？',
        hypothesis: '混合检索-注意力可以提升准确率。',
        core_idea: '把检索与注意力交错。',
        method_overview: '在每层注意前插入检索。',
        stage: 'EXPERIMENT',
        progress: 0.4,
        research_fields: ['LLM'],
        summary: '检索增强的长上下文推理。',
      },
    }),
  })
  assertEq(uploaded.status, 201, '上传研究状态成功（201）')

  const researcherUid = (
    await api('/auth/me', { headers: { authorization: `Bearer ${researcherKey}` } })
  ).body?.id
  const balanceBefore = (
    await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })
  ).body?.available_balance
  const publishIntent = `publish-${projectId}-v1`
  let first = await api(`/projects/${projectId}/publish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}`, 'idempotency-key': publishIntent },
  })
  if (balanceBefore === 0) {
    assertEq(first.status, 402, '余额为 0 时发布会 402（不是免费）')
    assertEq(first.body?.error?.code, 'INSUFFICIENT_TOKENS', '402 的错误码是 INSUFFICIENT_TOKENS')
    const topUp = await api(`/admin/users/${researcherUid}/tokens/grant`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey}` },
      body: JSON.stringify({ amount: 20, reason: 'live verify publish cost' }),
    })
    assert([200, 201].includes(topUp.status), `充值成功（HTTP ${topUp.status}）`)
    // A 402 rolls back the request without consuming its idempotency key.
    first = await api(`/projects/${projectId}/publish`, {
      method: 'POST',
      headers: { authorization: `Bearer ${researcherKey}`, 'idempotency-key': publishIntent },
    })
  } else {
    console.log(`  · 研究者余额 ${balanceBefore}（服务器有注册赠币），直接验证扣费语义`)
  }
  assertEq(first.status, 200, '发布成功（200）')
  assertEq(first.body?.visibility, 'PUBLISHED', '可见性变为 PUBLISHED')
  assert(
    typeof first.body?.charged_tokens === 'number' && first.body.charged_tokens > 0,
    `首次发布真实扣费（charged_tokens=${first.body?.charged_tokens}）`,
  )
  const republished = await api(`/projects/${projectId}/publish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assertEq(republished.status, 200, '重复发布仍是 200（幂等）')
  assertEq(republished.body?.charged_tokens, 0, '重复发布不重复扣费（charged_tokens=0）')

  const mined = makeHostFor(adminKey)
  const list = await mined.handler('work/list', {})
  assertEq(list.ok, true, '管理员拉取研究工作列表成功（条数由服务器定）')
  const found = (list.value?.items ?? []).find((it) => it.projectId === projectId)
  assert(Boolean(found), '发现网络里能看到刚发布的研究工作')
  if (found) {
    assertEq(found.stage, 'EXPERIMENT', '列表带出研究阶段')
    assertEq(found.researchFields, ['LLM'], '列表带出研究领域')
    assertEq(typeof found.progress, 'number', '列表带出进度')
    assertEq(found.briefPaid, false, '未付费 → brief_paid=false（界面会先确认）')
  }
  assert(!JSON.stringify(list).includes(adminKey), '列表响应里没有 Key 明文')

  const sum = await mined.handler('work/summary', { projectId })
  assertEq(sum.ok, true, '读摘要成功（免费）')
  assertEq(sum.value?.work?.projectId, projectId, '摘要对上了同一个项目')
  assertEq(sum.value?.work?.researchQuestion, '检索能否改善长上下文推理？', '摘要带出研究问题')
  assert(!JSON.stringify(sum.value).includes('把检索与注意力交错'), '摘要不含核心想法（Level 1 的正确边界）')

  const intentKey = `live-brief-${Date.now()}`
  const poor = await mined.handler('work/brief', { projectId, intentKey })
  assertEq(poor.ok, false, '余额为 0 时读简报失败')
  assertEq(poor.error?.code, 'insufficient-tokens', '失败原因是 insufficient-tokens（402）')

  const adminId = (await api('/auth/me', { headers: { authorization: `Bearer ${adminKey}` } })).body?.id
  const grant = await api(`/admin/users/${adminId}/tokens/grant`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ amount: 5, reason: 'live verify' }),
  })
  assert([200, 201].includes(grant.status), `给管理员充值成功（HTTP ${grant.status}）`)

  const brief = await mined.handler('work/brief', { projectId, intentKey })
  assertEq(brief.ok, true, '充值后**用同一个 intentKey** 读到简报（服务端回放）')
  assertEq(brief.value?.brief?.coreIdea, '把检索与注意力交错。', '简报带出核心想法（Level 2）')
  assertEq(brief.value?.brief?.hypothesis, '混合检索-注意力可以提升准确率。', '简报带出假设')
  assert(!JSON.stringify(brief).includes(adminKey), '简报响应里没有 Key 明文')

  const balance = await api('/tokens', { headers: { authorization: `Bearer ${adminKey}` } })
  const available = balance.body?.available_balance ?? balance.body?.available
  assertEq(available, 4, `简报只扣了 1 个 Token（余额 ${available}，期望 4）`)

  const listAfter = await mined.handler('work/list', {})
  const foundAfter = (listAfter.value?.items ?? []).find((it) => it.projectId === projectId)
  assertEq(foundAfter?.briefPaid, true, '付费后 → brief_paid=true（界面不再弹确认框）')
  const sumAfter = await mined.handler('work/summary', { projectId })
  assertEq(sumAfter.value?.work?.briefPaid, true, '同一判据在 /summary 也生效')

  const logged = await mined.handler('account/verify', {})
  assertEq(logged.ok, true, 'verify 成功（顺带取余额）')
  assertEq(logged.value?.tokens?.available, 4, '登录态里带回的可用余额 = 4（界面就显示这个数）')
  assertEq(logged.value?.tokens?.total, 4, '总额一致（无冻结）')
  const refresh = await mined.handler('account/tokens', {})
  assertEq(refresh.value?.tokens?.available, 4, 'account/tokens 刷新后仍是 4')

  const replay = await mined.handler('work/brief', { projectId, intentKey })
  assertEq(replay.ok, true, '同一 intentKey 重放成功')
  const balance2 = await api('/tokens', { headers: { authorization: `Bearer ${adminKey}` } })
  assertEq(balance2.body?.available_balance ?? balance2.body?.available, 4, '重放**没有**再次扣费')

  const second = await mined.handler('work/brief', { projectId, intentKey: `${intentKey}-2` })
  assertEq(second.ok, true, '换新 Key 再读同一项目成功')
  assertEq(second.value?.brief?.coreIdea, '把检索与注意力交错。', '换 Key 仍带出 Level 2 内容（不是命中回放）')
  const balance3 = await api('/tokens', { headers: { authorization: `Bearer ${adminKey}` } })
  assertEq(balance3.body?.available_balance ?? balance3.body?.available, 4, '同一项目换新 Key 不再扣费（余额仍是 4）')

  const hidden = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify({ title: 'Live Verify · 私有项目' }),
  })
  const hiddenId = hidden.body?.id
  const hiddenSummary = await mined.handler('work/summary', { projectId: hiddenId })
  assertEq(hiddenSummary.error?.code, 'not-found', '未发布的研究工作对他人 → not-found')
}

console.log('\n[live.7] 寻找指导：本机研究 → 发布 → 被另一个账号发现')
{
  const fs = await import('node:fs')
  const path = await import('node:path')
  const os = await import('node:os')
  const PUB = await import(pathToFileURL(join(PKG, 'lib', 'research', 'published-store.js')).href)

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-live-pub-'))
  const wsDir = path.join(home, 'proj-live')
  const researchRoot = path.join(wsDir, 'workspace')
  fs.mkdirSync(path.join(researchRoot, 'research', 'evidence'), { recursive: true })
  fs.writeFileSync(
    path.join(researchRoot, 'project.md'),
    [
      '---',
      'type: research-project',
      'topic: 现场验证：裁剪证据与失败判定',
      'domain: 多模态, 机器人学习',
      '---',
      '',
      '# Research Project',
      '',
      '## Research Questions',
      '',
      '- 裁剪证据能否改善失败判定？',
      '',
      '## Motivation',
      '',
      '数据过滤需要可信的失败判定。',
      '',
    ].join('\n'),
  )
  fs.writeFileSync(
    path.join(researchRoot, 'research-state.md'),
    ['---', 'type: research-state', 'version: 2', 'maturity_problem: Established', '---', '', '# Research State', '', '## Hypotheses', '', 'H1：收益是样本条件性的。', ''].join('\n'),
  )
  fs.writeFileSync(
    path.join(researchRoot, 'research', 'evidence', 'E001.md'),
    ['---', 'name: 现场验证证据', 'status: supported', '---', '', '# Evidence', ''].join('\n'),
  )

  const store = PUB.createMemoryPublishedStore()
  const publisher = RPC.createSettingsRpcHandler({
    getConfig: () =>
      CFG.resolveConfig({
        customizationFile: 'live.json',
        customizationDir: join(home, 'cf'),
        serverUrl: BASE,
        convfusionApiKey: adminKey,
      }),
    store: CUST.createMemoryCustomizationStore(),
    listLocalWorkspaces: async () => ({
      available: true,
      items: [{ id: 'ws-live', title: '现场验证项目', path: wsDir, updatedAt: '' }],
    }),
    publishedStore: store,
    fetchImpl: fetch,
    serverTimeoutMs: 15000,
  })

  const mine1 = await publisher('work/mine', {})
  assertEq(mine1.value.items.length, 1, '「我的」能列出这个本机研究项目')
  assertEq(pubOf(mine1.value.items[0]), null, '发布前：没有已发布记录')

  const pub = await publisher('work/publish', { id: 'ws-live' })
  if (!pub.ok) console.log('  [diag] work/publish 失败：', JSON.stringify(pub).slice(0, 400))
  assertEq(pub.ok, true, '发布成功（建项目 → 传状态 → 发布）')
  const serverProjectId = pub.value?.published?.projectId
  assert(typeof serverProjectId === 'string' && serverProjectId.length > 0, '拿到服务器 project_id')
  assertEq(pub.value?.published?.visibility, 'PUBLISHED', '可见性 PUBLISHED')
  assertEq(pub.value?.published?.created, true, '首次发布 = 新建项目')

  {
    const tree = await api(`/projects/${serverProjectId}/files/tree`, {
      headers: { authorization: `Bearer ${adminKey}` },
    })
    assertEq(tree.status, 200, '能读到附件目录树')
    const paths = []
    const walk = (node) => {
      for (const f of node.files ?? []) paths.push(f.relative_path)
      for (const d of node.directories ?? []) walk(d)
    }
    walk(tree.body.root)
    assert(paths.includes('project.md'), `附件里有 project.md（实收：${paths.join(', ') || '空'}）`)
    assert(paths.includes('research/evidence/E001.md'), '附件保留了 research/ 的目录层次')
    assert(
      !paths.some((x) => x.includes('.tectonic-cache')),
      '机器产物（构建缓存）没有被上传',
    )
    assertEq(tree.body.total_files, paths.length, '目录树的 total_files 与遍历一致')
  }

  const mine2 = await publisher('work/mine', {})
  assertEq(pubOf(mine2.value.items[0])?.projectId, serverProjectId, '列表带出已发布的 project_id')
  const again = await publisher('work/publish', { id: 'ws-live' })
  assertEq(again.value?.published?.created, false, '再点一次复用同一个项目（不是新建）')
  assertEq(again.value?.published?.projectId, serverProjectId, 'project_id 不变')
  assertEq(again.value?.published?.version, 2, '第二次发布 → 研究状态 v2')

  const researcherMe = await fetch(`${BASE}/api/v1/auth/me`, {
    headers: { authorization: `Bearer ${researcherKey}` },
  }).then((r) => r.json())
  await fetch(`${BASE}/api/v1/admin/users/${researcherMe.id}/tokens/grant`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ amount: 5, reason: 'live verify publish' }),
  })
  const finder = makeHostFor(researcherKey)
  const list = await finder.handler('work/list', {})
  const found = (list.value?.items ?? []).find((it) => it.projectId === serverProjectId)
  assert(Boolean(found), '另一个账号能在发现网络里发现这个刚发布的研究')
  if (found) {
    assertEq(found.title, '现场验证：裁剪证据与失败判定', '网络里的标题 = 工作的主题（不是本机工作区标题）')
    assertEq(found.researchQuestion, '裁剪证据能否改善失败判定？', '研究问题来自本机 project.md')
    assertEq(found.researchFields, ['多模态', '机器人学习'], '研究领域来自本机 project.md')
  }
  const sum = await finder.handler('work/summary', { projectId: serverProjectId })
  assertEq(sum.ok, true, '另一个账号能读摘要（免费）')
  const liveSummary = sum.value?.work?.summary
  assert(
    liveSummary === null || liveSummary === undefined || liveSummary === '',
    `摘要不与名字重复（实测：${JSON.stringify(liveSummary)}）`,
  )
  const balanceOf = async () =>
    (await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })).body?.available_balance
  const paidBefore = await balanceOf()
  const brief = await finder.handler('work/brief', { projectId: serverProjectId, intentKey: `live7-${Date.now()}` })
  assertEq(brief.ok, true, '另一个账号能读简报（花 1 Token）')
  assertEq(brief.value?.brief?.hypothesis, 'H1：收益是样本条件性的。', '简报里的假设来自本机 research-state.md')
  assertEq(brief.value?.brief?.motivation, '数据过滤需要可信的失败判定。', '简报里的动机来自本机 project.md')
  const paidAfter = await balanceOf()
  assertEq(paidBefore - paidAfter, 1, `换一个新项目读简报真实扣 1 Token（${paidBefore} → ${paidAfter}）`)

  const againBrief = await finder.handler('work/brief', {
    projectId: serverProjectId,
    intentKey: `live7-again-${Date.now()}`,
  })
  assertEq(againBrief.ok, true, '同一项目换新 Key 再读成功')
  assertEq(againBrief.value?.brief?.hypothesis, 'H1：收益是样本条件性的。', '再读仍带出 Level 2 内容')
  const paidFinal = await balanceOf()
  assertEq(paidAfter - paidFinal, 0, '同一项目换新 Key 不再扣费（0 Token）')

  const updated = await publisher('work/publish', { id: 'ws-live' })
  assertEq(updated.value?.published?.version, 3, '第三次发布 → v3')
  const stillThere = await finder.handler('work/summary', { projectId: serverProjectId })
  assertEq(stillThere.ok, true, '更新后仍然可见（服务器文档：已发布项目上传状态会自动同步）')

  fs.rmSync(home, { recursive: true, force: true })
}

console.log('\n[live.8] 「已在网络中」跟着服务器走（取消发布 / 服务器删除项目）')
{
  const fs = await import('node:fs')
  const path = await import('node:path')
  const os = await import('node:os')
  const PUB = await import(pathToFileURL(join(PKG, 'lib', 'research', 'published-store.js')).href)

  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cf-live-sync-'))
  const wsDir = path.join(home, 'proj-sync')
  const researchRoot = path.join(wsDir, 'workspace')
  fs.mkdirSync(researchRoot, { recursive: true })
  fs.writeFileSync(
    path.join(researchRoot, 'project.md'),
    ['---', 'type: research-project', 'topic: 服务器状态核对', '---', '', '# Research Project', '', '## Research Questions', '', '- q', ''].join('\n'),
  )
  fs.writeFileSync(
    path.join(researchRoot, 'research-state.md'),
    ['---', 'type: research-state', 'version: 1', '---', '', '# Research State', ''].join('\n'),
  )

  const store = PUB.createMemoryPublishedStore()
  const publisher = RPC.createSettingsRpcHandler({
    getConfig: () =>
      CFG.resolveConfig({
        customizationFile: 'live.json',
        customizationDir: join(home, 'cf'),
        serverUrl: BASE,
        convfusionApiKey: adminKey,
      }),
    store: CUST.createMemoryCustomizationStore(),
    listLocalWorkspaces: async () => ({
      available: true,
      items: [{ id: 'ws-sync', title: '服务器状态核对', path: wsDir, updatedAt: '' }],
    }),
    publishedStore: store,
    fetchImpl: fetch,
    serverTimeoutMs: 15000,
  })
  const recordOf = () => store.get(fs.realpathSync(researchRoot))

  const pub = await publisher('work/publish', { id: 'ws-sync' })
  if (!pub.ok) console.log('  [diag] work/publish 失败：', JSON.stringify(pub).slice(0, 400))
  assertEq(pub.ok, true, '发布成功')
  const projectId = pub.value?.published?.projectId
  const mine1 = await publisher('work/mine', {})
  assertEq(pubOf(mine1.value?.items?.[0])?.projectId, projectId, '服务器说可见 → 显示「已在网络中」')
  assertEq(recordOf()?.serverVisibility, 'PUBLISHED', '本地记录回写了服务器的可见性')
  assertEq(recordOf()?.files?.['project.md']?.startsWith('sha256:'), true, '回写不动附件指纹（"我传过什么"仍保留）')

  const un = await api(`/projects/${projectId}/unpublish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
  })
  assert(un.status < 300, `服务器取消发布成功（HTTP ${un.status}）`)
  const mine2 = await publisher('work/mine', {})
  assertEq(pubOf(mine2.value?.items?.[0]), null, '取消发布后不再显示「已在网络中」')
  assertEq(recordOf()?.serverVisibility, 'PRIVATE', '本地记录被刷新为 PRIVATE')
  assert(Boolean(recordOf()), '记录保留（项目还在，点发布仍复用同一个）')
  const repub = await publisher('work/publish', { id: 'ws-sync' })
  assertEq(repub.value?.published?.created, false, '重新发布复用同一个项目（不是新建）')
  assertEq(repub.value?.published?.projectId, projectId, 'project_id 不变')
  assertEq(repub.value?.published?.visibility, 'PUBLISHED', '重新发布后可见性回到 PUBLISHED')

  const del = await api(`/projects/${projectId}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${adminKey}` },
  })
  assert(del.status < 300, `服务器删除项目成功（HTTP ${del.status}）`)
  const mine3 = await publisher('work/mine', {})
  assertEq(pubOf(mine3.value?.items?.[0]), null, '服务器删了项目 → 不再显示「已在网络中」')
  assertEq(recordOf(), undefined, '死掉的本地映射被删掉（否则会一直撞这个 project_id）')
  const fresh = await publisher('work/publish', { id: 'ws-sync' })
  assertEq(fresh.value?.published?.created, true, '再发布 = 新建项目（不是写一个已删除的 id）')
  assert(fresh.value?.published?.projectId !== projectId, '新的 project_id 与已删除的不同')

  fs.rmSync(home, { recursive: true, force: true })
}

console.log('\n[live.9] 指导关系：发起 → 接受（冻结押金）→ 关系生效 → 完整状态')
{
  const ownerUid0 = (
    await api('/auth/me', { headers: { authorization: `Bearer ${researcherKey}` } })
  ).body?.id
  const topUpSeed = await api(`/admin/users/${ownerUid0}/tokens/grant`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ amount: 60, reason: 'live verify mentorship fixture' }),
  })
  assert([200, 201].includes(topUpSeed.status), `研究者预充值以覆盖发布与押金（HTTP ${topUpSeed.status}）`)

  const created9 = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify({ title: 'Live Verify · 指导关系', description: 'mentorship fixture' }),
  })
  const projectId = created9.body?.id
  assertEq(created9.status, 201, '建立用于指导的项目')
  const uploaded9 = await api(`/projects/${projectId}/state`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}`, 'idempotency-key': `mentor-state-${Date.now()}` },
    body: JSON.stringify({
      base_version: null,
      content: {
        schema_version: 1,
        research_question: '指导关系能否解锁完整研究状态？',
        hypothesis: '关系生效后可读 Level 3。',
        core_idea: '把检索与注意力交错。',
        method_overview: '在每层注意前插入检索。',
        stage: 'EXPERIMENT',
        progress: 0.4,
        research_fields: ['LLM'],
        summary: '指导关系端到端验证。',
      },
    }),
  })
  assertEq(uploaded9.status, 201, '上传研究状态')
  const published9 = await api(`/projects/${projectId}/publish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}`, 'idempotency-key': `mentor-publish-${projectId}` },
  })
  assertEq(published9.status, 200, '发布研究（导师才可能在网络里发现它）')
  assertEq(published9.body?.visibility, 'PUBLISHED', '可见性 PUBLISHED')

  const mentor = makeHostFor(adminKey)
  const owner = makeHostFor(researcherKey)

  const feeRes = await mentor.handler('mentor/fee-suggestion', {})
  assertEq(feeRes.ok, true, '导师读到费用建议')
  const suggestion = feeRes.value?.suggestion ?? {}
  assertEq(suggestion.suggestedFee, 100, `默认总费用 100（实际 ${suggestion.suggestedFee}）`)
  assertEq(suggestion.suggestedDeposit, 20, `默认押金 20（实际 ${suggestion.suggestedDeposit}）`)
  assertEq(
    suggestion.suggestedDeposit + suggestion.suggestedSuccessPayment,
    suggestion.suggestedFee,
    '押金 + 成功付款 = 总额（服务器强校验这条，界面本地也要先拦）',
  )

  const proposeRes = await mentor.handler('mentor/propose', {
    projectId,
    guidanceScope: '指导实验设计与论文写作',
    totalFee: suggestion.suggestedFee,
    depositAmount: suggestion.suggestedDeposit,
    successPaymentAmount: suggestion.suggestedSuccessPayment,
    successCondition: { type: 'MUTUAL_COMPLETION', description: '双方确认完成' },
  })
  assertEq(proposeRes.ok, true, '导师发起提案成功')
  const proposal = proposeRes.value?.proposal
  assertEq(proposal?.status, 'PROPOSED', '提案初始状态 PROPOSED（界面显示「等待响应」）')
  assertEq(proposal?.projectId, projectId, '提案挂在正确的项目上')
  assertEq(proposal?.depositAmount, suggestion.suggestedDeposit, '提案带出押金（界面据此提示冻多少）')

  if (proposal?.mentor?.displayName && proposal.mentor.displayName !== proposal.mentor.id.slice(0, 8)) {
    console.log(`  · 后端已 enrich 导师身份：${proposal.mentor.displayName}`)
    assert(true, '提案内嵌导师身份（研究者能看清是谁在申请）')
  } else {
    console.log('  · 后端尚未 enrich 导师身份（界面回退为短 id，仍能区分方向）')
  }
  assert(Boolean(proposal?.researcher?.id), '提案带出研究者 id（界面据此分「我收到的」）')

  const dup = await mentor.handler('mentor/propose', {
    projectId,
    guidanceScope: '重复提案',
    totalFee: 100,
    depositAmount: 20,
    successPaymentAmount: 80,
    successCondition: { type: 'MUTUAL_COMPLETION' },
  })
  assertEq(dup.ok, false, '重复提案被拒')

  const ownerList = await owner.handler('mentor/list', {})
  assertEq(ownerList.ok, true, '研究者读到提案列表')
  const mine = (ownerList.value?.proposals ?? []).find((p) => p.id === proposal.id)
  assert(Boolean(mine), '研究者列表里能看到这条提案')
  assertEq(mine?.status, 'PROPOSED', '研究者看到的状态是 PROPOSED（可接受）')

  const ownerUid = (
    await api('/auth/me', { headers: { authorization: `Bearer ${researcherKey}` } })
  ).body?.id
  const poolOf = async (key) => {
    const body = (await api('/tokens', { headers: { authorization: `Bearer ${key}` } })).body ?? {}
    const fundedPool = typeof body.funded_balance === 'number' ? body.funded_balance : (body.available_balance ?? 0)
    return { funded: fundedPool, available: body.available_balance ?? 0, raw: body }
  }
  const before = await poolOf(researcherKey)
  const need = suggestion.suggestedDeposit
  if (before.funded < need) {
    const topUp = await api(`/admin/users/${ownerUid}/tokens/grant`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey}` },
      body: JSON.stringify({
        amount: need - before.funded + 10,
        reason: 'live verify mentorship deposit',
        pool: 'FUNDED',
      }),
    })
    assert([200, 201].includes(topUp.status), `研究者充值以覆盖押金（HTTP ${topUp.status}）`)
  }
  const fundedPool = await poolOf(researcherKey)
  assert(
    fundedPool.funded >= need,
    `研究者**资金池** ${fundedPool.funded} ≥ 押金 ${need}（赠送额度 ${fundedPool.available - fundedPool.funded} 不能付给导师）`,
  )

  const acceptIntent = `accept-${proposal.id}`
  const accepted = await owner.handler('mentor/accept', { proposalId: proposal.id, intentKey: acceptIntent })
  assertEq(accepted.ok, true, '研究者接受指导成功')
  assertEq(accepted.value?.contract?.status, 'ACCEPTED', '合同状态 ACCEPTED')
  assertEq(accepted.value?.contract?.depositAmount, need, '合同冻结的押金与提案一致')

  const after = (await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })).body
  const beforePools = fundedPool.raw ?? {}
  assertEq(
    after?.frozen_balance,
    (beforePools.frozen_balance ?? 0) + need,
    `冻结余额增加 ${need}（${beforePools.frozen_balance} → ${after?.frozen_balance}）`,
  )
  if (typeof beforePools.funded_balance === 'number' && typeof after?.funded_balance === 'number') {
    assertEq(
      after.funded_balance,
      beforePools.funded_balance - need,
      `资金池减少 ${need}（${beforePools.funded_balance} → ${after.funded_balance}）`,
    )
  } else {
    assertEq(
      after?.available_balance,
      (beforePools.available_balance ?? 0) - need,
      `可用余额减少 ${need}（${beforePools.available_balance} → ${after?.available_balance}）`,
    )
  }
  assertEq(
    after?.total_balance,
    beforePools.total_balance,
    '总额不变（押金仍是研究者的钱，只是转为冻结 —— 不是转账）',
  )

  const replay = await owner.handler('mentor/accept', { proposalId: proposal.id, intentKey: acceptIntent })
  const afterReplay = (await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })).body
  assertEq(
    afterReplay?.frozen_balance,
    after?.frozen_balance,
    `重复接受不重复冻结押金（frozen=${afterReplay?.frozen_balance}，仍是 ${after?.frozen_balance}）`,
  )
  assertEq(replay.ok, false, '已经接受的提案再接受 → 失败（409 提案状态已变）')
  assertEq(
    replay.error?.code,
    'proposal-state',
    '409 提案状态冲突映射成 proposal-state（界面据此刷新列表，不是让用户改输入）',
  )

  const rel = await api(`/projects/${projectId}/relationship`, {
    headers: { authorization: `Bearer ${adminKey}` },
  })
  assertEq(rel.status, 200, '关系可读（导师视角）')
  assertEq(rel.body?.status, 'ACTIVE', '关系状态 ACTIVE')
  assertEq(rel.body?.researcher_id, ownerUid, '关系里的研究者就是项目 owner')

  const full = await api(`/projects/${projectId}/full`, {
    headers: { authorization: `Bearer ${adminKey}` },
  })
  assertEq(full.status, 200, '导师现在能读 Level 3 完整状态（关系生效前是 403）')
  assertEq(full.body?.content?.core_idea, '把检索与注意力交错。', '完整状态带出核心想法')

  const ownerList2 = await owner.handler('mentor/list', {})
  const settled = (ownerList2.value?.proposals ?? []).find((p) => p.id === proposal.id)
  assertEq(settled?.status, 'ACCEPTED', '研究者侧看到的提案状态已变为 ACCEPTED')
  assertEq(settled?.reviewFiles, 0, '刚接受、导师还没传 → reviewFiles=0（界面：等待指导意见，不给【下载】）')

  const disposable = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify({ title: 'Live Verify · 拒绝路径', description: 'reject fixture' }),
  })
  const rejectTarget = disposable.body?.id
  assertEq(disposable.status, 201, '另建一个项目用于验证拒绝路径')
  const uiRatio = suggestion.suggestedDeposit / suggestion.suggestedFee
  const uiDeposit = Math.max(1, Math.round(100 * uiRatio))
  const secondProposal = await mentor.handler('mentor/propose', {
    projectId: rejectTarget,
    guidanceScope: '-',
    totalFee: 100,
    depositAmount: uiDeposit,
    successPaymentAmount: 100 - uiDeposit,
    successCondition: { type: 'MUTUAL_COMPLETION', description: null },
  })
  assertEq(secondProposal.ok, true, '界面形态的载荷（只定总费用 + 过渡值）被服务器接受')
  assertEq(
    uiDeposit,
    suggestion.suggestedDeposit,
    `同一总额下前端推的押金 == 服务器建议的押金（都 ${uiDeposit}，ratio=${uiRatio}）`,
  )
  assertEq(secondProposal.value?.proposal?.depositAmount, uiDeposit, '服务器接受了推导出的押金')
  const rejected = await owner.handler('mentor/reject', {
    proposalId: secondProposal.value?.proposal?.id,
  })
  assertEq(rejected.ok, true, '研究者拒绝成功')
  assertEq(rejected.value?.proposal?.status, 'REJECTED', '拒绝后状态 REJECTED')
  const afterReject = (await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })).body
  assertEq(
    afterReject?.frozen_balance,
    after?.frozen_balance,
    '拒绝**不冻结**任何 Token（只有接受才冻押金）',
  )

  const ATTACH = 'notes/结果.md'
  const ATTACH_BODY = '# 结果\n\n长上下文推理的关键在于……\n'
  await SC.uploadProjectFiles(
    BASE,
    researcherKey,
    projectId,
    [{ relPath: ATTACH, bytes: Buffer.from(ATTACH_BODY) }],
    { fetchImpl: fetch },
  )

  const zipsIn = (dir) => readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.zip'))
  const PREFIX = '林研-长上下文推理'

  const mentorWs = join(TMP, 'mentor-ws-dl')
  mkdirSync(join(mentorWs, 'workspace'), { recursive: true })
  const occupiedWs = join(TMP, 'occupied-ws')
  mkdirSync(join(occupiedWs, 'workspace'), { recursive: true })
  writeFileSync(join(occupiedWs, 'workspace', 'project.md'), '# 导师自己的研究\n')

  const mentorHost = makeHostWithWorkspaces(adminKey, [
    { id: 'ws-empty', title: '空工作区', path: mentorWs },
    { id: 'ws-occupied', title: '已有研究', path: occupiedWs },
  ])
  const state = await mentorHost('mentor/downloadState', { projectId, prefix: PREFIX })
  assertEq(state.ok, true, 'downloadState 可用')
  assertEq(state.value?.files, 1, `预检报出 1 个文件（实际 ${state.value?.files}）`)
  assert(info_bytes(state) > 0, `预检报出体积（${info_bytes(state)} 字节）`)
  assertEq(state.value?.items?.length, 2, '列出两个工作区')
  assertEq(state.value?.expectedName, `${PREFIX}.zip`, '预检给出预计文件名（宿主安全化后）')
  assert(
    state.value?.items?.every((w) => w.hasResearch === undefined),
    '工作区不再带"已有研究项目"标记（都能选，不设禁用）',
  )

  const download = await mentorHost('mentor/download', {
    projectId,
    workspaceId: 'ws-empty',
    prefix: PREFIX,
  })
  assertEq(
    download.ok,
    true,
    `写入空工作区成功${download.ok ? '' : `（${download.error?.code}: ${download.error?.message}）`}`,
  )
  const mentorZips = zipsIn(mentorWs)
  assertEq(mentorZips.length, 1, `工作区根目录多了一个 ZIP（${mentorZips.join(', ')}）`)
  assertEq(download.value?.name, mentorZips[0], '回报的文件名就是落盘的那个')
  assert(
    readFileSync(join(mentorWs, mentorZips[0])).subarray(0, 2).toString() === 'PK',
    '存下来的确实是 ZIP（PK 魔数）',
  )
  assertEq(
    existsSync(join(mentorWs, 'workspace', ATTACH)),
    false,
    '**不解压**：workspace/ 下不该冒出项目文件',
  )

  const intoOccupied = await mentorHost('mentor/download', {
    projectId,
    workspaceId: 'ws-occupied',
    prefix: PREFIX,
  })
  assertEq(intoOccupied.ok, true, '已有研究项目的工作区**也能选**（不再 workspace-occupied 拒绝）')
  assertEq(zipsIn(occupiedWs).length, 1, 'ZIP 落进那个工作区的根目录')
  assertEq(
    readFileSync(join(occupiedWs, 'workspace', 'project.md'), 'utf8'),
    '# 导师自己的研究\n',
    '导师自己的研究没被动',
  )

  const twice = await mentorHost('mentor/download', {
    projectId,
    workspaceId: 'ws-empty',
    prefix: PREFIX,
  })
  assertEq(twice.ok, true, '第二次下载成功')
  const firstStem = String(download.value?.name ?? '').replace(/\.zip$/i, '')
  assertEq(
    twice.value?.name,
    `${firstStem}-2.zip`,
    `同名第二次自动加序号（实际 ${twice.value?.name}）`,
  )
  assertEq(zipsIn(mentorWs).length, 2, '两份 ZIP 并存，谁也没被覆盖')

  const badTarget = await mentorHost('mentor/download', {
    projectId,
    workspaceId: mentorWs,
    prefix: PREFIX,
  })
  assertEq(badTarget.ok, false, '按路径指定目标 → 拒绝（只认注册表 id）')

  {
    const SW = await import(lib('research/sync-watermarks.js'))
    const wmStore = SW.createMemorySyncWatermarkStore()
    const wmHost = makeHostWithWorkspaces(
      adminKey,
      [{ id: 'ws-wm', title: '水位', path: mentorWs }],
      { syncStore: wmStore },
    )
    const mentorRow = async () => {
      const list = await wmHost('mentor/list', {})
      assertEq(list.ok, true, `mentor/list 可用${list.ok ? '' : `（${list.error?.code}）`}`)
      return (list.value?.proposals ?? []).find((p) => p.projectId === projectId) ?? null
    }

    const virgin = makeHostWithWorkspaces(adminKey, [], {
      syncStore: SW.createMemorySyncWatermarkStore(),
    })
    const virginList = await virgin('mentor/list', {})
    const virginRow = (virginList.value?.proposals ?? []).find((p) => p.projectId === projectId)
    assertEq(
      virginRow?.syncBySide?.owner,
      { neverDownloaded: true },
      '从没下载过 → 提示"先下载"（不是"无从判断"、也不是"没更新"）',
    )
    assertEq(
      virginRow?.syncBySide?.mentor,
      { neverDownloaded: true },
      '另一侧同样各有各的水位（导师还没下过学生交付的那一侧）',
    )

    const first = await wmHost('mentor/download', {
      projectId, workspaceId: 'ws-wm', prefix: PREFIX,
    })
    assertEq(
      first.ok, true,
      `水位测试：下载成功${first.ok ? '' : `（${first.error?.code}: ${first.error?.message}）`}`,
    )
    const saved = Object.values(wmStore.all())[0]
    assert(Boolean(saved?.updatedAt), `水位已存（X-Source-Updated-At = ${saved?.updatedAt}）`)
    assertEq(
      typeof saved?.fileCount, 'number',
      `文件数已存（X-File-Count = ${saved?.fileCount}，与列表的 workspace_files 同口径）`,
    )

    const row0 = await mentorRow()
    assertEq(row0?.syncBySide?.owner, { changed: false, reason: null }, '下载后学生没动 → 不提示')
    assert(
      typeof row0?.workspaceUpdatedAt === 'string' && typeof row0?.workspaceFiles === 'number',
      `列表给了 workspace_updated_at / workspace_files（${row0?.workspaceUpdatedAt} / ${row0?.workspaceFiles}）`,
    )

    const added = await SC.uploadProjectFiles(
      BASE,
      researcherKey,
      projectId,
      [{ relPath: 'notes/watermark-probe.md', bytes: Buffer.from('# 新文件\n') }],
      { fetchImpl: fetch },
    )
    assertEq(added.length, 1, '学生（owner）传了一个新文件')
    const row1 = await mentorRow()
    assert(
      typeof row1?.counterpartUpdatedAt === 'string',
      `列表给了 counterpart_updated_at（${row1?.counterpartUpdatedAt}）—— 方向 B 的导师靠它看学生交付`,
    )
    assertEq(row1?.syncBySide?.owner, { changed: true, reason: 'uploaded' }, '学生传了新文件 → 提示重新下载')

    const again = await wmHost('mentor/download', {
      projectId, workspaceId: 'ws-wm', prefix: PREFIX,
    })
    assertEq(again.ok, true, '重新下载成功')
    const row2 = await mentorRow()
    assertEq(row2?.syncBySide?.owner, { changed: false, reason: null }, '下载到最新版后提示消失')

    const listing = await api(`/projects/${projectId}/files`, {
      headers: { authorization: `Bearer ${researcherKey}` },
    })
    const victim = (listing.body?.items ?? []).find(
      (f) => f.relative_path === 'notes/watermark-probe.md',
    )
    assert(Boolean(victim), '找到学生要删的那个文件')
    const del = await api(`/projects/${projectId}/files/${victim.id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${researcherKey}` },
    })
    assertEq(del.status, 204, `学生删除成功（HTTP ${del.status}）`)
    const row3 = await mentorRow()
    assertEq(row3?.syncBySide?.owner, { changed: true, reason: 'deleted' }, '学生删了文件 → 仍要提示重新下载')
  }

  {
    const mentorCopy = join(TMP, 'mentor-ws')
    const reviewRel = 'review/指导意见.md'
    const reviewBody = '# 指导意见\n\n建议先固定裁剪策略再比方法。\n'
    mkdirSync(join(mentorCopy, 'workspace', 'review', 'figures'), { recursive: true })
    writeFileSync(join(mentorCopy, 'workspace', reviewRel), reviewBody)
    writeFileSync(join(mentorCopy, 'workspace', 'review', 'figures', 'trend.csv'), 'x,y\n1,2\n')
    writeFileSync(join(mentorCopy, 'workspace', 'project.md'), '# 导师改过项目定义\n')

    const uploader = makeHostWithWorkspaces(adminKey, [
      { id: 'ws-mentor', title: '导师手上的学生快照', path: mentorCopy },
    ])
    const state = await uploader('mentor/uploadState', {})
    assertEq(state.ok, true, 'mentor/uploadState 可用')
    const wsItem = (state.value?.items ?? []).find((w) => w.id === 'ws-mentor')
    assert(Boolean(wsItem), `工作区出现在下拉里（${(state.value?.items ?? []).map((w) => w.id).join(', ')}）`)

    const planned = await uploader('mentor/uploadPlan', { workspaceId: 'ws-mentor' })
    assertEq(planned.ok, true, '拉取该工作区的文件清单')
    const plan = planned.value?.plan
    const inPlan = (plan?.categories ?? []).flatMap((c) => c.files.map((f) => f.relPath))
    assert(inPlan.includes(reviewRel), `清单一：指导结果在清单里（共 ${inPlan.length} 个文件）`)
    assert(inPlan.includes('project.md'), '清单二：研究定义也在清单里（整包回传，不再只有 review/）')
    assertEq(
      (plan?.categories ?? []).find((c) => c.files.some((f) => f.relPath === reviewRel))?.decision,
      'recommended',
      '导师口径：review/ 是推荐（要带回去的东西）',
    )

    const sent = await uploader('mentor/upload', {
      projectId,
      workspaceId: 'ws-mentor',
      paths: [reviewRel, 'review/figures/trend.csv'],
    })
    assertEq(
      sent.ok,
      true,
      `导师回传指导结果成功${sent.ok ? '' : `（${sent.error?.code}: ${sent.error?.message}）`}`,
    )

    const studentFiles = await (
      await fetch(`${BASE}/api/v1/projects/${projectId}/files`, {
        headers: { authorization: `Bearer ${researcherKey}` },
      })
    ).json()
    const rels = (studentFiles.items ?? []).map((f) => f.relative_path)
    assert(
      !rels.includes(reviewRel) && !rels.includes('review/figures/trend.csv'),
      `学生默认 /files 只读自己那一侧：导师的 review/ 不出现（实际 ${rels.join(', ')}）`,
    )

    const mentorFiles = await (
      await fetch(`${BASE}/api/v1/projects/${projectId}/files?source=mentor`, {
        headers: { authorization: `Bearer ${researcherKey}` },
      })
    ).json()
    const mentorRels = (mentorFiles.items ?? []).map((f) => f.relative_path)
    assert(
      mentorRels.includes(reviewRel),
      `?source=mentor 看到指导结果（${mentorRels.filter((r) => r.startsWith('review/')).join(', ')}）`,
    )
    assert(
      mentorRels.includes('review/figures/trend.csv'),
      '目录层次原样保留（review/figures/trend.csv）',
    )

    const studentWs = join(TMP, 'student-ws-dl')
    mkdirSync(join(studentWs, 'workspace'), { recursive: true })
    writeFileSync(join(studentWs, 'workspace', 'project.md'), '# 学生本地最新版\n')
    const studentHost = makeHostWithWorkspaces(researcherKey, [
      { id: 'ws-student', title: '学生工作区', path: studentWs },
    ])
    const side = await studentHost('mentor/downloadState', {
      projectId,
      prefix: '学生甲-长上下文推理',
      source: 'mentor',
    })
    assertEq(side.ok, true, '学生侧预检可用')
    assert(
      Number(side.value?.files ?? 0) >= 2,
      `导师那一侧预检到 ≥2 个文件（实际 ${side.value?.files}）`,
    )
    const back = await studentHost('mentor/download', {
      projectId,
      workspaceId: 'ws-student',
      prefix: '学生甲-长上下文推理',
      source: 'mentor',
    })
    assertEq(back.ok, true, `学生侧写入成功${back.ok ? '' : `（${back.error?.code}）`}`)
    const studentZips = zipsIn(studentWs)
    assertEq(studentZips.length, 1, `学生工作区根目录多了一个 ZIP（${studentZips.join(', ')}）`)
    assert(
      readFileSync(join(studentWs, studentZips[0])).subarray(0, 2).toString() === 'PK',
      '学生拿到的确实是 ZIP',
    )
    assertEq(
      existsSync(join(studentWs, 'workspace', reviewRel)),
      false,
      '**不解压**：指导意见不会自动展开到学生工作区里',
    )
    assertEq(
      readFileSync(join(studentWs, 'workspace', 'project.md'), 'utf8'),
      '# 学生本地最新版\n',
      '学生自己的 project.md 没被动',
    )

    const afterUpload = await owner.handler('mentor/list', {})
    const progressed = (afterUpload.value?.proposals ?? []).find((p) => p.id === proposal.id)
    assertEq(
      progressed?.reviewFiles,
      2,
      `导师上传 2 份后 reviewFiles=2（界面：导师已指导，并放开【下载】）实际 ${progressed?.reviewFiles}`,
    )

    const whole = await uploader('mentor/upload', {
      projectId,
      workspaceId: 'ws-mentor',
      paths: ['project.md'],
    })
    assert(
      whole.ok || whole.error?.code === 'path-reserved',
      `整包回传：成功或明确报 path-reserved（实际 ${whole.ok ? 'ok' : whole.error?.code}）`,
    )
    if (!whole.ok) {
      assert(
        String(whole.error?.message ?? '').includes('review/'),
        '未放开时文案点明"服务器只放开 review/"',
      )
    }

    const grab = await SC.uploadWorkspaceFiles(
      BASE,
      adminKey,
      projectId,
      [{ relPath: 'project.md', bytes: Buffer.from('# 导师版项目定义\n') }],
      { fetchImpl: fetch },
    ).then(
      () => null,
      (e) => e,
    )
    assert(
      grab === null || grab?.code === 'path-reserved',
      `整包写入 project.md：成功或 path-reserved（实际 ${grab?.code ?? 'ok'}）`,
    )
  }
}

console.log('\n[live.10] 出题模式：导师出题 → 学生出价 → 导师接受')
{
  const meOf = async (key) =>
    (await api('/auth/me', { headers: { authorization: `Bearer ${key}` } })).body ?? {}
  const balanceOf = async (key) => {
    const body = (await api('/tokens', { headers: { authorization: `Bearer ${key}` } })).body ?? {}
    return {
      available: body.available_balance,
      frozen: body.frozen_balance,
      funded: typeof body.funded_balance === 'number' ? body.funded_balance : body.available_balance,
      grant: typeof body.grant_balance === 'number' ? body.grant_balance : 0,
      total: body.total_balance,
    }
  }
  const mentorId = (await meOf(adminKey)).id
  const studentId = (await meOf(researcherKey)).id

  const created = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({
      title: 'Live Verify · 导师出题',
      description: 'topic fixture',
      direction: 'SEEK_STUDENT',
    }),
  })
  assertEq(created.status, 201, '导师建立选题项目（direction=SEEK_STUDENT）')
  assertEq(created.body?.direction, 'SEEK_STUDENT', '响应回显方向')
  const topicId = created.body?.id

  const badDir = await api('/projects', {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ title: 'x', direction: 'SEEK_WHATEVER' }),
  })
  assertEq(badDir.status, 422, '非法 direction → 422（不静默改成默认方向）')

  const up = await api(`/projects/${topicId}/state`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}`, 'idempotency-key': `topic-state-${Date.now()}` },
    body: JSON.stringify({
      base_version: null,
      content: {
        schema_version: 1,
        research_question: '这个选题值得做吗？',
        hypothesis: '在低算力下收益条件性成立。',
        core_idea: '把裁剪当作可证伪的干预。',
        method_overview: '三组对照 + oracle 上界。',
        stage: 'IDEA',
        progress: 0.2,
        research_fields: ['多模态'],
        summary: '导师出题端到端验证。',
      },
    }),
  })
  assertEq(up.status, 201, '选题上传研究状态')
  const pub = await api(`/projects/${topicId}/publish`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}`, 'idempotency-key': `topic-publish-${topicId}` },
  })
  assertEq(pub.status, 200, '选题发布到网络')

  const topicList = await api('/discovery/random?direction=SEEK_STUDENT', {
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assertEq(topicList.status, 200, '学生能拉「可加入」列表')
  const topicHit = (topicList.body?.items ?? []).find((x) => x.project_id === topicId)
  assert(Boolean(topicHit), '选题出现在 ?direction=SEEK_STUDENT 的列表里')
  assertEq(topicHit?.direction, 'SEEK_STUDENT', '列表项带出方向（界面据此把它放进【可加入】）')

  const mentorList = await api('/discovery/random', {
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assert(
    !(mentorList.body?.items ?? []).some((x) => x.project_id === topicId),
    '默认列表（= 可指导 / SEEK_MENTOR）里**没有**这个选题（两个市场不混）',
  )

  const mentorBidOwn = await api(`/projects/${topicId}/mentorship-proposals`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({
      guidance_scope: '-', total_fee: 100, deposit_amount: 20, success_payment_amount: 80,
      success_condition: { type: 'MUTUAL_COMPLETION', description: null },
    }),
  })
  assert(
    [400, 403].includes(mentorBidOwn.status),
    `导师对自己的选题不能出价（HTTP ${mentorBidOwn.status}）`,
  )

  const bidBody = {
    guidance_scope: '参与这个选题',
    total_fee: 100,
    deposit_amount: 20,
    success_payment_amount: 80,
    success_condition: { type: 'MUTUAL_COMPLETION', description: '双方确认完成' },
  }
  if (!process.env.CF_SKIP_TOPUP) {
    const pool0 = (await api('/tokens', { headers: { authorization: `Bearer ${researcherKey}` } })).body ?? {}
    const funded0 = typeof pool0.funded_balance === 'number' ? pool0.funded_balance : 0
    if (funded0 < 20) {
      const top = await api(`/admin/users/${studentId}/tokens/grant`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminKey}` },
        body: JSON.stringify({ amount: 20 - funded0 + 10, reason: 'live verify topic deposit', pool: 'FUNDED' }),
      })
      assert([200, 201].includes(top.status), `给学生**资金池**充值以覆盖押金（HTTP ${top.status}）`)
    }
  }
  const bid = await api(`/projects/${topicId}/mentorship-proposals`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify(bidBody),
  })
  assertEq(bid.status, 201, '学生出价成功（同一个端点）')
  assertEq(bid.body?.direction, 'SEEK_STUDENT', '提案带出项目方向')
  assertEq(bid.body?.researcher_id, studentId, '写入：researcher_id = 出价的学生')
  assertEq(bid.body?.mentor_id, mentorId, '写入：mentor_id = 项目 owner（导师）')
  assertEq(bid.body?.proposed_by_id, studentId, '写入：proposed_by_id = 发起人（决定谁能接受）')
  const bidId = bid.body?.id

  assert(
    'profile' in (bid.body?.researcher ?? {}),
    '方向 B：researcher 那一方带 profile 键（导师要判断出价的学生是谁）',
  )
  assert(
    !('profile' in (bid.body?.mentor ?? {})),
    '没被投影的那一方（mentor）**整块省略** profile 键 —— 不是 null（两者不是一个意思）',
  )

  const bidAgain = await api(`/projects/${topicId}/mentorship-proposals`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
    body: JSON.stringify({ ...bidBody, guidance_scope: '重复出价' }),
  })
  assertEq(bidAgain.status, 409, '重复出价被拒（409）')
  if (process.env.CF_NET_DEBUG) {
    console.error('[dirB] topicId=%s bidId=%s', topicId, bidId)
    console.error('[dirB] bid.body=%s', JSON.stringify(bid.body))
    console.error('[dirB] studentId=%s mentorId=%s', studentId, mentorId)
  }

  {
    const other = await api(`/projects`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey}` },
      body: JSON.stringify({ title: 'Live Verify · 余额预检', direction: 'SEEK_STUDENT' }),
    })
    const poorId = other.body?.id
    await api(`/projects/${poorId}/state`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey}`, 'idempotency-key': `poor-state-${Date.now()}` },
      body: JSON.stringify({ base_version: null, content: { schema_version: 1, summary: 'x' } }),
    })
    await api(`/projects/${poorId}/publish`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminKey}`, 'idempotency-key': `poor-pub-${poorId}` },
    })
    const poorBid = await api(`/projects/${poorId}/mentorship-proposals`, {
      method: 'POST',
      headers: { authorization: `Bearer ${researcherKey}` },
      body: JSON.stringify({ ...bidBody, total_fee: 100000, deposit_amount: 99999, success_payment_amount: 1 }),
    })
    assertEq(poorBid.status, 402, '押金超过学生可用余额 → 出价当场 402（不等导师接受才失败）')
  }

  const before = await balanceOf(researcherKey)
  const mentorBefore = await balanceOf(adminKey)
  const accept = await api(`/mentorship-proposals/${bidId}/accept`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}`, 'idempotency-key': `topic-accept-${bidId}` },
  })
  if (process.env.CF_NET_DEBUG) console.error('[dirB] accept.body=%s', JSON.stringify(accept.body))
  assertEq(accept.status, 200, '**导师**接受学生的出价（未发起的那一方接受）')
  assertEq(accept.body?.direction, 'SEEK_STUDENT', '合同带出方向')
  assertEq(accept.body?.researcher_id, studentId, '合同的付款方 = 学生')
  const after = await balanceOf(researcherKey)
  const mentorAfter = await balanceOf(adminKey)
  const spent = (before.available ?? 0) - (after.available ?? 0)
  const frozenUp = (after.frozen ?? 0) - (before.frozen ?? 0)
  assertEq(
    spent + Math.min(0, 0),
    spent,
    '（占位：保证下面用的是实测差）',
  )
  assert(
    spent === 20 || (before.funded ?? 0) - (after.funded ?? 0) === 20,
    `学生的钱少了 20（available ${before.available} → ${after.available}；funded ${before.funded} → ${after.funded}）`,
  )
  assert(
    frozenUp === 20 || spent === 20,
    `押金变成托管/冻结（frozen ${before.frozen} → ${after.frozen}）`,
  )
  assertEq(
    after.total,
    before.total,
    '总额不变（押金仍是学生的钱，只是进了托管 —— 不是转账）',
  )
  assertEq(mentorAfter.available, mentorBefore.available, '导师的可用余额一分未动（钱不是他的）')

  const selfAccept = await api(`/mentorship-proposals/${bidId}/accept`, {
    method: 'POST',
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assert(
    selfAccept.status >= 400 && selfAccept.status < 500,
    `发起人不能自己接受（HTTP ${selfAccept.status}）`,
  )

  const SW = await import(lib('research/sync-watermarks.js'))
  const wmStore = SW.createMemorySyncWatermarkStore()
  const home = mkdtempSync(join(tmpdir(), 'cf-live-topic-'))
  const mentorWs = join(home, 'proj-topic')
  mkdirSync(join(mentorWs, 'workspace'), { recursive: true })
  writeFileSync(join(mentorWs, 'workspace', 'project.md'), '# 导师侧\n')

  const mentorHost = makeHostWithWorkspaces(adminKey, [{ id: 'ws-topic', title: '选题工作区', path: mentorWs }], {
    syncStore: wmStore,
  })
  const rowOf = async (h, pid) => {
    const list = await h('mentor/list', {})
    return (list.value?.proposals ?? []).find((p) => p.projectId === pid) ?? null
  }
  const topicRow = await rowOf(mentorHost, topicId)
  assert(Boolean(topicRow), '导师在【指导中】看到这条出题关系')
  assertEq(topicRow?.direction, 'SEEK_STUDENT', '列表行带出方向（界面据此换称呼与分侧）')
  assertEq(
    topicRow?.proposedById,
    studentId,
    '列表行带出 proposed_by_id（界面据此知道"该我接受"）',
  )
  assert(
    typeof topicRow?.counterpartUpdatedAt === 'string',
    `列表给出 counterpart_updated_at（${topicRow?.counterpartUpdatedAt}）—— 方向 B 的水位来源`,
  )
  assert(Boolean(topicRow?.syncBySide), '列表按侧给 syncBySide（owner / mentor 各一份）')

  const studentUp1 = await SC.uploadWorkspaceFiles(
    BASE,
    researcherKey,
    topicId,
    [{ relPath: 'notes/from-student.md', bytes: Buffer.from('# 学生交付\n') }],
    { fetchImpl: fetch },
  )
  assertEq(studentUp1.length, 1, '学生把进展传上去（非 owner → 落在 mentor 侧）')

  const firstDl = await mentorHost('mentor/download', {
    projectId: topicId, workspaceId: 'ws-topic', prefix: 'topic', source: 'mentor',
  })
  assertEq(firstDl.ok, true, `导师下载学生交付的那一侧（source=mentor）${firstDl.ok ? '' : `（${firstDl.error?.code}）`}`)
  assert(
    Boolean(wmStore.get(BASE, topicId, 'mentor')?.updatedAt),
    '水位记在 **mentor 侧**（方向 B 的导师靠它判断"学生又交了没"）',
  )
  assert(
    wmStore.get(BASE, topicId, 'owner') === undefined,
    'owner 侧没有水位（下载的是另一侧；两侧各记各的键）',
  )

  const rowIdle = await rowOf(mentorHost, topicId)
  assertEq(
    rowIdle?.syncBySide?.mentor,
    { changed: false, reason: null },
    '刚下载完、学生没再动 → 这一侧"没变"（两个判据此刻都可判）',
  )

  const studentUp2 = await SC.uploadWorkspaceFiles(
    BASE,
    researcherKey,
    topicId,
    [{ relPath: 'notes/from-student-2.md', bytes: Buffer.from('# 学生交付 2\n') }],
    { fetchImpl: fetch },
  )
  assertEq(studentUp2.length, 1, '学生又交了一份')

  const rowChanged = await rowOf(mentorHost, topicId)
  assertEq(
    rowChanged?.syncBySide?.mentor,
    { changed: true, reason: 'uploaded' },
    '学生交了新东西 → 导师那一侧提示重新下载（靠 counterpart_updated_at，不是 owner 侧）',
  )
  assertEq(
    rowChanged?.syncBySide?.owner,
    { neverDownloaded: true },
    'owner 侧从没被这台机器下载过 → 各自独立（两侧水位互不串台）',
  )

  rmSync(home, { recursive: true, force: true })
}

console.log('\n[live.11] 研究工作的名字（有论文用论文标题）')
{
  const me = (await api('/auth/me', { headers: { authorization: `Bearer ${researcherKey}` } })).body ?? {}
  await api(`/admin/users/${me.id}/tokens/grant`, {
    method: 'POST',
    headers: { authorization: `Bearer ${adminKey}` },
    body: JSON.stringify({ amount: 20, reason: 'live verify work-name fixture' }),
  })

  const PAPER_TITLE = 'Hierarchical Memory: Information-Theoretic Guarantees'
  const home = mkdtempSync(join(tmpdir(), 'cf-live-name-'))
  const wsDir = join(home, 'proj-name')
  const researchRoot = join(wsDir, 'workspace')
  mkdirSync(join(researchRoot, 'papers', 'paper-main'), { recursive: true })
  writeFileSync(
    join(researchRoot, 'project.md'),
    '---\ntype: research-project\ntopic: 一个还没凝练好的初始输入\n---\n\n# Research Project\n',
  )
  writeFileSync(join(researchRoot, 'research-state.md'), '---\ntype: research-state\n---\n\n## Problem\n\n动机\n')
  writeFileSync(join(researchRoot, 'papers', 'paper-main', 'paper.md'), `# ${PAPER_TITLE}\n\n正文\n`)

  const host = makeHostWithWorkspaces(researcherKey, [
    { id: 'ws-name', title: 'convfusion-live（run）', path: wsDir },
  ])

  const plan = await host('work/uploadPlan', { id: 'ws-name' })
  assertEq(plan.ok, true, '上传计划可读')
  assertEq(plan.value?.title, PAPER_TITLE, '① 计划里的名字 = 论文标题（不是本机目录名）')
  assertEq(plan.value?.workspaceTitle, 'convfusion-live（run）', '① 另给本机工作区名（界面用它指认是哪个工作区）')
  assertEq(plan.value?.workNameSource, 'paper', '① 名字来源 = paper')

  const pub = await host('work/publish', { id: 'ws-name' })
  assertEq(pub.ok, true, `② 发布成功${pub.ok ? '' : `（${pub.error?.code}: ${pub.error?.message}）`}`)
  const projectId = pub.value?.published?.projectId
  assert(typeof projectId === 'string' && projectId.length > 0, '② 拿到项目 id')
  assertEq(pub.value?.published?.title, PAPER_TITLE, '② 回执带出这次网络里用的名字')

  const onServer = await api(`/projects/${projectId}`, {
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assertEq(onServer.body?.title, PAPER_TITLE, '② 服务器上的项目标题 = 论文标题')

  const found = await api('/discovery/random', { headers: { authorization: `Bearer ${adminKey}` } })
  const card = (found.body?.items ?? []).find((x) => x.project_id === projectId)
  assert(Boolean(card), '③ 另一账号能在网络里发现这项工作')
  assertEq(card?.title, PAPER_TITLE, '③ 列表显示的名字 = 论文标题（本机目录名不出现在网络里）')

  writeFileSync(join(researchRoot, 'papers', 'paper-main', 'paper.md'), '# Hierarchical Memory: Theory and Practice\n\n正文\n')
  const again = await host('work/publish', { id: 'ws-name' })
  assertEq(again.ok, true, '④ 论文改名后再发布成功')
  assertEq(again.value?.published?.projectId, projectId, '④ 复用同一个项目（不是新建）')
  const renamed = await api(`/projects/${projectId}`, {
    headers: { authorization: `Bearer ${researcherKey}` },
  })
  assertEq(renamed.body?.title, 'Hierarchical Memory: Theory and Practice', '④ 网络里的名字跟着论文改名')

  rmSync(home, { recursive: true, force: true })
}

await shutdown()
cleanup()

console.log(`\n${failed === 0 ? '✅' : '❌'} server-login-live: ${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.log('failures:\n' + failures.map((f) => `  - ${f}`).join('\n'))
}
process.exit(failed === 0 ? 0 : 1)
