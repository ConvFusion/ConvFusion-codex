
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { listClaims } from './claims.js'
import { listDecisions } from './claims.js'
import { listEvidence } from './evidence.js'
import { listPlanDocuments } from './plans.js'
import { loadResearchState, buildResearchIndex } from './research-state.js'
import { assessResearchProcess } from './research-process.js'
import { assessAdvance, type AdvanceAssessment } from './advance.js'
import { MATURITY_DIMENSIONS, type MaturityDimension, type MaturityLevel } from './research-data.js'
import { listAllOutputs } from './output.js'
import {
  DEFAULT_PAPER_ID,
  PAPER_MATURITY_DIMENSIONS,
  type GapPriority,
  type PaperGapType,
  type PaperMaturityLevel,
} from './paper-data.js'
import { getActivePaperId, hasManuscript as hasManuscriptIn, listPapers } from './paper.js'
import { paperStatusSummary, readPaperMaturity, suggestPaperMaturity } from './paper-evolution.js'
import { detectPaperGaps, listPaperGaps, mergeDetectedGaps, paperTitle, prioritizeGaps } from './paper-gaps.js'

export const MATURITY_SCALE: Record<MaturityLevel, number> = {
  Unknown: 0,
  Weak: 0.25,
  Emerging: 0.5,
  Strong: 0.75,
  Established: 1,
}


export interface WorkCounts {
  sections: number
  sectionsWithContent: number
  claims: number
  claimsWithoutEvidence: number
  evidence: number
  evidenceUsedInManuscript: number
  gaps: number
  gapsHigh: number
  openProposals: number
}

export interface WorkProgress {
  id: string
  title: string
  short: string
  active: boolean
  status: string
  version: string
  overall: number
  maturitySource: 'recorded' | 'derived'
  maturity: Array<{ dimension: string; level: PaperMaturityLevel; scale: number }>
  counts: WorkCounts
  next?: { code: PaperGapType; priority: GapPriority; target?: string; skill?: string }
}

export function shortWorkTitle(title: string, id: string): string {
  const source = (title || id).trim()
  const head = source.split(/\s+[—–]\s+|:\s+/)[0]?.trim() || source
  const words = head.split(/\s+/).filter(Boolean)
  const brief = words.length > 2 ? words.slice(0, 2).join(' ') : head
  const chars = [...brief]
  return chars.length > 22 ? `${chars.slice(0, 22).join('')}…` : brief
}

export function captureWorkProgress(workspace: string): WorkProgress[] {
  const activeId = getActivePaperId(workspace)
  const out: WorkProgress[] = []

  for (const paper of listPapers(workspace)) {
    const summary = paperStatusSummary(workspace, paper.id)
    if (!summary) continue

    const title = paperTitle(paper)
    const recorded = readPaperMaturity(workspace, paper.id)
    const recordedKnown = PAPER_MATURITY_DIMENSIONS.some((d) => recorded[d].status !== 'Unknown')
    const maturity = recordedKnown ? recorded : suggestPaperMaturity(workspace, paper.id)
    const dimensions = PAPER_MATURITY_DIMENSIONS.map((d) => ({
      dimension: d as string,
      level: maturity[d].status,
      scale: MATURITY_SCALE[maturity[d].status],
    }))

    const open = prioritizeGaps(
      mergeDetectedGaps(listPaperGaps(workspace, paper.id), detectPaperGaps(workspace, paper.id)).gaps,
    ).filter((g) => !g.resolved)
    const top = open[0]
    const target = top?.relatedClaim ?? top?.relatedSection

    out.push({
      id: paper.id,
      title,
      short: shortWorkTitle(title, paper.id),
      active: paper.id === activeId,
      status: summary.status,
      version: summary.version,
      overall: dimensions.reduce((a, d) => a + d.scale, 0) / dimensions.length,
      maturitySource: recordedKnown ? 'recorded' : 'derived',
      maturity: dimensions,
      counts: {
        sections: summary.sections.total,
        sectionsWithContent: summary.sections.substantive,
        claims: summary.claims.total,
        claimsWithoutEvidence: summary.claims.withoutEvidence,
        evidence: summary.evidence.total,
        evidenceUsedInManuscript: summary.evidence.usedInManuscript,
        gaps: open.length,
        gapsHigh: open.filter((g) => g.priority === 'high').length,
        openProposals: summary.openProposals,
      },
      ...(top
        ? {
            next: {
              code: top.type,
              priority: top.priority,
              ...(target ? { target } : {}),
              ...(top.suggestedSkill ? { skill: top.suggestedSkill } : {}),
            },
          }
        : {}),
    })
  }
  return out
}


export interface WorkAggregateRow {
  id: string
  title: string
  short: string
  active: boolean
  overall: number
  maturitySource: 'recorded' | 'derived'
  counts: WorkCounts
}

export interface WorksAggregate {
  works: number
  totals: WorkCounts
  rows: WorkAggregateRow[]
}

function zeroWorkCounts(): WorkCounts {
  return {
    sections: 0,
    sectionsWithContent: 0,
    claims: 0,
    claimsWithoutEvidence: 0,
    evidence: 0,
    evidenceUsedInManuscript: 0,
    gaps: 0,
    gapsHigh: 0,
    openProposals: 0,
  }
}

export function sumWorkCounts(counts: WorkCounts[]): WorkCounts {
  const totals = zeroWorkCounts()
  for (const c of counts) {
    totals.sections += c.sections
    totals.sectionsWithContent += c.sectionsWithContent
    totals.claims += c.claims
    totals.claimsWithoutEvidence += c.claimsWithoutEvidence
    totals.evidence += c.evidence
    totals.evidenceUsedInManuscript += c.evidenceUsedInManuscript
    totals.gaps += c.gaps
    totals.gapsHigh += c.gapsHigh
    totals.openProposals += c.openProposals
  }
  return totals
}

export function sharedEvidenceCount(works: WorkProgress[]): number {
  return works.reduce((max, w) => Math.max(max, w.counts.evidence), 0)
}

export function aggregateWorks(works: WorkProgress[]): WorksAggregate | null {
  if (!Array.isArray(works) || works.length < 2) return null
  const totals = sumWorkCounts(works.map((w) => w.counts))
  totals.evidence = sharedEvidenceCount(works)
  return {
    works: works.length,
    totals,
    rows: works.map((w) => ({
      id: w.id,
      title: w.title,
      short: w.short,
      active: w.active,
      overall: w.overall,
      maturitySource: w.maturitySource,
      counts: { ...w.counts },
    })),
  }
}

export interface ProgressSnapshot {
  works: WorkProgress[]
  advance: AdvanceAssessment
  stateVersion: string
  maturity: Record<MaturityDimension, MaturityLevel>
  counts: {
    evidence: number
    evidenceSettled: number
    evidenceWithArtifact: number
    claims: number
    claimsSupported: number
    decisions: number
    plans: number
    plansReady: number
    openQuestions: number
    outputs: number
    paperPresent: boolean
  }
  stage: { id: string; label: string } | null
}

export function captureProgress(
  workspace: string,
  skillContent?: (id: string) => string | undefined,
  advanceOptions: { staleRounds?: number; staleThreshold?: number } = {},
): ProgressSnapshot {
  const state = loadResearchState(workspace)
  const evidence = listEvidence(workspace)
  const claims = listClaims(workspace)
  const decisions = listDecisions(workspace)
  const plans = listPlanDocuments(workspace)
  const index = buildResearchIndex(workspace)
  const process = assessResearchProcess(workspace, { ...(skillContent ? { skillContent } : {}) })

  const maturity = { ...(state?.maturity ?? {}) } as Record<MaturityDimension, MaturityLevel>
  for (const d of MATURITY_DIMENSIONS) maturity[d] = maturity[d] ?? 'Unknown'

  const advance = assessAdvance({
    workspace,
    ...(advanceOptions.staleRounds !== undefined ? { staleRounds: advanceOptions.staleRounds } : {}),
    ...(advanceOptions.staleThreshold !== undefined ? { staleThreshold: advanceOptions.staleThreshold } : {}),
    process,
  })

  return {
    advance,
    stateVersion: state?.version ?? '—',
    maturity,
    works: captureWorkProgress(workspace),
    counts: {
      evidence: evidence.length,
      evidenceSettled: evidence.filter((e) => e.status === 'supported' || e.status === 'verified').length,
      evidenceWithArtifact: evidence.filter((e) => e.provenance.rawArtifacts.length > 0).length,
      claims: claims.length,
      claimsSupported: claims.filter((c) => c.evidence.length > 0).length,
      decisions: decisions.length,
      plans: plans.length,
      plansReady: plans.filter((p) => p.status === 'ready' || p.status === 'refined').length,
      openQuestions: index.openQuestions.length,
      outputs: listAllOutputs(workspace).length,
      paperPresent: hasManuscriptIn(workspace),
    },
    stage: process.current ? { id: process.current.stage.id, label: process.current.stage.label } : null,
  }
}


export interface ProgressChange {
  kind: string
  text: string
}

export interface ProgressDiff {
  before: ProgressSnapshot
  after: ProgressSnapshot
  overallBefore: number
  overallAfter: number
  maturityChanges: Array<{ dimension: MaturityDimension; from: MaturityLevel; to: MaturityLevel }>
  countChanges: Array<{ key: keyof ProgressSnapshot['counts']; from: number; to: number }>
  changed: boolean
}

function meanScale(m: Record<MaturityDimension, MaturityLevel>): number {
  const values = MATURITY_DIMENSIONS.map((d) => MATURITY_SCALE[m[d]])
  if (values.length === 0) return 0
  return values.reduce((a, b) => a + b, 0) / values.length
}

export function diffProgress(before: ProgressSnapshot, after: ProgressSnapshot): ProgressDiff {
  const maturityChanges = MATURITY_DIMENSIONS.filter((d) => before.maturity[d] !== after.maturity[d]).map((d) => ({
    dimension: d,
    from: before.maturity[d],
    to: after.maturity[d],
  }))

  const keys = Object.keys(after.counts) as Array<keyof ProgressSnapshot['counts']>
  const countChanges = keys
    .filter((k) => before.counts[k] !== after.counts[k])
    .map((k) => ({ key: k, from: before.counts[k] as number, to: after.counts[k] as number }))

  return {
    before,
    after,
    overallBefore: meanScale(before.maturity),
    overallAfter: meanScale(after.maturity),
    maturityChanges,
    countChanges,
    changed: maturityChanges.length > 0 || countChanges.length > 0,
  }
}


const BAR_WIDTH = 20

export function renderBar(scale: number, width = BAR_WIDTH): string {
  const filled = Math.round(Math.max(0, Math.min(1, scale)) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

const COUNT_LABEL: Record<string, string> = {
  evidence: '证据',
  evidenceSettled: '已确认证据',
  evidenceWithArtifact: '带原始产物的证据',
  claims: '主张',
  claimsSupported: '有支撑证据的主张',
  decisions: '决策',
  plans: '计划',
  plansReady: '可执行计划',
  openQuestions: '开放问题',
  outputs: '成果',
  paperPresent: '论文正文',
}

function pct(scale: number): string {
  return `${Math.round(scale * 100)}%`
}

function delta(before: number, after: number): string {
  if (after > before) return `↑ +${after - before}`
  if (after < before) return `↓ ${after - before}`
  return '—'
}

export function renderProgressNotice(
  diff: ProgressDiff,
  advance?: AdvanceAssessment,
): { summary: string; text: string } {
  const ovBefore = diff.overallBefore
  const ovAfter = diff.overallAfter
  const ovDelta = Math.round((ovAfter - ovBefore) * 100)

  const moved = diff.countChanges.length
  const summary =
    `📊 研究进展 · 成熟度折算 ${pct(ovBefore)} → ${pct(ovAfter)}` +
    (ovDelta !== 0 ? ` (${ovDelta > 0 ? '+' : ''}${ovDelta})` : '') +
    (moved > 0 ? ` · ${moved} 项资产变化` : ' · 本轮无资产变化') +
    (advance ? (advance.clarity === 'clear' ? ' · 可继续' : ' · 待你定') : '')

  const lines: string[] = []
  lines.push('## 📊 本轮研究进展')
  lines.push('')
  lines.push(
    `**成熟度（等级折算，非测量值）**  ${pct(ovBefore)} → ${pct(ovAfter)}` +
      (ovDelta !== 0 ? `  ${ovDelta > 0 ? '↑' : '↓'}${Math.abs(ovDelta)}%` : '  —'),
  )
  lines.push('')
  for (const d of MATURITY_DIMENSIONS) {
    const level = diff.after.maturity[d]
    lines.push(`\`${d.padEnd(15)}\` ${renderBar(MATURITY_SCALE[level])}  ${level}`)
  }
  lines.push('')

  lines.push('**本轮变化**')
  lines.push('')
  if (!diff.changed) {
    lines.push('- 本轮没有形成新的可验证研究资产（讨论/澄清不产生资产，这是正常的）。')
  } else {
    for (const m of diff.maturityChanges) {
      lines.push(`- 成熟度 ${m.dimension}：${m.from} → ${m.to}`)
    }
    for (const c of diff.countChanges) {
      const label = COUNT_LABEL[c.key] ?? c.key
      const sign = c.to > c.from ? '+' : ''
      lines.push(`- ${label}：${c.from} → ${c.to}（${sign}${c.to - c.from}）`)
    }
  }
  lines.push('')

  lines.push('**当前缺口**')
  lines.push('')
  if (diff.after.stage) {
    lines.push(`- 科研过程当前阶段：**${diff.after.stage.label}**（尚未落地）`)
  } else {
    lines.push('- 科研过程各阶段均已有落地资产')
  }
  const unsupported = diff.after.counts.claims - diff.after.counts.claimsSupported
  if (unsupported > 0) lines.push(`- ${unsupported} 条主张尚缺支撑证据`)
  const noArtifact = diff.after.counts.evidence - diff.after.counts.evidenceWithArtifact
  if (noArtifact > 0) lines.push(`- ${noArtifact} 条证据缺原始产物引用（provenance 不完整）`)
  if (diff.after.counts.openQuestions > 0) lines.push(`- ${diff.after.counts.openQuestions} 个开放问题待解`)
  lines.push('')
  if (advance) {
    lines.push('**推进判定**')
    lines.push('')
    const label =
      advance.clarity === 'clear'
        ? '方向明确 → 可直接推进'
        : advance.clarity === 'ambiguous'
          ? '需要你选一个方向'
          : '等你拍板（阻塞）'
    lines.push(`- ${label}（依据：${advance.basis}）`)
    if (advance.nextStep) lines.push(`- 下一步：${advance.nextStep}`)
    if (advance.needsUserDecision) lines.push(`- 待你决定：${advance.needsUserDecision}`)
    lines.push('')
  }
  lines.push('> 以上是 Research State 暴露出的研究需求，**不是**必须执行的下一步。你可以接受，也可以继续自由对话。')
  lines.push('')

  return { summary: summary.slice(0, 120), text: lines.join('\n') }
}

export function countLabel(key: string): string {
  return COUNT_LABEL[key] ?? key
}

export function researchGaps(snapshot: ProgressSnapshot): string[] {
  const out: string[] = []
  out.push(
    snapshot.stage
      ? `科研过程当前阶段：${snapshot.stage.label}（尚未落地）`
      : '科研过程各阶段均已有落地资产',
  )
  const unsupported = snapshot.counts.claims - snapshot.counts.claimsSupported
  if (unsupported > 0) out.push(`${unsupported} 条主张尚缺支撑证据`)
  const noArtifact = snapshot.counts.evidence - snapshot.counts.evidenceWithArtifact
  if (noArtifact > 0) out.push(`${noArtifact} 条证据缺原始产物引用（provenance 不完整）`)
  if (snapshot.counts.openQuestions > 0) out.push(`${snapshot.counts.openQuestions} 个开放问题待解`)
  return out
}

export type ProgressGap =
  | { code: 'stagePending'; stage: { id: string; label: string } }
  | { code: 'processComplete' }
  | { code: 'unsupportedClaims'; count: number }
  | { code: 'missingArtifacts'; count: number }
  | { code: 'openQuestions'; count: number }

export function progressGapData(snapshot: ProgressSnapshot): ProgressGap[] {
  const out: ProgressGap[] = []
  if (snapshot.stage) out.push({ code: 'stagePending', stage: snapshot.stage })
  else out.push({ code: 'processComplete' })
  const unsupported = snapshot.counts.claims - snapshot.counts.claimsSupported
  if (unsupported > 0) out.push({ code: 'unsupportedClaims', count: unsupported })
  const noArtifact = snapshot.counts.evidence - snapshot.counts.evidenceWithArtifact
  if (noArtifact > 0) out.push({ code: 'missingArtifacts', count: noArtifact })
  if (snapshot.counts.openQuestions > 0) {
    out.push({ code: 'openQuestions', count: snapshot.counts.openQuestions })
  }
  return out
}


export interface TurnProgressReport {
  at: string
  turn: number
  summary: string
  overall: { before: number; after: number }
  progress: {
    dimensions: Array<{ dimension: string; level: MaturityLevel; scale: number }>
    stage: { id: string; label: string } | null
  }
  changes: {
    changed: boolean
    maturity: Array<{ dimension: string; from: MaturityLevel; to: MaturityLevel }>
    counts: Array<{ key: string; from: number; to: number }>
  }
  need: {
    gaps: ProgressGap[]
    clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
    basis: string
    basisCode?: string
    basisParams?: Record<string, string | number>
    nextStep?: string
    needsUserDecision?: string
    decisionCode?: string
  }
  moved: boolean
}

export function buildTurnReport(
  diff: ProgressDiff,
  turn: number,
  advance?: AdvanceAssessment,
  at: Date = new Date(),
): TurnProgressReport {
  const moved = diff.changed
  const ovDelta = Math.round((diff.overallAfter - diff.overallBefore) * 100)
  const summary =
    `研究进展 · 成熟度折算 ${pct(diff.overallBefore)} → ${pct(diff.overallAfter)}` +
    (ovDelta !== 0 ? ` (${ovDelta > 0 ? '+' : ''}${ovDelta})` : '') +
    (diff.countChanges.length > 0 ? ` · ${diff.countChanges.length} 项资产变化` : ' · 本轮无资产变化') +
    (advance ? (advance.clarity === 'clear' ? ' · 可继续' : ' · 待你定') : '')

  return {
    at: at.toISOString(),
    turn,
    summary,
    overall: { before: diff.overallBefore, after: diff.overallAfter },
    progress: {
      dimensions: MATURITY_DIMENSIONS.map((d) => ({
        dimension: d,
        level: diff.after.maturity[d],
        scale: MATURITY_SCALE[diff.after.maturity[d]],
      })),
      stage: diff.after.stage,
    },
    changes: {
      changed: moved,
      maturity: diff.maturityChanges.map((m) => ({ dimension: m.dimension, from: m.from, to: m.to })),
      counts: diff.countChanges.map((c) => ({
        key: String(c.key),
        from: c.from,
        to: c.to,
      })),
    },
    need: {
      gaps: progressGapData(diff.after),
      clarity: advance?.clarity ?? 'unknown',
      basis: advance?.basis ?? '',
      ...(advance?.basisCode ? { basisCode: advance.basisCode } : {}),
      ...(advance?.basisParams ? { basisParams: advance.basisParams } : {}),
      ...(advance?.nextStep ? { nextStep: advance.nextStep } : {}),
      ...(advance?.needsUserDecision ? { needsUserDecision: advance.needsUserDecision } : {}),
      ...(advance?.decisionCode ? { decisionCode: advance.decisionCode } : {}),
    },
    moved,
  }
}


export interface ProgressCountRow {
  key: string
  value: number
  detail?: { code: 'settled' | 'supported' | 'ready'; count: number }
}

export interface WorkspaceProgress {
  at: string
  stateVersion: string
  overall: number
  works: WorkProgress[]
  aggregate?: WorksAggregate
  progress: {
    dimensions: Array<{ dimension: string; level: MaturityLevel; scale: number }>
    stage: { id: string; label: string } | null
  }
  counts: ProgressCountRow[]
  paper: boolean
  need: {
    gaps: ProgressGap[]
    clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
    basis: string
    basisCode?: string
    basisParams?: Record<string, string | number>
    nextStep?: string
    needsUserDecision?: string
    decisionCode?: string
  }
}

export function progressCountRows(snapshot: ProgressSnapshot): ProgressCountRow[] {
  const c = snapshot.counts
  return [
    { key: 'evidence', value: c.evidence, detail: { code: 'settled', count: c.evidenceSettled } },
    { key: 'claims', value: c.claims, detail: { code: 'supported', count: c.claimsSupported } },
    { key: 'decisions', value: c.decisions },
    { key: 'plans', value: c.plans, detail: { code: 'ready', count: c.plansReady } },
    { key: 'openQuestions', value: c.openQuestions },
    { key: 'outputs', value: c.outputs },
  ]
}

export function buildWorkspaceProgress(snapshot: ProgressSnapshot, at: Date = new Date()): WorkspaceProgress {
  const advance = snapshot.advance
  const works = snapshot.works ?? []
  const aggregate = aggregateWorks(works)
  return {
    at: at.toISOString(),
    stateVersion: snapshot.stateVersion,
    overall: meanScale(snapshot.maturity),
    works,
    ...(aggregate ? { aggregate } : {}),
    progress: {
      dimensions: MATURITY_DIMENSIONS.map((d) => ({
        dimension: d,
        level: snapshot.maturity[d],
        scale: MATURITY_SCALE[snapshot.maturity[d]],
      })),
      stage: snapshot.stage,
    },
    counts: progressCountRows(snapshot),
    paper: snapshot.counts.paperPresent,
    need: {
      gaps: progressGapData(snapshot),
      clarity: advance?.clarity ?? 'unknown',
      basis: advance?.basis ?? '',
      ...(advance?.basisCode ? { basisCode: advance.basisCode } : {}),
      ...(advance?.basisParams ? { basisParams: advance.basisParams } : {}),
      ...(advance?.nextStep ? { nextStep: advance.nextStep } : {}),
      ...(advance?.needsUserDecision ? { needsUserDecision: advance.needsUserDecision } : {}),
      ...(advance?.decisionCode ? { decisionCode: advance.decisionCode } : {}),
    },
  }
}

export function renderProgressLine(snapshot: ProgressSnapshot): string {
  const overall = meanScale(snapshot.maturity)
  const c = snapshot.counts
  return (
    `进度（等级折算）：${pct(overall)} · ` +
    `证据 ${c.evidenceSettled}/${c.evidence} 已确认 · ` +
    `主张 ${c.claimsSupported}/${c.claims} 有支撑 · ` +
    `计划 ${c.plans} · 决策 ${c.decisions}` +
    (snapshot.stage ? ` · 当前阶段：${snapshot.stage.label}` : '')
  )
}
