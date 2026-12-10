
import { STAGE_SIGNALS, buildSignalContext, judgeSignal, type StageSignal } from './stage-signals.js'
import { STATE_DIMENSIONS, type StateDimension } from './research-data.js'

export { STAGE_SIGNALS, buildSignalContext, judgeSignal, type StageSignal } from './stage-signals.js'

export interface ResearchStage {
  id: string
  label: string
  category: string
  signal?: StageSignal
  produces: string
  state?: readonly StateDimension[]
}

export const DEFAULT_STAGES: readonly ResearchStage[] = [
  { id: 'topics', label: '提出话题', category: 'research-understanding', signal: 'topic-proposed', produces: '研究话题（`research/topics.md`）', state: ['Problem'] },
  { id: 'literature', label: '文献调研', category: 'literature', signal: 'literature-evidence', produces: '实际检索到的文献证据（`research/evidence/`）', state: ['Literature', 'Current Knowledge'] },
  { id: 'innovation', label: '创新假设', category: 'innovation', signal: 'claims', produces: '已确定的研究问题与主题、可检验的假设与主张（`project.md` / `research/claims/`）', state: ['Innovation', 'Hypotheses'] },
  { id: 'planning', label: '计划管理', category: 'research-planning', signal: 'method-plan', produces: '可执行的研究计划与方法设计（`research/plans/`）', state: ['Method'] },
  { id: 'resource', label: '资源评估', category: 'resource-estimation', signal: 'resource-estimate', produces: '资源需求、成本与可行性估计（`research/plans/`）' },
  { id: 'decision', label: '研究决策', category: 'research-decision', signal: 'decisions', produces: '已记录理由的研究决策（`research/decisions/`）', state: ['Decisions'] },
  { id: 'experiment', label: '实验验证', category: 'experiment', signal: 'experiments', produces: '实验产物与经确认的结果证据（`experiments/<name>/results/`）', state: ['Experiments', 'Evidence'] },
  { id: 'writing', label: '论文写作', category: 'academic-writing', signal: 'manuscript', produces: '论文正文（`papers/<id>/paper.md`）' },
]

export const PROCESS_SKILL_ID = 'research-process'

function parseStateDimensions(field: string | undefined): StateDimension[] {
  const raw = (field ?? '').trim()
  if (!raw) return []
  const body = /^state\s*[:=]\s*(.*)$/i.exec(raw)?.[1] ?? raw
  const out: StateDimension[] = []
  for (const piece of body.split(/[,，;；]/).map((x) => x.trim())) {
    if (!piece) continue
    const hit = STATE_DIMENSIONS.find((d) => d.toLowerCase() === piece.toLowerCase())
    if (hit && !out.includes(hit)) out.push(hit)
  }
  return out
}

export function parseStages(content: string | undefined): ResearchStage[] | undefined {
  if (!content) return undefined
  const stages: ResearchStage[] = []
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    const m = /^stage:\s*(.+)$/i.exec(line)
    if (!m) {
      if (stages.length > 0 && line !== '' && !line.startsWith('```')) break
      continue
    }
    const parts = m[1].split('|').map((x) => x.trim())
    const [id, label, category, signal, produces, stateField] = parts
    if (!id || !label || !category) continue
    const known = (STAGE_SIGNALS as readonly string[]).includes(signal ?? '')
    const state = parseStateDimensions(stateField)
    stages.push({
      id,
      label,
      category: category.split('/')[0] ?? category,
      ...(known ? { signal: signal as StageSignal } : {}),
      produces: produces || `${label} 阶段的产出`,
      ...(state.length > 0 ? { state } : {}),
    })
  }
  return stages.length > 0 ? stages : undefined
}

export interface StageStatus {
  stage: ResearchStage
  satisfied: boolean
  evidence: string
}

export interface ProcessAssessment {
  stages: StageStatus[]
  current?: StageStatus
  missing: StageStatus[]
}

export function assessResearchProcess(
  workspace: string,
  options: { skillContent?: (id: string) => string | undefined } = {},
): ProcessAssessment {
  const stages = parseStages(options.skillContent?.(PROCESS_SKILL_ID)) ?? [...DEFAULT_STAGES]
  return assessWithStages(workspace, stages)
}

export function assessWithStages(workspace: string, stages: readonly ResearchStage[]): ProcessAssessment {
  const ctx = buildSignalContext(workspace)

  const statuses: StageStatus[] = stages.map((stage) => {
    const { satisfied, evidence: basis } = judgeSignal(ctx, stage.signal)
    return { stage, satisfied, evidence: basis }
  })

  const missing = statuses.filter((s) => !s.satisfied)
  return { stages: statuses, current: missing[0], missing }
}
