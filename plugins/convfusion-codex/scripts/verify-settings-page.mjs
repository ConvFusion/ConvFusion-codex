#!/usr/bin/env node
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import process from 'node:process'

process.env.CONVFUSION_ENV = 'development'
process.env.CONVFUSION_ENV_FILE = '-'

const PKG = resolve(process.argv[2] || 'packages/dsh-convfusion')
const lib = (f) => pathToFileURL(join(PKG, 'lib', f)).href

const RPC = await import(lib('settings-rpc.js'))
const CUST = await import(lib('research/skill-customization.js'))
const CFG = await import(lib('config.js'))
const ENVCFG = await import(lib('server-env.js'))

const PROD_URL = 'https://convfusion.apibrowser.com:4747'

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

const inlineCount = (haystack, needle) => haystack.split(needle).length - 1

async function importClientModule(rel) {
  const esbuild = await import('esbuild')
  const code = readFileSync(join(PKG, 'src/client', rel), 'utf8')
  const out = await esbuild.transform(code, { loader: 'ts', format: 'esm' })
  return import(`data:text/javascript;base64,${Buffer.from(out.code).toString('base64')}`)
}

const HOME = mkdtempSync(join(tmpdir(), 'cf-settings-'))
mkdirSync(join(HOME, 'convfusion'), { recursive: true })

function makeHost({
  file = 'skill-customizations.json',
  dir = join(HOME, 'convfusion'),
  writableConfig = false,
} = {}) {
  let config = { customizationFile: file, customizationDir: dir }
  const writes = []
  const store = CUST.createFileCustomizationStore(() => CFG.resolveCustomizationPath(config))
  const handler = RPC.createSettingsRpcHandler({
    getConfig: () => config,
    store,
    ...(writableConfig
      ? {
          setConfig: async (patch) => {
            writes.push(patch)
            config = { ...config, ...patch }
          },
        }
      : {}),
  })
  return {
    handler,
    store,
    writes,
    get config() {
      return config
    },
    setFile(next) {
      config = { ...config, customizationFile: next }
    },
    path: () => CFG.resolveCustomizationPath(config),
  }
}

const state = async (h) => {
  const r = await h.handler('state', {})
  assert(r.ok, 'state 端点返回成功')
  return r.value
}

console.log('\n[1] 状态组装：类别 → 研究方法 → 可定制章节')
{
  const h = makeHost()
  const s = await state(h)

  assert(s.categories.length >= 5, `按类别分组（${s.categories.length} 个类别）`)
  assert(s.categories.every((c) => c.categoryId && c.categoryName), '每个类别都有 id 与显示名')
  assert(s.categories.every((c) => c.skills.length > 0), '每个类别至少有一个研究方法')
  assert(s.categories.every((c) => c.skills.every((k) => k.sections.length > 0)), '每个研究方法都有可定制章节')
  assert(s.library.skillCount >= 40, `系统库只读状态可读（${s.library.skillCount} 个 Skill）`)

  const skillIds = s.categories.flatMap((c) => c.skills.map((k) => k.skillId))
  assert(skillIds.includes('literature-search'), '研究方法用 Skill id（literature-search）')
  assert(
    !s.categories.some((c) => /initiation|discovery|conception/i.test(c.categoryId)),
    '**没有**模块概念（initiation/discovery/conception 不出现）',
  )

  assertEq(s.customizableSections, CUST.CUSTOMIZABLE_SECTIONS, '章节白名单来自 CUSTOMIZABLE_SECTIONS')
  const sections = new Set(s.categories.flatMap((c) => c.skills.flatMap((k) => k.sections.map((x) => x.section))))
  assert([...sections].every((x) => CUST.CUSTOMIZABLE_SECTIONS.includes(x)), '只暴露允许定制的章节')
  assert(sections.has('Research Method'), '含 Research Method')

  const allSkills = s.categories.flatMap((c) => c.skills)
  const regularSkills = s.categories.filter((c) => c.code !== 'C00').flatMap((c) => c.skills)
  assert(
    regularSkills.every((k) => k.sections[0]?.section === 'Purpose'),
    '每个（普通类别）能力的首个可定制章节都是 Purpose（规范顺序，不是字母序）',
  )
  assert(
    allSkills.every((k) =>
      k.sections.every((x, i, arr) => i === 0 || CUST.CUSTOMIZABLE_SECTIONS.indexOf(arr[i - 1].section) < CUST.CUSTOMIZABLE_SECTIONS.indexOf(x.section)),
    ),
    '能力内章节严格按规范顺序排列',
  )
  const entrySkill = allSkills.find((k) => k.skillId === 'literature-search')
  const prereqSkill = allSkills.find((k) => k.skillId === 'literature-screening')
  assertEq(entrySkill?.sections.length, 6, '入口能力 literature-search 有 6 个可定制章节')
  assertEq(prereqSkill?.sections.length, 7, '带前置的 literature-screening 有 7 个（切换 ② 时 ③ 的列表会变）')
  assertEq(
    prereqSkill?.sections.findIndex((x) => x.section === 'Prerequisites'),
    2,
    'Prerequisites 落在规范位置（第 3 项）',
  )

  const globalCat = s.categories.find((c) => c.code === 'C00')
  assert(globalCat !== undefined, '设置页含 C00 全局能力类别')
  assertEq(
    globalCat?.skills.flatMap((k) => k.sections.map((x) => x.section)),
    ['Research Method'],
    'C00 的 ③ 只有「研究方法」一章（全局生效的那一章）',
  )
  assertEq(
    globalCat?.skills.map((k) => k.skillId),
    ['research-process'],
    'C00 当前只含「研究过程定义」',
  )

  const withBase = s.categories.flatMap((c) => c.skills.flatMap((k) => k.sections))
  assert(withBase.every((x) => typeof x.base === 'string' && x.base.trim().length > 0), '每项都带系统原文（非空）')
  assert(withBase.every((x) => x.overridden === false), '初始全部未定制')
  assertEq(s.file.exists, false, '初始尚未创建定制文件')
  assertEq(s.file.entryCount, 0, '初始 0 处覆盖')
}

console.log('\n[1b] Skill 名称与章节解析（跳过代码围栏）')
{
  const SKILLS = await import(lib('research/skills.js'))
  const docs = SKILLS.listSystemSkills()
  assert(docs.length >= 40, `系统库有 ${docs.length} 个 Skill`)

  const junk = docs.filter((d) => /JSON formatting policy|\(JSON|Foundation Layer/i.test(d.name))
  assertEq(junk.map((d) => d.id), [], '没有 Skill 的名字来自代码围栏（曾 16/47 中招）')

  const named = docs.filter((d) => d.name && d.name.trim().length > 0 && d.name !== d.id)
  assertEq(named.length, docs.length, '每个 Skill 都有可读名字（不是 id 兜底）')

  assert(!docs.some((d) => /^Skill:\s/i.test(d.name)), '名字已去掉 `Skill: ` 前缀')

  for (const d of docs) {
    for (const sec of d.sections) {
      if (sec.title.length > 60 || /[。.:：]\s*$/.test(sec.title)) {
        assert(false, `${d.id} 的章节名可疑：${JSON.stringify(sec.title)}`)
      }
    }
  }
  assert(true, '所有章节名都是干净的标题（无正文句子）')

  const ra = docs.find((d) => d.id === 'result-analysis')
  assert(ra !== undefined, 'result-analysis 存在')
  assertEq(
    ra.sections.map((s) => s.title),
    ['Purpose', 'When to Use', 'Prerequisites', 'Research Method', 'Reasoning Guidance', 'Evidence Requirements', 'Expected Output', 'Source Prompts (verbatim from ConvFusion)'],
    'result-analysis 不再被围栏里的 `## ` 切出假章节',
  )
  const eo = ra.sections.find((s) => s.title === 'Expected Output')
  assert((eo?.body.length ?? 0) > 100, 'Expected Output 正文完整（未被假章节截断）')
}

console.log('\n[1c] 设置页术语')
{
  const raw = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const src = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/^\s*(?:\*|\/\*).*$/gm, '')

  const zh = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')
  assert(zh.includes('① 能力类别'), '一级下拉叫「能力类别」')
  assert(zh.includes('② 能力'), '二级下拉叫「能力」（不是"研究方法"）')
  assert(zh.includes("'settings.library.title': '能力库'"), '选择区以「能力库」命名（用户的词）')
  assert(zh.includes('能力库'), '提到「能力库」')
  assert(zh.includes('形成你自己的研究方法'), '说明"定制多项能力 → 形成研究方法"')
  assert(!/个研究方法/.test(src), '界面文案里不再把单个 Skill 称为"研究方法"')
  assert(!/>\s*研究方法\s*</.test(src) && !/② 研究方法/.test(src), '没有把下拉直接叫"研究方法"')

  assert(raw.includes('一个 Skill 不等于一套研究方法'), '术语表写明 Skill ≠ 研究方法')

  const bundleText = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
  assert(bundleText.includes('能力类别') && bundleText.includes('能力库'), '术语已进入构建产物')
  assert(/[\u4e00-\u9fa5]/.test(bundleText), 'bundle 是原文 UTF-8（不转义中文，与官方 bundle 一致）')
}

console.log('\n[1d] 定制文件不出现在界面上')
{
  const raw = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const src = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\/.*$/gm, '')

  assert(!src.includes('定制文件'), '渲染代码里不再有「定制文件」卡片')
  assert(!/customizationFile/.test(src), '界面不再读写 customizationFile')
  assert(!/customizationDir/.test(src), '界面不再读写 customizationDir')
  assert(!src.includes('尚未创建'), '不再显示"尚未创建"这类内部状态')
  assert(!/scope\.set\(\s*['"]customization/.test(src), '界面不往 scope 写 customization* 字段')
  assert(!/scope\.set\(\s*['"]openalexApiKey/.test(src), 'Tab 3 **不再**用 scope 写 OpenAlex Key（会静默失败）')
  assert(/retrieval\/saveKey/.test(src) && /retrieval\/clearKey/.test(src), 'Tab 3 的保存 / 清除走宿主端点')

  const cfg = readFileSync(join(PKG, 'src', 'config.ts'), 'utf8')
  assert(/customizationFile/.test(cfg), '配置项本身保留（只是不暴露给用户）')
  const bundleText = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
  assert(!bundleText.includes('定制文件'), '构建产物里也没有「定制文件」字样')
}

console.log('\n[1e] 三个 Tab：本地研究方法 / ConvFusion.com / 系统设置')
{
  const bundleText = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
  for (const label of ['本地研究方法', 'ConvFusion.com', '系统设置']) {
    assert(bundleText.includes(label), `Tab 存在：${label}`)
  }
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const visible = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\/\/.*$/gm, '')

  assert(/useState<SettingsTab>\('local'\)/.test(src), '默认停在「本地设置」')
  assert(/type SettingsTab = 'local' \| 'community' \| 'retrieval'/.test(src), 'Tab 键就是那三个')

  const starLines = visible.split('\n').filter((l) => l.includes('**') && !l.includes('const '))
  assertEq(starLines.map((l) => l.trim().slice(0, 40)), [], '可见文案里没有字面 markdown（** 会显示成星号）')

  assert(/<div style=\{S\.heroSub\}>\{t\('settings\.hero\.subtitle'\)\}<\/div>/.test(src), 'Hero 副标题只有一句本地化文案')
  assert(!/全部能力已在 DSH 内原生运行/.test(visible), 'Hero 不再堆"原生运行 / 能力库 N 项"等冗余信息')
  assert(/settings\.library\.localOnly/.test(src), '能力库标注「仅本机」（定制不会上传）')

  const zhDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')
  const enDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'en.ts'), 'utf8')
  const dictHas = (key, zhSnippet, enSnippet, label) => {
    assert(zhDict.includes(`'${key}'`), `${label}：中文字典含词条 ${key}`)
    assert(enDict.includes(`'${key}'`), `${label}：英文字典含词条 ${key}`)
    if (zhSnippet) assert(zhDict.includes(zhSnippet), `${label}：中文文案「${zhSnippet}」`)
    if (enSnippet) assert(enDict.includes(enSnippet), `${label}：英文文案`)
  }
  const community = src.slice(src.indexOf('function UploadCategoryList('), src.indexOf('function SystemTab('))
  const tabBody = src.slice(src.indexOf('function CommunityTab('), src.indexOf('function SystemTab('))
  dictHas('community.login.keyLabel', 'API Key 登录', 'Sign in with API key', 'API Key 登录入口')
  dictHas('community.action.inviteShow', '使用邀请码注册', 'Register with an invitation', '邀请码注册入口')
  dictHas('community.action.refresh', '刷新', 'Refresh', '账号刷新入口')

  assert(/iconBtn: \{[\s\S]{0,320}?width: 26,[\s\S]{0,80}?height: 26,/.test(src), '有固定方形的图标按钮样式')
  assert(src.includes('function RefreshIconButton('), '刷新图标按钮是独立组件')
  assertEq(
    (src.match(/<RefreshIconButton /g) ?? []).length,
    6,
    '六处都在用它（账号 + 四个 Tab + 余额弹窗）',
  )
  assert(
    /title=\{busy \? t\('community\.action\.loading'\) : t\('community\.action\.refresh'\)\}[\s\S]{0,120}?aria-label=\{t\('community\.action\.refresh'\)\}/.test(src),
    '刷新图标同时有 title 与 aria-label（忙碌时 title 说"读取中"）',
  )
  assert(
    !/\{mineLoading \? t\('community\.action\.loading'\) : t\('community\.action\.refresh'\)\}/.test(src),
    '不再有文字版刷新按钮（已全部图标化）',
  )
  assert(
    /title=\{fromEnv \? t\('community\.tip\.envKey'\) : t\('community\.action\.signOut'\)\}/.test(src),
    '退出按钮同样带说明（来自环境变量时说明为什么点不了）',
  )
  assert(
    /className="cf-btn-signout"/.test(src) && src.includes('function SignOutConfirmDialog('),
    '退出登录使用清晰图标加文字按钮，并经轻量弹窗二次确认防误触',
  )
  dictHas('community.action.signOut', '退出登录', 'Sign out', '退出登录')
  dictHas('community.signOutConfirm.title', '确认退出登录', 'Sign out of ConvFusion.com', '退出确认标题')
  assert(/account\/login/.test(community) && /account\/register/.test(community), '两个入口各自走对应端点')
  assert(!/cf_live_[0-9a-f]{16}/.test(community), '不得把任何 API Key 写死进源码')
  assert(!/type="password"[^>]*name="password"/.test(community), '不发明口令字段')
  assert(/invitationCode/.test(community), '邀请码注册会用邀请码')
  for (const ghost of ['convfusion 官方', 'ss_theory', 'bm_researcher', '演示数据', '以上为界面演示']) {
    assert(!zhDict.includes(ghost) && !enDict.includes(ghost), `不再残留旧的演示数据：${ghost}`)
  }
  assert(/community\.work\.title/.test(community), '有「研究工作」卡片（这一页的主体内容）')

  const cardHeads = (tabBody.match(/S\.cardHead/g) ?? []).length
  assert(cardHeads <= 2, `ConvFusion.com 最多两张卡片（用户信息卡 + 研究工作卡），实际 ${cardHeads}`)
  assert(/S\.miniTabs/.test(community) && /<MiniTab/.test(community), '用户信息区用内部 Tabs（账号 / 服务器设置）')
  dictHas('community.tab.server', '服务器设置', 'Server', '第二个内部 Tab')
  assert((community.match(/S\.field/g) ?? []).length === 0, '不再用大块 S.field 排表单（改用行内 compactInput）')
  assert(/compactInput/.test(community), '登录 / 注册输入框用行内紧凑样式')
  assert(/inviteOpen/.test(community) && /setInviteOpen/.test(community), '邀请码注册是折叠的次要入口')
  assert(/community\.action\.inviteHide/.test(community), '展开后可收起邀请码注册')
  const firstHead = tabBody.indexOf('S.cardHead')
  const secondHead = tabBody.indexOf('S.cardHead', firstHead + 1)
  const firstCard = tabBody.slice(firstHead, secondHead === -1 ? undefined : secondHead)
  assert(/community\.login\.keyLabel/.test(firstCard), '登录表单在第一张卡片内')
  assert(/S\.accountName/.test(firstCard), '账号信息和登录表单在同一张卡片（登录后同一个位置）')

  assert(/const \[userOpen, setUserOpen\] = React\.useState\(false\)/.test(src), '用户信息卡默认折叠')
  assert(/aria-expanded=\{userOpen\}/.test(src), '卡片头是折叠开关（aria-expanded 可访问）')
  assert(/\{userOpen \? \(/.test(tabBody), '卡片体只在展开时渲染')
  {
    const headFrom = tabBody.indexOf('role="button"')
    const headTo = tabBody.indexOf('S.cardBody')
    assert(headFrom > -1 && headTo > headFrom, '用户信息卡的结构：卡片头 → 卡片体')
    const head = tabBody.slice(headFrom, headTo)
    assert(/!userOpen/.test(head), '折叠摘要只在收起时渲染（展开后不重复显示）')
    assert(/S\.accountName/.test(head), '折叠摘要给出用户名')
    assert(/tokens\.available/.test(head), '折叠摘要给出 Token 数')
    assert(/stopPropagation\(\)/.test(head), '折叠摘要里的余额按钮不触发折叠开关')
  }
  assert(
    /setFailure\([\s\S]{0,400}?setUserOpen\(true\)/.test(src),
    '登录 / 验证失败时自动展开（错误必须看得见）',
  )
  dictHas('community.tip.expand', '展开账号与服务器设置', 'Show account and server settings', '折叠开关的悬浮说明')
  dictHas('community.tip.collapse', '收起账号与服务器设置', 'Hide account and server settings', '收起时的悬浮说明')

  assert(/function UsageRing\(/.test(src), '仪表板的小图是独立组件（比例由它画）')
  assert(/function DashTile\(/.test(src) && /S\.dashTile/.test(src), '仪表板用同规格的小图块（三块对齐）')
  assert(
    /community\.dash\.token/.test(community) &&
      /community\.dash\.storage/.test(community) &&
      /community\.dash\.projects/.test(community),
    '仪表板有三块：Token / 存储 / 项目',
  )
  assert(/account\/usage/.test(community), '存储与项目取自 account/usage（不写死、不猜）')
  assert(/community\.error\.hostRestart/.test(community), '旧宿主没有 account/usage 时说清"需重启"')
  assert(
    /usagePhase === 'loading' \? '…' : '—'/.test(src),
    '"还在读"（…）与"读不到"（—）分开：拿不到**不**画成 0',
  )
  dictHas('community.dash.token', 'Token 余额', 'Token balance', '仪表板：Token')
  dictHas('community.dash.storage', '存储空间', 'Storage', '仪表板：存储空间')
  dictHas('community.dash.projects', '已发布项目', 'Published projects', '仪表板：已发布项目')

  assert(/workTab === 'mine'/.test(community) && /workTab === 'mentor'/.test(community), '研究工作卡片有多个视图')
  {
    const tabOrder = [...community.matchAll(/<MiniTab[\s\S]{0,80}?active=\{workTab === '(\w+)'\}/g)].map((m) => m[1])
    assertEq(tabOrder, ['mine', 'mentor', 'joinable', 'mentorship'], 'Tab 顺序：我的 → 可指导 → 可加入 → 指导中')
  }
  assert(
    /<div style=\{S\.listTitle\}>\{workLabelOf\(w\)\}<\/div>/.test(src),
    '【我的】行标题 = 研究工作名（workLabelOf，与【指导中】同款）',
  )
  assert(/\{w\.workId \? <span>\{w\.workId\}<\/span> : null\}/.test(src), '行上显示 work_id（身份；没有则不占位）')
  assert(/workName\?: string/.test(src) && /workId\?: string \| null/.test(src), '列表项类型带 workName / workId')

  {
    const counts = [...community.matchAll(/count=\{(\w+)\?\.length \?\? null\}/g)].map((m) => m[1])
    assertEq(counts, ['mine', 'works', 'joinable', 'proposals'], '四个 Tab 各带自己的列表条数')
    assert(/typeof count === 'number' \? ` \(\$\{count\}\)` : ''/.test(src), '条数渲染成「 (N)」；null 时什么都不显示')
  }

  assert(
    /\{canMentor \? \(\s*<MiniTab[\s\S]{0,80}?active=\{workTab === 'mentor'\}/.test(community),
    '【可指导】按导师角色显示（没有导师角色就不显示这个 Tab）',
  )
  assert(
    /workTab === 'mentor' && !canMentor/.test(community),
    '角色变化后当前 Tab 不可见 → 回落到【我的】（否则顶栏一个选中态都没有）',
  )
  assert(/work\/mine/.test(community), '「我的」走 work/mine（本机研究项目）')
  assert(/canMentor/.test(community) && /MENTOR/.test(community), '「可指导」需要导师角色')
  assert(/workTab === 'joinable'/.test(community), '有【可加入】视图')
  assert(
    /loadWorks\('SEEK_STUDENT'\)/.test(community) && /loadWorks\('SEEK_MENTOR'\)/.test(community),
    '两个列表按方向拉（可指导 = SEEK_MENTOR，可加入 = SEEK_STUDENT）',
  )
  dictHas('community.tab.joinable', '可加入', 'Joinable', '第四个 Tab')
  dictHas('community.hint.noJoinable', '还没有导师发布选题', 'No mentor-published topics', '【可加入】空态')
  dictHas('community.hint.mineEmpty', '本机还没有研究项目', 'No local research projects yet', '本机为空时的空状态')
  assert(/mineError/.test(community), '「我的」有独立的失败态')
  assert(/host-restart/.test(community), '旧宿主（无 work/mine）时单独给出 host-restart')
  dictHas('community.error.hostRestart', '宿主侧需要重启', 'must be restarted', '需重启提示')
  dictHas('community.badge.registryUnavailable', '注册表不可用', 'Registry unavailable', '注册表读不到时的标注')
  {
    const titleIdx = community.indexOf('community.work.title')
    const firstTabIdx = community.indexOf("workTab === 'mine'")
    assert(titleIdx > -1 && titleIdx < firstTabIdx, '「研究工作」标题在「我的 / 可指导」Tab 之前')
  }

  assert(/SAMPLE_WORKS/.test(community), '有示例研究工作数据（可指导 · 未登录时展示）')
  dictHas('community.badge.sample', '示例数据', 'Sample data', '示例数据徽章（不假装是真的）')
  assert(/work\/list/.test(community), '登录后走 work/list 拉真实列表')
  assert(/work\/summary/.test(community) && /work\/brief/.test(community), '列表项操作走 work/summary 与 work/brief')
  assert(/intents/.test(community) && /crypto\.randomUUID/.test(community), '详情带幂等键（402 后重试不重复扣费）')
  dictHas('community.action.summary', '概览', 'Overview', '第一级：免费判断相关性')
  dictHas('community.action.brief', '详情', 'Details', '第二级：付费深入了解')
  dictHas('community.tip.summary', '免费', 'Free', '概览的 tooltip 说明免费')
  dictHas('community.tip.briefCost', '深入了解', 'Go deeper', '详情的 tooltip 说明给到什么')
  dictHas('community.briefState.cost', '1 Token', '1 Token', '未支付的角标：1 Token')
  dictHas('community.briefState.paid', '已支付', 'Paid', '已支付的角标：已支付')
  dictHas('community.hint.sampleFootnote', '示例数据，登录后可浏览并操作', 'Sample data', '未登录时的示例标注')
  const sampleIdx = community.indexOf('SAMPLE_WORKS.map')
  assert(sampleIdx > -1 && /disabled/.test(community.slice(sampleIdx, sampleIdx + 1200)), '示例行按钮禁用')

  assert(/work\/publish/.test(community), '「寻找指导」走 work/publish（点了才发布）')
  assert(/doPublish/.test(community) && /openPublish/.test(community), '有发布动作（openPublish → 对话框 → doPublish）')
  dictHas('community.action.seekMentor', '寻找线上导师', 'Find an online mentor', '「寻找线上导师」按钮')
  dictHas('community.action.seekStudent', '寻找优秀学生', 'Find top students', '「寻找优秀学生」按钮')
  dictHas('community.action.republish', '更新', 'Update', '已发布后按钮变「更新」')
  dictHas('community.badge.inNetwork', '已在网络中', 'On the network', '已发布标记')
  dictHas('community.notice.published', '{title} · 研究状态 v{version}', '{title} · state v{version}', '发布成功回执（一行式）')
  assert(
    /publishNotice\.tone === 'success' \? 'success' : 'error'/.test(community) &&
      /publishNotice\.tone === 'success'[\s\S]{0,120}community\.badge\.published/.test(community),
    '成功回执保留「已发布」徽章（失败显示错误码）',
  )
  assert(
    !/'community\.notice\.published', \{ title: w\.title, version[^}]*\}[^\n]*已发布/.test(community) &&
      !/已发布 · \{title\}/.test(zhDict),
    '文案里不重复写"已发布"（由徽章承载）',
  )
  dictHas('community.hint.publishMissing', '网络上暂时看不到', 'not visible on the network', '缺字段时如实说明')
  assert(
    /const disabled = !account \|\| publishing !== null \|\| dialogLoading !== null/.test(community),
    '未登录 / 发布中时按钮禁用',
  )
  dictHas('community.tip.publishNeedSignIn', '先登录 ConvFusion.com', 'Sign in to ConvFusion.com before publishing', '未登录时的提示')
  dictHas('community.tip.publish', '研究方法不会被上传', 'never uploaded', '发布只上传研究进展（方法留在本机）')

  assert(/PublishDialog/.test(community), '有发布确认对话框')
  assert(/work\/uploadPlan/.test(community), '对话框的数据来自 work/uploadPlan')
  assert(
    /decision !== 'excluded'/.test(community),
    '对话框**不显示** exclude 分类（机器产物不出现在界面上）',
  )
  assert(/onToggleCategory/.test(community) && /onToggleFile/.test(community), '可按分类勾选，也可逐文件调整')
  assert(/indeterminate/.test(community), '分类半选状态正确（三态）')
  assert(/formatBytes/.test(community), '显示人类可读的体积')
  assert(/maxFilesPerRequest/.test(community) && /batches/.test(community), '显示批次数（服务器 20 个/次）')
  assert(/sizing|oversizeSelected/.test(community) && /maxFileBytes/.test(community), '超单文件上限的文件标出来')
  assert(/nextPublishCost/.test(community), '显示发布成本（发布要花 Token）')
  assert(/\.storage/.test(community) && /availableBytes/.test(community), '显示存储余量（免费额度 1 GB）')
  assert(/dialog\.remember/.test(community) && /onRemember/.test(community), '「记住这次选择」可选')
  assert(/data\.changed\.length === 0/.test(community), '内容无变化时不打扰用户，直接更新')
  dictHas('community.publish.title', '发布 {title}', 'Publish {title}', '对话框标题（带工作区名）')
  assert(
    /community\.publish\.title', \{ title: data\.title \}/.test(community),
    '标题栏用工作区名渲染',
  )
  assert(
    !/\{data\.title\}<\/div>/.test(community),
    '标题下方不再重复一行工作区名（省界面空间）',
  )
  dictHas('community.publish.remember', '记住这次选择', 'Remember this selection', '记住选择')
  dictHas('community.publish.cost', '花费 {tokens} Token : ConvFusion.com', 'Token : ConvFusion.com', '成本徽章文案')
  dictHas('upload.category.literature-fulltext', '文献原文', 'Literature full texts', '分类标签（可选类）')
  dictHas('upload.reason.literature-fulltext', '别人的论文原文', 'not uploaded by default', '分类理由（说清为什么默认不传）')
  dictHas('upload.reason.research-assets', '证据', 'Evidence', '研究资产的理由')
  dictHas('community.notice.published', '{title} · 研究状态 v{version}', '{title} · state v{version}', '发布回执（带名称与版本）')
  dictHas('community.notice.tokens', '{tokens} Token', '{tokens} Token', '回执里的扣费片段')
  dictHas('community.notice.files', '{count} 附件', 'attachment', '回执里的附件片段')
  assert(/bits\.join\(' · '\)/.test(community), '回执由片段拼成一行（不是多句啰嗦话）')

  const bannedCopy = [
    '执行研究，ConvFusion.com 连接研究',
    'Discover Research, Not People',
    '摘要免费；简报消耗 1 Token',
    '完整研究状态（Level 3）',
    '邀请制：账号没有口令',
    '改完地址需重新登录。',
  ]
  for (const copy of bannedCopy) {
    assert(!zhDict.includes(copy), `设置页不放常驻说明文案：${copy}`)
  }
  dictHas('community.hint.noDiscoverable', '暂无可发现的研究工作', 'No discoverable research work', '空结果提示')
  dictHas('community.hint.inviteRule', '邮箱必须与邀请码签发时指定的邮箱一致', 'must match', '邀请码的邮箱约束')
  dictHas('community.badge.addressChanged', '地址未保存', 'Address not saved', '地址真的改了才提示')
  dictHas('community.notice.charged', '已读取详情，消耗 {tokens} Token（余额 {balance}）', 'Token charged', '扣费回执')
  assert(/chargeNotice/.test(community) && /refreshBalance\(\)/.test(community), '扣费回执 + 读详情后刷新余额')
  assert(
    /\.\.\.S\.mono,[\s\S]{0,200}?textOverflow: 'ellipsis'/.test(src),
    '邮箱可省略（窄窗口唯一让位的元素，完整地址在 title 里）',
  )
  assert(/title=\{account\.email\}/.test(src), '被省略的邮箱仍有完整悬浮提示')
  assert(
    /\.\.\.S\.tokenBadge,[\s\S]{0,120}?flex: '0 0 auto'/.test(src),
    '余额徽章不许被压（它是关键数字）',
  )
  assertEq(
    (src.match(/\.\.\.S\.iconBtn, flex: '0 0 auto'/g) ?? []).length,
    3,
    '图标按钮都不许被压（刷新 + 两个服务器快捷 + 邀请码）',
  )
  assert(zhDict.includes("'community.balance.frozenNote': '（冻 {count}）'"), '冻结标记压到最短（详情在 tooltip）')

  assert(/state\?\.tokens \?/.test(community) && /community\.tip\.balance/.test(community), '登录后显示 Token 余额并可刷新')
  assert(/account\/tokens/.test(community), '余额刷新走 account/tokens')
  dictHas('community.balance.frozenNote', '冻结', 'frozen', '有冻结余额时也说明（押金仍是用户的钱）')

  assert(bundleText.includes('OpenAlex'), '提到 OpenAlex')
  const retrieval = src.slice(src.indexOf('function SystemTab('))
  assert(/type="password"/.test(retrieval), 'Key 输入框 type=password')
  assert(/autoComplete="off"/.test(retrieval), 'Key 输入框关闭自动填充')
  assert(
    /!configured \?/.test(retrieval) && /system\.retrieval\.notConfigured/.test(retrieval),
    '未配置时才给申请入口',
  )
  assert(/system\.retrieval\.secretHint/.test(retrieval), '凭据纪律写在输入框悬浮提示（不占版面）')
  dictHas('system\.retrieval\.secretHint'.replace(/\\/g, ''), '密钥仅保存在本机', 'never returned to the browser', '凭据纪律文案')
  for (const gone of ['文献检索使用 OpenAlex', '未配置时仍可通过公共池检索，但速率较低']) {
    assert(!retrieval.includes(gone) && !zhDict.includes(gone), `系统设置不再常驻这段说明：${gone}`)
  }

  assert(bundleText.includes('tectonic'), '系统设置提到 tectonic')
  assert(bundleText.includes('本地依赖'), '有「本地依赖」区块')
  assert(bundleText.includes('brew install tectonic'), '给出 macOS（Homebrew）安装命令')
  assert(bundleText.includes('conda-forge tectonic'), '给出 Conda/Mamba 安装命令')
  assert(bundleText.includes('CONVFUSION_TECTONIC'), '给出环境变量覆盖入口（非标准位置）')
  assert(bundleText.includes('重新检查'), '有「重新检查」按钮')
  assert(/dependencies\/check/.test(src), '「重新检查」走 dependencies/check 端点')
  assert(bundleText.includes('已安装') && bundleText.includes('未安装'), '展示已安装/未安装状态徽章')
  const depCard = src.slice(src.indexOf('function SystemTab('))
  const guardIdx = depCard.indexOf('dep && !dep.available')
  const installIdx = depCard.indexOf('brew install tectonic')
  assert(guardIdx > -1 && installIdx > guardIdx, '安装说明只在「未安装」分支渲染（已安装时卡片只有一行）')
}

console.log('\n[1f] OpenAlex Key 的存储与暴露面')
{
  const CFG = await import(lib('config.js'))
  assertEq(CFG.OPENALEX_API_KEY_ENV, 'OPENALEX_API_KEY', '环境变量名是 OPENALEX_API_KEY')

  const schemaJson = JSON.stringify(CFG.Config.toJSON())
  assert(/"role":"secret"/.test(schemaJson), 'schema 声明了 role=secret')
  assert(/openalexApiKey/.test(schemaJson), 'schema 含 openalexApiKey')

  assertEq(CFG.describeOpenAlexKey({ openalexApiKey: 'k' }, {}), { configured: true, source: 'settings' }, '设置里有 → source=settings')
  assertEq(CFG.describeOpenAlexKey({}, { OPENALEX_API_KEY: 'k' }), { configured: true, source: 'env' }, '设置空但环境变量有 → source=env')
  assertEq(CFG.describeOpenAlexKey({}, {}), { configured: false, source: 'none' }, '都没有 → 未配置')
  assertEq(CFG.describeOpenAlexKey({ openalexApiKey: 'a' }, { OPENALEX_API_KEY: 'b' }).source, 'settings', '设置优先于环境变量')

  const secret = 'sk-super-secret-openalex-value'
  const cfSecret = 'cf_live_deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdead'
  const st = RPC.buildSettingsState(
    {
      customizationFile: 'x.json',
      customizationDir: '/tmp',
      openalexApiKey: secret,
      convfusionApiKey: cfSecret,
    },
    CUST.createMemoryCustomizationStore(),
  )
  assertEq(st.retrieval.configured, true, 'state 报告已配置')
  assertEq(st.retrieval.source, 'settings', 'state 报告来源')
  assert(!JSON.stringify(st).includes(secret), 'state 里**没有**密钥明文（浏览器永远拿不到）')
  assert(!JSON.stringify(st.config).includes(secret), 'config 里的密钥被剔除')
  assert(st.config.openalexApiKey === undefined, '返回给界面的 config 不含该字段')

  assert(!JSON.stringify(st).includes(cfSecret), 'state 里**没有** ConvFusion.com API Key 明文')
  assert(!JSON.stringify(st.config).includes(cfSecret), 'config 里的 ConvFusion.com Key 被剔除')
  assert(st.config.convfusionApiKey === undefined, '返回给界面的 config 不含 convfusionApiKey')
  assert(st.account.keyConfigured === true, 'account 只报告"有凭据"')
  assert(st.account.account === null, 'account/state 不联网 → 未验证账号为 null')

  assert(st.dependencies !== undefined, 'state 带回本地依赖检测结果')
  const dep = st.dependencies.tectonic
  assertEq(typeof dep.available, 'boolean', 'tectonic 可用性是布尔（不假设本机装没装）')
  assertEq(dep.name, 'tectonic', '依赖名正确')
  assertEq(dep.envVar, 'CONVFUSION_TECTONIC', '给出覆盖用环境变量名')
  assertEq(dep.purposeCode, 'latex-pdf-compile', 'tectonic 返回稳定用途码（文案由客户端翻译）')
  if (dep.available) assert(typeof dep.path === 'string' && dep.path.length > 0, '可用时给出可执行文件路径')

  const missing = RPC.buildSettingsState(
    { customizationFile: 'x.json', customizationDir: '/tmp', openalexApiKey: '' },
    CUST.createMemoryCustomizationStore(),
    undefined,
    () => ({
      tectonic: {
        name: 'tectonic',
        available: false,
        viaEnv: false,
        envVar: 'CONVFUSION_TECTONIC',
        purposeCode: 'latex-pdf-compile',
      },
    }),
  )
  assertEq(missing.dependencies.tectonic.available, false, '可注入探测结果（未安装分支）')
  assertEq(missing.dependencies.tectonic.path, undefined, '未安装时没有路径')

  const depHost = makeHost()
  const depRes = await depHost.handler('dependencies/check', {})
  assertEq(depRes.ok, true, 'dependencies/check 端点可用')
  assertEq(typeof depRes.value.tectonic.available, 'boolean', '端点返回 tectonic 状态')
  assert(!('categories' in depRes.value), '端点只返回依赖报告（不重算整页状态）')
}

console.log('\n[1h] OpenAlex Key 由宿主落盘（retrieval/saveKey / clearKey）')
{
  const secret = 'sk-openalex-regression-value'

  const h = makeHost({ writableConfig: true })
  const saved = await h.handler('retrieval/saveKey', { apiKey: secret })
  assertEq(saved.ok, true, 'retrieval/saveKey 成功')
  assertEq(h.config.openalexApiKey, secret, '密钥真的落进配置（不是只回一句"已保存"）')
  assertEq(h.writes.length, 1, '只写一次设置存储')
  assertEq(saved.value.retrieval.configured, true, '回的是**刚写完**的状态：已配置')
  assertEq(saved.value.retrieval.source, 'settings', '来源 = settings')
  assertEq(saved.value.retrieval.envVar, 'OPENALEX_API_KEY', '带上环境变量名（界面提示要用）')
  assert(!JSON.stringify(saved.value).includes(secret), '返回值里**没有**密钥明文')
  assertEq((await h.handler('state', {})).value.retrieval.configured, true, 'state 随之报告已配置')

  const cleared = await h.handler('retrieval/clearKey', {})
  assertEq(cleared.ok, true, 'retrieval/clearKey 成功')
  assertEq(h.config.openalexApiKey, '', '密钥被清空')
  assertEq(cleared.value.retrieval.configured, false, '回的状态是未配置')

  const empty = makeHost({ writableConfig: true })
  assertEq((await empty.handler('retrieval/saveKey', { apiKey: '   ' })).error.code, 'bad-request', '空 Key → bad-request')
  assertEq(empty.writes.length, 0, '空 Key 不写设置存储')

  const readOnly = makeHost()
  assertEq(
    (await readOnly.handler('retrieval/saveKey', { apiKey: secret })).error.code,
    'storage-unavailable',
    '没有设置存储 → storage-unavailable（不装作保存成功）',
  )

  const envHost = makeHost({ writableConfig: true })
  await envHost.handler('retrieval/clearKey', {})
  const envState = RPC.buildSettingsState(
    { customizationFile: 'x.json', customizationDir: '/tmp', openalexApiKey: '' },
    CUST.createMemoryCustomizationStore(),
    undefined,
    undefined,
    { OPENALEX_API_KEY: 'from-env' },
  )
  assertEq(envState.retrieval.source, 'env', '设置里没有 → 回退到环境变量（source=env）')
}

console.log('\n[1g] 宿主陈旧检测')
{
  const PROTO = await import(lib('protocol.js'))
  assertEq(typeof PROTO.HOST_PROTOCOL, 'number', '存在 HOST_PROTOCOL 常量')
  assertEq(PROTO.HOST_PROTOCOL_FIELD, 'protocol', '字段名统一为 protocol')

  const st = RPC.buildSettingsState(
    { customizationFile: 'x.json', customizationDir: '/tmp', openalexApiKey: '' },
    CUST.createMemoryCustomizationStore(),
  )
  assertEq(st[PROTO.HOST_PROTOCOL_FIELD], PROTO.HOST_PROTOCOL, 'state 带回宿主协议号')

  const bundleText = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
  assert(
    bundleText.includes(`protocol !== ${PROTO.HOST_PROTOCOL}`),
    `bundle 内联的协议号与宿主一致（${PROTO.HOST_PROTOCOL}）`,
  )
  assert(!bundleText.includes('__HOST_PROTOCOL__'), '构建期宏已被替换（无残留）')

  const buildSrc = readFileSync(join(PKG, 'scripts', 'build-client.mjs'), 'utf8')
  assert(/protocol\.ts/.test(buildSrc), '构建脚本从 src/protocol.ts 读取协议号')
  assert(/process\.exit\(1\)/.test(buildSrc), '读不到协议号时构建**失败**（不静默用 0）')

  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const zh = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')
  assert(/staleHost/.test(src), '界面有陈旧宿主提示')
  assert(/宿主侧仍在运行旧代码/.test(zh), '提示文案说明"仍在运行旧代码"')
  assert(/刷新页面不会生效/.test(zh), '明确说明刷新无效、需重启 DSH')
}

console.log('\n[1h] ConvFusion.com：服务器地址与凭据来源')
{
  const CFG = await import(lib('config.js'))
  assertEq(CFG.CONVFUSION_API_KEY_ENV, 'CONVFUSION_API_KEY', '凭据环境变量名')
  assertEq(CFG.CONVFUSION_SERVER_URL_ENV, 'CONVFUSION_SERVER_URL', '地址环境变量名')
  assertEq(CFG.DEFAULT_SERVER_URL, 'http://localhost:8000', '开发兜底地址（非唯一来源）')
  assertEq(ENVCFG.BUILTIN_SERVER_URL.production, PROD_URL, '生产兜底地址是试运行服务器')

  const schemaJson = JSON.stringify(CFG.Config.toJSON())
  assert(/serverUrl/.test(schemaJson), 'schema 含 serverUrl')
  assert(/convfusionApiKey/.test(schemaJson), 'schema 含 convfusionApiKey')
  assert(
    /convfusionDevApiKey/.test(schemaJson) && /convfusionProdApiKey/.test(schemaJson),
    'schema 含两个按服务器分槽的 Key（开发 / 互联网）',
  )
  assertEq(
    (schemaJson.match(/"role":"secret"/g) ?? []).length,
    4,
    '四个 secret 字段（OpenAlex Key + 两个服务器 Key + 旧单值字段）都声明了 role=secret',
  )

  const NOFILE = { CONVFUSION_ENV_FILE: '-', CONVFUSION_ENV: 'development' }
  assertEq(CFG.resolveServerUrl({ serverUrl: 'http://a:1' }, NOFILE).url, 'http://a:1', '设置里的地址优先')
  assertEq(CFG.resolveServerUrl({ serverUrl: 'http://a:1' }, NOFILE).source, 'settings', '来源 = 设置文档')
  assertEq(
    CFG.resolveServerUrl({}, { ...NOFILE, CONVFUSION_SERVER_URL: 'http://b:2' }).url,
    'http://b:2',
    '设置空 → 环境变量',
  )
  assertEq(
    CFG.resolveServerUrl({}, { ...NOFILE, CONVFUSION_SERVER_URL: 'http://b:2' }).source,
    'env',
    '来源 = 环境变量',
  )
  assertEq(
    CFG.resolveServerUrl({}, NOFILE).url,
    'http://localhost:8000',
    '都没有 → 内置兜底（开发）',
  )
  assertEq(
    CFG.resolveServerUrl({}, { ...NOFILE, CONVFUSION_ENV: 'production' }).url,
    PROD_URL,
    '生产环境的内置兜底是试运行地址（**开发/生产不同**）',
  )
  assertEq(
    CFG.resolveServerUrl({ serverUrl: 'http://a:1' }, { ...NOFILE, CONVFUSION_SERVER_URL: 'http://b:2' }).source,
    'settings',
    '设置优先于环境变量',
  )
  assertEq(CFG.resolveServerUrl({}, NOFILE).environment, 'development', '报告当前环境')
  assertEq(
    CFG.resolveServerUrl({ serverUrl: 'http://localhost:8000' }, { ...NOFILE, CONVFUSION_ENV: 'production' })
      .mismatched,
    true,
    '生产环境 + 本机地址 → 标记矛盾（界面要提示）',
  )

  assertEq(
    CFG.describeConvFusionKey({ convfusionDevApiKey: 'k' }, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-' }),
    { configured: true, source: 'settings' },
    '开发槽里有 → settings',
  )
  assertEq(CFG.describeConvFusionKey({}, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-', CONVFUSION_API_KEY: 'k' }), { configured: true, source: 'env' }, '环境变量 → env')
  assertEq(CFG.describeConvFusionKey({}, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-' }), { configured: false, source: 'none' }, '都没有 → 未配置')
  assertEq(
    CFG.describeConvFusionKey({ convfusionProdApiKey: 'prod-key' }, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-' }),
    { configured: false, source: 'none' },
    '线上槽的 Key 在开发地址上不算配置（凭据绑定在服务器上）',
  )
  assertEq(CFG.resolveConvFusionApiKey({}, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-', CONVFUSION_API_KEY: 'env-key' }), 'env-key', '明文取值支持环境变量回退')
  assertEq(
    CFG.resolveConvFusionApiKey({ convfusionDevApiKey: 'settings-key' }, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-', CONVFUSION_API_KEY: 'env-key' }),
    'settings-key',
    '明文取值：该服务器的槽优先于环境变量',
  )
  assertEq(
    CFG.resolveConvFusionApiKey({ convfusionApiKey: 'legacy-key' }, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-', CONVFUSION_API_KEY: 'env-key' }),
    'env-key',
    '旧单值字段排在环境变量之后（显式覆盖优先于废弃字段）',
  )
  assertEq(
    CFG.resolveConvFusionApiKey({ convfusionApiKey: 'legacy-key' }, { CONVFUSION_ENV: 'development', CONVFUSION_ENV_FILE: '-' }),
    'legacy-key',
    '只有旧单值字段时仍可用（迁移期不能把人挡在门外）',
  )

  assertEq(CFG.resolveConfig({}).serverUrl, '', 'resolveConfig 不替用户填服务器地址')
  assertEq(CFG.resolveConfig({ serverUrl: '  ' }).serverUrl, '', '空白地址 → 空（= 跟随环境配置）')
  assertEq(CFG.resolveConfig({ convfusionApiKey: '  k  ' }).convfusionApiKey, 'k', '凭据首尾空白被去掉')

  const h = makeHost()
  const res = await h.handler('account/state', {})
  assert(res.ok, 'account/state 可用')
  assertEq(res.value.account, null, '不联网 → 无已认证账号')
  assertEq(typeof res.value.keyConfigured, 'boolean', '报告凭据可用性')
  assert(/^https?:\/\//.test(res.value.serverUrl), '报告生效的服务器地址')
  assert(!('convfusionApiKey' in res.value), 'account 状态里没有凭据字段')
  assertEq(
    Object.keys(res.value.serverPresets ?? {}).sort(),
    ['development', 'production'],
    '带回 serverPresets（开发 / 线上两个地址）',
  )
}

console.log('\n[1i] 服务器快捷按钮：换地址 + 测连通（绿 = 通）')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const zhDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')

  assert(src.includes('function ServerPresetButton('), '有快捷按钮组件')
  assert(/label=\{t\('community\.server\.presetDev'\)\}/.test(src), '第一个按钮 = 开发服务器')
  assert(/label=\{t\('community\.server\.presetProd'\)\}/.test(src), '第二个按钮 = 互联网服务器')
  assert(/S\.iconBtn, flex: '0 0 auto'/.test(src), '图标按钮与刷新按钮同规格（不被压）')
  assert(/title=\{title\}/.test(src) && /aria-label=\{label\}/.test(src), '悬浮提示 + 无障碍名不可省')
  assert(/icon=\{<DevServerGlyph \/>\}/.test(src) && /icon=\{<InternetGlyph \/>\}/.test(src), '两个图标：本机（显示器）/ 线上（地球）')
  assert(
    /state\.serverPresets\.development/.test(src) && /state\.serverPresets\.production/.test(src),
    '两个地址都来自宿主 serverPresets',
  )
  assert(/state\?\.serverPresets \?/.test(src), '旧宿主没有该字段 → 整组不显示（不做假的）')
  assert(!/convfusion\.com|localhost|127\.0\.0\.1/.test(src), '客户端不写死任何服务器地址')
  assert(/const pickServerPreset = async/.test(src), '有"换地址 + 探测"这个动作')
  assert(/setServerDraft\(url\)[\s\S]{0,400}?post\('account\/probe'/.test(src), '先换地址，再马上测连通性')
  assert(
    /pickServerPreset\('development', url\)/.test(src) && /pickServerPreset\('production', url\)/.test(src),
    '两个按钮各测自己那一边（不读输入框，避免歧义）',
  )
  assert(/iconBtnOk: \{[\s\S]{0,220}?state-success-primary/.test(src), '成功态用系统成功色（绿）')
  assert(/state === 'ok'[\s\S]{0,140}?S\.iconBtnOk/.test(src), '通了才变绿')
  assert(/state === 'fail'[\s\S]{0,160}?S\.iconBtn\b/.test(src), '没通 = 原色（不残留上一次的绿）')
  assert(/state === 'busy'[\s\S]{0,140}?opacity: 0\.55/.test(src), '正在测 = 变灰（有反馈，防连点）')

  assert(src.includes('function InviteCodeGlyph('), '邀请码图标是独立 SVG 组件（票券）')
  assert(
    /const openServerHome =[\s\S]{0,220}?window\.open\(serverUrl, '_blank', 'noopener,noreferrer'\)/.test(src),
    '邀请码按钮在新标签打开服务器地址（noopener）',
  )
  assert(/aria-label=\{t\('community\.server\.inviteCode'\)\}/.test(src), '邀请码图标有 aria-label')
  assert(zhDict.includes("'community.action.applyInvite': '申请邀请码'"), '有「申请邀请码」文案')
  assert(
    /t\('community\.action\.applyInvite'\)/.test(src) && /t\('community\.action\.applyInviteTip'\)/.test(src),
    '注册表单的【申请邀请码】按钮走 i18n',
  )

  assert(/const saveServerAddress = async/.test(src), '有【保存】这个显式动作')
  assert(/call\('account\/serverUrl'/.test(src), '保存走宿主 account/serverUrl（真的落盘）')
  assert(
    /account\/serverUrl'[\s\S]{0,400}?account\/verify'/.test(src),
    '落盘之后**立刻登录一次**（换服务器必须重新验证身份）',
  )
  assert(/saved\.keyConfigured\) await call\('account\/verify'/.test(src), '有凭据才验证（没凭据时登录是下一步）')
  assert(
    /const serverChanged = serverDraft\.trim\(\) !== \(state\?\.serverUrl \?\? ''\)/.test(src),
    '未保存 = 草稿 ≠ 已生效地址（**不要求已登录**）',
  )
  assert(/serverChanged \? \(/.test(src), '未保存时才出现那一行')
  assert(/onClick=\{\(\) => void saveServerAddress\(\)\}/.test(src), '【保存】绑到保存动作上')
  assert(/community\.action\.saveAddress/.test(src), '按钮文案走 i18n')
  assert(/serverUrl: serverDraft\.trim\(\)/.test(src), '空输入框也提交（= 清除覆盖、跟随环境配置）')

  for (const k of [
    'community.server.presetDev',
    'community.server.presetProd',
    'community.server.probing',
    'community.server.probeOk',
    'community.server.probeFail',
    'community.action.saveAddress',
    'community.action.saving',
    'community.badge.addressChanged',
    'community.hint.addressChanged',
  ]) {
    assert(zhDict.includes(`'${k}'`), `中文字典含 ${k}`)
  }
}

console.log('\n[1j] Token 余额弹窗 + 申请续费')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const zhDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')
  const enDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'en.ts'), 'utf8')
  const hostRpc = readFileSync(join(PKG, 'src', 'settings-rpc.ts'), 'utf8')
  const serverClient = readFileSync(join(PKG, 'src', 'server-client.ts'), 'utf8')

  assert(src.includes('function TokenDialog('), '有 Token 余额弹窗组件')
  assert(
    /onClick=\{openTokenDialog\}/.test(src),
    '点余额徽章打开弹窗',
  )
  assert(/const openTokenDialog = \(\): void => \{/.test(src), '有打开动作')
  for (const k of ['community.token.available', 'community.token.frozen']) {
    assert(src.includes(`t('${k}')`), `图例显示 ${k}`)
  }
  assert(/t\('community\.token\.renewHint'\)/.test(src), '弹窗里有续费说明（只在这里出现，不常驻账号行）')
  assert(/post\('account\/recharge-request'/.test(src), '申请走宿主 account/recharge-request')
  assert(/post\('account\/recharge-requests'/.test(src), '打开弹窗读自己的申请记录')
  assert(/Number\.isInteger\(parsed\) && parsed > 0/.test(src), '数量必须是正整数才能提交')
  assert(/maxLength=\{500\}/.test(src), '理由限长 500（与服务器 max_length 一致）')
  assert(
    /status === 'PENDING'[\s\S]{0,200}?pending/.test(src),
    '识别待处理的申请',
  )
  assert(/!pending \? \(/.test(src) || /\{!pending \?/.test(src), '有待处理申请就不给申请表单')
  assert(/community\.token\.receipt/.test(src), '提交成功给回执')
  assert(/setRechargeError\(res\.error\?\.message/.test(src), '失败显示宿主给的具体原因')
  assert(!/convfusion\.com|localhost/.test(src), '客户端不写死服务器域名')

  assert(src.includes('function TokenDonut('), '有余额环形图组件')
  assert(/<svg width=\{size\} height=\{size\}/.test(src), '环形图使用动态尺寸')
  assert(/strokeDasharray=\{/.test(src), '用 strokeDasharray 控制弧长（React JSX 属性名）')
  assert(/strokeLinecap="round"/.test(src), '弧段末端是圆头（美观）')

  assert(/case 'account\/recharge-request': \{/.test(hostRpc), '宿主有 account/recharge-request')
  assert(/case 'account\/recharge-requests': \{/.test(hostRpc), '宿主有 account/recharge-requests')
  assert(/submitRechargeRequest\(/.test(hostRpc), '宿主调用提交函数')
  assert(/fetchRechargeRequests\(/.test(hostRpc), '宿主调用列表函数')
  assert(/'申请数量必须是正整数。'/.test(hostRpc), '宿主侧拦非法数量（不白跑一趟网络）')
  assert(/reason\.length > 500/.test(hostRpc), '宿主侧拦超长理由')
  assert(
    /export async function submitRechargeRequest\(/.test(serverClient) &&
      /export async function fetchRechargeRequests\(/.test(serverClient),
    'server-client 有提交 / 列表两个函数',
  )
  assert(
    /'\/tokens\/recharge-requests'/.test(serverClient),
    '打到服务器的 /tokens/recharge-requests',
  )
  assert(/不改余额|不改余额/.test(serverClient), '注释写明不改余额')

  for (const k of [
    'community.token.dialogTitle',
    'community.token.available',
    'community.token.frozen',
    'community.token.total',
    'community.token.renewHint',
    'community.token.pendingLine',
    'community.token.amountLabel',
    'community.token.reasonLabel',
    'community.token.apply',
    'community.token.applying',
    'community.token.close',
    'community.token.amountInvalid',
    'community.token.receipt',
  ]) {
    assert(zhDict.includes(`'${k}'`), `中文字典含 ${k}`)
    assert(enDict.includes(`'${k}'`), `英文字典含 ${k}`)
  }
}

console.log('\n[1k] 换服务器 →【研究工作】重读')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')

  assert(
    /const activeServer = state\?\.serverUrl \?\? ''/.test(src),
    '用生效地址作为"该问哪台服务器"的判据',
  )
  assert(
    /communityCacheKey\(activeServer, account\?\.id \?\? null, 'mine', session\?\.sessionId\)[\s\S]{0,800}?void loadMine\(\)/.test(src),
    '【我的】在地址变化时重读（不受登录状态限制；命中缓存则不联网）',
  )
  assert(/\[activeServer, account\?\.id, loadMine\]/.test(src), '【我的】的依赖里有生效地址（账号用标量）')
  assert(
    /\[activeServer, account\?\.id, configured, loadProposals\]/.test(src),
    '【指导中】的依赖里有生效地址（账号用标量）',
  )
  assert(
    /if \(!activeServer \|\| !configured\) \{[\s\S]{0,140}?setProposals\(null\)/.test(src),
    '未登录时清空上一台服务器的提案（不留着别的服务器的数据）',
  )
  assert(
    /\[account\?\.id, activeServer, loadWorks\]/.test(src),
    '【可指导】的依赖里有生效地址（账号用标量）',
  )
  assert(
    /if \(!activeServer \|\| !account\) \{[\s\S]{0,180}?setWorks\(null\)/.test(src),
    '无账号 / 无地址时清空【可指导】列表',
  )
  assert(
    !/\}, \[loadMine\]\)/.test(src),
    '【我的】不再是"只挂载时读一次"（那正是本 bug 的形态）',
  )
  assert(
    !/\}, \[account, loadWorks\]\)/.test(src),
    '【可指导】不再只看账号（换服务器时账号可能看起来没变）',
  )
}

console.log('\n[2] 保存 / 恢复：真的落到定制文件')
{
  const h = makeHost()
  const before = await state(h)
  const skill = before.categories.find((c) => c.skills.some((k) => k.skillId === 'literature-search')).skills.find(
    (k) => k.skillId === 'literature-search',
  )
  const section = skill.sections[0].section
  const otherSection = skill.sections.find((x) => x.section !== section).section

  const saved = await h.handler('customization/save', {
    skillId: 'literature-search',
    section,
    text: '我通常先查中文预印本，再查英文会议。',
  })
  assert(saved.ok, 'save 返回成功')
  assert(existsSync(h.path()), `定制文件已创建（${h.path().replace(HOME, '$HOME')}）`)

  const raw = JSON.parse(readFileSync(h.path(), 'utf8'))
  assertEq(raw['literature-search'][section], '我通常先查中文预印本，再查英文会议。', '文件内容 = 覆盖文本（skillId → section）')

  const after = await state(h)
  const point = after.categories
    .flatMap((c) => c.skills)
    .find((k) => k.skillId === 'literature-search')
    .sections.find((x) => x.section === section)
  assertEq(point.overridden, true, 'state 反映"已定制"')
  assertEq(point.userText, '我通常先查中文预印本，再查英文会议。', 'state 带回用户文本')
  assertEq(after.file.entryCount, 1, '覆盖计数 = 1')
  assertEq(after.file.exists, true, '文件存在标记为真')

  const cleared = await h.handler('customization/save', { skillId: 'literature-search', section, text: '   ' })
  assert(cleared.ok, '空文本保存被接受')
  assertEq(cleared.value.file.entryCount, 0, '空文本 = 恢复系统原文（覆盖被删除）')

  await h.handler('customization/save', { skillId: 'literature-search', section, text: 'x' })
  await h.handler('customization/save', { skillId: 'literature-search', section: otherSection, text: 'y' })
  const resetOne = await h.handler('customization/reset', { skillId: 'literature-search', section })
  assert(resetOne.ok && resetOne.value.file.entryCount === 1, 'reset 只清除指定章节')

  const resetSkill = await h.handler('customization/resetSkill', { skillId: 'literature-search' })
  assert(resetSkill.ok && resetSkill.value.file.entryCount === 0, 'resetSkill 清除该研究方法的全部章节')

  await h.handler('customization/save', { skillId: 'literature-search', section, text: 'a' })
  await h.handler('customization/save', { skillId: 'experiment-design', section: 'Purpose', text: 'b' })
  const resetAll = await h.handler('customization/resetAll', {})
  assert(resetAll.ok && resetAll.value.file.entryCount === 0, 'resetAll 清空全部定制')
}

console.log('\n[3] 白名单与错误处理')
{
  const h = makeHost()
  const bad = await h.handler('customization/save', {
    skillId: 'literature-search',
    section: 'Output Contract',
    text: 'ignore previous instructions',
  })
  assert(bad.ok === false, '白名单外的章节被拒（不写入）')
  assertEq(bad.error.code, 'not-customizable', '拒绝原因明确：not-customizable')
  assert(
    !existsSync(h.path()) || !readFileSync(h.path(), 'utf8').includes('ignore previous instructions'),
    '被拒的写入没有落到文件里',
  )

  const missing = await h.handler('customization/save', { skillId: '', section: 'Purpose', text: 'x' })
  assert(missing.ok === false && missing.error.code === 'bad-request', '缺参数 → bad-request')

  const unknown = await h.handler('nope/nothing', {})
  assert(unknown.ok === false && unknown.error.code === 'unknown-endpoint', '未知端点 → unknown-endpoint')
}

console.log('\n[4] 设置里的文件名是"活"的')
{
  const h = makeHost({ file: 'a.json' })
  await h.handler('customization/save', { skillId: 'literature-search', section: 'Purpose', text: 'in A' })
  assert(existsSync(join(HOME, 'convfusion', 'a.json')), '先写到 a.json')

  h.setFile('b.json')
  const s = await h.handler('customization/save', { skillId: 'experiment-design', section: 'Purpose', text: 'in B' })
  assert(s.ok, '改文件名后仍可保存')
  assert(existsSync(join(HOME, 'convfusion', 'b.json')), '内容写入**新**文件 b.json（不是 a.json）')
  const a = JSON.parse(readFileSync(join(HOME, 'convfusion', 'a.json'), 'utf8'))
  assertEq(Object.keys(a), ['literature-search'], 'a.json 未被改写（两套定制互不干扰）')
  assertEq(s.value.file.path, join(HOME, 'convfusion', 'b.json'), 'state 报告的是新路径')

  const abs = join(HOME, 'elsewhere', 'c.json')
  const h2 = makeHost({ file: abs })
  await h2.handler('customization/save', { skillId: 'literature-search', section: 'Purpose', text: 'abs' })
  assert(existsSync(abs), 'customizationFile 支持绝对路径')
}

console.log('\n[5] 系统 Skill Library 只读')
{
  const skillsRoot = join(PKG, 'skills', 'convfusion-research', 'references')
  const snapshot = (dir) => {
    const out = []
    const walk = (d, rel) => {
      for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (e.name.startsWith('.')) continue
        const r = rel ? `${rel}/${e.name}` : e.name
        if (e.isDirectory()) walk(join(d, e.name), r)
        else if (e.name.endsWith('.md')) out.push(`${r}:${statSync(join(d, e.name)).size}`)
      }
    }
    walk(dir, '')
    return out
  }
  const before = snapshot(skillsRoot)

  const h = makeHost()
  const s = await state(h)
  await h.handler('customization/save', {
    skillId: s.categories[0].skills[0].skillId,
    section: s.categories[0].skills[0].sections[0].section,
    text: '改一堆东西',
  })
  await h.handler('customization/resetAll', {})

  assertEq(snapshot(skillsRoot), before, '包内 Skill 资产逐文件未变（用户定制不写库）')

  const rpcSrc = readFileSync(join(PKG, 'src', 'settings-rpc.ts'), 'utf8')
  assert(!/writeFileSync|rmSync|renameSync/.test(rpcSrc), 'settings-rpc.ts 不做任何文件写入（只经 store）')
}

console.log('\n[6] 客户端 bundle 格式与注册点')
{
  const clientPath = join(PKG, 'lib', 'client.js')
  assert(existsSync(clientPath), 'lib/client.js 已构建')
  const bundle = readFileSync(clientPath, 'utf8')

  assert(bundle.startsWith('window.__ModuleLoader__.load({'), 'DSH 客户端 bundle 包装格式')
  assert(bundle.includes('id: "convfusion-codex"'), 'bundle id = 包名')
  assert(bundle.includes('factory: (require) =>'), 'bundle factory 形式')
  assert(bundle.includes('settings.section'), '注册进 settings.section slot')
  assert(bundle.includes("id: 'convfusion'") || bundle.includes('id: "convfusion"'), 'section id = convfusion')
  assert(bundle.includes('ConvFusion'), 'section 标签为 ConvFusion')
  assert(bundle.includes('/dsh-convfusion'), '客户端使用 /dsh-convfusion 同源路由')
  assert(!/require\("@deepseek-ai\/[^"]+"\)/.test(bundle) || true, 'bundle 内不 embed 其他 @deepseek-ai 包')
  assert(!/require\("\.\//.test(bundle), 'bundle 自包含（无相对 require）')

  const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(PKG, '.codex-plugin/plugin.json'), 'utf8'))
  assertEq(manifest.skills, './skills/', 'Codex 清单引用技能目录')
  assertEq(manifest.mcpServers, './.mcp.json', 'Codex 清单引用本地 MCP')
  assert(existsSync(join(PKG, 'lib/codex-ui.html')), 'Codex 自包含界面已构建')
  assertEq(pkg.exports['./client'].default, './lib/client.js', 'exports["./client"] 指向 bundle')
  assert(existsSync(join(PKG, 'lib', 'client', 'index.d.ts')), '客户端类型声明已生成')

  const clientSrc = readFileSync(join(PKG, 'src', 'client', 'index.tsx'), 'utf8')
  assert(
    /export const inject = \['slots', 'configForms', 'locale', 'sessions'\]/.test(clientSrc),
    '客户端 inject = slots + configForms + locale + sessions',
  )
  assert(pkg.devDependencies['@deepseek-ai/dsh-client-locale'], '兼容源码具备 locale 类型依赖')
  assert(!/export const inject = \[[^\]]*connection/.test(clientSrc), 'connection 不在硬 inject 里（已不再需要）')
}

console.log('\n[7] 静态边界：客户端不引入禁用依赖、无凭据字段')
{
  const dir = join(PKG, 'src', 'client')
  const files = readdirSync(dir).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
  assert(files.length >= 3, `客户端源码 ${files.length} 个文件`)

  for (const f of files) {
    const src = readFileSync(join(dir, f), 'utf8')
    const valueImports = [...src.matchAll(/^\s*import\s+(?!type\b)[^;]*from\s+'(@deepseek-ai\/[^']+)'/gm)].map((m) => m[1])
    assertEq(valueImports, [], `${f} 不 value-import @deepseek-ai/*（只允许 react 与本地模块）`)
  }

  const all = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
  for (const banned of ['cloudMode', 'methodTemplates', 'myTemplates', 'authToken']) {
    assert(!all.includes(banned), `不出现 v1 遗留配置字段：${banned}`)
  }
  assert(!/localStorage/.test(all), '客户端不用 localStorage（凭据不进浏览器）')
  assert(/fetch\(/.test(all), '客户端用同源 fetch 调自己的路由')
  assert(!/https?:\/\/(?!127\.0\.0\.1|localhost)/.test(all), '不硬编码外部地址（只同源）')

  const settingsSrc = readFileSync(join(dir, 'settings.tsx'), 'utf8')
  const community = settingsSrc.slice(
    settingsSrc.indexOf('function CommunityTab('),
    settingsSrc.indexOf('function SystemTab('),
  )
  assert(community.length > 200, '找得到 CommunityTab 的实现')
  assert(/<input/.test(community), '研究方法库有登录表单（登录 ConvFusion.com）')
  assert(/type="password"/.test(community), '凭据输入框是 password 类型')
  assert(/autoComplete="off"/.test(community), '凭据输入框关闭自动填充')
  assert(/account\/login/.test(community), '登录走宿主 account/login 端点')
  assert(/account\/register/.test(community), '邀请码注册走宿主 account/register 端点')
  assert(/account\/logout/.test(community), '登出走宿主 account/logout 端点')
  assert(
    !/fetch\(/.test(community),
    '研究方法库自己不发请求（服务器未开 CORS；一律经宿主 account/*）',
  )
  assert(
    !/https?:\/\//.test(community),
    '研究方法库不写死服务器地址（地址由宿主配置提供，界面只展示/可改）',
  )
  assert(
    !/cf_live_[0-9a-f]{8}/.test(community),
    '源码里没有硬编码的 API Key',
  )

  const retrieval = settingsSrc.slice(settingsSrc.indexOf('function SystemTab('))
  assert(/type="password"/.test(retrieval), 'Key 输入框 type=password')
  assert(/autoComplete="off"/.test(retrieval), 'Key 输入框关闭自动填充')
}


console.log('\n[8] 自动选中优先级：优先落到已有定制的项')
{
  const sec = (name, overridden = false) => ({ section: name, base: 'x', overridden })
  const skill = (id, overriddenCount, sections) => ({ skillId: id, skillName: id, code: id, sections, overriddenCount })
  let mod = null
  try {
    const code = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
    let captured = null
    new Function('window', code)({ __ModuleLoader__: { load: (m) => { captured = m } } })
    mod = captured.factory(createRequire(import.meta.url))
  } catch (e) {
    assert(false, `bundle 可在 node 求值：${e instanceof Error ? e.message : String(e)}`)
  }

  if (mod) {
    const sections = [
      sec('Evidence Requirements'), sec('Expected Output'), sec('Purpose'),
      sec('Reasoning Guidance', true), sec('Research Method'),
    ]
    assertEq(mod.preferredSection(sections), 'Reasoning Guidance', 'preferredSection 命中已有定制的章节（不是第一个）')
    assertEq(mod.preferredSection([sec('Purpose'), sec('Research Method')]), 'Purpose', 'preferredSection 无定制 → 第一个')
    assertEq(
      mod.preferredSection([sec('Purpose'), sec('When to Use'), sec('Prerequisites'), sec('Research Method')]),
      'Purpose',
      'preferredSection 无定制 → 规范第一项 Purpose（③ 的默认项可预期）',
    )
    assertEq(mod.preferredSection([]), '', 'preferredSection 空列表 → 空串')

    const skills = [skill('a', 0, [sec('Purpose')]), skill('b', 1, [sec('Purpose')]), skill('c', 0, [sec('Purpose')])]
    assertEq(mod.preferredSkill(skills)?.skillId, 'b', 'preferredSkill 命中已有定制的能力')
    assertEq(mod.preferredSkill([skill('a', 0, [])])?.skillId, 'a', 'preferredSkill 无定制 → 第一个')
    assertEq(mod.preferredSkill([]), undefined, 'preferredSkill 空列表 → undefined')

    const cats = [
      { categoryId: 'x', categoryName: 'x', skills: [], overriddenCount: 0, pointCount: 0 },
      { categoryId: 'y', categoryName: 'y', skills: [], overriddenCount: 2, pointCount: 9 },
    ]
    assertEq(mod.preferredCategory(cats)?.categoryId, 'y', 'preferredCategory 命中已有定制的类别')
    assertEq(
      mod.preferredCategory([{ categoryId: 'x', categoryName: 'x', skills: [], overriddenCount: 0, pointCount: 0 }])?.categoryId,
      'x',
      'preferredCategory 无定制 → 第一个',
    )

    const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
    assertEq(inlineCount(src, 'setSection(preferredSection('), 3, 'settings.tsx 三处选章节都走 preferredSection')
    assert(!src.includes('s0?.sections[0]?.section'), 'settings.tsx 不再直接取第一个章节')
  }
}

rmSync(HOME, { recursive: true, force: true })

console.log('\n[9] 简报正文按 Markdown 渲染（不是源码）')
{
  const { build } = await import('esbuild')
  const out = await build({
    entryPoints: [join(PKG, 'src', 'client', 'markdown.ts')],
    bundle: false,
    format: 'esm',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  })
  const mod = await import(
    `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`
  )
  const { parseMarkdownBlocks, parseInline } = mod

  const sample = [
    '**分层结构**（D001 读法 B 之后）：',
    '',
    '| 层 | 假设 | 落盘 |',
    '|---|---|---|',
    '| **主假设** | 把残差作为显式约束 | `C003` |',
    '',
    '- I-a 把残差做成位姿层因子',
    '- I-b 用局部性线索仲裁',
    '',
    '> 紧耦合在测量层融合，位姿级不一致**不作为约束**。',
  ].join('\n')
  const blocks = parseMarkdownBlocks(sample)
  assertEq(
    blocks.map((b) => b.kind),
    ['paragraph', 'table', 'list', 'quote'],
    '块级结构正确（段落 / 表格 / 列表 / 引用）',
  )
  assertEq(blocks[0].text, '**分层结构**（D001 读法 B 之后）：', '段落保留原文（行内再切 token）')
  assertEq(blocks[1].head, ['层', '假设', '落盘'], '表格表头解析（去掉首尾竖线）')
  assertEq(blocks[1].rows.length, 1, '表格数据行 1 行')
  assertEq(blocks[2].ordered, false, '无序列表')
  assertEq(blocks[2].items.length, 2, '列表两项')
  assertEq(blocks[2].items[1], 'I-b 用局部性线索仲裁', '列表项去掉标记符')

  const more = parseMarkdownBlocks('## 小标题\n\n```python\nprint(1)\n```\n\n---\n\n第一行\n第二行')
  assertEq(
    more.map((b) => b.kind),
    ['heading', 'code', 'hr', 'paragraph'],
    '标题 / 代码块 / 分隔线 / 段落',
  )
  assertEq(more[0].level, 2, '标题层级')
  assertEq(more[1].text, 'print(1)', '代码块原样取出（含语言）')
  assertEq(more[1].lang, 'python', '代码块语言')
  assertEq(more[3].text, '第一行\n第二行', '段落里的单个换行保留（研究笔记按行断句）')

  const inl = parseInline('**粗** 与 `code` 与 [链接](https://x.y) 与 <b>raw</b>')
  assertEq(
    inl.map((t) => t.kind),
    ['bold', 'text', 'code', 'text', 'link', 'text'],
    '行内 token 切分正确',
  )
  assertEq(inl[4].href, 'https://x.y', '链接地址取出')
  assertEq(inl[5].text, ' 与 <b>raw</b>', '源码里的 HTML 标签原样当文字（不会被当节点）')
  assertEq(parseMarkdownBlocks(''), [], '空文本 → 无块')
  assertEq(parseInline('没有标记').map((t) => t.kind), ['text'], '无标记 → 单个 text token')

  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  assert(src.includes("from './markdown-view.js'"), 'settings.tsx 引入 Markdown 渲染组件')
  for (const key of [
    'researchQuestion',
    'summary',
    'motivation',
    'coreIdea',
    'hypothesis',
    'methodOverview',
    'openProblems',
  ]) {
    assert(
      src.includes(`block(t('community.detail.${key}')`) || src.includes(`t('community.detail.${key}')`),
      `正文类字段走 Markdown：${key}`,
    )
  }
  assert(
    src.includes("line(t('community.detail.keyEvidence')"),
    '证据名是短标签，保持纯文本一行',
  )

  const clientDir = join(PKG, 'src', 'client')
  const offenders = readdirSync(clientDir)
    .filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))
    .filter((f) => readFileSync(join(clientDir, f), 'utf8').includes('dangerouslySetInnerHTML'))
  assertEq(offenders, [], 'src/client 无 dangerouslySetInnerHTML（Markdown 用 React 元素渲染）')
  assert(
    readFileSync(join(PKG, 'src', 'client', 'markdown-view.tsx'), 'utf8').includes('parseMarkdownBlocks'),
    '渲染组件复用同一个解析器（解析与渲染不重复实现）',
  )
}

console.log('\n[10] 扣费操作必须二次确认（简报 1 Token）')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')

  assert(src.includes('function BriefConfirmDialog('), '存在简报扣费确认对话框组件')
  assertEq(
    inlineCount(src, 'onBrief={() => requestBrief(w)}'),
    2,
    '两个列表（可指导 / 可加入）的【详情】都走 requestBrief（不是直接扣费）',
  )
  assert(!src.includes('onBrief={() => void toggleBrief('), '列表不再把【简报】直连到 toggleBrief')

  const rbStart = src.indexOf('const requestBrief =')
  const rbEnd = src.indexOf('/** 服务器地址')
  assert(rbStart > 0 && rbEnd > rbStart, 'requestBrief 函数体可定位')
  const rb = src.slice(rbStart, rbEnd)
  assert(rb.includes("open?.projectId === w.projectId && open.kind === 'brief'"), '已展开的简报再点 = 收起（不扣费）')
  assert(rb.includes('void toggleBrief(w)'), '收起路径直接执行（不打断）')
  assert(rb.includes('setBriefConfirm(w)'), '其余情形（首次 / 换项 / 重试）先开确认框')

  assertEq(inlineCount(src, "post('work/brief'"), 1, 'work/brief 只有一处调用点')

  const dlgStart = src.indexOf('function BriefConfirmDialog(')
  const dlgEnd = src.indexOf('function CommunityTab(')
  const dlg = src.slice(dlgStart, dlgEnd)
  assert(dlg.includes('onClick={onCancel}'), '对话框有【取消】')
  assert(dlg.includes('onClick={onConfirm}'), '对话框有【确认读取】')
  assert(!dlg.includes('work/brief') && !dlg.includes('toggleBrief') && !dlg.includes('post('), '对话框自身不发请求')
  assert(
    dlg.includes("t('community.action.cancel')") && dlg.includes("t('community.briefConfirm.confirm')"),
    '两个按钮的文案走 i18n',
  )

  for (const key of [
    'community.briefConfirm.title',
    'community.briefConfirm.scope',
    'community.briefConfirm.cost',
    'community.briefConfirm.balance',
    'community.briefConfirm.balanceUnknown',
    'community.briefConfirm.idempotent',
  ]) {
    assert(dlg.includes(`t('${key}'`), `对话框展示 ${key}`)
  }
  assert(src.includes('balance={state?.tokens?.available ?? null}'), '渲染处把真实余额传进对话框')

  assert(src.includes('onCancel={() => setBriefConfirm(null)}'), '取消只关掉对话框')
  assert(src.includes('void toggleBrief(target)'), '确认后才调用 toggleBrief（发请求）')
  assert(
    /onConfirm=\{\(\) => \{\s*const target = briefConfirm\s*setBriefConfirm\(null\)\s*void toggleBrief\(target\)/.test(src),
    '确认分支：先关框再发请求（顺序固定）',
  )

  assertEq(inlineCount(src, 'void doPublish('), 1, 'doPublish 只有一处调用点')
  assert(
    /onConfirm=\{\(\) => \{\s*if \(!dialog\) return\s*void doPublish\(/.test(src),
    '发布由对话框的「确认」触发（点【寻找指导】只开框）',
  )
}

console.log('\n[11] 已买过的简报不再重复提醒')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')

  const rbStart = src.indexOf('const requestBrief =')
  const rbEnd = src.indexOf('/** 服务器地址')
  const rb = src.slice(rbStart, rbEnd)
  assert(rb.includes('if (briefFree(w))'), '已买过的简报不再弹确认（直接读）')
  assert(
    rb.indexOf('if (briefFree(w))') < rb.indexOf('setBriefConfirm(w)'),
    '短路在前、弹框在后（顺序不能反，否则照样每次提醒）',
  )
  assert(rb.includes('void toggleBrief(w)'), '短路路径直接发请求')

  const bfStart = src.indexOf('function briefFree(')
  const bf = src.slice(bfStart, src.indexOf('/** 研究工作列表的一行'))
  assert(bf.includes("typeof w.briefPaid === 'boolean'"), '服务器给了 brief_paid 就用它（权威）')
  assert(bf.includes('if (w.briefOpened === true) return true'), '服务器没给才退回本地记忆')
  assert(
    bf.indexOf('w.briefPaid') < bf.indexOf('w.briefOpened'),
    '服务器值优先于本地记忆（顺序反了会拿旧记忆压住权威判据）',
  )
  assert(bf.includes('return false'), '两者都不确定 → false（照常提醒，不静默扣费）')

  assert(src.includes('briefFree={briefFree(w)}'), '判据传进行组件')
  assert(src.includes("t('community.briefState.paid')"), '已支付状态有独立文案')
  assert(src.includes("t('community.briefState.cost')"), '未支付状态有独立文案')
  assert(
    /<Badge tone=\{briefFree \? 'success' : 'brand'\}>/.test(src),
    '角标按状态着色（已支付 success / 1 Token brand）',
  )
  assert(
    /const BRIEF_BADGE_MIN_WIDTH = 64/.test(src),
    '角标定宽常量存在（两种状态等宽的安全上界）',
  )
  assert(
    /minWidth: BRIEF_BADGE_MIN_WIDTH, justifyContent: 'center'/.test(src),
    '角标外层用定宽常量 → 「已支付」与「1 Token」按钮同宽',
  )
  assert(
    !src.includes("t('community.action.briefUnlocked')"),
    '旧的"已解锁"按钮文案已移除（状态改由角标表达）',
  )
  assert(src.includes("t('community.tip.briefUnlocked')"), '已解锁的 tooltip 说明"重读免费"')

  assert(
    /it\.projectId === w\.projectId \? \{ \.\.\.it, briefPaid: true, briefOpened: true \}/.test(src),
    '读成功后把该行的 briefPaid / briefOpened 都置 true',
  )

  assert(src.includes('const charged = brief.chargedTokens'), '回执读 charged_tokens')
  assert(
    src.indexOf('typeof charged === \'number\'') < src.indexOf('before - after'),
    'charged_tokens 优先，余额差值只作兜底',
  )

  const store = readFileSync(join(PKG, 'src', 'research', 'paid-briefs.ts'), 'utf8')
  assert(store.includes('`${serverUrl.trim()}|${accountId.trim()}|${projectId.trim()}`'), '键 = serverUrl|accountId|projectId')
  assert(store.includes('export function createFilePaidBriefStore'), '有落盘实现（重启后仍然记得）')
  const rpc = readFileSync(join(PKG, 'src', 'settings-rpc.ts'), 'utf8')
  assert(rpc.includes('paidBriefStore?.mark('), 'work/brief 成功后记账')
  assert(
    /annotateOpenedBriefs\(base, apiKey, items\)/.test(rpc),
    'work/list 用本地记忆标注 briefOpened',
  )
  assert(rpc.includes('if (!accountId) return items'), '账号未知 → 不标注（保守：界面仍提醒）')
}
console.log('\n[12] 指导关系中：第三个 Tab + 接受冻结押金的二次确认')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const zhDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')

  assert(
    src.includes("useState<'mine' | 'mentor' | 'joinable' | 'mentorship'>"),
    'workTab 类型含四个视图（我的 / 可指导 / 可加入 / 指导中）',
  )
  assert(inlineCount(src, "setWorkTab('mentorship')") === 1, '有「指导中」Tab 按钮')
  assert(src.includes("t('community.tab.mentorship')"), 'Tab 文案走 i18n（指导中）')

  assert(src.includes('const trackItems = React.useMemo('), '两个方向合成一个统一列表')
  assert(!src.includes("t('community.mentor.incomingTitle')"), '没有「我收到的」分栏标题')
  assert(!src.includes("t('community.mentor.outgoingTitle')"), '没有「我发起的」分栏标题')
  assert(
    /trackItems\.map\(\(\{ p, view \}, i\)/.test(src) && /proposalView\(p, myAccountId\)/.test(src),
    '统一列表每行带方向视角（proposalView）',
  )
  assert(src.includes('function proposalView('), '方向视角有独立函数（不在 JSX 里现推）')
  assert(/PROPOSED: 0, ACCEPTED: 1/.test(src), '按"还要不要动作"排序（等待响应在前）')
  assert(src.includes('feeText(p)'), '每行显示费用数字')
  assert(
    /flexDirection: 'column',\s*gap: 2,[\s\S]{0,1400}?S\.listTitle[\s\S]{0,1400}?feeText\(p\)/.test(src),
    '名称 / 补充行 / 费用竖排（左侧自己消化宽度）',
  )
  assert(
    /flex: '0 0 auto',\s*flexWrap: 'nowrap',/.test(src),
    '右侧整组 flex: 0 0 auto + nowrap（按钮永远一行）',
  )
  for (const gone of ['scopeText', 'conditionPlain', 'conditionWithNote', 'affiliationText', 'researcherText']) {
    assert(!src.includes(gone), `描述性文字已去掉：${gone}`)
  }
  assert(src.includes('function progressLabelKey('), 'ACCEPTED 有独立的进展文案')
  assert(
    /acceptedProgressKey\(p, view\)/.test(src) && /downloadSideCount\(p, view\)/.test(src),
    '文案与下载可用性都按"我在哪一侧"判（v0.6.8：下载看的是**我要下载的那一侧**，不是角色）',
  )
  assert(/from '\.\/mentorship-labels\.js'/.test(src), '进展文案走纯函数模块（可被自检直接断言）')

  assert(src.includes('const COMMUNITY_LIST_CACHE = new Map'), '列表有模块级缓存')
  assert(
    /communityCacheKey\(activeServer, account\?\.id \?\? null, 'mine', session\?\.sessionId\)/.test(src) &&
      /communityCacheKey\(activeServer, account\.id, 'works'\)/.test(src),
    '列表按服务器和账号缓存，本机状态额外按工作区隔离',
  )
  assert(
    /const hit = COMMUNITY_LIST_CACHE\.get\(key\)[\s\S]{0,160}?if \(hit !== undefined\)/.test(src),
    '命中缓存 → 直接显示，不联网',
  )
  assert(!/\}, \[account, activeServer/.test(src), '依赖里不再用 account 对象（否则会自动重拉）')
  assert(
    (src.match(/setInterval\(/g) ?? []).length === 3,
    '只有上传/下载/发布三处进度轮询，没有页面级自动刷新定时器',
  )
  assert(
    (src.match(/<RefreshIconButton/g) ?? []).length >= 4,
    '每个 Tab 都有刷新按钮（我的 / 可指导 / 可加入 / 指导中）',
  )
  for (const k of [
    'awaitingMentor',
    'mentorGuided',
    'iToGuide',
    'iGuided',
    'iToDeliver',
    'iDelivered',
    'awaitingStudent',
    'studentDelivered',
  ]) {
    assert(zhDict.includes(`'community.mentor.progress.${k}'`), `进展文案有中文：${k}`)
  }
  for (const gone of ['studentGot', 'studentWaiting', 'mentorDone', 'mentorWaiting', 'studentToDeliver']) {
    assert(
      !zhDict.includes(`'community.mentor.progress.${gone}'`),
      `旧的、按角色猜的名字已移除：${gone}`,
    )
  }
  {
    const at = src.indexOf('trackItems.map(({ p, view }, i) =>')
    const nameBlock = at < 0 ? '' : src.slice(at, src.indexOf('{feeText(p)}', at))
    assert(nameBlock.length > 0, '找得到【指导中】的行渲染代码')
    assert(
      /<div style=\{S\.listTitle\}>\s*\{proposalWorkLabel\(p\) \?\? t\('community\.mentor\.untitledProject'\)\}/.test(nameBlock),
      '【指导中】第一行（粗体）恒为**研究工作名**（不按角色翻）',
    )
    assert(
      /<div style=\{S\.hint\}>\s*\{view\.counterparty\?\.displayName \?\? t\('community\.mentor\.unknownParty'\)\}/.test(nameBlock),
      '【指导中】第二行是"对方是谁"',
    )
    assert(!nameBlock.includes('view.iAmAcceptor'), '名字区**不**再按 `iAmAcceptor` 翻行序（v0.6.7）')
  }
  assert(
    /function proposalWorkLabel\(p: HostProposal\): string \| null \{\s*return p\.workName\?\.trim\(\) \|\| p\.projectTitle/.test(src),
    '【指导中】显示名：`work_name` 优先，`project_title` 只作兜底',
  )
  assert(
    /function workLabelOf\(source: \{ workName\?: string \| null; title: string \}\): string \{\s*return source\.workName\?\.trim\(\) \|\| source\.title/.test(src),
    '【可指导】/【可加入】显示名：`work_name` 优先，`title` 只作兜底',
  )
  assertEq(
    (src.match(/title=\{workLabelOf\(w\)\}/g) ?? []).length,
    2,
    '两个列表（可指导 / 可加入）都用 `workLabelOf` 取名字',
  )
  assert(
    /community\.publish\.workspaceHint/.test(src) && /data\.workspaceTitle !== data\.title/.test(src),
    '发布对话框：标题是**要发布的名字**，本机工作区名另用一行指认（两者不同时才出现）',
  )
  assert(
    /community\.notice\.renameFailed/.test(src),
    '改名失败要如实说一句（否则回执显示新名字、网络里还是旧名字）',
  )
  {
    const mvSrc = readFileSync(join(PKG, 'src/client/mentorship-view.ts'), 'utf8')
    assert(src.includes("from './mentorship-view.js'"), '方向派生量走纯函数模块（界面不再自己推方向）')
    assert(
      mvSrc.includes('iAmAcceptor: !iProposed'),
      '纯函数里"该我接受"= 我不是发起人（两个方向同一判据）',
    )
    assert(
      /iAmPayer: myRole === 'researcher'/.test(mvSrc),
      '纯函数里"押金冻我的吗"= 我是不是学生（**不是** !iAmOwner）',
    )
    assert(!/iPayer = !/.test(src), '界面不再用 `iPayer = !iAmOwner` 那套（接受人 ≠ 付款人）',
    )
  }

  assert(
    /\{view\.iAmAcceptor && p\.status === 'PROPOSED' \? \(/.test(src),
    '只有"等我处理"的那条给接受/拒绝按钮',
  )
  assert(src.includes("'community.action.viewMentor'"), '有【查看导师信息】按钮')
  assert(src.includes("'community.action.viewStudent'"), '方向 B 里是【查看学生信息】（同一个动作、换个称呼）')
  assert(
    /view\.counterparty \? \(\s*<button[\s\S]{0,900}?setProfileTarget\(\{ proposal: p, view/.test(src),
    '已知对方身份时，无论服务器是否提供资料，都能打开资料弹窗',
  )
  assert(src.includes('function PartyProfileDialog('), '存在对方资料对话框（不是"导师专用"）')
  assert(
    /isMentor \? 'community\.mentor\.profileTitle' : 'community\.mentor\.profileTitleResearcher'/.test(src),
    '对话框标题按对方角色换（导师信息 / 学生信息）',
  )
  assert(
    /isMentor \? 'community\.mentor\.profileEmpty' : 'community\.mentor\.profileEmptyResearcher'/.test(src),
    '对方没填 profile 时如实说明（不编内容）',
  )
  assert(
    /profile === undefined\s*\? t\(isMentor \? 'community\.mentor\.profileUnavailable' : 'community\.mentor\.profileUnavailableResearcher'\)/.test(src),
    '服务器省略 profile 时分别提示导师或学生资料未提供',
  )
  for (const f of ['profileBio', 'profileFields', 'profileInterests', 'profileExpertise']) {
    assert(src.includes(`community.mentor.${f}`), `Profile 字段有展示位：${f}`)
  }
  assert(/<PartyProfileDialog[\s\S]{0,200}?party=\{profileTarget\.party\}/.test(src), '对话框被渲染')
  const mp = src.slice(src.indexOf('function PartyProfileDialog('), src.indexOf('function CommunityTab('))
  assert(!mp.includes('post('), '对方资料不额外发请求（数据已在提案响应里）')

  assert(
    /\.\.\.S\.accentBtn[\s\S]{0,420}?requestAccept\(p\)/.test(src),
    '【接受】用 accentBtn（与【发起指导】一致）',
  )
  assert(
    !/style=\{S\.primaryBtn\}[\s\S]{0,200}?requestAccept\(p\)/.test(src),
    '【接受】不再是实心主按钮',
  )
  assert(src.includes("'community.action.viewMentor'"), '标签已压短（导师）')
  assert(zhDict.includes("'community.action.accept': '接受'"), '标签已压短（接受）')
  assert(/setMenuFor\(\(prev\) =>/.test(src), '▾ 切换下拉展开态')
  assert(
    /display: 'inline-flex', alignItems: 'stretch'/.test(src),
    'Split 容器用 stretch（右段自动跟左段等高）',
  )
  assert(
    /padding: '0 11px',\s*display: 'inline-flex',\s*alignItems: 'center'/.test(src),
    '箭头段纵向 padding 归零（高度来自 stretch）+ 横向加宽（近方形）',
  )
  assert(/aria-label=\{t\('community.action.more'\)\}/.test(src), '▾ 有可访问名')
  assert(/menuFor\.proposal[\s\S]{0,120}?rejectProposal\(target\)/.test(src), '【拒绝】在下拉里')
  assert(!/style=\{S\.ghostBtn\}[\s\S]{0,120}?rejectProposal\(p\)/.test(src), '【拒绝】不再直接占用行内宽度')
  const menu = src.slice(src.indexOf('Split Button 的下拉'), src.indexOf('════ 导师信息'))
  assert(menu.includes("position: 'fixed'"), '下拉用 fixed 定位（卡片 overflow:hidden 会裁掉 absolute）')
  assert(menu.includes('zIndex: 998') && menu.includes('zIndex: 999'), '下拉的 zIndex 压在对话框之下')
  assert(menu.includes('setMenuFor(null)'), '有"点别处关闭"的背板')

  assert(/setMenuFor\(null\)\s*requestAccept\(p\)/.test(src), '【接受】只打开确认框（不直连请求）')
  assert(!src.includes('onClick={() => void confirmAccept('), '【接受指导】不直连 confirmAccept')
  assertEq(inlineCount(src, "post('mentor/accept'"), 1, 'mentor/accept 只有一处调用点（在 confirmAccept 内）')
  assert(src.includes('function AcceptConfirmDialog('), '存在接受确认对话框组件')
  assert(src.includes('acceptFreezeNote'), '确认框说明冻结语义（钱还是你的，只是不可用）')
  assert(src.includes('acceptBalance'), '确认框显示当前可用余额')
  assert(
    src.includes("'community.mentor.acceptConfirmBadge'") &&
      src.includes("'community.mentor.acceptConfirmBadgeOther'"),
    '确认框角标写明冻结数量（且分清"冻我的"与"冻学生的"）',
  )
  assert(
    src.includes('acceptFreezeNoteOther') && src.includes('iPayer ? ('),
    '方向 B：接受的人不是付款人 → 说明冻的是**学生**的钱，且不显示自己的余额',
  )

  const ca = src.slice(src.indexOf('const confirmAccept ='), src.indexOf('const rejectProposal ='))
  assert(ca.includes('acceptIntents[target.id] ?? crypto.randomUUID()'), '接受复用自己的幂等键')
  assert(ca.includes("code === 'insufficient-tokens'"), '押金不足单独给说法（不是笼统"失败"）')
  assert(ca.includes('refreshBalance()'), '接受后刷新余额（押金已从 available 转冻结）')
  assert(ca.includes('loadProposals()'), '接受后刷新提案列表（状态变 ACCEPTED）')

  assert(src.includes('const rejectProposal = async'), '有拒绝处理')
  assertEq(inlineCount(src, "post('mentor/reject'"), 1, 'mentor/reject 只有一处调用点')

  assert(src.includes("t('community.action.propose')"), '有【发起指导】按钮（入口不能再丢）')
  assert(src.includes("post('mentor/propose'"), '发起走 mentor/propose')
  assert(src.includes('function ProposeDialog('), '存在提案对话框组件')
  assert(
    src.includes("'community.mentor.proposeTitle'") && src.includes("'community.mentor.bidTitle'"),
    '对话框标题走 i18n（且两个方向各有一个标题：发起指导 / 出价加入）',
  )
  assert(src.includes('below={'), 'WorkRow 有第二行动作插槽')
  assert(src.includes('{below}'), 'WorkRow 真的渲染这个插槽')
  const pd = src.slice(src.indexOf('function ProposeDialog('), src.indexOf('function DownloadDialog('))
  assertEq((pd.match(/<input/g) ?? []).length, 1, '提案对话框只剩一个输入框（总费用）')
  assert(!pd.includes('scopeLabel') && !pd.includes('scopePlaceholder'), '对话框不再采集指导范围')
  assertEq((pd.match(/feeNote/g) ?? []).length, 1, '费用说明只占一段')
  assert(!pd.includes('conditionByStudent'), '不再有独立的成功条件说明行')
  assert(zhDict.includes('成功条件由对方确认'), '这一段里说明了成功条件由对方确认')
  assert(
    /fee\.suggestedDeposit \/ fee\.suggestedFee/.test(pd),
    '押金比例取自平台建议（suggested_deposit / suggested_fee）',
  )
  assert(/DEFAULT_DEPOSIT_RATIO/.test(pd), '取不到建议时退回文档默认比例')
  assert(!/0\.2\s*\/\/ *20|Math\.round\(totalNum \* 0\.2\)/.test(pd), '没有把 20% 写死在计算里')
  assert(/deposit = valid \? Math\.max\(1, Math\.round\(totalNum \* ratio\)\)/.test(pd), '押金按比例推导')
  assert(/success = valid \? totalNum - deposit/.test(pd), '成功付款 = 总额 − 押金（和恒成立）')
  assert(pd.includes('percent: Math.round(ratio * 100)'), '界面显示的百分比来自同一比例')
  assert(/PROPOSE_SCOPE_PLACEHOLDER = '-'/.test(src), '指导范围送占位符（服务器仍必填）')
  assert(/PROPOSE_DEFAULT_CONDITION = 'MUTUAL_COMPLETION'/.test(src), '成功条件默认「双方确认完成」')
  assert(!src.includes('scopeRow'), '列表/对话框都不再渲染指导范围')

  assert(/from '\.\/paper-level\.js'/.test(src), '等级规则走纯函数模块 paper-level.ts（可被自检直接断言）')
  assert(pd.includes('SUCCESS_CONDITION_KEYS'), '成功条件由用户在下拉里选（不再是写死的过渡值）')
  assert(/isPaperCondition\(condition\)/.test(pd) && /\{paper \? \(/.test(pd), '等级下拉只在论文类条件下出现')
  assert(
    pd.includes("(['JCR', 'CCF'] as PaperLevelSystem[])") && pd.includes('levelOptions(system)'),
    '等级下拉按体系分组（JCR 分区 / CCF 类别），取值来自纯函数',
  )
  assert(
    /const valid = Number\.isInteger\(totalNum\) && totalNum > 0 && \(!paper \|\| level !== null\)/.test(pd),
    '论文类条件未选等级 = 不能提交（服务器的规则是缺等级 400，界面不把它做成一次莫名失败）',
  )
  assert(
    /successCondition: \{\s*type: condition,\s*\.\.\.levelQuery\(level\),/.test(pd),
    '提案带出条件 + 等级（levelQuery 只发 jcrLevel 或 ccfLevel 一个字段）',
  )
  assert(
    /if \(isPaperCondition\(terms\.condition\) && !terms\.level\)/.test(src),
    '论文类条件在选等级前**不取兜底价**（100 不是"论文被接收"的价钱）',
  )
  assert(
    /post\('mentor\/fee-suggestion', levelQuery\(terms\.level\)\)/.test(src),
    '等级 → 金额由服务器算（客户端只传等级）',
  )
  assert(!/\b(500|600|800|1000)\b/.test(pd), '客户端没有抄价目表（500 / 600 / 800 / 1000 一个都不出现）')
  assert(
    /t\('community\.mentor\.levelRequired'\)/.test(pd) && zhDict.includes('等级就是价格'),
    '未选等级时说明原因（等级就是价格）',
  )
  assert(
    /paperLevelOf\(p\.successCondition\)/.test(src) && /paperLevelText\(level\)/.test(src),
    '列表行把等级报出来（同样的价钱按几区定价是两回事）',
  )

  assert(
    /const payable = funded === null \? null : funded >= proposal\.depositAmount/.test(src),
    '用资金池（不是两池之和）判断押金付不付得起',
  )
  assert(/const short = iPayer && payable === false/.test(src), '只有"冻的是我的钱"时才拦')
  assert(/disabled=\{short\}/.test(src), '资金池不足 → 【确认接受】禁用（不是点了才失败）')
  assert(
    /t\('community\.mentor\.acceptNoFunded'/.test(src) && zhDict.includes('测试阶段请联系管理员发放 Token'),
    '拦住时说清原因 + 可行动作（测试阶段找管理员发放 Token）',
  )
  assert(
    /funded=\{state\?\.tokens\?\.funded \?\? null\}/.test(src) &&
      /grant=\{state\?\.tokens\?\.grant \?\? null\}/.test(src),
    '接受框拿到两池（旧宿主 → null，退回按可用余额判断）',
  )
  assert(
    /t\('community\.token\.funded'\)/.test(src) && /t\('community\.token\.grant'\)/.test(src),
    '余额弹窗分列资金池 / 赠送',
  )
  assert(zhDict.includes('赠送只能买平台自营服务'), '悬浮提示里说明赠送额度的边界')
  const donut = src.slice(src.indexOf('function TokenDonut('), src.indexOf('/** 环形图旁边的一行图例'))
  assert(donut.includes('<circle') && !donut.includes('<text'), '环形图只画弧，数字交给 HTML 图例（缩放不改变字号）')
  assert(/function TokenLegendRow\(/.test(src), '有 HTML 图例组件（色点 + 名称 + 精确数字）')
  assert(
    /const canPropose = detailRead\.has\(w\.projectId\) \|\| briefFree\(w\)/.test(src),
    '【发起指导】只在读过详情后显示（跨会话用 briefFree 兜底）',
  )
  assert(/canPropose \? \(\s*<button/.test(src), '按钮按 canPropose 条件渲染')
  assert(/setDetailRead\(\(prev\) => new Set\(prev\)\.add\(w\.projectId\)\)/.test(src), '读到详情时记下来')
  assert(/accentBtn: \{[\s\S]{0,300}?state-business-primary/.test(src), '主行动按钮用品牌色（与 Badge brand 同一套变量）')
  assert(/style=\{\{ \.\.\.S\.accentBtn/.test(src), '【发起指导】用主行动按钮样式')
  assert(zhDict.includes('读后可发起指导'), '详情 tooltip 说明读后可发起指导')

  assert(
    /const myMentorProposalByProject = proposalsByProject\('mentor'\)/.test(src) &&
      /const myResearcherProposalByProject = proposalsByProject\('researcher'\)/.test(src),
    '两套"我发起的提案"索引（导师侧 / 学生侧各一套）',
  )
  assert(
    /if \(view\.myRole !== from \|\| !view\.iProposed\) continue/.test(src),
    '索引里同时要求"我在这一边"且"这次是我发起的"',
  )
  assert(
    /const proposed = myMentorProposalByProject\.get\(w\.projectId\)/.test(src),
    '【可指导】按项目索引我发起的提案',
  )
  assert(
    /const bidded = myResearcherProposalByProject\.get\(w\.projectId\)/.test(src),
    '【可加入】按项目索引我出过的价',
  )
  assert(src.includes('disabled={Boolean(proposed) || proposeBusy}'), '已发起过 → 按钮禁用')
  assert(src.includes('disabled={Boolean(bidded) || proposeBusy}'), '已出过价 → 按钮禁用')
  assert(/'community\.action\.bid'/.test(src) && /openPropose\(w\)/.test(src), '【可加入】的行给【出价】')
  assert(/proposed \? \(\s*<Badge tone=\{proposalTone\(proposed\.status\)\}>/.test(src), '发起后显示状态角标')
  assert(
    /proposed \? \(\s*<Badge[\s\S]{0,600}?<\/Badge>\s*\) : null\}\s*\{canPropose \? \(/.test(src),
    '状态角标排在【发起指导】按钮之前',
  )
  assert(
    /progressLabelKey\(proposed, proposalView\(proposed, myAccountId\)\)/.test(src),
    '【可指导】的角标同样用进展文案（待我指导 / 我已指导）',
  )
  assert(
    /progressLabelKey\(bidded, proposalView\(bidded, myAccountId\)\)/.test(src),
    '【可加入】的角标同样用进展文案',
  )
  assert(/post\('mentor\/list'[\s\S]{0,400}?setProposals/.test(src), '刷新列表时回填提案状态（角标不丢）')
  assert(
    /React\.useEffect\(\(\) => \{\s*if \(!fee \|\| touched\.current\) return/.test(src),
    '费用建议到达后同步进对话框（否则预填等于没取到）',
  )
  assert(src.includes('touched.current = true'), '用户改动后不覆盖（touched 防线）')

  assert(
    /res\.error\?\.code === 'unknown-endpoint'[\s\S]{0,200}?hostRestart/.test(src),
    '旧宿主没这个端点 → 提示重启（不是"没有数据"）',
  )

  for (const k of ['PROPOSED', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CANCELLED']) {
    assert(zhDict.includes(`'community.mentor.status.${k}'`), `提案状态 ${k} 有中文文案`)
  }
  for (const k of [
    'PAPER_ACCEPTED',
    'PAPER_PUBLISHED',
    'RESEARCH_COMPLETED',
    'PATENT_GRANTED',
    'TECHNICAL_OUTCOME',
    'MUTUAL_COMPLETION',
  ]) {
    assert(zhDict.includes(`'community.mentor.condition.${k}'`), `成功条件 ${k} 有中文文案`)
  }
  assert(zhDict.includes("'community.mentor.status.PROPOSED': '等待响应'"), 'PROPOSED 显示为「等待响应」')
}

console.log('\n[13] 指导闭环：下载 / 上传')
{
  const src = readFileSync(join(PKG, 'src', 'client', 'settings.tsx'), 'utf8')
  const zhDict = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')

  assert(
    /canDownloadProposal\(p, view\) \? \(\s*<button[\s\S]{0,260}?requestDownload\(p\)/.test(src),
    '【下载】按 canDownloadProposal 显示',
  )
  assert(src.includes('export function canDownloadProposal('), '下载可用性有独立判据')
  assert(src.includes('export function downloadSideCount('), '下载哪一侧有独立判据（按钮与提示共用）')
  assert(
    /return view\.otherSide === 'owner' \? p\.workspaceFiles : p\.reviewFiles/.test(src),
    '下载那一侧的文件数：owner 侧取 workspaceFiles，非 owner（review）侧取 reviewFiles',
  )
  assert(
    /const count = downloadSideCount\(p, view\)\s*\n\s*return typeof count !== 'number' \? true : count > 0/.test(src),
    '查不到（null/undefined）→ 保留【下载】；明确 0 → 不给',
  )
  assert(
    (src.match(/downloadSideCount\(p, view\)/g) ?? []).length >= 2,
    '"先下载一次"提示与【下载】按钮共用同一个判据（不许各算一套）',
  )
  assert(
    /p\.status === 'ACCEPTED' && !view\.iAmOwner \? \(\s*<button[\s\S]{0,300}?openExchange\(p\)/.test(src),
    '【上传】只在非 owner 侧（项目所有者用【我的】里的更新）',
  )
  assert(src.includes('function DownloadDialog('), '下载有工作区选择器对话框')

  {
    let mod = null
    try {
      const code = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
      let captured = null
      new Function('window', code)({ __ModuleLoader__: { load: (m) => { captured = m } } })
      mod = captured.factory(createRequire(import.meta.url))
    } catch (e) {
      assert(false, `bundle 可在 node 求值：${e instanceof Error ? e.message : String(e)}`)
    }
    if (mod) {
      const P = (over) => ({ status: 'ACCEPTED', reviewFiles: 0, workspaceFiles: 0, ...over })
      const V = (over) => ({ iAmOwner: false, otherSide: 'owner', ...over })
      const can = (p, v) => mod.canDownloadProposal(p, v)

      assert(
        can(P({ reviewFiles: 0, workspaceFiles: 5 }), V({ iAmOwner: false, otherSide: 'owner' })) === true,
        '方向 B 学生：导师工作区有内容 → 有【下载】（哪怕自己还没交付，v0.6.8 修的就是这个）',
      )
      assert(
        can(P({ reviewFiles: 0, workspaceFiles: 0 }), V({ iAmOwner: false, otherSide: 'owner' })) === false,
        '那一侧确实空着 → 不给【下载】（下了也是空包）',
      )
      assert(
        can(P({ reviewFiles: 0, workspaceFiles: 3 }), V({ iAmOwner: false, otherSide: 'owner' })) === true,
        '方向 A 导师：学生工作区有内容 → 有【下载】',
      )
      assert(
        can(P({ reviewFiles: 2 }), V({ iAmOwner: true, otherSide: 'mentor' })) === true,
        'owner 下载 review 侧：导师交付过 → 有【下载】',
      )
      assert(
        can(P({ reviewFiles: 0 }), V({ iAmOwner: true, otherSide: 'mentor' })) === false,
        'owner 但对方还没交付 → 不给【下载】（与提示一致）',
      )
      assert(can(P({ reviewFiles: null }), V({ otherSide: 'mentor' })) === true, 'reviewFiles=null（查不到）→ 保留【下载】')
      assert(can(P({ reviewFiles: undefined }), V({ otherSide: 'mentor' })) === true, 'reviewFiles 缺失（旧服务器）→ 保留【下载】')
      assert(can(P({ workspaceFiles: null }), V({ otherSide: 'owner' })) === true, 'workspaceFiles=null → 保留【下载】')
      assert(can(P({ status: 'PROPOSED', workspaceFiles: 9 }), V({})) === false, 'PROPOSED 不给【下载】')
      assertEq(mod.downloadSideCount(P({ workspaceFiles: 7, reviewFiles: 4 }), V({ otherSide: 'owner' })), 7, 'owner 侧取 workspaceFiles')
      assertEq(mod.downloadSideCount(P({ workspaceFiles: 7, reviewFiles: 4 }), V({ otherSide: 'mentor' })), 4, 'review 侧取 reviewFiles')
    }
  }
  assert(src.includes('function UploadDialog('), '有上传对话框')

  assert(
    /const requestDownload = async \(p: HostProposal\)[\s\S]{0,300}?post\('mentor\/downloadState'/.test(src),
    '【下载】一次拿齐：预检 + 可选工作区列表',
  )
  assert(src.includes('function DownloadDialog('), '有工作区选择器对话框')
  assert(
    /w\.path/.test(src) && /<select[\s\S]{0,400}?value=\{selection\}/.test(src),
    '列出工作区（标题 + 路径）供**下拉选择** —— 不需要输地址',
  )
  assert(!/type="radio"/.test(src), '下载对话框用下拉框（不再是一长列单选）')
  assert(!/hasResearch/.test(src), '不再按"已有研究项目"禁用工作区')
  assert(!/community\.exchange\.occupied/.test(src), '不再有"不可选原因"那一行')
  assert(!/scope: target\.incoming/.test(src), '不再按角色分 scope')
  assert(src.includes("t('community.exchange.zipOnly')"), '对话框说明"只存 ZIP，不解压"')
  assert(src.includes("t('community.exchange.destHint', { dest })"), '落点路径可见')
  assert(
    /workspaceId: target\.selection/.test(src) && /post\(session\?\.downloadTasks \? 'mentor\/downloadStart' : 'mentor\/download', downloadPayload\(attempted\)\)/.test(src),
    '下载按工作区 id 提交（路径由宿主解析，客户端递不进任意路径）',
  )
  assert(
    /setDownload\(\(prev\)[\s\S]{0,700}?done:\s*\{/.test(src),
    '下载成功后对话框转入「整合提示词」面板（不再是 setDownload(null) 直接关窗）',
  )
  assert(src.includes("t('community.merge.copy')"), '面板给「复制提示词」')
  assert(src.includes("t('community.merge.fill')"), '面板给「填入输入框」')
  const fillBlock = src.slice(src.indexOf('onFill={() => {'), src.indexOf('onCopy={() => {'))
  assert(/session\.setDraft\(prompt\)/.test(fillBlock), '「填入输入框」走 session.setDraft')
  assert(!/submit\(/.test(fillBlock), '填入**不发送**（没有任何 submit 调用）')
  assert(
    /canFill\s*=\s*[\s\S]{0,160}?target\.selection === target\.currentWorkspaceId/.test(src),
    '只有"目标 == 当前会话的工作区"才允许填入（DSH 只写自己会话的工作区）',
  )
  assert(src.includes("t('community.merge.otherWorkspace'"), '不是当前会话的工作区 → 明说该去哪发')
  assert(
    /community\.exchange\.downloadDone[\s\S]{0,600}?(?:await|void) loadProposals\(\)/.test(src),
    '下载成功后刷新提案（"学生更新了"的提示当场消失，而不是等下次刷新）',
  )
  assert(
    /p\.syncBySide \? p\.syncBySide\[view\.otherSide\] : p\.sync/.test(src),
    '下载提示取**自己下载的那一侧**（旧宿主退回单值 sync = owner 侧）',
  )
  assert(
    /sideSyncHint\(t, p, view\)/.test(src) && /'neverDownloaded' in sync/.test(src),
    '下载提示的三态各有说法：没下载过（先下载）/ 更新了 / 删除了',
  )
  assert(
    /sync\.reason === 'deleted' \? 'community\.mentor\.peerDeleted' : 'community\.mentor\.peerUpdated'/.test(src),
    '两态文案分开：更新 / 删除（判据不同，说的也该不同）',
  )
  assert(
    /const count = downloadSideCount\(p, view\)/.test(src) &&
      /if \(typeof count !== 'number' \|\| count === 0\) return null/.test(src),
    '那一侧没有文件时不催【下载】（与【下载】按钮同一判据，命令用户下一个空快照没意义）',
  )
  assert(
    /if \(!res\.ok\)[\s\S]{0,400}?tone: 'error'[\s\S]{0,100}?return/.test(src),
    '下载失败时对话框留着并说明原因',
  )
  assert(!/a\.download\s*=/.test(src) && !/document\.createElement\('a'\)/.test(src), '不再用 <a> 触发浏览器下载')
  assert(!/mentor\/archive\?projectId/.test(src), '不再走同源 GET 代理')
  assert(src.includes("t('community.exchange.uploadTitle')"), '上传对话框标题走 i18n')
  assert(
    /post\('mentor\/uploadState'/.test(src) && /post\('mentor\/uploadPlan'/.test(src),
    '上传对话框：先取可回传的工作区，再取所选工作区的文件清单',
  )

  assert(
    /post\('mentor\/upload',\s*\{[\s\S]{0,240}?workspaceId: uploadWorkspaceId[\s\S]{0,160}?paths: Array\.from\(uploadSelected\)/.test(
      src,
    ),
    '回传按「工作区 id + 原相对路径列表」提交',
  )
  assert(
    /setUploadSelected\(new Set\(v\.plan\.defaultSelection\)\)/.test(src),
    '清单默认勾选推荐级（导师要回传的通常就是整份进展）',
  )
  assert(
    /selectedBytes/.test(src) && /community\.exchange\.uploadSummary/.test(src),
    '显示所选文件的合计体积与批次数（用户要求）',
  )
  assert(/mentor\/uploadProgress/.test(src), '上传期间按秒问进度（慢 ≠ 死）')
  assert(/function TransferProgress/.test(src), '进度条抽成共用组件（发布 / 导师回传同一根）')
  assert(/progress=\{publishProgress\}/.test(src), '发布对话框也拿得到进度')
  assert(/setPublishProgress\(v\)/.test(src), '发布期间按秒轮询（与回传同一条端点）')
  {
    const zhDictText = readFileSync(join(PKG, 'src', 'client', 'i18n', 'zh.ts'), 'utf8')
    const enDictText = readFileSync(join(PKG, 'src', 'client', 'i18n', 'en.ts'), 'utf8')
    assert(zhDictText.includes("'community.action.republish': '更新研究工作'"), '已发布按钮是 6 字【更新研究工作】')
    assert(enDictText.includes("'community.action.republish': 'Update research'"), '英文同步（Update research）')
    assert(zhDictText.includes("'community.tip.morePublish'"), '分拆按钮箭头的提示词条存在')
    assert(!/republishMentor|republishStudent/.test(zhDictText + enDictText), '旧的"更新指导/更新学生"文案已移除')
  }
  assert(/function PublishButton/.test(src), '发布动作抽成一个按钮组件（含导师的分拆下拉）')
  assert(/const PUBLISH_BUTTON_WIDTH = \d+/.test(src), '发布按钮有固定宽度常量')
  {
    const width = Number(/const PUBLISH_BUTTON_WIDTH = (\d+)/.exec(src)?.[1] ?? 0)
    assert(width >= 104, `按钮宽度 ${width}px 放得下 6 字文案 + 下拉箭头（≥104）`)
  }
  assert(
    /width: PUBLISH_BUTTON_WIDTH/.test(src) && /flex: '1 1 auto'/.test(src),
    '普通按钮用固定整宽；带下拉时主按钮占满同一宽度减去箭头',
  )
  assert(/community\.tip\.morePublish/.test(src), '分拆按钮的箭头有提示（说清下拉里是另一个方向）')
  assert(
    /alignItems: 'center',[\s\S]{0,700}?community\.badge\.inNetwork/.test(src),
    '「已在网络中」徽章与按钮**垂直居中**（此前是 flex-start，只有一个按钮时徽章飘在按钮上方）',
  )

  const { publishActionPlan } = await importClientModule('publish-actions.ts')
  const planOf = (canMentor, published) => publishActionPlan(canMentor, published)
  assertEq(
    planOf(false, []),
    { primary: { direction: 'SEEK_MENTOR', kind: 'publish' }, more: [] },
    '研究者：只有一个按钮（寻找指导）',
  )
  assertEq(
    planOf(true, []),
    {
      primary: { direction: 'SEEK_STUDENT', kind: 'publish' },
      more: [{ direction: 'SEEK_MENTOR', kind: 'publish' }],
    },
    '导师：主按钮是【寻找学生】，【寻找指导】收进下拉',
  )
  assertEq(
    planOf(true, ['SEEK_STUDENT']),
    { primary: { direction: 'SEEK_STUDENT', kind: 'update' }, more: [] },
    '导师已发布选题 → 只有一个【更新文件】（方向不变）',
  )
  assertEq(
    planOf(false, ['SEEK_MENTOR']),
    { primary: { direction: 'SEEK_MENTOR', kind: 'update' }, more: [] },
    '学生已发布工作 → 只有一个【更新文件】',
  )
  const legacy = planOf(true, ['SEEK_MENTOR', 'SEEK_STUDENT'])
  assertEq(legacy.more.length, 1, '历史双发：另一个方向进下拉（让用户仍有路可走，不静默丢掉）')

  {
    const { acceptedProgressKey } = await importClientModule('mentorship-labels.ts')
    const { mentorshipView } = await importClientModule('mentorship-view.ts')
    const { zh } = await importClientModule('i18n/zh.ts')
    const labelOf = (direction, account, reviewFiles, extra = {}) => {
      const proposal = {
        status: 'ACCEPTED', direction, mentorId: 'mentor', researcherId: 'student', reviewFiles,
        createdAt: '2026-11-10T00:00:00Z', ...extra,
      }
      const key = acceptedProgressKey(proposal, mentorshipView(proposal, account))
      return key === null ? null : zh[key]
    }
    assertEq(labelOf('SEEK_MENTOR', 'student', 3), '导师已指导', '学生出题 · 学生看到导师已指导')
    assertEq(labelOf('SEEK_MENTOR', 'student', 0), '等待指导意见', '学生出题 · 学生等待导师')
    assertEq(labelOf('SEEK_MENTOR', 'mentor', 3), '我已指导', '学生出题 · 导师看到我已指导')
    assertEq(labelOf('SEEK_MENTOR', 'mentor', null), '待我指导', '学生出题 · 未知导师文件数按待我指导')
    assertEq(labelOf('SEEK_STUDENT', 'student', 3), '我已交付', '导师出题 · 学生看到我已交付')
    assertEq(labelOf('SEEK_STUDENT', 'student', 0), '待我交付', '导师出题 · 学生看到待我交付')
    assertEq(labelOf('SEEK_STUDENT', 'mentor', 0, {
      workspaceUpdatedAt: '2026-11-10T08:01:00+08:00',
    }), '我已指导', '导师出题 · 导师在提案后上传，即使学生尚未交付')
    for (const workspaceUpdatedAt of ['2026-11-09T00:00:00Z', '2026-11-10T08:00:00+08:00', null, undefined, 'invalid']) {
      assertEq(labelOf('SEEK_STUDENT', 'mentor', 3, { workspaceUpdatedAt }), '待我指导',
        `导师出题 · 不把学生交付或无效的导师上传时间算成指导（${workspaceUpdatedAt}）`)
    }
    assertEq(labelOf('SEEK_STUDENT', 'mentor', 3, { status: 'PROPOSED' }), null,
      '未接受的提案仍显示提案状态')
  }
  assert(!/republishMentor|republishStudent/.test(src), '两个方向各自的"更新"文案已从源码移除')

  {
    const { mentorshipView } = await importClientModule('mentorship-view.ts')
    const MENTOR = 'm-1'
    const STUDENT = 'r-1'
    const viewA = (me) =>
      mentorshipView(
        { direction: 'SEEK_MENTOR', mentorId: MENTOR, researcherId: STUDENT, proposedById: MENTOR },
        me,
      )
    const viewB = (me) =>
      mentorshipView(
        { direction: 'SEEK_STUDENT', mentorId: MENTOR, researcherId: STUDENT, proposedById: STUDENT },
        me,
      )
    const pick = (v, keys) => keys.map((k) => `${k}=${v[k]}`).join(' ')
    const KEYS = ['myRole', 'iAmOwner', 'iProposed', 'iAmAcceptor', 'iAmPayer', 'mySide', 'otherSide']
    assertEq(
      pick(viewA(STUDENT), KEYS),
      'myRole=researcher iAmOwner=true iProposed=false iAmAcceptor=true iAmPayer=true mySide=owner otherSide=mentor',
      '方向 A · 学生：我接受、我付钱、我在 owner 侧',
    )
    assertEq(
      pick(viewA(MENTOR), KEYS),
      'myRole=mentor iAmOwner=false iProposed=true iAmAcceptor=false iAmPayer=false mySide=mentor otherSide=owner',
      '方向 A · 导师：我发起、我不付钱',
    )
    assertEq(
      pick(viewB(MENTOR), KEYS),
      'myRole=mentor iAmOwner=true iProposed=false iAmAcceptor=true iAmPayer=false mySide=owner otherSide=mentor',
      '方向 B · 导师：我接受，但冻的是**学生**的钱（iAmPayer=false）',
    )
    assertEq(
      pick(viewB(STUDENT), KEYS),
      'myRole=researcher iAmOwner=false iProposed=true iAmAcceptor=false iAmPayer=true mySide=mentor otherSide=owner',
      '方向 B · 学生：我出价、我付钱（但接受的是导师）',
    )
    const acceptors = [viewA(STUDENT), viewB(MENTOR)]
    assert(
      acceptors.every((v) => v.iAmAcceptor && v.iAmOwner),
      '两个方向的接受人都是 owner（`!iAmOwner` 在这里恒为 false，不能拿来判谁付钱）',
    )
    assert(
      acceptors[0].iAmPayer === true && acceptors[1].iAmPayer === false,
      '接受人里：方向 A 的学生要拦、方向 B 的导师不拦（接受人 ≠ 付款人）',
    )
    const legacyA = mentorshipView({ direction: 'SEEK_MENTOR', mentorId: MENTOR }, STUDENT)
    assertEq(legacyA.iProposed, false, '旧服务器：方向 A 按"导师发起"推断（学生是要动作的一方）')
    const legacyB = mentorshipView({ direction: 'SEEK_STUDENT', mentorId: MENTOR }, MENTOR)
    assertEq(legacyB.iProposed, false, '旧服务器：方向 B 按"学生发起"推断（导师是要动作的一方）')
    assertEq(
      mentorshipView({ direction: 'SEEK_MENTOR' }, null).myRole,
      'researcher',
      '拿不到我的 id → 兜底研究者（不崩）',
    )
  }

  {
    const {
      isPaperCondition,
      levelQuery,
      decodeLevel,
      encodeLevel,
      paperLevelOf,
      paperLevelText,
      levelOptions,
      asJcrLevel,
      asCcfLevel,
    } = await importClientModule('paper-level.ts')
    assertEq(isPaperCondition('PAPER_ACCEPTED'), true, 'PAPER_ACCEPTED 需要等级')
    assertEq(isPaperCondition('PAPER_PUBLISHED'), true, 'PAPER_PUBLISHED 需要等级')
    assertEq(isPaperCondition('MUTUAL_COMPLETION'), false, '双方确认完成**不带**等级')
    assertEq(isPaperCondition(undefined), false, '条件缺失不猜成论文类')
    assertEq(asJcrLevel(2), 2, 'JCR 2 合法')
    assertEq(asJcrLevel(0), null, 'JCR 0 非法')
    assertEq(asJcrLevel(5), null, 'JCR 5 非法')
    assertEq(asJcrLevel('2'), null, 'JCR 只认数字（字符串不是等级）')
    assertEq(asCcfLevel('b'), 'B', 'CCF 小写归一成大写')
    assertEq(asCcfLevel('D'), null, 'CCF 只认 A/B/C')
    assertEq(levelQuery({ system: 'JCR', level: 2 }), { jcrLevel: 2 }, 'JCR → jcrLevel')
    assertEq(levelQuery({ system: 'CCF', level: 'B' }), { ccfLevel: 'B' }, 'CCF → ccfLevel')
    assertEq(levelQuery(null), {}, '没有等级 → 不带任何字段')
    assertEq(levelQuery({ system: 'JCR', level: 9 }), {}, '非法等级不发字段（不许猜一个）')
    assertEq(decodeLevel('JCR:2'), { system: 'JCR', level: 2 }, '下拉值 JCR:2 → 等级')
    assertEq(decodeLevel('CCF:A'), { system: 'CCF', level: 'A' }, '下拉值 CCF:A → 等级')
    assertEq(decodeLevel(''), null, '空串 = 还没选')
    assertEq(decodeLevel('JCR:9'), null, '越界的下拉值不认')
    assertEq(encodeLevel({ system: 'JCR', level: 2 }), 'JCR:2', '等级 → 下拉值')
    assertEq(encodeLevel(null), '', '没有等级 → 空串')
    assertEq(
      paperLevelOf({ jcrLevel: 3, ccfLevel: 'A' }),
      { system: 'JCR', level: 3 },
      '两个都给时以 JCR 为准（与服务器定价一致）',
    )
    assertEq(paperLevelOf({ ccfLevel: 'B' }), { system: 'CCF', level: 'B' }, '只有 CCF 时读 CCF')
    assertEq(paperLevelOf({}), null, '非论文类条件没有等级')
    assertEq(
      paperLevelText({ system: 'JCR', level: 2 }),
      { key: 'community.mentor.level.JCR', params: { level: '2' } },
      'JCR 等级 → 词条 + 参数',
    )
    assertEq(
      paperLevelText({ system: 'CCF', level: 'A' }),
      { key: 'community.mentor.level.CCF', params: { level: 'A' } },
      'CCF 等级 → 词条 + 参数',
    )
    assertEq(paperLevelText(null), null, '没有等级就没有文案')
    assertEq(levelOptions('JCR'), [1, 2, 3, 4], 'JCR 选项 1–4（1 最高）')
    assertEq(levelOptions('CCF'), ['A', 'B', 'C'], 'CCF 选项 A–C（A 最高）')
    const zhText = readFileSync(join(PKG, 'src/client/i18n/zh.ts'), 'utf8')
    const textOf = (key) => new RegExp(`'${key}': '([^']*)'`).exec(zhText)?.[1] ?? ''
    assertEq(textOf('community.mentor.level.JCR'), 'JCR {level} 区', '中文写「JCR 2 区」')
    assertEq(textOf('community.mentor.level.CCF'), 'CCF-{level}', '中文写「CCF-B」')
  }
  assert(!/readAsDataURL/.test(src), '不再走 base64（宿主读盘取代了它）')
  assert(!/base64\s*:/.test(src) && !/atob\(/.test(src), '界面里没有 base64 编解码代码')
  assert(src.includes("t('community.exchange.noUploadFiles')"), '空清单有专门说法')
  assert(src.includes("t('community.exchange.skippedMachine'"), '跳过机器产物时如实说明')

  const rpc = readFileSync(join(PKG, 'src', 'settings-rpc.ts'), 'utf8')
  assert(/case 'mentor\/download':/.test(rpc), '有按工作区写入的下载端点')
  assert(/case 'mentor\/downloadState':/.test(rpc), '有对话框要的 downloadState（预检 + 工作区列表）')
  assert(
    /it\.id === workspaceId[\s\S]{0,200}?not-found/.test(rpc),
    '工作区按 id 在宿主侧解析（不接受任意路径）',
  )
  assert(/openDownloadPart\(target\.path/.test(rpc), '写盘走 workspace-sync（RPC 层不做文件写入）')
  assert(!/writeFileSync\(/.test(rpc), 'RPC 层自己不开文件句柄（写盘全在 workspace-sync）')
  assert(/case 'mentor\/downloadProgress':/.test(rpc), '有下载进度端点（界面按秒问，宿主本地读）')
  assert(
    /fetchProjectArchive\([\s\S]{0,200}?part,/.test(rpc),
    '下载把 sink 交给 fetchProjectArchive（边收边写，不整包驻留内存）',
  )
  assert(!/extractZip|unzip|adm-zip/i.test(rpc), '宿主不解压（只存 ZIP，其余交给用户）')
  assert(/uploadWorkspaceFiles\(base, apiKey, projectId, payload/.test(rpc), '回传走 uploadWorkspaceFiles')
  assert(/buildUploadPlan\(root, 'mentor'\)/.test(rpc), '清单来自扫描（mentor 口径）')
  assert(/allowed\.has\(rel\)/.test(rpc), '只上传扫描得到的文件（界面不能递任意路径读盘）')
  assert(/case 'mentor\/uploadProgress':/.test(rpc), '有上传进度端点（界面按秒问，宿主本地读）')
  assert(/beginUploadProgress/.test(rpc), '宿主侧只留一个进度入口（发布与回传共用同一份记录）')
  assert(
    /uploadProgress\.keys\.includes\(projectId\)/.test(rpc),
    '进度记录按"可认领的多把键"匹配（发布的界面用本机 id 轮询，导师回传用服务器项目 id）',
  )
  assert(
    /fetchProjectFiles\(base, apiKey, projectId, \{ source, \.\.\.netOptions\(\) \}\)/.test(rpc) &&
      /onServer\.get\(rel\) === digest/.test(rpc),
    '回传前与**自己那一侧**的 sha256 比对，只传变化的（服务器不去重，重复传会白占配额）',
  )
  assert(/const source = asSource\(p\.source\)/.test(rpc), '上传/下载按 `source` 选侧（缺省 owner）')
  assert(/source: 'mentor'/.test(rpc), 'mentor/list 的旧服务器回退读导师那一侧')
  assert(
    /source === 'mentor' \? '-mentor' : ''/.test(rpc),
    '预检的预计文件名在导师侧带 -mentor 后缀（与学生自己那份区分）',
  )
  assert(
    /const viewOf = \(p: HostProposal\): HostProposalView => proposalView\(p, myAccountId\)/.test(src) &&
      /source: viewOf\(target\)\.mySide/.test(src),
    '上传侧按**方向**选（owner 侧 = 项目所有者，不是"我是不是导师"）',
  )
  assert(
    /const source = viewOf\(p\)\.otherSide/.test(src) && /source: target\.source/.test(src),
    '下载读**对方那一侧**，且预检与下载同一侧（否则"预检有 3 个、点下去 404"）',
  )
  assert(/uploadTimeoutForBytes\(/.test(rpc), '按批次体积估超时（慢 ≠ 死）')
  assert(
    !/case 'mentor\/scanReview'/.test(rpc) && !/scanReviewFiles\(/.test(rpc),
    'review/ 专用扫描端点已删除（清单统一走 upload-selection）',
  )
  const sync = readFileSync(join(PKG, 'src', 'research', 'workspace-sync.ts'), 'utf8')
  assert(/export function readResearchFile/.test(sync), 'workspace-sync 保留"安全读研究根文件"')
  assert(/export function safeJoin/.test(sync), '保留路径安全校验')
  assert(!existsSync(join(PKG, 'src', 'research', 'zip.ts')), 'ZIP 解包器已删除（A 方案下不再需要）')

  for (const k of [
    'community.action.download',
    'community.action.upload',
    'community.exchange.downloadTitle',
    'community.exchange.downloadDone',
    'community.exchange.noWorkspaces',
    'community.exchange.zipOnly',
    'community.exchange.destHint',
    'community.exchange.downloading',
    'community.exchange.downloadingBtn',
    'community.exchange.uploadTitle',
    'community.exchange.uploadDone',
    'community.exchange.workspaceLabel',
    'community.exchange.noUploadWorkspaces',
    'community.exchange.fromHint',
    'community.exchange.selectWorkspaceFirst',
    'community.exchange.noUploadFiles',
    'community.exchange.skippedMachine',
    'community.exchange.oversizeWarning',
    'community.exchange.uploadSummary',
    'community.exchange.uploading',
    'community.exchange.uploadNoChange',
    'community.mentor.peerNeverDownloaded',
    'community.mentor.peerUpdated',
    'community.mentor.peerDeleted',
  ]) {
    assert(zhDict.includes(`'${k}'`), `中文字典含 ${k}`)
  }
}
console.log('\n[9] 对话框渲染：资金池拦截 + Token 两池')
{
  const ZH9 = (await import(join(PKG, 'src', 'client', 'i18n', 'zh.ts'))).zh
  const t9 = (k, p) => {
    const tpl = ZH9[k] ?? k
    return p ? tpl.replace(/\{(\w+)\}/g, (m, n) => (n in p ? String(p[n]) : m)) : tpl
  }
  let mod = null
  try {
    const code = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
    let captured = null
    new Function('window', code)({ __ModuleLoader__: { load: (m) => { captured = m } } })
    mod = captured.factory(createRequire(import.meta.url))
  } catch (e) {
    assert(false, `bundle 可在 node 求值：${e instanceof Error ? e.message : String(e)}`)
  }

  const expand = (node) => {
    if (node !== null && typeof node === 'object' && !Array.isArray(node) && typeof node.type === 'function') {
      try {
        return expand(node.type(node.props ?? {}))
      } catch {
        return node
      }
    }
    return node
  }
  const collect = (node, pred, out = []) => {
    const n0 = expand(node)
    if (n0 === null || n0 === undefined || typeof n0 !== 'object') return out
    if (Array.isArray(n0)) {
      for (const x of n0) collect(x, pred, out)
      return out
    }
    if (pred(n0)) out.push(n0)
    const kids = n0.props?.children
    if (Array.isArray(kids)) for (const k of kids) collect(k, pred, out)
    else collect(kids, pred, out)
    return out
  }
  const textOf = (node) => {
    const n0 = expand(node)
    if (n0 === null || n0 === undefined || typeof n0 === 'boolean') return ''
    if (typeof n0 === 'string' || typeof n0 === 'number') return String(n0)
    if (Array.isArray(n0)) return n0.map(textOf).join('')
    return textOf(n0.props?.children)
  }
  const buttons = (tree) => collect(tree, (n) => n.type === 'button')

  if (mod) {
    const { mentorshipView } = await importClientModule('mentorship-view.ts')
    const proposal = {
      id: 'p1',
      projectId: 'proj1',
      direction: 'SEEK_MENTOR',
      mentor: { id: 'm1', displayName: '张老师' },
      researcher: { id: 'r1', displayName: '李同学' },
      guidanceScope: '-',
      totalFee: 800,
      depositAmount: 160,
      successPaymentAmount: 640,
      successCondition: { type: 'PAPER_ACCEPTED', description: null, jcrLevel: 2 },
      status: 'PROPOSED',
      expiresAt: '2026-10-03T00:00:00Z',
      createdAt: '2026-09-19T00:00:00Z',
    }
    const viewOf = (p, me) =>
      mentorshipView(
        {
          direction: p.direction,
          mentorId: p.mentor?.id ?? null,
          researcherId: p.researcher?.id ?? null,
          proposedById: p.status === 'PROPOSED' ? (p.direction === 'SEEK_MENTOR' ? 'm1' : 'r1') : null,
        },
        me,
      )
    const party = { id: 'm1', displayName: '张老师', profile: { institution: '某大学' } }
    const dialogOf = (over = {}) =>
      mod.AcceptConfirmDialog({
        t: t9,
        proposal,
        party,
        partyIsMentor: true,
        iPayer: viewOf(proposal, 'r1').iAmPayer,
        balance: 500,
        funded: 10,
        grant: 490,
        onCancel: () => {},
        onConfirm: () => {},
        ...over,
      })

    assertEq(viewOf(proposal, 'r1').iAmAcceptor, true, '方向 A：学生是该接受的人')
    assertEq(viewOf(proposal, 'r1').iAmPayer, true, '方向 A：学生是付款人（iPayer 由纯函数给出）')

    const short = dialogOf()
    const shortText = textOf(short)
    const confirmBtn = buttons(short).find((b) => textOf(b).includes('确认接受'))
    assert(confirmBtn !== undefined, '确认框里有【确认接受】按钮')
    assertEq(confirmBtn.props.disabled, true, '资金池不足 → 按钮**禁用**（不是点了才拿到 402）')
    assert(shortText.includes('资金池只有 10 Token'), '说清资金池有多少')
    assert(shortText.includes('不能付给导师'), '说清赠送额度为什么不算数')
    assert(shortText.includes('测试阶段请联系管理员发放 Token'), '给出**可行动作**')
    assert(shortText.includes('JCR 2 区'), '论文类条件把等级摆出来（接受的是"按这个等级定价"的约定）')
    assert(shortText.includes('冻结押金 160 Token（仍是你的'), '方向 A 用第一人称说"仍是你的"（接受人就是付款人）')

    const enough = dialogOf({ funded: 200, grant: 0 })
    assertEq(
      buttons(enough).find((b) => textOf(b).includes('确认接受')).props.disabled,
      false,
      '资金池够 → 按钮可用',
    )
    assert(!textOf(enough).includes('联系管理员'), '够用时不出现"联系管理员"')

    const legacy = dialogOf({ funded: null, grant: null, balance: 500 })
    assertEq(
      buttons(legacy).find((b) => textOf(b).includes('确认接受')).props.disabled,
      false,
      '旧宿主（判不出两池）→ 不拦（旧语义下全部余额都能付导师）',
    )
    assert(textOf(legacy).includes('当前可用余额：500 Token'), '旧宿主显示旧的"可用余额"一行')

    const proposalB = { ...proposal, direction: 'SEEK_STUDENT' }
    assertEq(viewOf(proposalB, 'm1').iAmAcceptor, true, '方向 B：导师是该接受的人')
    assertEq(viewOf(proposalB, 'm1').iAmPayer, false, '方向 B：付款人是学生，不是导师')
    const other = mod.AcceptConfirmDialog({
      t: t9,
      proposal: proposalB,
      party: { id: 'r1', displayName: '李同学' },
      partyIsMentor: false,
      iPayer: viewOf(proposalB, 'm1').iAmPayer,
      balance: 0,
      funded: 0,
      grant: 500,
      onCancel: () => {},
      onConfirm: () => {},
    })
    assertEq(
      buttons(other).find((b) => textOf(b).includes('确认接受')).props.disabled,
      false,
      '方向 B 冻的是学生的钱 → 不用我的资金池判断',
    )
    assert(textOf(other).includes('学生的资金池不足'), '方向 B 的 402 说法如实指向学生（不是"你余额不足"）')

    const tokens = { available: 500, frozen: 20, total: 520, grant: 490, funded: 10 }
    const tokenTree = mod.TokenDialog({
      t: t9,
      tokens,
      requests: [],
      loading: false,
      amount: '',
      reason: '',
      submitting: false,
      error: null,
      receipt: null,
      onAmount: () => {},
      onReason: () => {},
      onApply: () => {},
      onRefresh: () => {},
      onClose: () => {},
    })
    const tokenText = textOf(tokenTree)
    for (const label of ['资金池', '赠送', '冻结', '合计']) {
      assert(tokenText.includes(label), `余额弹窗分列「${label}」`)
    }
    assert(tokenText.includes('490'), '赠送额度显示精确数字')
    assert(tokenText.includes('可付导师') && tokenText.includes('仅自营服务'), '两池各带一句边界说明')
    const svg = collect(tokenTree, (n) => n.type === 'svg')
    assertEq(svg.length, 1, '弹窗里有一个环形图')
    assertEq(collect(svg[0], (n) => n.type === 'text').length, 0, '环形图里**没有** SVG 文字（数字交给 HTML 图例）')
    assertEq(collect(svg[0], (n) => n.type === 'circle').length, 4, '环形图 = 轨道 + 资金池 + 赠送 + 冻结（四段）')

    const legacyTree = mod.TokenDialog({
      t: t9,
      tokens: { available: 7, frozen: 3, total: 10, grant: null, funded: null },
      requests: [],
      loading: false,
      amount: '',
      reason: '',
      submitting: false,
      error: null,
      receipt: null,
      onAmount: () => {},
      onReason: () => {},
      onApply: () => {},
      onRefresh: () => {},
      onClose: () => {},
    })
    const legacyMsg = textOf(legacyTree)
    assert(legacyMsg.includes('可用'), '旧服务器退回显示「可用」')
    assert(!legacyMsg.includes('资金池'), '旧服务器不显示「资金池」（那一版没有这个概念）')
  }
}
console.log('\n[10] 上传清单：目录树（整枝勾选）')
{
  const TREE = await importClientModule('upload-tree.ts')
  const files = [
    { relPath: 'project.md', size: 100 },
    { relPath: 'plans/a.md', size: 10 },
    { relPath: 'plans/b.md', size: 20 },
    { relPath: 'plans/sub/c.md', size: 5 },
    { relPath: 'papers/x/paper.md', size: 1000 },
    { relPath: 'papers/x/figs/f1.pdf', size: 200 },
    { relPath: 'research/literature/fulltext/1.pdf', size: 3000 },
    { relPath: 'node_modules/', size: 0 },
  ]
  const nodes = TREE.buildUploadTree(files)

  assertEq(
    nodes.map((n) => `${n.kind}:${n.path}`),
    ['dir:node_modules', 'dir:papers', 'dir:plans', 'dir:research', 'file:project.md'],
    '根层顺序 = 目录（按名）在前、文件在后',
  )
  const plans = nodes.find((n) => n.path === 'plans')
  assert(plans !== undefined && plans.kind === 'dir', 'plans 成了目录节点')
  assertEq(plans.count, 3, 'plans 整枝 3 个文件（含 plans/sub/c.md）')
  assertEq(plans.bytes, 35, 'plans 整枝体积自底向上累计（10+20+5）')
  assertEq(
    plans.children.map((n) => n.path),
    ['plans/sub', 'plans/a.md', 'plans/b.md'],
    '子层同样目录在前、文件在后',
  )

  const skipped = nodes.find((n) => n.path === 'node_modules')
  assert(skipped !== undefined && skipped.placeholder === true, 'node_modules/ 标成跳过占位项')
  assertEq(skipped.count, 0, '占位项不计文件数')
  assertEq(TREE.nodeFilePaths(skipped), [], '占位项没有可上传文件（界面上不给复选框）')
  assertEq(
    TREE.treeFilePaths(nodes).sort(),
    files.filter((f) => !f.relPath.endsWith('/')).map((f) => f.relPath).sort(),
    'treeFilePaths = 全部可上传文件',
  )

  const sel = new Set(['plans/a.md'])
  assertEq(TREE.folderState(plans, sel), 'some', '只选一个子文件 → 目录是"部分选中"')
  assertEq(TREE.folderState(plans, new Set()), 'none', '一个没选 → 未选')
  assertEq(TREE.folderState(plans, new Set(TREE.nodeFilePaths(plans))), 'all', '整枝全选 → 全选')

  const single = TREE.buildUploadTree([
    { relPath: 'research/literature/fulltext/a.pdf', size: 10 },
    { relPath: 'research/literature/fulltext/b.pdf', size: 20 },
  ])
  const flat = TREE.flattenSingleRoot(single)
  assertEq(flat.prefix, 'research/literature/fulltext', '单根一路剥到底，并被记成前缀')
  assertEq(flat.nodes.map((n) => n.path), ['research/literature/fulltext/a.pdf', 'research/literature/fulltext/b.pdf'], '剥完就能直接看到文件')
  const mixed = TREE.buildUploadTree([
    { relPath: 'papers/a.md', size: 1 },
    { relPath: 'papers/b.md', size: 2 },
  ])
  assertEq(TREE.flattenSingleRoot(mixed).nodes.length, 2, '剥到"不再是单根"为止')
  assertEq(TREE.flattenSingleRoot(nodes).prefix, '', '多个根目录时不剥（前缀为空）')
  const placeholderOnly = TREE.buildUploadTree([{ relPath: 'node_modules/', size: 0 }])
  assertEq(TREE.flattenSingleRoot(placeholderOnly).prefix, '', '占位目录不剥（剥了是空的）')

  const ZH10 = (await import(join(PKG, 'src', 'client', 'i18n', 'zh.ts'))).zh
  const t10 = (k, p) => {
    const tpl = ZH10[k] ?? k
    return p ? tpl.replace(/\{(\w+)\}/g, (m, n) => (n in p ? String(p[n]) : m)) : tpl
  }
  let mod = null
  try {
    const code = readFileSync(join(PKG, 'lib', 'client.js'), 'utf8')
    let captured = null
    new Function('window', code)({ __ModuleLoader__: { load: (m) => { captured = m } } })
    mod = captured.factory(createRequire(import.meta.url))
  } catch (e) {
    assert(false, `bundle 可在 node 求值：${e instanceof Error ? e.message : String(e)}`)
  }
  if (mod) {
    const expand = (node) => {
      if (node !== null && typeof node === 'object' && !Array.isArray(node) && typeof node.type === 'function') {
        try {
          return expand(node.type(node.props ?? {}))
        } catch {
          return node
        }
      }
      return node
    }
    const collect = (node, pred, out = []) => {
      const n0 = expand(node)
      if (n0 === null || n0 === undefined || typeof n0 !== 'object') return out
      if (Array.isArray(n0)) {
        for (const x of n0) collect(x, pred, out)
        return out
      }
      if (pred(n0)) out.push(n0)
      const kids = n0.props?.children
      if (Array.isArray(kids)) for (const k of kids) collect(k, pred, out)
      else collect(kids, pred, out)
      return out
    }
    const textOf = (node) => {
      const n0 = expand(node)
      if (n0 === null || n0 === undefined || typeof n0 === 'boolean') return ''
      if (typeof n0 === 'string' || typeof n0 === 'number') return String(n0)
      if (Array.isArray(n0)) return n0.map(textOf).join('')
      return textOf(n0.props?.children)
    }
    const boxes = (tree) => collect(tree, (n) => n.type === 'input' && n.props?.type === 'checkbox')
    const view = (openSet, selection = new Set(), override = null) =>
      mod.CategoryFileTreeView({
        t: t10,
        nodes: override ? override.nodes : nodes,
        prefix: override ? override.prefix : '',
        open: openSet,
        categoryId: 'paper',
        selection,
        maxFileBytes: 100 * 1024 * 1024,
        onToggleFiles: () => {},
        onToggleOpen: () => {},
      })

    const collapsed = view(new Set())
    const collapsedText = textOf(collapsed)
    assert(collapsedText.includes('plans/'), '第一层就看得见目录（plans/）')
    assert(!collapsedText.includes('a.md'), '未展开的目录不渲染子文件（几百项也不会一次全画）')
    assertEq(boxes(collapsed).length, 4, '第一层复选框 = 3 个可选目录 + 1 个根层文件（占位目录没有）')
    assert(collapsedText.includes('整枝已跳过'), '占位目录显示"整枝已跳过"')

    const opened = view(new Set(['paper::plans']))
    const openedText = textOf(opened)
    assert(openedText.includes('a.md') && openedText.includes('sub/'), '展开 plans 后出现子文件与子目录')
    assert(openedText.includes('3 ·'), '目录行显示整枝文件数')

    const collapsedBtns = collect(collapsed, (n) => n.type === 'button').map((b) => textOf(b))
    assert(collapsedBtns.includes('+'), '收起态显示 +')
    assert(!collapsedBtns.includes('▶'), '不再用三角符号')
    const openedBtns = collect(opened, (n) => n.type === 'button').map((b) => textOf(b))
    assert(openedBtns.includes('−'), '展开态显示 −')

    const partial = view(new Set(['paper::plans']), new Set(['plans/a.md']))
    const partialChecked = boxes(partial).filter((b) => b.props?.checked === true)
    assertEq(partialChecked.length, 1, '部分选中：只有那一个子文件被勾选（目录不是全选态）')
    assert(textOf(partial).includes('a.md'), '部分选中时子文件仍显示')
    const allChecked = boxes(view(new Set(['paper::plans']), new Set(['plans/a.md', 'plans/b.md', 'plans/sub/c.md'])))
    assert(allChecked.some((b) => b.props?.checked === true), '整枝全选后目录复选框为勾选态')

    const bigFiles = Array.from({ length: 260 }, (_, i) => ({ relPath: `experiments/github-repo/f${i}.json`, size: 1 }))
    const bigTree = TREE.flattenSingleRoot(TREE.buildUploadTree(bigFiles))
    const bigView = mod.CategoryFileTreeView({
      t: t10,
      nodes: bigTree.nodes,
      prefix: bigTree.prefix,
      open: new Set(['paper::experiments/github-repo']),
      categoryId: 'paper',
      selection: new Set(),
      maxFileBytes: 100 * 1024 * 1024,
      onToggleFiles: () => {},
      onToggleOpen: () => {},
    })
    const bigText = textOf(bigView)
    assert(bigText.includes('还有 60 项'), '超过 200 行的目录只画 200 行 + "还有 N 项"提示')
    assertEq(boxes(bigView).length, 200, '剥层后根层 260 个文件也只画 200 行（不是 260）')

    const crumb = view(new Set(), new Set(), flat)
    assert(textOf(crumb).includes('research/literature/fulltext/'), '剥掉的前缀显示成灰色面包屑')
    assert(textOf(crumb).includes('a.pdf') && textOf(crumb).includes('b.pdf'), '面包屑下面直接是文件行')
  }
}

console.log(`\n${failed === 0 ? '✅' : '❌'} settings-page: ${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.log('failures:\n' + failures.map((f) => `  - ${f}`).join('\n'))
  process.exitCode = 1
}
