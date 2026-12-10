
import React from 'react'
import { CONVFUSION_LOCALE_NS, type Translate } from './i18n/index.js'
import { fetchSettingsSend } from './settings.js'
import { PROGRESS_REFRESH_MS, ResearchProgressView, readProgressValue } from './progress-panel.js'
import { CommunityView } from './community-view.js'


export const PROGRESS_VIEW_ID = 'convfusion-progress'

export const PROGRESS_VIEW_ORDER = 19

export const COMMUNITY_VIEW_ID = 'convfusion-community'

export const COMMUNITY_VIEW_ORDER = 20

export const CONVFUSION_VIEW_SLOT = 'conversation.view'

interface SessionRowLike {
  id?: string
  retainedBy?: Record<string, number> | undefined
}

export interface SessionsLike {
  list: {
    getSnapshot(): { byId?: Record<string, SessionRowLike> | undefined }
    subscribe(listener: () => void): () => void
  }
}

export interface ConvFusionViewRegistration {
  name: string
  id: string
  order: number
  label: () => string
  locale: string
}

export interface ConvFusionTabSpec {
  id: string
  order: number
  /** 宿主只在槽位变更或语言切换时重读标签，百分比变化后需重新注册。 */
  label: (percent: string | undefined) => string
  component: unknown
}

export interface GateAnswer {
  research: boolean
  percent?: string | undefined
}

interface SlotsLike {
  inject(key: string, fn: () => void | (() => void)): unknown
  register(options: ConvFusionViewRegistration, component: unknown): () => void
}

export interface ConvFusionHost {
  slots: SlotsLike
  get?(name: string): unknown
  inject?(deps: string[], callback: (scope: ConvFusionHost) => void): unknown
  logger?: { warn?(message: unknown): void } | undefined
}

function asSessions(value: unknown): SessionsLike | undefined {
  const candidate = value as SessionsLike | undefined
  const list = candidate?.list
  if (typeof list?.getSnapshot !== 'function' || typeof list.subscribe !== 'function') return undefined
  return candidate
}

function readSessions(host: ConvFusionHost): SessionsLike | undefined {
  return asSessions(host.get?.('sessions'))
}


export function currentMainSessionId(list: { byId?: Record<string, SessionRowLike> | undefined } | undefined): string | undefined {
  const rows = list?.byId
  if (!rows) return undefined
  for (const row of Object.values(rows)) {
    if ((row?.retainedBy?.mainView ?? 0) > 0 && typeof row.id === 'string') return row.id
  }
  return undefined
}



export interface ConvFusionGateOptions {
  t: Translate
  sessions?: SessionsLike | undefined
  probe?: ((sessionId: string) => Promise<GateAnswer>) | undefined
  tabs?: readonly ConvFusionTabSpec[] | undefined
}

export function percentText(overall: number | undefined): string | undefined {
  return typeof overall === 'number' && Number.isFinite(overall) ? `${Math.round(overall * 100)}%` : undefined
}

async function defaultProbe(sessionId: string): Promise<GateAnswer> {
  try {
    const probe = readProgressValue(await fetchSettingsSend('progress/workspace', { sessionId }))
    if (probe.kind !== 'shown') return { research: false }
    return { research: true, percent: percentText(probe.report?.overall) }
  } catch {
    return { research: false }
  }
}

export function convfusionTabSpecs(t: Translate): readonly ConvFusionTabSpec[] {
  return [
    {
      id: PROGRESS_VIEW_ID,
      order: PROGRESS_VIEW_ORDER,
      label: (percent) =>
        percent === undefined ? t('progress.name') : t('progress.tab.label', { percent }),
      component: ResearchProgressView as unknown as React.ComponentType<unknown>,
    },
    {
      id: COMMUNITY_VIEW_ID,
      order: COMMUNITY_VIEW_ORDER,
      label: () => t('community.entry.label'),
      component: CommunityView as unknown as React.ComponentType<unknown>,
    },
  ]
}

function visibilitySource(): {
  onVisible: (callback: () => void) => () => void
} {
  const doc = (globalThis as unknown as { document?: Document | undefined }).document
  if (doc === undefined || typeof doc.addEventListener !== 'function') {
    return { onVisible: () => () => {} }
  }
  return {
    onVisible: (callback) => {
      const handler = (): void => {
        if (doc.visibilityState === 'visible') callback()
      }
      doc.addEventListener('visibilitychange', handler)
      return () => doc.removeEventListener('visibilitychange', handler)
    },
  }
}

export function installConvFusionTabs(host: ConvFusionHost, options: ConvFusionGateOptions): void {
  const immediate = options.sessions ?? readSessions(host)
  if (immediate !== undefined) {
    attach(host, immediate, options)
    return
  }
  if (typeof host.inject === 'function') {
    host.inject(['sessions'], (scope) => {
      const late = readSessions(scope)
      if (late !== undefined) attach(host, late, options)
      else host.logger?.warn?.('[convfusion] sessions service has an unexpected shape: session tabs not registered.')
    })
    return
  }
  host.logger?.warn?.('[convfusion] sessions service unavailable: session tabs not registered.')
}

function attach(
  host: ConvFusionHost,
  sessions: SessionsLike,
  options: ConvFusionGateOptions,
): void {
  const probe = options.probe ?? defaultProbe
  const tabs = options.tabs ?? convfusionTabSpecs(options.t)
  const cache = new Map<string, GateAnswer>()
  const { onVisible } = visibilitySource()

  host.slots.inject(CONVFUSION_VIEW_SLOT, () => {
    let disposeEntries: Array<() => void> = []
    let registeredPercent: string | undefined
    let disposed = false
    let generation = 0
    let poll: number | undefined

    const show = (percent: string | undefined): void => {
      if (disposed || disposeEntries.length > 0) return
      registeredPercent = percent
      for (const spec of tabs) {
        disposeEntries.push(
          host.slots.register(
            {
              name: CONVFUSION_VIEW_SLOT,
              id: spec.id,
              order: spec.order,
              label: () => spec.label(registeredPercent),
              locale: CONVFUSION_LOCALE_NS,
            },
            spec.component,
          ),
        )
      }
    }

    const hide = (): void => {
      for (const dispose of disposeEntries) dispose()
      disposeEntries = []
      registeredPercent = undefined
    }

    const applyAnswer = (answer: GateAnswer): void => {
      if (!answer.research) {
        hide()
        return
      }
      if (disposeEntries.length > 0 && answer.percent === registeredPercent) return
      hide()
      show(answer.percent)
    }

    const decide = async (force = false): Promise<void> => {
      const generationAt = ++generation
      try {
        const sessionId = currentMainSessionId(sessions.list.getSnapshot())
        if (sessionId === undefined) {
          hide()
          return
        }
        const known = force ? undefined : cache.get(sessionId)
        if (known !== undefined) {
          applyAnswer(known)
          return
        }
        hide()
        const answer = await probe(sessionId)
        if (disposed || generationAt !== generation) return
        cache.set(sessionId, answer)
        applyAnswer(answer)
      } catch (error) {
        hide()
        host.logger?.warn?.(`[convfusion] session tab decision failed: ${String(error)}`)
      }
    }

    const offList = sessions.list.subscribe(() => {
      void decide()
    })
    const offVisible = onVisible(() => {
      void decide(true)
    })
    poll = globalThis.setInterval(() => {
      void decide(true)
    }, PROGRESS_REFRESH_MS)
    void decide()

    return () => {
      disposed = true
      generation += 1
      if (poll !== undefined) globalThis.clearInterval(poll)
      poll = undefined
      offList()
      offVisible()
      hide()
    }
  })
}
