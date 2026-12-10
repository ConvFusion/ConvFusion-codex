
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Context } from '@deepseek-ai/cordis'
import { CONVFUSION_MESSAGE_SOURCE, CONVFUSION_PRODUCER } from './message-source.js'
import {
  buildTurnReport,
  captureProgress,
  diffProgress,
  type ProgressSnapshot,
  type TurnProgressReport,
} from './progress.js'
import { DEFAULT_AUTO_CONTINUE, shouldAutoContinue, type AutoContinuePolicy } from './advance.js'
import { isResearchWorkspace, researchWorkspaceOf } from './workspace.js'
import { resolveSessionWorkspace } from './session-workspace.js'

export const PROGRESS_PLUGIN = CONVFUSION_PRODUCER

interface TurnPayload {
  agent?: { id?: unknown; session?: { id?: unknown } }
  turn?: number
}

function sessionIdOf(p: TurnPayload): string | undefined {
  const id = p.agent?.id ?? p.agent?.session?.id
  return id == null ? undefined : String(id)
}

const latestReports = new Map<string, TurnProgressReport>()
const LATEST_REPORTS_MAX = 64

export function rememberTurnReport(sessionId: string | undefined, report: TurnProgressReport): void {
  if (!sessionId) return
  latestReports.delete(sessionId)
  latestReports.set(sessionId, report)
  for (const key of [...latestReports.keys()]) {
    if (latestReports.size <= LATEST_REPORTS_MAX) break
    latestReports.delete(key)
  }
}

export function latestTurnReport(sessionId: string | undefined): TurnProgressReport | undefined {
  return sessionId ? latestReports.get(sessionId) : undefined
}

export function mountProgressBridge(
  ctx: Context,
  resolveWorkspace: () => string,
  skillContent?: (id: string) => string | undefined,
  policy: AutoContinuePolicy = DEFAULT_AUTO_CONTINUE,
): () => void {
  const baseline = new Map<number, ProgressSnapshot>()
  let staleRounds = 0
  let autoRounds = 0
  let userIntervened = false

  const workspaceOfEvent = (p: TurnPayload): string => {
    const sid = sessionIdOf(p)
    const sessionWs = sid ? resolveSessionWorkspace(ctx, sid) : undefined
    if (sessionWs) return researchWorkspaceOf(sessionWs)
    return resolveWorkspace()
  }

  ctx.on('agent/inbox/inserted', (payload: unknown) => {
    try {
      const p = payload as { message?: { source?: { kind?: string; plugin?: string } } }
      const src = p.message?.source
      if (src?.kind === 'user') userIntervened = true
    } catch {
    }
  })

  const onPreStep = (payload: unknown, next: () => unknown): unknown => {
    try {
      const p = payload as TurnPayload
      const ws = workspaceOfEvent(p)
      if (!isResearchWorkspace(ws)) return next()
      const turn = typeof p.turn === 'number' ? p.turn : -1
      if (turn >= 0 && !baseline.has(turn)) {
        baseline.set(turn, captureProgress(ws, skillContent))
        for (const key of [...baseline.keys()]) if (key < turn - 4) baseline.delete(key)
      }
    } catch {
    }
    return next()
  }

  const onTurnStopping = (payload: unknown): void => {
    try {
      const p = payload as TurnPayload
      const turn = typeof p.turn === 'number' ? p.turn : -1
      const ws = workspaceOfEvent(p)
      if (!isResearchWorkspace(ws)) return
      const after = captureProgress(ws, skillContent)

      const before = baseline.get(turn) ?? after
      baseline.delete(turn)

      const grew =
        after.counts.evidence > before.counts.evidence ||
        after.counts.claims > before.counts.claims ||
        after.counts.decisions > before.counts.decisions ||
        after.counts.plans > before.counts.plans ||
        after.counts.outputs > before.counts.outputs ||
        after.counts.paperPresent !== before.counts.paperPresent
      staleRounds = grew ? 0 : staleRounds + 1
      if (grew) autoRounds = 0

      const diff = diffProgress(before, after)
      rememberTurnReport(sessionIdOf(p), buildTurnReport(diff, turn, after.advance))

      const gate = shouldAutoContinue(after.advance, policy, autoRounds)
      if (gate.go && !userIntervened) {
        autoRounds += 1
        ctx.logger?.info(
          `[convfusion] 自动推进 ${autoRounds}/${policy.maxRounds}：${gate.reason}`,
        )
        const agent = p.agent as unknown as { followup?: (m: unknown) => void } | undefined
        agent?.followup?.(
          createUserMessage({
            content: [
              {
                type: 'text',
                text:
                  `继续推进这项研究（第 ${autoRounds} 轮自动推进，最多 ${policy.maxRounds} 轮）。\n\n` +
                  `当前科研过程阶段：**${after.stage?.label ?? '（无）'}** —— ${
                    after.advance.nextStep ?? after.advance.basis
                  }\n\n` +
                  '按需要读工作区与能力库，自行判断该做什么；需要真正执行时先写 `plans/*.md`。' +
                  '若发现存在多个势均力敌、必须由人取舍的方向，**停下来告诉用户**，不要替用户决定。',
              },
            ],
            source: { ...CONVFUSION_MESSAGE_SOURCE },
          }),
        )
      } else if (!gate.go && after.advance.clarity !== 'clear') {
        ctx.logger?.info(`[convfusion] 停止自动推进，等待用户：${gate.reason}`)
      }
    } catch (e) {
      ctx.logger?.warn(`[convfusion] 研究进展展示失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }

  ctx.on('agent/pre-step', onPreStep as never)
  ctx.on('agent/turn-stopping', onTurnStopping as never)

  return () => {
    baseline.clear()
    staleRounds = 0
    autoRounds = 0
  }
}
