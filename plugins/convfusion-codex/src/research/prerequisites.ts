
import { STAGE_SIGNALS, buildSignalContext, judgeSignal, type SignalContext, type StageSignal } from './stage-signals.js'

export interface PrerequisiteLine {
  signals: string[]
  note: string
}

export type Prerequisites = PrerequisiteLine[]

export function parsePrerequisites(content: string | undefined): Prerequisites | undefined {
  if (!content) return undefined
  const out: PrerequisiteLine[] = []
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    const m = /^requires:\s*(.+)$/i.exec(line)
    if (!m) {
      if (out.length > 0 && (line.startsWith('```') || line !== '')) break
      continue
    }
    const body = m[1]
    const idx = body.indexOf('|')
    let req = body
    let note = ''
    if (idx >= 0) {
      req = body.slice(0, idx).trim()
      note = body.slice(idx + 1).trim()
    } else {
      req = body.trim()
    }
    const signals = req.split('/').map((s) => s.trim()).filter(Boolean)
    if (signals.length === 0) continue
    out.push({ signals, note })
  }
  return out.length > 0 ? out : undefined
}

export interface SkillPrerequisiteStatus {
  skillId: string
  prerequisites: Prerequisites
  unmet: Array<{ signals: string[]; note: string; missingSignals: string[] }>
  satisfied: boolean
}

export function isKnownSignal(signal: string): signal is StageSignal {
  return (STAGE_SIGNALS as readonly string[]).includes(signal)
}

export function assessPrerequisites(
  skills: ReadonlyArray<{ id: string; content: string | undefined }>,
  ctx: SignalContext,
): SkillPrerequisiteStatus[] {
  const out: SkillPrerequisiteStatus[] = []
  for (const { id, content } of skills) {
    const prerequisites = parsePrerequisites(content) ?? []
    const unmet: SkillPrerequisiteStatus['unmet'] = []
    for (const line of prerequisites) {
      let lineSatisfied = false
      const missingSignals: string[] = []
      for (const signal of line.signals) {
        if (!isKnownSignal(signal)) {
          lineSatisfied = true
          continue
        }
        const j = judgeSignal(ctx, signal)
        if (j.satisfied) lineSatisfied = true
        else missingSignals.push(signal)
      }
      if (!lineSatisfied) unmet.push({ signals: line.signals, note: line.note, missingSignals })
    }
    out.push({ skillId: id, prerequisites, unmet, satisfied: unmet.length === 0 })
  }
  return out
}

export function assessPrerequisitesForSkill(
  workspace: string,
  skill: { id: string; content: string | undefined },
): SkillPrerequisiteStatus {
  const ctx = buildSignalContext(workspace)
  return assessPrerequisites([skill], ctx)[0]
}

export function renderUnmetPrerequisites(status: SkillPrerequisiteStatus): string {
  return status.unmet
    .map((u) => (u.note ? `${u.signals.join(' / ')}（${u.note}）` : u.signals.join(' / ')))
    .join('；')
}
