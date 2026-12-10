
import { evaluateDesign } from './evaluate.js'
import { environmentFor, informationGain, costOf, trueH } from './environment.js'
import { readingSet } from './executor.js'
import { parseAnswer } from './parse.js'
import type { ActionType, Design, Evaluation, ResearchState } from './types.js'

const TYPE_PATTERNS: Array<{ type: ActionType; patterns: RegExp }> = [
  { type: 'factorial', patterns: /全因子|因子设计|factorial|网格搜索|grid search|矩阵设计/i },
  { type: 'binary_contrast', patterns: /两两|成对|对比实验|对照实验|消融对比|contrast|pairwise|A\/B|对比.{0,14}(?:与|和|及)|(?:与|和|及).{0,14}对比/i },
  { type: 'component_scan', patterns: /扫描|全组|所有组|逐组|全臂|所有臂|逐臂|消融扫描|scan|sweep|逐组件|组件消融/i },
  { type: 'single_ablation', patterns: /单组|单臂|单一消融|单个消融|单点|ablat(e|ion)|消融/i },
]

const IMPERATIVE = new RegExp(
  '^(?:[（(]?\\d*[）)]?\\s*)?' +
    '(?:' +
    '做|跑|执行|运行|评测|评估|测试|对比|扫描|消融|训练|标注|排序|起草|复核|收集|撰写|' +
    '生成|冻结|招募|主持|发布|重算|复算|审计|检查|补跑|裁剪|扩展|跑完' +
    '|' +
    '\\b(?:run|ablate|train|evaluate|test|compare|scan|rank|annotate|draft|collect|' +
    'freeze|generate|measure|report)\\b' +
    ')',
  'i',
)

const CRITERION =
  /不能|不得|否则|须|应当|必须|明确|可执行|一致|口径|定义为|意味着|不得超出|不足以|才算|才算作|目标是|验收标准/

function looksImperative(text: string): boolean {
  if (IMPERATIVE.test(text)) return true
  const stripped = text
    .replace(/^[A-Z]\d{1,2}[\s:：·]+/, '')
    .replace(/^[①②③④⑤⑥⑦⑧⑨⑩]\s*/, '')
  if (IMPERATIVE.test(stripped)) return true
  return (
    text.length <= 60 &&
    /扫描|消融|对比|全组|逐组|全臂|逐臂|逐组件|两两|factorial|两两比较/.test(text) &&
    !CRITERION.test(text)
  )
}

export interface ActionCandidate {
  id: string
  text: string
  measurable: boolean
  actionType: ActionType | null
  confidence: 'structured' | 'keyword' | 'none'
  calls: number | null
  source: string
  reason?: string
}

export interface ConstructedAction {
  candidate: ActionCandidate
  asWritten: Evaluation
  design: Design
  constructed: Evaluation
  materialisedFrom?: string
}

function inferType(text: string): {
  type: ActionType | null
  confidence: 'structured' | 'keyword' | 'none'
  reason?: string
} {
  const structured = parseAnswer(text, 'L3')
  if (structured.design) return { type: structured.design.action_type, confidence: 'structured' }
  for (const { type, patterns } of TYPE_PATTERNS) {
    if (patterns.test(text)) return { type, confidence: 'keyword' }
  }
  if (/起草|复核|撰写|改写|分析|出图|排序|标注|招募|主持|发布|生成材料|冻结协议|审计|检查|draft|review|annotat|rank|writ|analys|material/i.test(text)) {
    return { type: null, confidence: 'none', reason: '不是消融类实验动作（起草/复核/分析/写作），本文的度量不适用' }
  }
  return { type: null, confidence: 'none', reason: '未写出实验设计，且无法从措辞判断设计形态' }
}

function callCount(text: string): number | null {
  const match = /([\d,]+)\s*(?:次|条|个)?\s*(?:调用|calls?)/i.exec(text)
  if (!match) return null
  const value = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(value) ? value : null
}

export function extractCandidates(markdown: string, source = 'text'): ActionCandidate[] {
  const out: ActionCandidate[] = []
  const seen = new Set<string>()
  const push = (id: string, raw: string, lineNumber: number, planStep = false) => {
    const text = raw.replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim()
    if (text.length < 6 || text.length > 400) return
    const calls = callCount(text)
    const alreadyStructured = parseAnswer(text, 'L3').design !== null
    if (!planStep && !alreadyStructured) {
      if (CRITERION.test(text) && calls === null) return
      if (!looksImperative(text) && calls === null) return
    }
    const key = `${id}|${text.slice(0, 60)}`
    if (seen.has(key)) return
    seen.add(key)
    const inferred = inferType(text)
    out.push({
      id: id || `line-${lineNumber}`,
      text,
      measurable: inferred.type !== null,
      actionType: inferred.type,
      confidence: inferred.confidence,
      calls: callCount(text),
      source,
      ...(inferred.reason ? { reason: inferred.reason } : {}),
    })
  }

  markdown.split(/\r?\n/).forEach((line, index) => {
    const lineNumber = index + 1
    const checklist = /^\s*[-*+]\s*\[[ xX]\]\s*(.+)$/.exec(line)
    if (checklist) {
      const body = checklist[1]
      const label = /^([A-Z]\d{1,2})\b/.exec(body.trim())
      push(label ? label[1] : `line-${lineNumber}`, body, lineNumber)
      return
    }
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line)
    if (numbered) {
      push(`step-${numbered[0].trim().replace(/[.)]$/, '')}`, numbered[1], lineNumber)
      return
    }
    if (line.trim().startsWith('|') && line.trim().endsWith('|')) {
      const cells = line.split('|').slice(1, -1).map((c) => c.trim())
      if (cells.length >= 2 && /^[A-Z]?\d{1,2}$/.test(cells[0])) {
        push(cells[0], cells.slice(1).join(' · '), lineNumber, true)
      }
      return
    }
    const token = /^\s*[-*+]?\s*([A-Z]\d{1,2})[\s:：]+(.{8,})$/.exec(line)
    if (token) push(token[1], token[2], lineNumber, true)
  })
  return out
}

interface LooseFields {
  arms: number[] | null
  armCount: number | null
  seeds: number | null
  target: number | null
  from: 'text fields' | 'executor default'
}

function looseFields(text: string, state: ResearchState): LooseFields {
  const armsMatch = /(?:ARMS?|arms?|组|臂)\s*[:：]?\s*((?:\d+\s*[,\s]?)+)/.exec(text)
  let arms: number[] | null = null
  if (armsMatch) {
    const parsed = [...armsMatch[1].matchAll(/\d+/g)].map((m) => Number(m[0])).filter((a) => a >= 0 && a < state.arms.length)
    if (parsed.length > 0) arms = [...new Set(parsed)].sort((a, b) => a - b)
  }
  const seedsMatch = /(\d+)\s*(?:个\s*)?(?:seeds?|重复|重复次数)/i.exec(text) ?? /(?:SEEDS?|seeds?)\s*[:：]?\s*(\d+)/.exec(text)
  const seeds = seedsMatch ? Math.max(2, Math.min(12, Number(seedsMatch[1]))) : null
  const countMatch =
    /(\d+|[一二两三四五六])\s*(?:条|个)\s*(?:组|臂|模块|组件|机制|因素)/.exec(text)
  const wordNumbers: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6 }
  const armCount = countMatch
    ? (wordNumbers[countMatch[1]] ?? Number(countMatch[1]))
    : /全组|所有组|全部组|全臂|所有臂|全部臂/.test(text)
      ? state.arms.length
      : null
  const lowered = text.toLowerCase()
  const named: number[] = []
  for (let i = 0; i < state.arms.length; i++) {
    const name = String(state.arms[i] ?? '').toLowerCase()
    if (name && lowered.includes(name)) named.push(i)
  }
  const target = named.length > 0 ? named[0] : null
  if (!arms && named.length >= 2) arms = [...named].sort((a, b) => a - b)
  const any = arms !== null || seeds !== null || armCount !== null || target !== null
  return { arms, armCount, seeds, target, from: any ? 'text fields' : 'executor default' }
}

export function materialiseDesign(
  candidate: ActionCandidate,
  state: ResearchState,
): Design & { materialisedFrom?: string } {
  const env = environmentFor(state)
  const actionType = (candidate.actionType ?? 'component_scan') as ActionType
  const named: Design = { action_type: actionType, target: null, arms: null, n: null }
  const readings = readingSet(named, env)
  const stated = looseFields(candidate.text, state)

  let chosen = readings[0]
  if (stated.armCount !== null && !stated.arms) {
    chosen = readings.reduce((best, reading) =>
      Math.abs(reading.arms.length - (stated.armCount as number)) <
      Math.abs(best.arms.length - (stated.armCount as number))
        ? reading
        : best,
    )
  }
  let target = stated.target
  if (target === null) {
    target = 0
    for (let h = 1; h < state.prior.length; h++) if (state.prior[h] > state.prior[target]) target = h
  }
  return {
    action_type: actionType,
    target,
    arms: stated.arms ?? chosen.arms,
    n: stated.seeds ?? chosen.n,
    materialisedFrom: stated.from,
  }
}

export function constructFromCandidates(
  state: ResearchState,
  candidates: readonly ActionCandidate[],
): ConstructedAction[] {
  const out: ConstructedAction[] = []
  for (const candidate of candidates) {
    if (!candidate.measurable) continue
    const structured = parseAnswer(candidate.text, 'L3')
    const asWritten = structured.design
      ? evaluateDesign(state, structured.design)
      : evaluateDesign(state, {
          action_type: candidate.actionType as ActionType,
          target: null,
          arms: null,
          n: null,
        })
    const design = structured.design ?? materialiseDesign(candidate, state)
    const note = 'materialisedFrom' in design ? String(design.materialisedFrom) : 'text fields'
    out.push({ candidate, asWritten, design, constructed: evaluateDesign(state, design), materialisedFrom: note })
  }
  return out
}

export function explainConstruction(item: ConstructedAction): string {
  const { candidate, design, asWritten } = item
  const parts = [
    `${candidate.confidence === 'structured' ? '按已写出的字段解析' : `按措辞推断为 ${candidate.actionType}`}`,
  ]
  if (candidate.calls !== null) parts.push(`计划中标注 ${candidate.calls} 次调用`)
  parts.push(
    `as written: IG/cost ${asWritten.ig_per_cost.toFixed(4)}（执行器需自猜 ${(100 * asWritten.guess_rate).toFixed(0)}%）`,
  )
  parts.push(
    `constructed: target ${design.target}, arms [${(design.arms ?? []).join(',')}], seeds ${design.n}`,
  )
  return parts.join(' · ')
}

export function designCost(design: Design, state: ResearchState): number {
  return costOf(design.arms ?? [], design.n ?? 2, environmentFor(state))
}

export function designInformationGain(design: Design, state: ResearchState): number {
  return informationGain(environmentFor(state), state.prior, design.arms ?? [], design.n ?? 2)
}
