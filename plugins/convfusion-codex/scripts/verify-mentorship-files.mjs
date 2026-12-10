#!/usr/bin/env node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'

const PKG = resolve(process.argv[2] || '.')
const lib = (f) => pathToFileURL(join(PKG, 'lib', f)).href

const RPC = await import(lib('settings-rpc.js'))
const CFG = await import(lib('config.js'))
const CUST = await import(lib('research/skill-customization.js'))
const SC = await import(lib('server-client.js'))
const SYNC = await import(lib('research/workspace-sync.js'))

let passed = 0
let failed = 0
const failures = []
function assert(cond, label) {
  if (cond) {
    passed++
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
function section(title) {
  console.log(`\n${title}`)
}

const KEY = 'cf_live_0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'
const PROJECT_ID = '6a628fdc-86e4-4935-b619-8b479b0e6218'

function makeHost({ handler, listLocalWorkspaces, syncStore }) {
  let config = CFG.resolveConfig({
    customizationFile: 'mentor.json',
    customizationDir: mkdtempSync(join(tmpdir(), 'cf-cust-')),
    serverUrl: 'http://localhost:8000',
    convfusionApiKey: KEY,
  })
  const calls = []
  const fetchImpl = async (url, init) => {
    const call = { url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, body: init?.body }
    calls.push(call)
    const reply = await handler(call)
    if (reply instanceof Error) throw reply
    return {
      ok: reply.status >= 200 && reply.status < 300,
      status: reply.status,
      json: async () => reply.body,
      arrayBuffer: async () => {
        const b = reply.bytes ?? Buffer.from('')
        return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)
      },
      ...(reply.chunks
        ? {
            body: {
              getReader: () => {
                let i = 0
                return {
                  read: async () => {
                    if (i >= reply.chunks.length) return { done: true, value: undefined }
                    const value = reply.chunks[i]
                    i += 1
                    if (value instanceof Error) throw value
                    if (typeof reply.chunkDelayMs === 'number' && reply.chunkDelayMs > 0) {
                      await new Promise((r) => setTimeout(r, reply.chunkDelayMs))
                    }
                    return { done: false, value }
                  },
                }
              },
            },
          }
        : {}),
      ...(reply.headers ? { headers: reply.headers } : {}),
    }
  }
  const handlerFn = RPC.createSettingsRpcHandler({
    getConfig: () => config,
    store: CUST.createMemoryCustomizationStore(),
    setConfig: async (patch) => {
      config = { ...config, ...patch }
    },
    fetchImpl,
    serverTimeoutMs: 5000,
    ...(listLocalWorkspaces ? { listLocalWorkspaces } : {}),
    ...(syncStore ? { syncStore } : {}),
  })
  return { handler: handlerFn, calls }
}

function assertReadSide(url, side, label) {
  const has = String(url).includes('source=mentor')
  assert(
    side === 'mentor' ? has : !has,
    `${label}（实际 ${url}）`,
  )
}

const work = mkdtempSync(join(tmpdir(), 'cf-mentor-'))
const STUDENT_FILES = [
  ['project.md', '# 检索增强的长上下文推理\n\ntopic: retrieval\n'],
  ['research-state.md', '# Research State\n\n## Problem\n\n长上下文推理退化。\n'],
  ['plans/p0.md', '# P0\n\n先把决定性数字测出来。\n'],
  ['research/notes/检索笔记.md', '中文文件名也要能还原。\n'],
]

section('[5] 回传我这一份工作区（选工作区 → 清单 → 增量上传）')
{
  const ws = join(work, 'mentor-ws')
  const root = join(ws, 'workspace')
  mkdirSync(join(root, 'review', 'figures'), { recursive: true })
  mkdirSync(join(root, 'papers', 'paper-main'), { recursive: true })
  mkdirSync(join(root, 'research', 'literature', 'fulltext'), { recursive: true })
  mkdirSync(join(root, 'harness'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
  const PROJECT_MD = '# 学生项目（导师改过）\n'
  writeFileSync(join(root, 'project.md'), PROJECT_MD)
  writeFileSync(join(root, 'papers', 'paper-main', 'paper.pdf'), 'x'.repeat(2048))
  writeFileSync(join(root, 'review', '01-总体意见.md'), '# 总体意见\n')
  writeFileSync(join(root, 'review', 'figures', 'trend.png'), 'fakepng')
  writeFileSync(join(root, 'research', 'literature', 'fulltext', '001_ref.pdf'), 'ref')
  writeFileSync(join(root, 'harness', 'session.log'), 'runtime')
  writeFileSync(join(root, 'node_modules', 'pkg', 'index.js'), 'dep')
  for (let i = 0; i < 21; i += 1) {
    writeFileSync(join(root, 'review', `chunk-${String(i).padStart(2, '0')}.md`), `# ${i}\n`)
  }

  const oldWs = join(work, 'old-ws')
  mkdirSync(oldWs, { recursive: true })
  writeFileSync(join(oldWs, 'project.md'), '# 旧布局\n')
  const plainWs = join(work, 'plain-ws')
  mkdirSync(plainWs, { recursive: true })
  writeFileSync(join(plainWs, 'notes.md'), '与本研究无关\n')

  const registry = async () => ({
    available: true,
    items: [
      { id: 'ws-mentor', title: '导师手上的学生快照', path: ws, updatedAt: '' },
      { id: 'ws-old', title: '旧布局工作区', path: oldWs, updatedAt: '' },
      { id: 'ws-plain', title: '无关工作区', path: plainWs, updatedAt: '' },
    ],
  })

  const listHost = makeHost({
    handler: async () => ({ status: 200, body: {} }),
    listLocalWorkspaces: registry,
  })
  const listed = await listHost.handler('mentor/uploadState', {})
  assertEq(listed.ok, true, 'mentor/uploadState 可用')
  assertEq(
    listed.value?.items?.map((w) => w.id),
    ['ws-mentor', 'ws-old'],
    '只列含研究定义的工作区（无关工作区不出现）',
  )
  assertEq(
    listed.value?.items?.[0]?.root,
    join(realpathSync(ws), 'workspace'),
    '新布局：研究根是 <ws>/workspace（真身路径）',
  )
  assertEq(listed.value?.items?.[1]?.root, realpathSync(oldWs), '旧布局兼容：研究根就是工作区本身')

  const planHost = makeHost({
    handler: async () => ({ status: 200, body: {} }),
    listLocalWorkspaces: registry,
  })
  const planned = await planHost.handler('mentor/uploadPlan', { workspaceId: 'ws-mentor' })
  assertEq(planned.ok, true, 'mentor/uploadPlan 可用')
  const plan = planned.value?.plan
  const catOf = (rel) => plan.categories.find((c) => c.files.some((f) => f.relPath === rel))
  assertEq(catOf('review/01-总体意见.md')?.id, 'review', 'review/ 归"评阅记录"')
  assertEq(catOf('review/01-总体意见.md')?.decision, 'recommended', '导师侧 review/ 是**推荐**（要带回去）')
  assertEq(catOf('papers/paper-main/paper.pdf')?.id, 'papers', '论文 PDF 归"论文与图表"')
  assertEq(catOf('papers/paper-main/paper.pdf')?.decision, 'recommended', '论文 PDF 推荐')
  assertEq(catOf('harness/session.log'), undefined, 'harness/ 是机器产物：整枝排除，不进可选分类')
  assertEq(catOf('node_modules/pkg/index.js'), undefined, 'node_modules 整枝排除')
  assertEq(catOf('research/literature/fulltext/001_ref.pdf')?.decision, 'optional', '文献原文默认不传')
  assertEq(plan.defaultSelection.includes('review/01-总体意见.md'), true, '默认勾选含评阅记录')
  assertEq(plan.defaultSelection.includes('papers/paper-main/paper.pdf'), true, '默认勾选含论文 PDF')
  assertEq(
    plan.defaultSelection.includes('research/literature/fulltext/001_ref.pdf'),
    false,
    '默认不勾文献原文（是学生原件的回声）',
  )
  assert(plan.totals.excludedFiles > 0, '机器产物有计数（界面用它说"已跳过 N 个"）')

  {
    const UP = await import(lib('research/upload-selection.js'))
    assertEq(UP.classify('review/x.md', 100).decision, 'excluded', '发布侧把 review/ 排除')
    assertEq(UP.classify('review/x.md', 100, 'mentor').decision, 'recommended', '导师侧 review/ 推荐')
    assertEq(
      UP.classify('papers/p/paper.pdf', 12 * 1024 * 1024).decision,
      'optional',
      '发布侧：≥10 MB 的论文 PDF 降级为可选',
    )
    assertEq(
      UP.classify('papers/p/paper.pdf', 12 * 1024 * 1024, 'mentor').decision,
      'recommended',
      '导师侧：论文 PDF 不因体积降级',
    )
    assertEq(
      UP.classify('harness/session.log', 10, 'mentor').decision,
      'excluded',
      '导师侧照样排除机器产物（用户要求"去除机器生成文件"）',
    )
    assertEq(UP.isSelectable('excluded'), false, 'excluded 在对话框里不可勾选')
    const cacache =
      'papers/paper-main/presentation/.npmcache/_cacache/content-v2/sha512/40/cc/ebe1c1a8'
    assertEq(UP.classify(cacache, 3496008).decision, 'excluded', 'npm 缓存目录（.npmcache）不发布')
    assertEq(UP.classify(cacache, 3496008, 'mentor').decision, 'excluded', 'npm 缓存目录也不回传')
    assertEq(
      UP.classify('papers/paper-main/presentation/talk-deck.html', 661774, 'mentor').decision,
      'recommended',
      '同一目录下的研究资产（讲稿）照常推荐 —— 排除的是缓存，不是整个目录',
    )
  }

  const noResearch = await planHost.handler('mentor/uploadPlan', { workspaceId: 'ws-plain' })
  assertEq(noResearch.ok, false, '没有研究定义的工作区不能回传')
  assertEq(noResearch.error?.code, 'no-research', '原因码是 no-research')

  const gone = await planHost.handler('mentor/uploadPlan', { workspaceId: 'ws-gone' })
  assertEq(gone.error?.code, 'not-found', '工作区不存在 → not-found（提示刷新重试）')

  const digestOf = (text) => `sha256:${createHash('sha256').update(Buffer.from(text)).digest('hex')}`
  const serverItems = [
    { id: 'f1', relative_path: 'project.md', size: Buffer.byteLength(PROJECT_MD), sha256: digestOf(PROJECT_MD) },
    { id: 'f2', relative_path: 'review/01-总体意见.md', size: 9, sha256: 'sha256:old' },
  ]
  let postCount = 0
  let midUpload = null
  let uploadHost = null
  const upload = makeHost({
    listLocalWorkspaces: registry,
    handler: async (call) => {
      if (call.method === 'GET') {
        assertReadSide(call.url, 'mentor', '增量比对读导师那一侧')
        return { status: 200, body: { items: serverItems, total_bytes: 100 } }
      }
      postCount += 1
      if (postCount === 2) {
        midUpload = await uploadHost.handler('mentor/uploadProgress', { projectId: PROJECT_ID })
      }
      const paths = call.body.getAll('relative_paths')
      return {
        status: 201,
        body: paths.map((p, i) => ({
          id: `u${postCount}-${i}`,
          relative_path: p,
          size: 1,
          sha256: 'sha256:new',
        })),
      }
    },
  })
  uploadHost = upload
  const picked = plan.defaultSelection
  const uploaded = await upload.handler('mentor/upload', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-mentor',
    paths: picked,
    source: 'mentor',
  })
  assert(
    uploaded.ok,
    `mentor/upload 成功${uploaded.ok ? '' : `（${uploaded.error?.code}: ${uploaded.error?.message}）`}`,
  )
  assertEq(uploaded.value?.skippedExisting, 1, '内容与服务器一致的 project.md 被跳过（增量，不白占配额）')
  assertEq(uploaded.value?.uploaded, picked.length - 1, '其余全部上传')
  assertEq(postCount, 2, '超过 20 个文件 → 分 2 批（服务器每批上限）')
  assertEq(midUpload?.value?.totalFiles, picked.length - 1, '进度总数 = 待传文件数')
  assertEq(midUpload?.value?.doneFiles, 20, '第二批开始时已报 20 个（进度是真的，不是装饰）')
  assertEq(midUpload?.value?.running, true, '上传期间 running = true')
  const form = upload.calls.find((c) => c.method === 'POST')?.body
  assert(form instanceof FormData, '用 multipart 表单（不自己设 content-type）')
  const sentPaths = upload.calls
    .filter((c) => c.method === 'POST')
    .flatMap((c) => (c.body instanceof FormData ? c.body.getAll('relative_paths') : []))
  assert(
    sentPaths.includes('review/figures/trend.png') && sentPaths.includes('papers/paper-main/paper.pdf'),
    '相对路径保留目录层次（服务器的还原依据）',
  )
  assertEq(sentPaths.length, picked.length - 1, '传的正好是"变化的那些"（不含跳过的）')
  const after = await upload.handler('mentor/uploadProgress', { projectId: PROJECT_ID })
  assertEq(after.value?.running, false, '上传结束后 running = false')
  assertEq(after.value?.doneFiles, uploaded.value?.uploaded, '结束后已传数 = 本次上传数')

  {
    let seen = null
    const studentSide = makeHost({
      listLocalWorkspaces: registry,
      handler: async (call) => {
        if (call.method === 'GET') {
          seen = call.url
          return { status: 200, body: { items: serverItems, total_bytes: 100 } }
        }
        const paths = call.body.getAll('relative_paths')
        return { status: 201, body: paths.map((p, i) => ({ id: `s${i}`, relative_path: p, size: 1, sha256: '' })) }
      },
    })
    const res = await studentSide.handler('mentor/upload', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-mentor',
      paths: ['project.md'],
    })
    assertEq(res.value?.skippedExisting, 1, '不传 source：按 owner 侧比对（默认口径）')
    assert(!String(seen).includes('source='), '不传 source → 不带查询参数（= 服务器的 owner 默认）')
  }

  {
    let legacyPosts = 0
    const legacy = makeHost({
      listLocalWorkspaces: registry,
      handler: async (call) => {
        if (call.method === 'GET') {
          assertReadSide(call.url, 'mentor', '增量比对读导师那一侧')
          return { status: 200, body: { items: [{ id: 'f1', relative_path: 'project.md', size: 5 }], total_bytes: 5 } }
        }
        legacyPosts += 1
        const paths = call.body.getAll('relative_paths')
        return { status: 201, body: paths.map((p, i) => ({ id: `l${i}`, relative_path: p, size: 1, sha256: '' })) }
      },
    })
    const res = await legacy.handler('mentor/upload', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-mentor',
      paths: ['project.md'],
      source: 'mentor',
    })
    assertEq(res.value?.skippedExisting, 0, '旧服务器没有摘要可比 → 不跳过（保守）')
    assertEq(res.value?.uploaded, 1, '旧服务器上照传')
    assertEq(legacyPosts, 1, '一批搞定')
  }

  const machine = await upload.handler('mentor/upload', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-mentor',
    paths: ['harness/session.log'],
  })
  assertEq(machine.ok, false, '机器产物不在白名单：拒')
  assertEq(machine.error?.code, 'bad-request', '拒的原因可读（bad-request）')
  const outside = await upload.handler('mentor/upload', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-mentor',
    paths: ['../outside.md'],
  })
  assertEq(outside.ok, false, '工作区外的路径被拒（不能读任意盘上文件）')

  const reserved = makeHost({
    listLocalWorkspaces: registry,
    handler: async (call) => {
      if (call.method === 'GET') {
        assertReadSide(call.url, 'mentor', '增量比对读导师那一侧')
        return { status: 200, body: { items: [], total_bytes: 0 } }
      }
      return { status: 403, body: { error: { code: 'FILE_PATH_RESERVED', message: 'reserved', details: {} } } }
    },
  })
  const reservedRes = await reserved.handler('mentor/upload', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-mentor',
    paths: ['review/01-总体意见.md'],
    source: 'mentor',
  })
  assertEq(reservedRes.ok, false, '越界上传失败')
  assertEq(reservedRes.error?.code, 'path-reserved', '403 FILE_PATH_RESERVED → path-reserved')
  assert(
    String(reservedRes.error?.message ?? '').includes('review/'),
    '文案点明"服务器只放开 review/"（不是笼统的没权限）',
  )

  let clientBlocked = false
  try {
    await SC.uploadWorkspaceFiles(
      'http://localhost:8000',
      KEY,
      PROJECT_ID,
      [{ relPath: '../evil.md', bytes: Buffer.from('x') }],
      {
        fetchImpl: async () => ({
          ok: true,
          status: 201,
          json: async () => [],
          arrayBuffer: async () => new ArrayBuffer(0),
        }),
      },
    )
  } catch (e) {
    clientBlocked = e instanceof SC.ServerError && e.code === 'bad-request'
  }
  assert(clientBlocked, '客户端在发请求前就拦住非法相对路径')

  let escaped = false
  try {
    SYNC.readResearchFile(root, '../outside.md')
  } catch {
    escaped = true
  }
  assert(escaped, 'readResearchFile 拒绝逃出研究根的相对路径')
  assertEq(SYNC.readResearchFile(root, 'review/01-总体意见.md').length, Buffer.byteLength('# 总体意见\n'), '正常路径读得到')

  assertEq(RPC.uploadTimeoutForBytes(0), SC.SERVER_TIMEOUT_MS, '空批量就是基础超时')
  assert(
    RPC.uploadTimeoutForBytes(50 * 1024 * 1024) > 15 * 60 * 1000,
    '50 MB 的一批给到 15 分钟以上（细链路上 8 秒必然假失败）',
  )
  assertEq(RPC.uploadTimeoutForBytes(10 ** 12), RPC.UPLOAD_TIMEOUT_MAX_MS, '再大也有 30 分钟硬上限')
}

section('[6] mentor/list 带出指导进展（reviewFiles）')
{
  const ACCEPTED = {
    id: 'p-accepted',
    mentor_id: 'm-1',
    researcher_id: 'r-1',
    project_id: PROJECT_ID,
    guidance_scope: '-',
    total_fee: 100,
    deposit_amount: 20,
    success_payment_amount: 80,
    success_condition: { type: 'MUTUAL_COMPLETION' },
    status: 'ACCEPTED',
    expires_at: '2026-10-01T00:00:00Z',
    created_at: '2026-09-19T00:00:00Z',
  }
  const PROPOSED = { ...ACCEPTED, id: 'p-proposed', status: 'PROPOSED' }
  const callsFiles = (host) => host.calls.filter((c) => c.url.endsWith('/files')).length


  const served = makeHost({
    handler: async (call) => {
      if (call.url.endsWith('/mentorship-proposals')) {
        return { status: 200, body: [{ ...ACCEPTED, review_files: 2 }] }
      }
      return {
        status: 200,
        body: {
          items: [
            { id: 'f1', relative_path: 'review/a.md', size: 10 },
            { id: 'f2', relative_path: 'review/a.md', size: 10 },
            { id: 'f3', relative_path: 'review/b.png', size: 20 },
            { id: 'f4', relative_path: 'project.md', size: 30 },
          ],
          total_bytes: 70,
        },
      }
    },
  })
  const servedRes = await served.handler('mentor/list', {})
  assertEq(servedRes.ok, true, 'mentor/list 成功')
  assertEq(servedRes.value?.proposals?.[0]?.reviewFiles, 2, '新服务器：直接用 review_files（2 份）')
  assertEq(callsFiles(served), 0, '新服务器：**不再**逐项目读 /files（1 + N → 1 次请求）')

  const zero = makeHost({
    handler: async (call) => {
      if (call.url.endsWith('/mentorship-proposals')) return { status: 200, body: [{ ...ACCEPTED, review_files: 0 }] }
      return { status: 200, body: { items: [], total_bytes: 0 } }
    },
  })
  assertEq((await zero.handler('mentor/list', {})).value?.proposals?.[0]?.reviewFiles, 0, '新服务器：0 = 明确没有')
  assertEq(callsFiles(zero), 0, '0 与 2 一样，都不需要再读文件清单')

  const unknowable = makeHost({
    handler: async (call) => {
      if (call.url.endsWith('/mentorship-proposals')) return { status: 200, body: [{ ...ACCEPTED, review_files: null }] }
      return { status: 403, body: { error: { code: 'FULL_STATE_ACCESS_REQUIRED', message: 'no', details: {} } } }
    },
  })
  const unknownRes = await unknowable.handler('mentor/list', {})
  assertEq(unknownRes.value?.proposals?.[0]?.reviewFiles, null, '不可知 → null（**不是** 0）')
  assertEq(callsFiles(unknowable), 0, '服务器已说不可知，再去问也是 403 → 不必多一次请求')


  const legacyHost = makeHost({
    handler: async (call) => {
      if (call.url.endsWith('/mentorship-proposals')) return { status: 200, body: [ACCEPTED] }
      assert(
        call.url.endsWith(`/projects/${PROJECT_ID}/files?source=mentor`),
        `旧服务器：为 ACCEPTED 补读导师那一侧的文件列表（实际 ${call.url}）`,
      )
      return {
        status: 200,
        body: {
          items: [
            { id: 'f1', relative_path: 'review/01-意见.md', size: 10 },
            { id: 'f2', relative_path: 'review/figures/a.png', size: 20 },
            { id: 'f3', relative_path: 'project.md', size: 30 },
          ],
          total_bytes: 60,
        },
      }
    },
  })
  const legacyRes = await legacyHost.handler('mentor/list', {})
  assertEq(legacyRes.ok, true, '旧服务器：mentor/list 仍成功')
  assertEq(legacyRes.value?.proposals?.[0]?.reviewFiles, 2, '旧服务器：只数 review/ 下的条目（project.md 不算）')

  const noReview = makeHost({
    handler: async (call) =>
      call.url.endsWith('/mentorship-proposals')
        ? { status: 200, body: [ACCEPTED] }
        : { status: 200, body: { items: [{ id: 'f1', relative_path: 'plans/p0.md', size: 1 }] } },
  })
  assertEq((await noReview.handler('mentor/list', {})).value?.proposals?.[0]?.reviewFiles, 0, '旧服务器：没有 review/ → 0')

  const proposed = makeHost({
    handler: async (call) => {
      assert(call.url.endsWith('/mentorship-proposals'), 'PROPOSED 的提案不该去读文件列表')
      return { status: 200, body: [PROPOSED] }
    },
  })
  const proposedRes = await proposed.handler('mentor/list', {})
  assertEq(proposedRes.value?.proposals?.[0]?.reviewFiles, undefined, '未接受 → 不带 reviewFiles')

  const failing = makeHost({
    handler: async (call) =>
      call.url.endsWith('/mentorship-proposals')
        ? { status: 200, body: [ACCEPTED] }
        : { status: 403, body: { error: { code: 'FULL_STATE_ACCESS_REQUIRED', message: 'no', details: {} } } },
  })
  const failingRes = await failing.handler('mentor/list', {})
  assertEq(failingRes.ok, true, '文件列表失败时 mentor/list 仍然成功')
  assertEq(failingRes.value?.proposals?.[0]?.reviewFiles, null, '读不到 → null（未知，不是"没有"）')
}

section('[7] 【下载】把 ZIP 存进选定的 DSH 工作区')
{
  const FILES = [
    { id: 'f1', relative_path: 'project.md', size: 4 },
    { id: 'f2', relative_path: 'research/evidence/E001.md', size: 5 },
    { id: 'f3', relative_path: 'review/指导意见.md', size: 6 },
  ]
  const makeZip = (entries = 1) => {
    const local = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(26, 7)])
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(entries, 8)
    eocd.writeUInt16LE(entries, 10)
    return Buffer.concat([local, eocd])
  }
  const ZIP = makeZip(3)
  const leftovers = (dir) => readdirSync(dir).filter((n) => n.endsWith('.zip') || n.endsWith('.part'))
  const archiveReply = ({
    zip = ZIP,
    entries = 3,
    chunks,
    headers = true,
    chunkDelayMs,
    watermark = null,
  } = {}) => ({
    status: 200,
    bytes: zip,
    ...(chunks ? { chunks, chunkDelayMs } : { chunks: [zip] }),
    headers: {
      get: (k) => {
        const key = k.toLowerCase()
        if (!headers) return null
        if (key === 'content-disposition') return DISPOSITION
        if (key === 'x-file-count') return String(entries)
        if (key === 'x-source-updated-at') return watermark
        return null
      },
    },
  })
  const makeWorkspace = (name, { withResearch = false } = {}) => {
    const dir = join(work, name)
    mkdirSync(join(dir, 'workspace'), { recursive: true })
    if (withResearch) {
      writeFileSync(join(dir, 'workspace', 'project.md'), '# 我自己的研究\n')
      writeFileSync(join(dir, 'workspace', 'research-state.md'), '# state\n')
    }
    return dir
  }
  const DISPOSITION = "attachment; filename*=UTF-8''%E5%AD%A6%E7%94%9F%E7%94%B2-%E9%95%BF%E4%B8%8A%E4%B8%8B%E6%96%87%E6%8E%A8%E7%90%86.zip"
  const DISPOSITION_MENTOR = DISPOSITION.replace('.zip', '-mentor.zip')
  const hostFor = (dirs, { filename = true, archive = archiveReply(), side = 'owner' } = {}) => {
    const want = side === 'mentor' ? '?source=mentor' : ''
    return makeHost({
      handler: async (call) => {
        if (call.url.endsWith(`/files${want}`)) {
          return { status: 200, body: { items: FILES, total_bytes: 15 } }
        }
        assert(
          call.url.endsWith(`/projects/${PROJECT_ID}/files/archive${want}`),
          `下载取的是归档端点（ZIP），读 ${side} 侧（实际 ${call.url}）`,
        )
        return filename ? archive : { ...archive, headers: undefined }
      },
      listLocalWorkspaces: async () => ({
        available: true,
        items: dirs.map((d, i) => ({ id: `ws-${i}`, title: `工作区 ${i}`, path: d, updatedAt: '' })),
      }),
    })
  }

  const empty = makeWorkspace('dl-empty')
  const mine = makeWorkspace('dl-mine', { withResearch: true })
  const host = hostFor([empty, mine])
  const state = await host.handler('mentor/downloadState', { projectId: PROJECT_ID, prefix: '学生甲-长上下文推理' })
  assertEq(state.ok, true, 'downloadState 可用')
  const itemOf = (dir) => state.value?.items?.find((w) => w.path === dir)
  const realDir = (dir) => realpathSync(dir)
  assertEq(state.value?.files, 3, '预检报 3 个文件（全量，不再按 scope 过滤）')
  assertEq(state.value?.bytes, 15, '预检报总体积')
  assertEq(state.value?.items?.length, 2, '列出两个工作区')
  assertEq(
    state.value?.items?.map((w) => Object.keys(w).filter((k) => k !== 'canonical').sort()),
    [
      ['exists', 'id', 'identityConflict', 'layout', 'localWorkspaceId', 'path', 'researchRoot', 'status', 'title'],
      ['exists', 'id', 'identityConflict', 'layout', 'localWorkspaceId', 'path', 'researchRoot', 'status', 'title'],
    ],
    'v23：每项带校验结论（status / exists / researchRoot / layout / localWorkspaceId / identityConflict）',
  )
  assertEq(
    itemOf(mine)?.status,
    'unverifiable',
    '有研究 + 服务器不给 workspace_id → unverifiable（**允许**下载，只是校验不了）',
  )
  assertEq(itemOf(empty)?.status, 'new', '没有研究 → new（与"校验不了"是两件事）')
  assertEq(state.value?.remoteWorkspaceId, null, '服务器没给标识 → 顶层字段是 null（不是空串）')
  const HOST_PROTOCOL = (await import(pathToFileURL(join(PKG, 'lib', 'protocol.js')).href))
    .HOST_PROTOCOL
  assertEq(state.value?.protocol, HOST_PROTOCOL, '响应带宿主协议号，界面据此决定显不显示校验状态')
  assertEq(
    itemOf(mine)?.layout,
    'nested',
    '有研究的工作区：layout = nested（研究根在 <ws>/workspace）',
  )
  assertEq(itemOf(mine)?.researchRoot, join(realDir(mine), 'workspace'), '研究根 = <ws>/workspace（真身路径）')
  assertEq(itemOf(empty)?.layout, null, '没有研究的工作区：layout = null（状态必然是 new）')
  assertEq(
    itemOf(empty)?.researchRoot,
    join(realDir(empty), 'workspace'),
    '没有研究时也给"将会是研究根"的路径（提示词要用）',
  )
  assertEq(itemOf(empty)?.exists, true, '目录在不在是**独立**的一维（这里在）')
  assertEq(state.value?.expectedName, '学生甲-长上下文推理.zip', '预计文件名走宿主安全化')

  const res = await host.handler('mentor/download', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-0',
    prefix: '学生甲-长上下文推理',
  })
  assertEq(res.ok, true, `写入空工作区成功${res.ok ? '' : `（${res.error?.code}）`}`)
  assertEq(res.value?.dir, empty, '回报写到哪个工作区')
  assertEq(res.value?.name, '学生甲-长上下文推理.zip', '文件名以服务器的 Content-Disposition 为准')
  assertEq(res.value?.bytes, ZIP.byteLength, '回报写入字节数')
  assertEq(readFileSync(join(empty, '学生甲-长上下文推理.zip')), ZIP, 'ZIP 内容逐字节一致')
  assertEq(existsSync(join(empty, 'workspace', 'project.md')), false, '**不解压**：研究数据区里什么都不该多出来')
  assertEq(
    existsSync(join(empty, 'workspace', '学生甲-长上下文推理.zip')),
    false,
    '落在工作区根（用户材料），不是研究数据区',
  )

  const intoMine = await host.handler('mentor/download', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-1',
    prefix: '学生甲-长上下文推理',
  })
  assertEq(intoMine.ok, true, '已有研究项目的工作区**也能选**（不再 workspace-occupied 拒绝）')
  assertEq(readFileSync(join(mine, 'workspace', 'project.md'), 'utf8'), '# 我自己的研究\n', '原有 project.md 没被动')
  assertEq(existsSync(join(mine, '学生甲-长上下文推理.zip')), true, 'ZIP 与自己的研究并存')

  const again = await host.handler('mentor/download', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-0',
    prefix: '学生甲-长上下文推理',
  })
  assertEq(again.value?.name, '学生甲-长上下文推理-2.zip', '同名第二次 → 自动加 -2，绝不覆盖')
  assertEq(existsSync(join(empty, '学生甲-长上下文推理.zip')), true, '第一份还在')

  const plain = makeWorkspace('dl-plain')
  const noName = hostFor([plain], { filename: false })
  const fallback = await noName.handler('mentor/download', {
    projectId: PROJECT_ID,
    workspaceId: 'ws-0',
    prefix: '学生甲-长上下文推理',
  })
  assertEq(fallback.value?.name, '学生甲-长上下文推理.zip', '服务器没给名字时用前缀兜底')

  const bad = await host.handler('mentor/download', {
    projectId: PROJECT_ID,
    workspaceId: '/tmp/anywhere',
    prefix: 'x',
  })
  assertEq(bad.ok, false, '未知工作区 id → 拒绝')
  assertEq(bad.error?.code, 'not-found', '按 id 解析不到就报 not-found（不接受任意路径）')

  const noFilesHost = makeHost({
    handler: async () => ({ status: 200, body: { items: [], total_bytes: 0 } }),
    listLocalWorkspaces: async () => ({
      available: true,
      items: [{ id: 'ws-0', title: 'w', path: empty, updatedAt: '' }],
    }),
  })
  const none = await noFilesHost.handler('mentor/downloadState', { projectId: PROJECT_ID, prefix: 'x' })
  assertEq(none.value?.files, 0, '项目还没有文件 → 预检为 0')

  {
    const dupHost = makeHost({
      handler: async () => ({
        status: 200,
        body: {
          items: [
            { id: 'a', relative_path: 'review/x.md', size: 10 },
            { id: 'b', relative_path: 'review/x.md', size: 40 },
            { id: 'c', relative_path: 'project.md', size: 5 },
          ],
          total_bytes: 55,
        },
      }),
      listLocalWorkspaces: async () => ({
        available: true,
        items: [{ id: 'ws-0', title: 'w', path: empty, updatedAt: '' }],
      }),
    })
    const st = await dupHost.handler('mentor/downloadState', { projectId: PROJECT_ID, prefix: 'x' })
    assertEq(st.value?.files, 2, '预检文件数按快照口径（修订不是新增一份）')
    assertEq(st.value?.bytes, 45, '预检体积同样取最新那份（40 + 5，不是三行相加）')
  }


  {
    const dir = makeWorkspace('dl-progress')
    const streamed = hostFor([dir], {
      archive: archiveReply({
        chunks: [ZIP.subarray(0, 20), ZIP.subarray(20)],
        chunkDelayMs: 150,
      }),
    })
    const inflight = streamed.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'progress',
    })
    let mid = null
    for (let i = 0; i < 40 && !(mid?.received > 0); i += 1) {
      await new Promise((r) => setTimeout(r, 25))
      mid = (await streamed.handler('mentor/downloadProgress', { projectId: PROJECT_ID })).value
    }
    assertEq(mid?.running, true, '下载中 → running=true')
    assert(mid?.received > 0, `下载中收到的字节数 > 0（实际 ${mid?.received}）`)
    assert(mid?.received < ZIP.byteLength, '还没传完 → 小于总字节数（不是"收完才报"）')

    const done = await inflight
    assertEq(done.ok, true, '流式下载最终成功')
    const after = (await streamed.handler('mentor/downloadProgress', { projectId: PROJECT_ID })).value
    assertEq(after?.running, false, '下载结束 → running=false')
    assertEq(after?.received, ZIP.byteLength, '结束时报的字节数 = 落盘字节数')
    assertEq(
      (await streamed.handler('mentor/downloadProgress', { projectId: 'another-project' })).value,
      { received: 0, running: false },
      '项目对不上 → 0 / 未在跑（进度不串号）',
    )
    assertEq(readdirSync(dir).filter((n) => n.endsWith('.part')), [], '成功落盘后没有 .part 残留')
  }

  {
    const dir = makeWorkspace('dl-truncated')
    const cut = makeZip(3).subarray(0, 24)
    const broken = hostFor([dir], { archive: archiveReply({ zip: cut, chunks: [cut] }) })
    const r = await broken.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'broken',
    })
    assertEq(r.ok, false, '截断的 ZIP → 失败（旧写法会当成功写下来）')
    assert(String(r.error?.message ?? '').includes('不完整'), '说清是"下载不完整"，不是笼统的失败')
    assertEq(leftovers(dir), [], '失败不留半成品（既没有 .zip，也没有 .part）')
  }

  {
    const dir = makeWorkspace('dl-miscount')
    const short = makeZip(2)
    const miscount = hostFor([dir], {
      archive: archiveReply({ zip: short, entries: 3, chunks: [short] }),
    })
    const r = await miscount.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'miscount',
    })
    assertEq(r.ok, false, '条目数对不上 → 失败')
    assert(
      String(r.error?.message ?? '').includes('2 个条目'),
      `错误里说出"只有 2 个条目"（实际：${r.error?.message}）`,
    )
  }

  {
    const dir = makeWorkspace('dl-drop')
    const dropped = hostFor([dir], {
      archive: archiveReply({ chunks: [ZIP.subarray(0, 12), new Error('socket hang up')] }),
    })
    const r = await dropped.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'dropped',
    })
    assertEq(r.ok, false, '正文中途断掉 → 失败')
    assert(String(r.error?.message ?? '').includes('socket hang up'), '把底层原因带出来（不是只说"失败"）')
    assertEq(leftovers(dir), [], '断流不留半成品')
  }

  {
    const dir = makeWorkspace('dl-after-fail')
    const cut = makeZip(3).subarray(0, 24)
    const failing = hostFor([dir], { archive: archiveReply({ zip: cut, chunks: [cut] }) })
    const r = await failing.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'after-fail',
    })
    assertEq(r.ok, false, '（前置）这次下载失败')
    const after = (await failing.handler('mentor/downloadProgress', { projectId: PROJECT_ID })).value
    assertEq(after?.running, false, '失败后 running=false（界面据此停止轮询、显示错误）')

    const dir2 = makeWorkspace('dl-after-fail-2')
    const okHost = hostFor([dir2])
    const ok = await okHost.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: 'after-fail',
    })
    assertEq(ok.ok, true, '失败之后仍然能正常下载')
  }

  {
    const dir = makeWorkspace('dl-mentor-side')
    const studentHost = hostFor([dir], {
      side: 'mentor',
      archive: archiveReply({ headers: true }),
    })
    const st = await studentHost.handler('mentor/downloadState', {
      projectId: PROJECT_ID,
      prefix: '学生甲-长上下文推理',
      source: 'mentor',
    })
    assertEq(st.ok, true, '学生侧预检可用')
    assertEq(st.value?.files, 3, '预检读的是导师那一侧的文件数')
    assertEq(st.value?.expectedName, '学生甲-长上下文推理-mentor.zip', '预计文件名带 -mentor 后缀（与学生自己那份区分）')

    const archive = archiveReply({ headers: false })
    const withName = makeHost({
      listLocalWorkspaces: async () => ({
        available: true,
        items: [{ id: 'ws-0', title: 'w', path: dir, updatedAt: '' }],
      }),
      handler: async (call) => {
        if (call.url.includes('/files?') || call.url.endsWith('/files')) {
          return { status: 200, body: { items: FILES, total_bytes: 15 } }
        }
        assert(
          call.url.endsWith(`/projects/${PROJECT_ID}/files/archive?source=mentor`),
          `学生下载取导师那一侧的归档（实际 ${call.url}）`,
        )
        return {
          ...archive,
          headers: {
            get: (k) => {
              const key = k.toLowerCase()
              if (key === 'content-disposition') return DISPOSITION_MENTOR
              if (key === 'x-file-count') return '3'
              return null
            },
          },
        }
      },
    })
    const r = await withName.handler('mentor/download', {
      projectId: PROJECT_ID,
      workspaceId: 'ws-0',
      prefix: '学生甲-长上下文推理',
      source: 'mentor',
    })
    assertEq(r.ok, true, `学生取导师那一份成功${r.ok ? '' : `（${r.error?.code}: ${r.error?.message}）`}`)
    assertEq(
      leftovers(dir),
      ['学生甲-长上下文推理-mentor.zip'],
      '落盘文件名用服务器给的（带 -mentor），学生一眼能分出两份',
    )
  }
}

section('[8] 下载正文的卡死超时（stall）')
{
  const neverEndingFetch = async () => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => ({}),
    arrayBuffer: () => new Promise(() => {}),
    body: {
      getReader: () => ({
        read: async () => {
          if (!sent) {
            sent = true
            return { done: false, value: Buffer.from('PK\u0003\u0004') }
          }
          return new Promise(() => {})
        },
      }),
    },
  })
  let sent = false

  const dir = join(work, 'stall-ws')
  mkdirSync(dir, { recursive: true })
  const part = SYNC.openDownloadPart(dir, 'stalled')
  const t0 = Date.now()
  let err = null
  try {
    await SC.fetchProjectArchive('http://localhost:1', KEY, PROJECT_ID, part, {
      fetchImpl: neverEndingFetch,
      stallTimeoutMs: 120,
    })
  } catch (e) {
    err = e
  }
  const dt = Date.now() - t0
  assert(err !== null, '正文不再来数据 → 抛错（旧写法会永远挂着）')
  assert(dt < 3000, `按 stall 判据及时收手（实际 ${dt} ms）`)
  assert(
    String(err?.message ?? '').includes('没有收到数据'),
    `错误文案说清是"多久没有收到数据"（实际：${err?.message}）`,
  )
  part.abort()
  assertEq(readdirSync(dir), [], '卡死后宿主清掉 .part（不留半成品）')
}

section('[9] 对方更新工作区的检测（按侧的水位 → 比对 → 提示）')
{
  const SW = await import(lib('research/sync-watermarks.js'))
  const WM_AT = '2026-10-01T10:00:00+08:00'
  const wm = { updatedAt: WM_AT, fileCount: 3, downloadedAt: '2026-10-01T11:00:00.000Z' }

  assertEq(
    SW.checkSideChange(undefined, WM_AT, 3),
    { neverDownloaded: true },
    '从没下载过 → 明确说"该下载"（不是无从判断）',
  )
  assertEq(
    SW.checkSideChange(undefined, undefined, undefined),
    { neverDownloaded: true },
    '从没下载过：服务器给不给字段都不影响 —— 反正要先下载一次',
  )
  assertEq(SW.checkSideChange(wm, undefined, undefined), null, '旧服务器不给列表字段 → 无从判断')
  assertEq(SW.checkSideChange(wm, null, null), null, '服务器说不可知 → 无从判断（查不到 ≠ 没有）')
  assertEq(
    SW.checkSideChange(wm, '2026-10-02T09:00:00+08:00', 3),
    { changed: true, reason: 'uploaded' },
    '时间戳变大、文件数没动 → 学生改了同一路径',
  )
  assertEq(
    SW.checkSideChange(wm, WM_AT, 2),
    { changed: true, reason: 'deleted' },
    '文件数变了、时间戳没动 → 学生删了文件',
  )
  assertEq(
    SW.checkSideChange(wm, '2026-10-02T09:00:00+08:00', 4),
    { changed: true, reason: 'uploaded' },
    '两个都变 → 报 uploaded（有证据就不放过）',
  )
  assertEq(
    SW.checkSideChange(wm, WM_AT, 3),
    { changed: false, reason: null },
    '两个判据都可判且都说没动 → 没动',
  )
  assertEq(
    SW.checkSideChange(wm, WM_AT, null),
    null,
    '只有一半判据可用 → 无从判断（查不全 ≠ 没变，会漏掉看不见的删除）',
  )
  assertEq(
    SW.checkSideChange({ ...wm, fileCount: null }, WM_AT, 3),
    null,
    '老服务器没存文件数 → 只有时间戳不够断言"没动"',
  )
  assertEq(SW.checkSideChange(wm, 'not-a-date', 3), null, '时间戳解析不了 → 该分支未知')
  assertEq(
    SW.checkSideChange(wm, '2026-10-01T02:00:00Z', 3),
    { changed: false, reason: null },
    '同一时刻的不同写法（+08:00 vs Z）不算更新',
  )

  const zipBytes = (entries = 3) => {
    const local = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(26, 7)])
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(entries, 8)
    eocd.writeUInt16LE(entries, 10)
    return Buffer.concat([local, eocd])
  }
  const archiveHeaders = (watermark, entries = 3) => ({
    get: (k) => {
      const key = String(k).toLowerCase()
      if (key === 'content-disposition') return "attachment; filename*=UTF-8''w.zip"
      if (key === 'x-file-count') return String(entries)
      if (key === 'x-source-updated-at') return watermark
      return null
    },
  })
  const dlDir = join(work, 'wm-dl')
  const store = SW.createMemorySyncWatermarkStore()
  const dlHost = (watermark, entries = 3) =>
    makeHost({
      syncStore: store,
      handler: async (call) => {
        if (call.url.includes('/files/archive')) {
          return {
            status: 200,
            bytes: zipBytes(entries),
            chunks: [zipBytes(entries)],
            headers: archiveHeaders(watermark, entries),
          }
        }
        return { status: 200, body: { items: [], total_bytes: 0 } }
      },
      listLocalWorkspaces: async () => ({
        available: true,
        items: [{ id: 'ws-0', title: 'w', path: dlDir, updatedAt: '' }],
      }),
    })

  const got = await dlHost(WM_AT, 3).handler('mentor/download', {
    projectId: PROJECT_ID, workspaceId: 'ws-0', prefix: 'x', source: 'owner',
  })
  assertEq(got.ok, true, `owner 侧下载成功${got.ok ? '' : `（${got.error?.code}）`}`)
  const saved = store.get('http://localhost:8000', PROJECT_ID, 'owner')
  assertEq(Object.keys(store.all()).length, 1, 'owner 侧只记一条水位（键里带侧）')
  assertEq(saved?.updatedAt, WM_AT, '水位取自 X-Source-Updated-At（不是下载前后列表里的值）')
  assertEq(saved?.fileCount, 3, '文件数取自 X-File-Count（默认快照口径 = workspace_files）')
  assert(Boolean(saved?.downloadedAt), '落盘时刻也有（诊断用，不参与比较）')

  const noHeader = await dlHost(null, 5).handler('mentor/download', {
    projectId: PROJECT_ID, workspaceId: 'ws-0', prefix: 'x', source: 'owner',
  })
  assertEq(noHeader.ok, true, '老服务器（无水位头）下载照常成功')
  assertEq(
    store.get('http://localhost:8000', PROJECT_ID, 'owner')?.updatedAt,
    WM_AT,
    '没有水位头就不动旧水位（不覆盖成错值）',
  )

  const mentorDl = await dlHost('2026-10-05T00:00:00Z', 2).handler('mentor/download', {
    projectId: PROJECT_ID, workspaceId: 'ws-0', prefix: 'x', source: 'mentor',
  })
  assertEq(mentorDl.ok, true, 'mentor 侧下载成功')
  assertEq(
    store.get('http://localhost:8000', PROJECT_ID, 'owner')?.updatedAt,
    WM_AT,
    'mentor 侧的水位**不写进 owner 那条**（两侧互不覆盖 —— 这正是按侧记的意义）',
  )
  assertEq(
    store.get('http://localhost:8000', PROJECT_ID, 'mentor')?.updatedAt,
    '2026-10-05T00:00:00Z',
    'mentor 侧另记一条（方向 B 的导师靠它发现自己那一侧变没变）',
  )
  const legacy = SW.createMemorySyncWatermarkStore({
    [`${'http://localhost:8000'}|${PROJECT_ID}`]: wm,
  })
  assertEq(legacy.get('http://localhost:8000', PROJECT_ID, 'owner')?.updatedAt, WM_AT, '旧键（无侧）读作 owner 侧')
  assertEq(legacy.get('http://localhost:8000', PROJECT_ID, 'mentor'), undefined, '旧键不会被当成另一侧')

  const baseProposal = (over = {}) => ({
    id: 'p-wm',
    mentor_id: 'm-1',
    researcher_id: 'r-1',
    project_id: PROJECT_ID,
    guidance_scope: '-',
    total_fee: 100,
    deposit_amount: 20,
    success_payment_amount: 80,
    success_condition: { type: 'MUTUAL_COMPLETION' },
    status: 'ACCEPTED',
    review_files: 1,
    expires_at: '2026-12-01T00:00:00Z',
    created_at: '2026-09-19T00:00:00Z',
    ...over,
  })
  const listHost = (body, withStore = true) =>
    makeHost({
      ...(withStore ? { syncStore: store } : {}),
      handler: async (call) =>
        call.url.endsWith('/mentorship-proposals')
          ? { status: 200, body }
          : { status: 500, body: {} },
    })
  const list = async (body, withStore = true) =>
    (await listHost(body, withStore).handler('mentor/list', {})).value?.proposals ?? []

  const [a] = await list([baseProposal({
    workspace_updated_at: '2026-10-02T09:00:00+08:00',
    workspace_files: 4,
  })])
  assertEq(a.syncBySide.owner, { changed: true, reason: 'uploaded' }, '(a) 水位之后学生又传了 → 提示重新下载')
  assertEq(a.workspaceFiles, 4, '(a) workspace_files 解析成数字')
  assertEq(a.workspaceUpdatedAt, '2026-10-02T09:00:00+08:00', '(a) workspace_updated_at 原样读出')

  const [b] = await list([baseProposal({ workspace_updated_at: WM_AT, workspace_files: 2 })])
  assertEq(b.syncBySide.owner, { changed: true, reason: 'deleted' }, '(b) 文件数变小 → 学生删了文件')

  const [c] = await list([baseProposal({ workspace_updated_at: WM_AT, workspace_files: 3 })])
  assertEq(c.syncBySide.owner, { changed: false, reason: null }, '(c) 没动 → 不提示')

  const [d] = await list([baseProposal({
    workspace_updated_at: null,
    workspace_files: null,
    counterpart_updated_at: null,
    review_files: null,
  })])
  assertEq([d.syncBySide.owner, d.syncBySide.mentor], [null, null], '(d) 不可知 → 两侧都无从判断（三态不破）')
  assertEq(d.workspaceFiles, null, '(d) 显式 null 原样保留（不是 0）')

  const [e] = await list([baseProposal({ review_files: undefined })])
  assertEq(e.workspaceFiles, undefined, '(e) 旧服务器：字段缺失 → undefined（不是 0）')
  assertEq(e.workspaceUpdatedAt, undefined, '(e) 时间戳同样缺失')
  assertEq(e.counterpartUpdatedAt, undefined, '(e) counterpart_updated_at 同样缺失（旧服务器）')
  assertEq([e.syncBySide.owner, e.syncBySide.mentor], [null, null], '(e) 没有字段就无从判断 → 两侧都 null（界面不提示）')

  const [f2] = await list([baseProposal({
    project_id: 'never-downloaded',
    workspace_updated_at: '2026-10-02T09:00:00+08:00',
    workspace_files: 9,
  })])
  assertEq(f2.syncBySide.owner, { neverDownloaded: true }, '(f) 没有水位 → 该下载（不是"无从判断"、也不是"没更新"）')

  const [g] = await list([baseProposal({ workspace_updated_at: '2026-10-02T09:00:00+08:00', workspace_files: 9 })], false)
  assertEq(g.syncBySide, null, '(g) 没有水位存储 → syncBySide: null（记不住 ≠ 没下载过）')

  const [h] = await list([baseProposal({ status: 'PROPOSED' })])
  assertEq('syncBySide' in h, false, '(h) 非 ACCEPTED 行不带 syncBySide 字段')

  {
    store.set('http://localhost:8000', PROJECT_ID, 'mentor', {
      updatedAt: WM_AT, fileCount: 1, downloadedAt: '2026-10-01T11:00:00.000Z',
    })
    const [i1] = await list([baseProposal({
      direction: 'SEEK_STUDENT',
      review_files: 3,
      counterpart_updated_at: '2026-10-03T09:00:00+08:00',
      workspace_updated_at: WM_AT,
      workspace_files: 3,
    })])
    assertEq(i1.direction, 'SEEK_STUDENT', '(i) 提案带出方向')
    assertEq(
      i1.syncBySide.mentor,
      { changed: true, reason: 'uploaded' },
      '(i) 方向 B：学生又交付了 → 提示导师重新下载（靠 counterpart_updated_at）',
    )
    assertEq(
      i1.syncBySide.owner,
      { changed: false, reason: null },
      '(i) 同一行里 owner 侧没动 → 两侧各按各的字段判，互不干扰',
    )
    assertEq(i1.counterpartUpdatedAt, '2026-10-03T09:00:00+08:00', '(i) counterpart_updated_at 原样读出')

    store.set('http://localhost:8000', PROJECT_ID, 'mentor', {
      updatedAt: '2026-10-03T09:00:00+08:00', fileCount: 3, downloadedAt: '2026-10-03T10:00:00.000Z',
    })
    const [i2] = await list([baseProposal({
      direction: 'SEEK_STUDENT',
      review_files: 2,
      counterpart_updated_at: '2026-10-03T09:00:00+08:00',
    })])
    assertEq(i2.syncBySide.mentor, { changed: true, reason: 'deleted' }, '(i) 学生删了交付 → 同样要提示')
  }
}

rmSync(work, { recursive: true, force: true })

console.log(`\n${failed === 0 ? '✅' : '❌'} mentorship-files: ${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.log('failures:\n' + failures.map((f) => `  - ${f}`).join('\n'))
  process.exitCode = 1
}
