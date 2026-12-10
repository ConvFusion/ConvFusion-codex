
import type { Context } from '@deepseek-ai/cordis'

export type ResearchActivityKind =
  | 'turn-started'
  | 'turn-stopping'
  | 'step-started'
  | 'model-request'
  | 'model-stream'
  | 'model-error'
  | 'agent-status'
  | 'agent-error'

export interface ResearchActivity {
  kind: ResearchActivityKind
  at: string
  sessionId?: string
  turn?: number
  step?: number
  detail?: string
}

export interface EventBridgeOptions {
  capacity?: number
  recordStreamFrames?: boolean
}

export interface ResearchEventBridge {
  recent(limit?: number): ResearchActivity[]
  forSession(sessionId: string, limit?: number): ResearchActivity[]
  counts(): Record<string, number>
  clear(): void
}

export function mountEventBridge(
  ctx: Context,
  options: EventBridgeOptions = {},
): { bridge: ResearchEventBridge; dispose: () => void } {
  const capacity = options.capacity && options.capacity > 0 ? options.capacity : 200
  const buffer: ResearchActivity[] = []
  const counts: Record<string, number> = {}

  const push = (a: ResearchActivity): void => {
    counts[a.kind] = (counts[a.kind] ?? 0) + 1
    buffer.push(a)
    if (buffer.length > capacity) buffer.splice(0, buffer.length - capacity)
  }

  const now = (): string => new Date().toISOString()

  type LoosePayload = {
    agent?: { session?: { id?: unknown } }
    turn?: number
    step?: number
    status?: string
    frame?: { kind?: string }
    messages?: unknown[]
    failure?: { kind?: string; message?: string }
  }
  const sid = (p: LoosePayload): string | undefined => {
    const id = p.agent?.session?.id
    return id == null ? undefined : String(id)
  }

  const disposers: Array<() => void> = []

  disposers.push(
    ctx.on('agent/pre-step', (payload, next) => {
      const p = payload as unknown as LoosePayload
      const isTurnStart = p.step === 1 || p.step === undefined
      push({
        kind: isTurnStart ? 'turn-started' : 'step-started',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
        ...(typeof p.step === 'number' ? { step: p.step } : {}),
        detail: `turn ${String(p.turn ?? '?')} step ${String(p.step ?? '?')}`,
      })
      return next()
    }) as never,
  )

  disposers.push(
    ctx.on('agent/request', (payload, next) => {
      const p = payload as unknown as LoosePayload
      push({
        kind: 'model-request',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
        ...(typeof p.step === 'number' ? { step: p.step } : {}),
      })
      return next()
    }) as never,
  )

  disposers.push(
    ctx.on('agent/assistant-stream', (payload) => {
      const p = payload as unknown as LoosePayload
      if (options.recordStreamFrames === true) {
        push({
          kind: 'model-stream',
          at: now(),
          ...(sid(p) ? { sessionId: sid(p) } : {}),
          detail: String(p.frame?.kind ?? 'frame'),
        })
      } else {
        counts['model-stream'] = (counts['model-stream'] ?? 0) + 1
      }
    }) as never,
  )

  disposers.push(
    ctx.on('agent/request-error', (payload, next) => {
      const p = payload as unknown as LoosePayload
      push({
        kind: 'model-error',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
        ...(typeof p.step === 'number' ? { step: p.step } : {}),
        detail: [p.failure?.kind, p.failure?.message].filter(Boolean).join(': ') || 'model request failed',
      })
      return next()
    }) as never,
  )

  disposers.push(
    ctx.on('agent/turn-stopping', (payload) => {
      const p = payload as unknown as LoosePayload
      push({
        kind: 'turn-stopping',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
      })
    }) as never,
  )

  disposers.push(
    ctx.on('agent/status', (payload) => {
      const p = payload as unknown as LoosePayload
      push({
        kind: 'agent-status',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        detail: String(p.status ?? ''),
      })
    }) as never,
  )
  disposers.push(
    ctx.on('agent/error', (payload) => {
      const p = payload as unknown as LoosePayload
      push({
        kind: 'agent-error',
        at: now(),
        ...(sid(p) ? { sessionId: sid(p) } : {}),
        detail: String((p as { error?: unknown }).error ?? 'agent error'),
      })
    }) as never,
  )

  const bridge: ResearchEventBridge = {
    recent(limit) {
      const n = limit && limit > 0 ? limit : buffer.length
      return buffer.slice(Math.max(0, buffer.length - n))
    },
    forSession(sessionId, limit) {
      const filtered = buffer.filter((a) => a.sessionId === sessionId)
      const n = limit && limit > 0 ? limit : filtered.length
      return filtered.slice(Math.max(0, filtered.length - n))
    },
    counts() {
      return { ...counts }
    },
    clear() {
      buffer.length = 0
      for (const k of Object.keys(counts)) delete counts[k]
    },
  }

  return {
    bridge,
    dispose: () => {
      for (const d of disposers) {
        try {
          d()
        } catch {
        }
      }
      disposers.length = 0
    },
  }
}
