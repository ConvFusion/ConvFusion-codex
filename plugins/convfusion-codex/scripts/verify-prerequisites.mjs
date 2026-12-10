#!/usr/bin/env node
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const PKG = resolve(process.argv[2] || '.')
const lib = (f) => pathToFileURL(join(PKG, 'lib', f)).href

const SIG = await import(lib('research/stage-signals.js'))
const PRE = await import(lib('research/prerequisites.js'))
const PROC = await import(lib('research/research-process.js'))
const CUST = await import(lib('research/skill-customization.js'))
const LIB = await import(lib('research/library.js'))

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

console.log('\n[1] 新信号有判定（不走 default）')
{
  const ctx = SIG.buildSignalContext('.')
  assert(SIG.STAGE_SIGNALS.includes('resource-estimate'), 'resource-estimate 在词表内')
  assert(SIG.STAGE_SIGNALS.includes('simulation-result'), 'simulation-result 在词表内')
  const r = SIG.judgeSignal(ctx, 'resource-estimate')
  assert(!r.satisfied && !r.evidence.includes('该阶段未声明判定信号'), 'resource-estimate 空 ws 下未落地，且非 default 文案')
  const s = SIG.judgeSignal(ctx, 'simulation-result')
  assert(!s.satisfied && !s.evidence.includes('该阶段未声明判定信号'), 'simulation-result 空 ws 下未落地，且非 default 文案')
  assert(SIG.STAGE_SIGNALS.includes('paper-outline'), 'paper-outline 在词表内')
  const o = SIG.judgeSignal(ctx, 'paper-outline')
  assert(!o.satisfied && !o.evidence.includes('该阶段未声明判定信号'), 'paper-outline 空 ws 下未落地，且非 default 文案')
  assert(PROC.STAGE_SIGNALS.includes('resource-estimate'), 'research-process 仍导出 STAGE_SIGNALS（含新信号）')
}

console.log('\n[2] 解析：取第一个 requires 块；/ = OR；多行 = AND')
{
  const content = [
    '## Prerequisites',
    '',
    '```text',
    'requires: literature-evidence | 先有文献证据',
    'requires: method-plan / resource-estimate | 方法或资源',
    '```',
  ].join('\n')
  const pre = PRE.parsePrerequisites(content)
  assert(Array.isArray(pre) && pre.length === 2, '解析出 2 行依赖')
  assertEq(pre[0].signals, ['literature-evidence'], '第 1 行单信号')
  assertEq(pre[1].signals, ['method-plan', 'resource-estimate'], '第 2 行 OR 信号组')
  assertEq(pre[0].note, '先有文献证据', '说明解析正确')
  const two = '```text\nrequires: claims\n```\n\n```text\nrequires: decisions\n```'
  const pre2 = PRE.parsePrerequisites(two)
  assert(Array.isArray(pre2) && pre2.length === 1 && pre2[0].signals[0] === 'claims', '只取第一个 requires 块')
  assert(PRE.parsePrerequisites('no prerequisites here') === undefined, '无 requires 块 → undefined')
  const noNote = PRE.parsePrerequisites('```text\nrequires: claims\n```')
  assert(noNote && noNote[0].note === '', '无说明 → note 为空串')
}

console.log('\n[3] 未知信号不阻塞（不造成假的未满足）')
{
  const content = '```text\nrequires: i-made-this-up\n```'
  const pre = PRE.parsePrerequisites(content)
  assert(pre && pre[0].signals[0] === 'i-made-this-up', '未知信号保留用于展示')
  const ctx = SIG.buildSignalContext('.')
  const statuses = PRE.assessPrerequisites([{ id: 'x', content }], ctx)
  assert(statuses[0].satisfied === true, '只有未知信号 → satisfied（不阻塞）')
  assert(statuses[0].unmet.length === 0, '只有未知信号 → 无 unmet')
}

console.log('\n[4] 评估：AND/OR 语义')
{
  const ctx = SIG.buildSignalContext('.')
  const skills = [
    { id: 'and-skill', content: '```text\nrequires: claims\nrequires: decisions\n```' },
    { id: 'or-skill', content: '```text\nrequires: claims / decisions\n```' },
    { id: 'free-skill', content: 'no prerequisites' },
  ]
  const statuses = PRE.assessPrerequisites(skills, ctx)
  assert(statuses[0].unmet.length === 2, 'AND 两行全未满足 → unmet=2')
  assert(statuses[1].unmet.length === 1, 'OR 一行全未满足 → unmet=1')
  assert(statuses[2].satisfied === true && statuses[2].unmet.length === 0, '无前置 → satisfied')
}

console.log('\n[5] 阶段判定行为（research-process 按固定 8 信号判定）')
{
  const ws = mkdtempSync(join(tmpdir(), 'cf-pre-'))
  try {
    const a = PROC.assessResearchProcess(ws)
    assert(a.current !== undefined, '空 ws 有当前阶段缺口')
    assert(a.stages.length === 8, '默认 8 阶段')
    assert(a.current?.stage.id === 'topics', '空 ws 当前阶段是提出话题（问题随主题在检索之后确定）')
    mkdirSync(join(ws, 'research'), { recursive: true })
    writeFileSync(join(ws, 'research', 'topics.md'), '# Research Topics\n\n- 一个松散的研究话题\n')
    const b = PROC.assessResearchProcess(ws)
    assert(b.stages[0].satisfied === true, '有 research/topics.md → 提出话题阶段落地')
    assert(b.stages[0].evidence.includes('条研究话题'), '提出话题证据文案可核查')
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
}

console.log('\n[6] 定制项')
{
  assert(CUST.CUSTOMIZABLE_SECTIONS.includes('Prerequisites'), 'Prerequisites 在 CUSTOMIZABLE_SECTIONS')
}

console.log('\n[7] 定制层可覆盖 Prerequisites（用户块优先 → 发布版可被本地收紧）')
{
  const empty = CUST.createMemoryCustomizationStore()
  const base = PRE.parsePrerequisites(LIB.effectiveSkillContentById('baseline-selection', empty))
  assertEq(
    base?.map((l) => l.signals.join('/')),
    ['method-plan'],
    '基线（普适版）：baseline-selection 只要求 method-plan',
  )

  const store = CUST.createMemoryCustomizationStore()
  store.set(
    'baseline-selection',
    'Prerequisites',
    ['```text', 'requires: method-plan | 基线要与方法可比', 'requires: fulltext-analyzed | 选 SOTA 基线必须读全文', '```'].join('\n'),
  )
  const custom = PRE.parsePrerequisites(LIB.effectiveSkillContentById('baseline-selection', store))
  assertEq(
    custom?.map((l) => l.signals.join('/')),
    ['method-plan', 'fulltext-analyzed'],
    '定制后：用户块覆盖基线（收紧为两行 AND）',
  )

  const ws = mkdtempSync(join(tmpdir(), 'cf-pre7-'))
  try {
    const st = PRE.assessPrerequisitesForSkill(ws, {
      id: 'baseline-selection',
      content: LIB.effectiveSkillContentById('baseline-selection', store),
    })
    assert(st.satisfied === false, '定制后的前置在空 ws 下未满足（不是只改了展示）')
    assert(
      PRE.renderUnmetPrerequisites(st).includes('fulltext-analyzed'),
      '未满足项含定制新增的 fulltext-analyzed',
    )
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
}

console.log('\n[8] 执行闸信号 `experiment-budget`（预算存在 + 不早于最近实验产物）')
{
  const ws = mkdtempSync(join(tmpdir(), 'cf-budget-'))
  try {
    mkdirSync(join(ws, 'plans'), { recursive: true })
    mkdirSync(join(ws, 'experiments', 'r', 'results'), { recursive: true })
    const budget = join(ws, 'plans', 'run-budget.md')
    const artifact = join(ws, 'experiments', 'r', 'results', 'main_analysis.json')
    const now = Date.now() / 1000
    const budgetOk = () => SIG.judgeSignal(SIG.buildSignalContext(ws), 'experiment-budget').satisfied

    writeFileSync(budget, '# 预算')
    writeFileSync(artifact, '{}')
    utimesSync(budget, now - 3600, now - 3600)
    utimesSync(artifact, now, now)
    assert(budgetOk() === false, '过期：预算早于 `results/` 下的产物 → 不满足')

    utimesSync(budget, now, now)
    utimesSync(artifact, now - 60, now - 60)
    assert(budgetOk() === true, '有效：预算不早于最近实验产物 → 满足')

    const tpl = join(ws, 'plans', 'experiment-budget-template.md')
    writeFileSync(tpl, '# 模板')
    utimesSync(tpl, now, now)
    assert(budgetOk() === true, '模板不算授权（存在更新的 template 也不改变判定）')

    writeFileSync(budget, '# 预算')
    utimesSync(budget, now - 9999, now - 9999)
    assert(budgetOk() === false, '预算过期时，即使模板很新也仍不满足')

    rmSync(budget)
    assert(budgetOk() === false, '无预算（只剩模板）→ 不满足')
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
}

console.log('\n[9] 动作构造信号 `action-construction`（动作写成可执行设计 + 预算付得起）')
{
  const ws = mkdtempSync(join(tmpdir(), 'cf-action-'))
  try {
    mkdirSync(join(ws, 'research'), { recursive: true })
    const state = join(ws, 'research', 'action-state.json')
    const log = join(ws, 'research', 'action-construction.jsonl')
    const ok = () => SIG.judgeSignal(SIG.buildSignalContext(ws), 'action-construction').satisfied
    const record = (feasible, cost) =>
      JSON.stringify({
        at: new Date().toISOString(),
        level: 'L3',
        answer: null,
        design: { action_type: 'component_scan', target: 1, arms: [0, 1, 2, 3, 4, 5], n: 11 },
        ig_per_cost: 0.1388,
        bound_share: 0.968,
        compliant: feasible ? 0.968 : 0,
        feasible,
        cost,
        budget: 8,
        guess_rate: 0,
        pointer_gap: 0.0491,
        resolution_gap: 0,
      })

    assert(ok() === false, '没有动作状态 → 不满足')

    writeFileSync(
      state,
      JSON.stringify({
        question: 'q',
        method: 'm',
        partial_results: 'p',
        mechanisms: ['a', 'b', 'c', 'd', 'e', 'f'],
        arms: ['a', 'b', 'c', 'd', 'e', 'f'],
        prior: [0.14, 0.23, 0.14, 0.23, 0.14, 0.14],
        budget: 8,
        truth: null,
      }),
    )
    assert(ok() === false, '有状态但还没有评测记录 → 不满足')

    writeFileSync(log, `${record(false, 8.45)}\n`)
    assert(ok() === false, '最近一次超出预算 → 不满足（正是论文报告的失效模式）')

    writeFileSync(log, `${record(false, 8.45)}\n${record(true, 7.6)}\n`)
    assert(ok() === true, '最近一次在预算内 → 满足')

    writeFileSync(log, `${record(true, 7.6)}\n${record(false, 8.45)}\n`)
    assert(ok() === false, '判断看**最近一次**：之后又写了付不起的设计 → 不满足')
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
}

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.log('Failures:', failures)
  process.exit(1)
}
