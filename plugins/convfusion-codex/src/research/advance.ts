
import { loadProjectFile } from './project.js'
import { listPlanDocuments } from './plans.js'
import { listDecisions } from './claims.js'
import { assessResearchProcess, type ProcessAssessment } from './research-process.js'

export type AdvanceClarity = 'clear' | 'ambiguous' | 'blocked'

export interface AdvanceAssessment {
  clarity: AdvanceClarity
  basisCode: 'blockingQuestion' | 'stalled' | 'draftPlans' | 'processComplete' | 'stagePending'
  basisParams?: Record<string, string | number>
  basis: string
  nextStep?: string
  needsUserDecision?: string
  decisionCode?: 'stalled' | 'draftPlans' | 'processComplete'
}

export function findBlockingQuestion(questions: readonly string[] | undefined): string | undefined {
  for (const q of questions ?? []) {
    if (/\[blocking\]/i.test(q) || /（阻塞项）|\(阻塞项\)/.test(q)) return q
  }
  return undefined
}

export interface AdvanceInput {
  workspace: string
  staleRounds?: number
  staleThreshold?: number
  process?: ProcessAssessment
}

export const DEFAULT_STALE_THRESHOLD = 2

export function assessAdvance(input: AdvanceInput): AdvanceAssessment {
  const process = input.process ?? assessResearchProcess(input.workspace)
  const project = loadProjectFile(input.workspace)
  const staleThreshold = input.staleThreshold ?? DEFAULT_STALE_THRESHOLD
  const staleRounds = input.staleRounds ?? 0

  const blocking = findBlockingQuestion(project?.questions)
  if (blocking) {
    return {
      clarity: 'blocked',
      basisCode: 'blockingQuestion',
      basis: '研究问题中存在显式标记的阻塞项',
      needsUserDecision: blocking,
    }
  }

  if (staleRounds >= staleThreshold) {
    return {
      clarity: 'ambiguous',
      basisCode: 'stalled',
      basisParams: { rounds: staleRounds },
      basis: `连续 ${staleRounds} 轮没有形成新的可验证研究资产`,
      needsUserDecision:
        '当前推进方式没有产生资产。请确认：是继续这个方向，还是换一个方向／调整目标？',
      decisionCode: 'stalled',
    }
  }

  const drafts = listPlanDocuments(input.workspace).filter((p) => p.status === 'draft')
  if (drafts.length >= 2) {
    const decided = listDecisions(input.workspace).filter((d) => /^decided/i.test(d.status.trim()))
    if (decided.length === 0) {
      return {
        clarity: 'ambiguous',
        basisCode: 'draftPlans',
        basisParams: { count: drafts.length, plans: drafts.map((p) => p.id).join(', ') },
        basis: `存在 ${drafts.length} 个仍是 draft 的计划（${drafts.map((p) => p.id).join(', ')}）`,
        needsUserDecision:
          '多个计划都还是草稿、没有排序。请确认以哪一个为准，或说明取舍标准。',
        decisionCode: 'draftPlans',
      }
    }
  }

  if (!process.current) {
    return {
      clarity: 'ambiguous',
      basisCode: 'processComplete',
      basis: '科研过程各阶段均已有落地资产，没有结构性缺口',
      needsUserDecision: '接下来是继续深化、转向写作，还是开新的问题？请指定方向。',
      decisionCode: 'processComplete',
    }
  }

  const stage = process.current.stage
  return {
    clarity: 'clear',
    basisCode: 'stagePending',
    basisParams: { stage: stage.label, evidence: process.current.evidence },
    basis: `当前阶段「${stage.label}」尚未落地（${process.current.evidence}）`,
    nextStep: stage.produces,
  }
}


export interface AutoContinuePolicy {
  enabled: boolean
  maxRounds: number
}

export const DEFAULT_AUTO_CONTINUE: AutoContinuePolicy = { enabled: true, maxRounds: 3 }

export function shouldAutoContinue(
  assessment: AdvanceAssessment,
  policy: AutoContinuePolicy,
  roundsUsed: number,
): { go: boolean; reason: string } {
  if (!policy.enabled) return { go: false, reason: 'auto-continue disabled by settings' }
  if (assessment.clarity !== 'clear') {
    return { go: false, reason: `next step is ${assessment.clarity}: ${assessment.basis}` }
  }
  if (roundsUsed >= policy.maxRounds) {
    return { go: false, reason: `auto-continue budget exhausted (${roundsUsed}/${policy.maxRounds})` }
  }
  return { go: true, reason: assessment.basis }
}
