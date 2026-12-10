
import type { Context } from '@deepseek-ai/cordis'
import { dirname, join, resolve } from 'node:path'
import pkg from '../package.json' with { type: 'json' }
import {
  Config,
  OPENALEX_API_KEY_ENV,
  resolveConfig,
  resolveCustomizationPath,
  resolveServerUrl,
  type Config as ConfigShape,
  type LiveConfig,
  unwrapLiveConfig,
} from './config.js'
import {
  SETTINGS_ROUTE_PREFIX,
  createSettingsRouteHandler,
  normalizeWorkspaceEntities,
} from './settings-rpc.js'
import { createFileCustomizationStore } from './research/skill-customization.js'
import { createFilePublishedStore } from './research/published-store.js'
import {
  createFileWorkIdentityStore,
  readLocalIdentity,
  researchRootFingerprint,
} from './research/work-identity.js'
import { createFileSyncNoteStore } from './research/sync-note.js'
import { createFilePaidBriefStore } from './research/paid-briefs.js'
import { createFileSyncWatermarkStore } from './research/sync-watermarks.js'
import { systemLibraryStatus } from './research/skill-customization.js'
import { ResearchContextService } from './research/context.js'
import { mountEventBridge, type ResearchEventBridge } from './research/runtime-events.js'
import { mountProgressBridge } from './research/progress-bridge.js'
import { effectiveSkillContentById, mountSkillProvider } from './research/library.js'
import { defineResearchCommand } from './research/commands.js'
import { defineResearchTools } from './research/research-tools.js'
import { isResearchWorkspace, researchWorkspaceOf, resolveWorkspace } from './research/workspace.js'
import { resolveSessionWorkspace } from './research/session-workspace.js'

export const name = 'dsh-convfusion'
export { Config }

export const inject = ['tools', 'systemPrompt', 'skills']

export interface ConvFusionRuntime {
  research: ResearchContextService
  events: ResearchEventBridge
  config: ConfigShape
  customizationPath: string
  customizationStore: import('./research/skill-customization.js').SkillCustomizationStore
  systemLibrary: { root: string; skillCount: number }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    convfusion: ConvFusionRuntime
  }
}


interface SettingsFormsLike {
  update: (ns: string, patch: object, expectedRevision?: number) => Promise<void>
  configure?: (presentation: { auto?: boolean }, owner?: unknown) => () => void
}

function profileEntryId(ctx: Context): string | undefined {
  const fiber = ctx.fiber as unknown as { entry?: { options?: { id?: unknown } } } | undefined
  const id = fiber?.entry?.options?.id
  return typeof id === 'string' && id.length > 0 ? id : undefined
}

interface ConnectionLike {
  requestRejection: (request: {
    headers: Record<string, string | string[] | undefined>
    method: string
    url: string
  }) => number | undefined
}

interface WorkspaceRegistryLike {
  list: () => Array<{ id?: unknown; title?: unknown; path?: unknown; updatedAt?: unknown }>
  create?: (path: string, title?: string) => Promise<{ title?: unknown; created?: unknown }>
}

interface WebServerLike {
  register: (route: {
    kind: 'prefix'
    path: string
    handler: (req: unknown, res: unknown) => void | Promise<void>
  }) => () => void
}

export function apply(ctx: Context, liveConfig: Partial<LiveConfig> = {}): void {
  const source: () => ConfigShape = () => resolveConfig(unwrapLiveConfig(liveConfig))
  const currentConfig = (): ConfigShape => source()
  let persistConfig: (patch: Partial<ConfigShape>) => Promise<void> = async () => {
    throw new Error('设置命名空间不可用（settings 服务未加载），无法保存凭据。')
  }
  const customizationStore = createFileCustomizationStore(() =>
    resolveCustomizationPath(currentConfig()),
  )
  const publishedStore = createFilePublishedStore(
    () => join(dirname(resolveCustomizationPath(currentConfig())), 'published-projects.json'),
    {
      workIdOf: (root) => readLocalIdentity(root, workIdentityStore, { requireVerifiedMarker: true }).workspaceId,
      fingerprintOf: researchRootFingerprint,
    },
  )
  const paidBriefStore = createFilePaidBriefStore(() =>
    join(dirname(resolveCustomizationPath(currentConfig())), 'paid-briefs.json'),
  )
  const syncWatermarkStore = createFileSyncWatermarkStore(() =>
    join(dirname(resolveCustomizationPath(currentConfig())), 'sync-watermarks.json'),
  )
  const workIdentityStore = createFileWorkIdentityStore(() =>
    join(dirname(resolveCustomizationPath(currentConfig())), 'work-identities.json'),
  )
  const syncNoteStore = createFileSyncNoteStore(() =>
    join(dirname(resolveCustomizationPath(currentConfig())), 'pending-syncs.json'),
  )
  ctx.logger?.info(
    `[convfusion] user customizations: ${customizationStore.description}` +
      ` · system skills: ${systemLibraryStatus().skillCount}`,
  )

  {
    const server = resolveServerUrl(currentConfig())
    ctx.logger?.info(
      `[convfusion] server: ${server.url} · env=${server.environment} · source=${server.source}` +
        (server.envFile ? ` · config=${server.envFile}` : ' · (no env config file)') +
        (server.mismatched ? ' ⚠️ 地址与环境不一致，请确认是否要连这台' : ''),
    )
  }

  let currentCwd = process.cwd()
  const resolveCurrentSessionWorkspace = (): string => resolveWorkspace(currentCwd, undefined)
  const resolveCurrentWorkspace = (): string => researchWorkspaceOf(resolveCurrentSessionWorkspace())

  const resolveWorkspaceForAgent = (agent?: { id?: unknown } | null): string => {
    const sessionWs =
      typeof agent?.id === 'string' && agent.id.trim() ? resolveSessionWorkspace(ctx, agent.id) : undefined
    if (sessionWs) return researchWorkspaceOf(sessionWs)
    return resolveCurrentWorkspace()
  }

  const skillContent = (id: string): string | undefined =>
    effectiveSkillContentById(id, customizationStore)
  const research = new ResearchContextService(ctx, resolveCurrentWorkspace, skillContent, resolveCurrentSessionWorkspace)
  ctx.effect(() => {
    const disposers = research.mount()
    return () => {
      for (const d of disposers) {
        try {
          d()
        } catch {
        }
      }
    }
  }, 'convfusion:research-context')

  ctx.effect(() => mountSkillProvider(ctx, customizationStore), 'convfusion:skill-provider')

  const { bridge, dispose: disposeBridge } = mountEventBridge(ctx)
  ctx.effect(() => disposeBridge, 'convfusion:runtime-events')

  ctx.effect(
    () =>
      mountProgressBridge(ctx, resolveCurrentWorkspace, skillContent, {
        enabled: currentConfig().autoContinue,
        maxRounds: currentConfig().autoContinueMaxRounds,
      }),
    'convfusion:progress-bridge',
  )

  ctx.on('agent/pre-step', (payload, next) => {
    const p = payload as unknown as {
      agent?: { id?: unknown; session?: { id?: unknown; header?: { cwd?: string } } }
    }
    const direct = p.agent?.session?.header?.cwd
    const fromPayload = typeof direct === 'string' && direct.trim() ? resolve(direct) : undefined
    const sid = p.agent?.id ?? p.agent?.session?.id
    const resolved = fromPayload ?? resolveSessionWorkspace(ctx, sid == null ? undefined : String(sid))
    if (resolved) currentCwd = resolved
    return next()
  })

  ctx.inject(['commands'], (cmdCtx) => {
    const disposers = [
      ...(defineResearchCommand(
        cmdCtx,
        resolveCurrentWorkspace,
        customizationStore,
        syncNoteStore,
        workIdentityStore,
      ) ?? []),
    ]
    if (disposers.length === 0) return
    cmdCtx.effect(() => () => {
      for (const d of disposers) {
        try {
          d()
        } catch {
        }
      }
    }, 'convfusion:research-commands')
  })

  ctx.effect(() => {
    const convfusionUA = `ConvFusion/${pkg.version}`
    const disposers = defineResearchTools(
      resolveWorkspaceForAgent,
      {
        apiKey: () => currentConfig().openalexApiKey || process.env[OPENALEX_API_KEY_ENV] || '',
        userAgent: convfusionUA,
      },
      { fetchImpl: globalThis.fetch as unknown as import('./research/paper-download.js').DownloadFetchLike },
    ).map((tool) => ctx.tools.register(tool))
    return () => {
      for (const d of disposers) {
        try {
          d()
        } catch {
        }
      }
    }
  }, 'convfusion:research-tools')

  ctx.inject(['settings'], (sctx) => {
    const settings = sctx.get('settings') as SettingsFormsLike | undefined
    if (!settings || typeof settings.update !== 'function') return
    const entryId = profileEntryId(ctx)
    if (entryId === undefined) {
      ctx.logger?.warn('[convfusion] 取不到 profile 条目 id（非 Loader 装配），登录凭据无法保存。')
      return
    }
    persistConfig = async (patch: Partial<ConfigShape>) => {
      await settings.update(entryId, { ...patch })
    }
    const { configure } = settings
    if (typeof configure === 'function') {
      sctx.effect(() => configure({ auto: false }, ctx.fiber))
    }
  })

  let workspaceRegistryRef: WorkspaceRegistryLike | undefined
  ctx.inject(['workspaceRegistry'], (rctx) => {
    const registry = rctx.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
    if (!registry || typeof registry.list !== 'function') return
    workspaceRegistryRef = registry
    try {
      rctx.logger?.info(
        `[convfusion] workspaceRegistry 就绪：${registry.list().length} 个工作区` +
          '（【研究工作 · 我的】的数据源）',
      )
    } catch (e) {
      rctx.logger?.warn(`[convfusion] workspaceRegistry.list() 失败：${String(e)}`)
    }
  })

  ctx.inject(['webServer', 'connection'], (cctx) => {
    const webServer = cctx.get('webServer') as WebServerLike | undefined
    if (!webServer || typeof webServer.register !== 'function') {
      ctx.logger?.warn(
        `[convfusion] webServer 不可用；${SETTINGS_ROUTE_PREFIX} 路由未注册（设置页将无法读取）`,
      )
      return
    }
    const connection = cctx.get('connection') as ConnectionLike | undefined
    const CANDIDATE_SERVICES = [
      'workspaceRegistry',
      'workspaceController',
      'sessionPersistence',
      'storageDomain',
      'sessions',
      'webServer',
    ] as const
    const probeServices = (): string =>
      CANDIDATE_SERVICES.map((name) => {
        let found = false
        for (const c of [cctx, ctx]) {
          try {
            if (c.get(name) != null) {
              found = true
              break
            }
          } catch {
          }
        }
        return `${name}=${found}`
      }).join(', ')
    const findWorkspaceRegistry = (): WorkspaceRegistryLike | undefined => {
      if (workspaceRegistryRef && typeof workspaceRegistryRef.list === 'function') {
        return workspaceRegistryRef
      }
      for (const c of [cctx, ctx]) {
        try {
          const found = c.get('workspaceRegistry') as WorkspaceRegistryLike | undefined
          if (found && typeof found.list === 'function') {
            workspaceRegistryRef = found
            return found
          }
        } catch {
        }
      }
      return undefined
    }
    const handler = createSettingsRouteHandler({
      getConfig: currentConfig,
      store: customizationStore,
      publishedStore,
      paidBriefStore,
      syncStore: syncWatermarkStore,
      workIdentity: workIdentityStore,
      syncNotes: syncNoteStore,
      listLocalWorkspaces: async () => {
        const registry = findWorkspaceRegistry()
        if (!registry) {
          return {
            available: false,
            reason: `读不到工作区注册表（app.get("workspaceRegistry") 为空）；当前可见服务：${probeServices()}`,
            items: [],
          }
        }
        let entities: ReturnType<WorkspaceRegistryLike['list']> = []
        try {
          entities = registry.list()
        } catch (e) {
          return {
            available: false,
            reason: `工作区注册表读取失败：${e instanceof Error ? e.message : String(e)}`,
            items: [],
          }
        }
        return { available: true, items: normalizeWorkspaceEntities(entities) }
      },
      setConfig: (patch) => persistConfig(patch),
      fetchImpl: globalThis.fetch as unknown as import('./server-client.js').FetchLike,
      version: pkg.version,
      resolveSessionWorkspace: (sessionId) => resolveSessionWorkspace(ctx, sessionId),
      ...(connection && typeof connection.requestRejection === 'function'
        ? {
            reject: (req: {
              method?: string | undefined
              url?: string | undefined
              headers: Record<string, string | string[] | undefined>
            }) =>
              connection.requestRejection({
                headers: req.headers,
                method: req.method ?? 'GET',
                url: req.url ?? '/',
              }),
          }
        : {}),
    })

    let disposeRoute: (() => void) | undefined
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let attempts = 0
    const ROUTE_RETRY_LIMIT = 20
    const ROUTE_RETRY_MS = 250
    const registerRoute = (): void => {
      attempts += 1
      try {
        disposeRoute = webServer.register({
          kind: 'prefix',
          path: SETTINGS_ROUTE_PREFIX,
          handler: handler as unknown as (req: unknown, res: unknown) => void | Promise<void>,
        })
        ctx.logger?.info(
          `[convfusion] settings route ready: ${SETTINGS_ROUTE_PREFIX}` +
            (attempts > 1 ? ` (第 ${attempts} 次尝试)` : ''),
        )
        return
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        const duplicate = /duplicate .*route/i.test(message)
        if (duplicate && attempts < ROUTE_RETRY_LIMIT) {
          ctx.logger?.warn(
            `[convfusion] ${SETTINGS_ROUTE_PREFIX} 被旧实例占用（插件重挂载竞态），` +
              `${ROUTE_RETRY_MS}ms 后重试（第 ${attempts}/${ROUTE_RETRY_LIMIT} 次）：${message}`,
          )
          retryTimer = setTimeout(registerRoute, ROUTE_RETRY_MS)
          ;(retryTimer as unknown as { unref?: () => void }).unref?.()
          return
        }
        ctx.logger?.error(`[convfusion] ${SETTINGS_ROUTE_PREFIX} 路由注册失败：${message}`)
      }
    }
    registerRoute()
    cctx.effect(() => () => {
      try {
        if (retryTimer !== undefined) clearTimeout(retryTimer)
      } catch {
      }
      try {
        disposeRoute?.()
      } catch {
      }
    }, 'convfusion:settings-route')
  })

  ctx.provide('convfusion', {
    research,
    events: bridge,
    get config() {
      return currentConfig()
    },
    get customizationPath() {
      return resolveCustomizationPath(currentConfig())
    },
    customizationStore,
    systemLibrary: systemLibraryStatus(),
  })

  const ws = resolveCurrentWorkspace()
  ctx.logger?.info(
    '[convfusion] Stage 1 runtime mounted — research context + skill provider + event bridge' +
      (isResearchWorkspace(ws) ? ` · workspace ${ws}` : ' · (not a research workspace)'),
  )
}
