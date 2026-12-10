
import { transferWorkspace, type UploadControl } from './codex/uploads.js'
import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs'
import { basename, join as joinPath, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { DownloadControl } from './codex/downloads.js'
import {
  CONVFUSION_API_KEY_ENV,
  OPENALEX_API_KEY_ENV,
  defaultServerUrl,
  serverUrlPresets,
  serverSlotOf,
  serverAddressKey,
} from './config.js'
import { HOST_PROTOCOL, HOST_PROTOCOL_FIELD } from './protocol.js'
import type { SkillCustomizationStore } from './research/skill-customization.js'
import type { PaidBriefStore } from './research/paid-briefs.js'
import { checkSideChange } from './research/sync-watermarks.js'
import {
  type WorkIdentityStore,
  type WorkspaceStatus,
  judgeWorkspace,
  makeWorkIdentity,
  normalizeWorkspaceId,
  readLocalIdentity,
  readWorkMarker,
  researchDirectoryIdentity,
  researchRootFingerprint,
  writeWorkMarker,
} from './research/work-identity.js'
import type { SyncWatermarkStore } from './research/sync-watermarks.js'
import type { SyncNoteStore } from './research/sync-note.js'
import {
  CUSTOMIZABLE_SECTIONS,
  clearAllCustomizations,
  listCustomizationPoints,
  systemLibraryStatus,
} from './research/skill-customization.js'
import { effectiveSkillContentById } from './research/library.js'
import {
  openDownloadPart,
  readResearchFile,
  safeDirName,
} from './research/workspace-sync.js'
import type { Config } from './config.js'
import {
  describeConvFusionKey,
  describeOpenAlexKey,
  redactConfig,
  resolveConvFusionApiKey,
  resolveCustomizationPath,
  resolveServerUrl,
  type SecretField,
} from './config.js'
import {
  acceptInvitation,
  createProject,
  fetchAcceptProposal,
  fetchAccount,
  fetchEmailNotificationPreferences,
  fetchAssignedGpuHosts,
  fetchProjectArchive,
  fetchProjectFileBytes,
  fetchProjectFiles,
  fetchProjectFilesWithIdentity,
  fetchFeeSuggestion,
  fetchProposals,
  fetchPropose,
  fetchRejectProposal,
  fetchTokenBalance,
  asCcfLevel,
  asJcrLevel,
  fetchWorkBrief,
  fetchWorkList,
  fetchWorkSummary,
  normalizeApiKey,
  normalizeBaseUrl,
  fetchUsage,
  fetchProject,
  fetchProjects,
  probeServerHealth,
  publishProject,
  purchaseStorage,
  readStateVersion,
  fetchPriceGuide,
  updateProject,
  submitRechargeRequest,
  fetchRechargeRequests,
  PROJECT_DIRECTIONS,
  SERVER_TIMEOUT_MS,
  ServerError,
  uploadProjectFiles,
  uploadWorkspaceFiles,
  workspaceUploadRequest,
  uploadResearchState,
  type FetchLike,
  type FeeSuggestion,
  type MentorshipContract,
  type MentorshipProposal,
  type PaperLevel,
  type ProjectDirection,
  type RechargeRequest,
  type ServerAccount,
  type ServerProject,
  type TokenBalance,
  type WorkBrief,
  type WorkItem,
  type FileSource,
} from './server-client.js'
import { isResearchWorkspace, researchWorkspaceOf } from './research/workspace.js'
import { PROJECT_FILE } from './research/research-data.js'
import { latestTurnReport } from './research/progress-bridge.js'
import { buildWorkspaceProgress, captureProgress } from './research/progress.js'
import type { ProgressCountRow } from './research/progress.js'
import { buildPublishContent } from './research/publish-content.js'
import { researchWorkName } from './research/work-name.js'
import {
  buildUploadPlan,
  planUploadBatches,
  type UploadPlan,
} from './research/upload-selection.js'
import {
  createMemoryPublishedStore,
  type PublishedRecord,
  type PublishedStore,
} from './research/published-store.js'
import type { WorkspaceProgress } from './research/progress.js'
import { findTectonic, tectonicVersion, TECTONIC_ENV } from './research/latex-compile.js'

export const SETTINGS_ROUTE_PREFIX = '/dsh-convfusion'

export const SETTINGS_MAX_BODY_BYTES = 4 * 1024 * 1024

const PLUGIN_MANIFEST_URL = 'https://raw.githubusercontent.com/ConvFusion/ConvFusion-codex/main/plugins/convfusion-codex/.codex-plugin/plugin.json'
const PLUGIN_UPDATE_GUIDE_URL = 'https://github.com/ConvFusion/ConvFusion-codex#更新'
const CODEX_PLUGIN_VERSION = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)-codex\.[1-9]\d*$/
const VERSION_CHECK_TTL_MS = 10 * 60 * 1000
const VERSION_CHECK_TIMEOUT_MS = 5000

export type SettingsRpcResult =
  | { ok: true; value: unknown }
  | { ok: false; error: { code: string; message: string; details: Record<string, never> } }

function fail(code: string, message: string): SettingsRpcResult {
  return { ok: false, error: { code, message, details: {} } }
}


export interface SettingsSection {
  section: string
  base: string
  overridden: boolean
  userText?: string
}

export interface SettingsSkill {
  skillId: string
  skillName: string
  code?: string
  label?: string
  sections: SettingsSection[]
  overriddenCount: number
}

export interface SettingsCategory {
  categoryId: string
  categoryName: string
  code?: string
  label?: string
  skills: SettingsSkill[]
  overriddenCount: number
  pointCount: number
}

export interface RetrievalKeyStatus {
  configured: boolean
  source: 'settings' | 'env' | 'none'
  envVar: string
}

export function normalizeWorkspaceEntities(
  entities: ReadonlyArray<{ id?: unknown; title?: unknown; path?: unknown; updatedAt?: unknown }>,
): Array<{ id: string; title: string; path: string; updatedAt: string }> {
  const out: Array<{ id: string; title: string; path: string; updatedAt: string }> = []
  const seen = new Set<string>()
  for (const entity of entities) {
    const path = typeof entity?.path === 'string' ? entity.path.trim() : ''
    if (!path) continue
    const id = (typeof entity?.id === 'string' && entity.id.trim() ? entity.id : path).trim()
    if (seen.has(id) || seen.has(path)) continue
    seen.add(id)
    seen.add(path)
    out.push({
      id,
      title: typeof entity?.title === 'string' ? entity.title : '',
      path,
      updatedAt: typeof entity?.updatedAt === 'string' ? entity.updatedAt : '',
    })
  }
  return out
}


export interface DownloadTargetInfo {
  exists: boolean
  canonical: string
  researchRoot: string | null
  layout: 'nested' | 'legacy' | null
}

export function inspectDownloadTarget(path: string): DownloadTargetInfo {
  let canonical = resolve(path)
  let isDir = false
  try {
    canonical = realpathSync(path)
    isDir = statSync(canonical).isDirectory()
  } catch {
    isDir = false
  }
  const root = isDir ? researchWorkspaceOf(canonical) : null
  const hasResearch = root !== null && isResearchWorkspace(root)
  const layout: DownloadTargetInfo['layout'] = !hasResearch
    ? null
    : root === canonical
      ? 'legacy'
      : 'nested'
  return {
    exists: isDir,
    canonical,
    researchRoot: root,
    layout,
  }
}

export interface DownloadTargetItem {
  id: string
  title: string
  path: string
  exists: boolean
  researchRoot: string | null
  layout: 'nested' | 'legacy' | null
  status: WorkspaceStatus
  localWorkspaceId: string | null
  identityConflict: boolean
}

export interface BuiltDownloadTarget extends DownloadTargetItem {
  canonical: string
}

export function buildDownloadTarget(
  item: { id: string; title: string; path: string },
  remoteWorkspaceId: string | null,
  store?: Pick<WorkIdentityStore, 'get'> | undefined,
): BuiltDownloadTarget {
  const info = inspectDownloadTarget(item.path)
  const identity =
    info.layout !== null && info.researchRoot
      ? readLocalIdentity(info.researchRoot, store)
      : { workspaceId: null, source: null as null, conflict: false }
  const status = judgeWorkspace({
    exists: info.exists,
    hasResearch: info.layout !== null,
    localWorkspaceId: identity.workspaceId,
    remoteWorkspaceId,
  })
  return {
    id: item.id,
    title: item.title,
    path: item.path,
    exists: info.exists,
    researchRoot: info.researchRoot,
    layout: info.layout,
    status,
    localWorkspaceId: identity.workspaceId,
    identityConflict: identity.conflict,
    canonical: info.canonical,
  }
}

export function toWireTarget(built: BuiltDownloadTarget): DownloadTargetItem {
  const { canonical: _canonical, ...wire } = built
  return wire
}

export interface LocalWorkItem {
  id: string
  title: string
  workName: string
  workId: string | null
  path: string
  researchRoot: string
  missingDir: boolean
  stage: { id: string; label: string } | null
  overall: number
  counts: ProgressCountRow[]
  paper: boolean
  clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
  updatedAt: string
  published: Array<{
    direction: ProjectDirection
    projectId: string
    version: number
    updatedAt: string
    serverUrl: string
    accountId: string
  }>
  detached?: boolean
}

export interface AccountWire {
  id: string
  email: string
  displayName: string
  status: string
  roles: string[]
}

export interface AccountState {
  decisionAssistEnabled: boolean
  serverUrl: string
  defaultServerUrl: string
  serverUrlSource: 'settings' | 'env' | 'config' | 'default'
  serverPresets: Record<'development' | 'production', string>
  environment: 'development' | 'production'
  serverUrlMismatch: boolean
  keyConfigured: boolean
  keySource: 'settings' | 'env' | 'none'
  apiKeyEnvVar: string
  account: AccountWire | null
  tokens: TokenBalance | null
}

export function buildAccountState(
  config: Config,
  env: NodeJS.ProcessEnv = process.env,
  account: AccountWire | null = null,
  options: { fresh?: boolean; tokens?: TokenBalance | null } = {},
): AccountState {
  const server = resolveServerUrl(config, env, options)
  const key = describeConvFusionKey(config, env)
  return {
    decisionAssistEnabled: config.decisionAssistEnabled !== false,
    serverUrl: server.url,
    defaultServerUrl: defaultServerUrl(env),
    serverUrlSource: server.source,
    serverPresets: serverUrlPresets(env, options),
    environment: server.environment,
    serverUrlMismatch: server.mismatched,
    keyConfigured: key.configured,
    keySource: key.source,
    apiKeyEnvVar: CONVFUSION_API_KEY_ENV,
    account,
    tokens: options.tokens ?? null,
  }
}

export interface LocalDependencyStatus {
  name: string
  available: boolean
  path?: string
  version?: string
  viaEnv: boolean
  envVar: string
  purposeCode: string
}

export interface LocalDependencyReport {
  tectonic: LocalDependencyStatus
}

export function describeLocalDependencies(env: NodeJS.ProcessEnv = process.env): LocalDependencyReport {
  const override = (env[TECTONIC_ENV] ?? '').trim()
  const bin = findTectonic(env)
  return {
    tectonic: {
      name: 'tectonic',
      available: Boolean(bin),
      ...(bin ? { path: bin } : {}),
      ...(bin ? { version: tectonicVersion(bin) } : {}),
      viaEnv: Boolean(override && bin === override),
      envVar: TECTONIC_ENV,
      purposeCode: 'latex-pdf-compile',
    },
  }
}

export interface SettingsState {
  protocol: number
  version: string
  config: Omit<Config, SecretField>
  file: {
    path: string
    exists: boolean
    skillCount: number
    entryCount: number
  }
  library: { root: string; skillCount: number }
  customizableSections: readonly string[]
  categories: SettingsCategory[]
  retrieval: RetrievalKeyStatus
  account: AccountState
  dependencies: LocalDependencyReport
}

export function buildSettingsState(
  config: Config,
  store: SkillCustomizationStore,
  resolvePath: (c: Config) => string = resolveCustomizationPath,
  probeDependencies: () => LocalDependencyReport = describeLocalDependencies,
  env: NodeJS.ProcessEnv = process.env,
  version = '0.0.0',
): SettingsState {
  const customizations = store.load()
  const path = resolvePath(config)

  const categories: SettingsCategory[] = listCustomizationPoints('', customizations).map((cat) => {
    const bySkill = new Map<string, SettingsSkill>()
    for (const point of cat.points) {
      const skill = bySkill.get(point.skillId) ?? {
        skillId: point.skillId,
        skillName: point.skillName,
        ...(point.skillCode ? { code: point.skillCode } : {}),
        ...(point.skillLabel ? { label: point.skillLabel } : {}),
        sections: [],
        overriddenCount: 0,
      }
      skill.sections.push({
        section: point.section,
        base: point.base,
        overridden: point.overridden,
        ...(point.userText ? { userText: point.userText } : {}),
      })
      if (point.overridden) skill.overriddenCount += 1
      bySkill.set(point.skillId, skill)
    }
    return {
      categoryId: cat.categoryId,
      categoryName: cat.categoryName,
      ...(cat.categoryCode ? { code: cat.categoryCode } : {}),
      ...(cat.categoryLabel ? { label: cat.categoryLabel } : {}),
      skills: [...bySkill.values()].sort((a, b) => (a.code ?? 'Z').localeCompare(b.code ?? 'Z')),
      overriddenCount: cat.overriddenCount,
      pointCount: cat.points.length,
    }
  })

  const entryCount = Object.values(customizations).reduce(
    (n, sections) => n + Object.keys(sections).length,
    0,
  )

  let exists = false
  try {
    exists = existsSync(path)
  } catch {
    exists = false
  }

  return {
    [HOST_PROTOCOL_FIELD]: HOST_PROTOCOL,
    version,
    config: redactConfig(config),
    file: { path, exists, skillCount: Object.keys(customizations).length, entryCount },
    library: systemLibraryStatus(),
    customizableSections: [...CUSTOMIZABLE_SECTIONS],
    categories,
    retrieval: {
      ...describeOpenAlexKey(config, env),
      envVar: OPENALEX_API_KEY_ENV,
    },
    account: buildAccountState(config, env),
    dependencies: probeDependencies(),
  }
}


async function fileDigest(absPath: string): Promise<string> {
  const { createHash } = await import('node:crypto')
  const { readFile } = await import('node:fs/promises')
  const buf = await readFile(absPath)
  return `sha256:${createHash('sha256').update(buf).digest('hex')}`
}

export const MIN_UPLOAD_BYTES_PER_SEC = 50 * 1024
export const UPLOAD_TIMEOUT_MAX_MS = 30 * 60 * 1000

export function uploadTimeoutForBytes(bytes: number, minBytesPerSec = MIN_UPLOAD_BYTES_PER_SEC): number {
  const byVolume = Math.ceil((Math.max(0, bytes) / minBytesPerSec) * 1000)
  return Math.min(UPLOAD_TIMEOUT_MAX_MS, SERVER_TIMEOUT_MS + byVolume)
}

export interface SettingsRpcDeps {
  getConfig: () => Config
  store: SkillCustomizationStore
  resolvePath?: (config: Config) => string
  resolveSessionWorkspace?: (sessionId: string) => string | undefined
  resolveProgressWorkspace?: (taskRoot: string) => string | undefined
  setConfig?: (patch: Partial<Config>) => Promise<void>
  onAccountVerified?: (base: string, apiKey: string, accountId: string) => void
  fetchImpl?: FetchLike
  version?: string
  env?: NodeJS.ProcessEnv
  paidBriefStore?: PaidBriefStore
  syncStore?: SyncWatermarkStore
  workspaceUploads?: boolean
  serverTimeoutMs?: number
  publishedStore?: PublishedStore
  listLocalWorkspaces?: () => Promise<{
    available: boolean
    reason?: string
    items: Array<{ id: string; title: string; path: string; updatedAt: string }>
  }>
  workIdentity?: WorkIdentityStore
  syncNotes?: SyncNoteStore
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function asSource(v: unknown): FileSource {
  const s = asString(v)
  return s === 'mentor' || s === 'counterpart' ? s : 'owner'
}

function localArchiveName(prefix: unknown, archiveSide: unknown, servedSide?: 'owner' | 'mentor' | null): string | null {
  if (archiveSide !== 'owner' && archiveSide !== 'mentor') return null
  let stem = ''
  let bytes = 0
  for (const character of safeDirName(asString(prefix), 'workspace')) {
    bytes += Buffer.byteLength(character)
    if (bytes > 200) break
    stem += character
  }
  const suffix = (servedSide ?? archiveSide) === 'mentor' ? '-mentor' : ''
  return `${safeDirName(stem, 'workspace')}${suffix}.zip`
}

function asDirection(v: unknown): ProjectDirection {
  return asString(v) === 'SEEK_STUDENT' ? 'SEEK_STUDENT' : 'SEEK_MENTOR'
}

function asInt(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0
}

function asRecordLike(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v
      .trim()
      .replace(/^[vV]/, '')
      .split(/[-+]/)[0]
      .split('.')
      .concat(v.match(/-codex\.(\d+)(?:\+.*)?$/)?.[1] ?? '0')
      .map((n) => {
        const x = Number.parseInt(n, 10)
        return Number.isNaN(x) ? 0 : x
      })
  const pa = parse(a)
  const pb = parse(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x > y) return 1
    if (x < y) return -1
  }
  return 0
}

async function fetchMarketplaceVersion(
  fetchImpl: FetchLike | undefined,
  timeoutMs: number,
): Promise<string | null> {
  if (typeof fetchImpl !== 'function') return null
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new Error('timeout'))
    }, timeoutMs)
  })
  try {
    const manifest = fetchImpl(PLUGIN_MANIFEST_URL, {
      headers: { accept: 'application/json', 'cache-control': 'no-cache' },
      signal: controller.signal,
    }).then((response) => response.ok ? response.json() : null)
    const body = (await Promise.race([manifest, timeout])) as { name?: unknown; version?: unknown } | null
    if (body?.name !== 'convfusion-codex' || typeof body.version !== 'string') return null
    return CODEX_PLUGIN_VERSION.test(body.version) ? body.version : null
  } catch {
    return null
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

type SettingsDownloadControl = DownloadControl & {
  config?: Config
  destination?: { id: string; title: string; path: string }
}

export function createSettingsRpcHandler(
  deps: SettingsRpcDeps,
): (endpoint: string, payload: unknown, downloadControl?: SettingsDownloadControl) => Promise<SettingsRpcResult> {
  const env = (): NodeJS.ProcessEnv => deps.env ?? process.env
  const state = (): SettingsState =>
    buildSettingsState(
      deps.getConfig(),
      deps.store,
      deps.resolvePath ?? resolveCustomizationPath,
      describeLocalDependencies,
      env(),
      deps.version,
    )

  const netOptions = (workspaceId?: string | null): Parameters<typeof fetchAccount>[2] => ({
    ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
    ...(deps.serverTimeoutMs === undefined ? {} : { timeoutMs: deps.serverTimeoutMs }),
    ...(workspaceId ? { workspaceId } : {}),
  })

  let downloadProgress: { projectId: string; received: number; running: boolean } | null = null

  let uploadProgress: {
    keys: string[]
    doneFiles: number
    totalFiles: number
    sentBytes: number
    totalBytes: number
    running: boolean
  } | null = null

  const beginUploadProgress = (
    keys: string[],
    totalFiles: number,
    totalBytes: number,
  ): { keys: string[]; doneFiles: number; totalFiles: number; sentBytes: number; totalBytes: number; running: boolean } => {
    const record = { keys: [...new Set(keys.filter(Boolean))], doneFiles: 0, totalFiles, sentBytes: 0, totalBytes, running: true }
    uploadProgress = record
    return record
  }

  let versionCheckCache: { at: number; latest: string | null } | undefined
  let versionCheckPending: Promise<void> | undefined
  const checkGitHubVersion = async (refresh: boolean) => {
    if (refresh || !versionCheckCache || Date.now() - versionCheckCache.at >= VERSION_CHECK_TTL_MS) {
      versionCheckPending ??= fetchMarketplaceVersion(deps.fetchImpl, VERSION_CHECK_TIMEOUT_MS)
        .then((latest) => { versionCheckCache = { at: Date.now(), latest } })
        .finally(() => { versionCheckPending = undefined })
      await versionCheckPending
    }
    const current = deps.version ?? '0.0.0'
    const latest = versionCheckCache?.latest ?? null
    return {
      current,
      latest,
      outdated: latest !== null && compareVersions(latest, current) > 0,
      url: latest === null ? null : PLUGIN_UPDATE_GUIDE_URL,
      checkedAt: versionCheckCache ? new Date(versionCheckCache.at).toISOString() : null,
    }
  }

  /** 缓存键包含凭据以隔离账号，避免误判已购买并触发静默扣费。 */
  const accountIdCache = new Map<string, string>()
  const resolveAccountId = async (base: string, apiKey: string): Promise<string | null> => {
    const cacheKey = `${base}\u0000${apiKey}`
    const cached = accountIdCache.get(cacheKey)
    if (cached) return cached
    try {
      const me = await fetchAccount(base, apiKey, netOptions())
      accountIdCache.set(cacheKey, me.id)
      deps.onAccountVerified?.(base, apiKey, me.id)
      return me.id
    } catch {
      return null
    }
  }

  const annotateOpenedBriefs = async (base: string, apiKey: string, items: WorkItem[]): Promise<WorkItem[]> => {
    if (!deps.paidBriefStore || items.length === 0) return items
    const accountId = await resolveAccountId(base, apiKey)
    if (!accountId) return items
    return items.map((item) => ({
      ...item,
      briefOpened: deps.paidBriefStore!.has(base, accountId, item.projectId),
    }))
  }

  /** settings.update 后立即重读可能只拿到旧引用，返回状态用本次写入值计算。 */
  const persist = async (
    patch: Partial<Config>,
    account: AccountWire | null,
    tokens: TokenBalance | null = null,
  ): Promise<SettingsRpcResult> => {
    if (!deps.setConfig) {
      return fail(
        'storage-unavailable',
        '设置存储当前不可用，无法保存 ConvFusion.com 凭据。请检查 DSH 的设置服务是否正常。',
      )
    }
    try {
      await deps.setConfig(patch)
    } catch (e) {
      return fail(
        'storage-unavailable',
        `保存凭据失败：${e instanceof Error ? e.message : String(e)}`,
      )
    }
    const merged: Config = { ...deps.getConfig(), ...patch }
    return { ok: true, value: buildAccountState(merged, env(), account, { tokens }) }
  }

  const persistConfigPatch = async (patch: Partial<Config>): Promise<SettingsRpcResult> => {
    if (!deps.setConfig) {
      return fail('storage-unavailable', '设置存储当前不可用，无法保存。请检查 DSH 的设置服务是否正常。')
    }
    try {
      await deps.setConfig(patch)
    } catch (e) {
      return fail('storage-unavailable', `保存失败：${e instanceof Error ? e.message : String(e)}`)
    }
    return { ok: true, value: {} }
  }

  const retrievalStatus = (config: Partial<Config>): RetrievalKeyStatus & { envVar: string } => ({
    ...describeOpenAlexKey(config, env()),
    envVar: OPENALEX_API_KEY_ENV,
  })

  const tryBalance = async (base: string, apiKey: string): Promise<TokenBalance | null> => {
    try {
      return await fetchTokenBalance(base, apiKey, netOptions())
    } catch {
      return null
    }
  }

  const serverFail = (e: unknown): SettingsRpcResult => {
    if (e instanceof ServerError) return fail(e.code, e.message)
    return fail('internal', e instanceof Error ? e.message : String(e))
  }

  const requestBase = (raw: unknown): string => {
    const given = typeof raw === 'string' ? raw.trim() : ''
    if (given) return normalizeBaseUrl(given)
    return normalizeBaseUrl(resolveServerUrl(deps.getConfig(), env()).url)
  }

  const credentialPatch = (config: Config, base: string, apiKey: string): Partial<Config> => {
    const slot = serverSlotOf(base, env())
    const legacy = (config.convfusionApiKey ?? '').trim()
    const migration: Partial<Config> = {}
    if (legacy) {
      if (!(config.convfusionDevApiKey ?? '').trim()) migration.convfusionDevApiKey = legacy
      migration.convfusionApiKey = ''
    }
    return {
      ...migration,
      serverUrl: base,
      ...(slot === 'development' ? { convfusionDevApiKey: apiKey } : { convfusionProdApiKey: apiKey }),
    }
  }

  const publishedStore: PublishedStore =
    deps.publishedStore ?? createMemoryPublishedStore()

  /** 服务端不对附件去重，按内容指纹只上传新增或变更文件。 */
  const diffAgainstUploaded = async (
    researchRoot: string,
    record: PublishedRecord | undefined,
  ): Promise<{ changed: string[]; unchanged: string[] }> => {
    const known = record?.files ?? {}
    const changed: string[] = []
    const unchanged: string[] = []
    for (const [relPath, digest] of Object.entries(known)) {
      const abs = resolve(researchRoot, relPath)
      if (!existsSync(abs)) continue
      const now = await fileDigest(abs)
      if (now === digest) unchanged.push(relPath)
      else changed.push(relPath)
    }
    return { changed, unchanged }
  }

  const attributeRecord = async (
    root: string,
    record: {
      workId?: string
      rootFingerprint?: string
      title?: string
      files?: Record<string, string>
    },
    workId: string | null,
    fingerprint: string | null,
    workName: string,
  ): Promise<'mine' | 'not-mine' | 'unknown'> => {
    if (record.workId) {
      if (!workId) return 'not-mine'
      return record.workId === workId ? 'mine' : 'not-mine'
    }
    if (record.rootFingerprint) {
      if (!fingerprint) return 'unknown'
      return record.rootFingerprint === fingerprint ? 'mine' : 'not-mine'
    }
    /** 指纹匹配可确认归属，指纹不匹配也可能只是文件在上次发布后被编辑。 */
    for (const [relPath, digest] of Object.entries(record.files ?? {}).slice(0, 3)) {
      try {
        if ((await fileDigest(resolve(root, relPath))) === digest) return 'mine'
      } catch {
      }
    }

    const nameAtPublish = (record.title ?? '').trim()
    if (!nameAtPublish) return 'mine'
    return nameAtPublish === workName.trim() ? 'mine' : 'unknown'
  }

  const hasConflictingPublication = (workId: string, fingerprint: string | null): boolean =>
    Boolean(fingerprint) && Object.values(publishedStore.all()).some((record) =>
      record.workId === workId && record.rootFingerprint && record.rootFingerprint !== fingerprint,
    )

  const publicationIdentity = (root: string): ReturnType<typeof readLocalIdentity> => {
    const identity = readLocalIdentity(root, deps.workIdentity, { requireVerifiedMarker: true })
    if (identity.workspaceId && hasConflictingPublication(identity.workspaceId, researchRootFingerprint(root))) {
      return { ...identity, workspaceId: null, conflict: true }
    }
    return identity
  }

  const recoverPublication = async (
    source: { root: string; title: string },
    base: string,
    apiKey: string,
    loadProjects: () => Promise<ServerProject[]>,
  ): Promise<PublishedRecord | undefined> => {
    const { root } = source
    const identity = publicationIdentity(root)
    if (identity.workspaceId) {
      for (const direction of PROJECT_DIRECTIONS) {
        if (await recordOn(source, base, direction, identity.workspaceId)) return
      }
    }

    const marker = readWorkMarker(root)
    const verifyLegacyMarker = !identity.workspaceId && identity.source === 'marker' && !marker?.rootFingerprint
    const workId = identity.workspaceId ?? (verifyLegacyMarker ? marker?.workspaceId : undefined)
    if (!workId || (marker?.serverUrl && serverAddressKey(marker.serverUrl) !== serverAddressKey(base))) return

    const directory = researchDirectoryIdentity(root)
    const fingerprint = researchRootFingerprint(root)
    if (!directory || hasConflictingPublication(workId, fingerprint)) return

    const matching = (await loadProjects()).filter((project) => project.workspaceId === workId)
    if (matching.length === 0) return
    const project = matching.length === 1 ? matching[0] : matching.find((entry) => entry.id === marker?.projectId)
    if (!project) {
      throw new ServerError('bad-request', '服务器上有多条发布使用同一个研究标识，无法确定更新目标。')
    }

    const [accountId, catalogue] = await Promise.all([
      resolveAccountId(base, apiKey),
      fetchProjectFilesWithIdentity(base, apiKey, project.id, { ...netOptions(), source: 'owner' }),
    ])
    if (!accountId || catalogue.workspaceId !== workId) {
      throw new ServerError('bad-response', '无法核对原有发布的账号或研究标识，请刷新后重试。')
    }
    if (verifyLegacyMarker) {
      const projectPath = joinPath(root, PROJECT_FILE)
      if (!lstatSync(projectPath).isFile()) return
      const digest = await fileDigest(projectPath)
      if (!catalogue.files.some((file) => file.relativePath === PROJECT_FILE && file.sha256 === digest)) return
    }

    const config = deps.getConfig()
    const current = publicationIdentity(root)
    const currentMarker = readWorkMarker(root)
    const sameLegacyMarker = verifyLegacyMarker && current.source === 'marker' &&
      currentMarker?.workspaceId === workId && !currentMarker.rootFingerprint &&
      currentMarker.projectId === marker?.projectId && currentMarker.serverUrl === marker?.serverUrl
    if (resolveConvFusionApiKey(config, env()) !== apiKey ||
        serverAddressKey(resolveServerUrl(config, env()).url) !== serverAddressKey(base) ||
        directory !== researchDirectoryIdentity(root) || fingerprint !== researchRootFingerprint(root) ||
        hasConflictingPublication(workId, fingerprint) || (current.workspaceId !== workId && !sameLegacyMarker)) {
      throw new ServerError('bad-request', '研究目录或登录信息已变更，请刷新后重试。')
    }

    if (current.workspaceId !== workId) {
      const migrated = makeWorkIdentity({
        workspaceId: workId, projectId: project.id, serverUrl: base, accountId, role: 'owner',
        ...(fingerprint ? { rootFingerprint: fingerprint } : {}),
      })
      deps.workIdentity?.set(root, migrated)
      writeWorkMarker(root, migrated)
      if (publicationIdentity(root).workspaceId !== workId) {
        throw new ServerError('bad-response', '无法保存核验后的研究标记，请检查本机目录权限。')
      }
    }

    const existing = publishedStore.get(root, project.direction)
    if (existing && serverAddressKey(existing.serverUrl) === serverAddressKey(base)) {
      if (existing.projectId === project.id && existing.accountId === accountId) return existing
      throw new ServerError('bad-request', '本地记录与服务器上的发布不一致，请刷新后重试。')
    }

    const uploadable = new Set(buildUploadPlan(root).categories
      .filter((category) => category.decision !== 'excluded')
      .flatMap((category) => category.files.map((file) => file.relPath)))
    const record: PublishedRecord = {
      direction: project.direction, projectId: project.id, workId, title: project.title,
      serverUrl: base, accountId, version: 0, publishedAt: '', updatedAt: project.updatedAt,
      serverVisibility: project.visibility, checkedAt: new Date().toISOString(),
      askingFee: project.askingFee,
      files: Object.fromEntries(catalogue.files
        .filter((file) => uploadable.has(file.relativePath))
        .map((file) => [file.relativePath, file.sha256])),
    }
    publishedStore.set(root, record)
    return record
  }

  const collectLocalWorks = async (): Promise<{
    available: boolean
    reason?: string
    items: LocalWorkItem[]
    sources: Map<string, { root: string; directory: string; title: string; progress: WorkspaceProgress }>
  }> => {
    const listed = deps.listLocalWorkspaces
      ? await deps.listLocalWorkspaces()
      : { available: false, reason: '宿主未提供工作区注册表读取接口', items: [] }
    const skillContent = (id: string): string | undefined => effectiveSkillContentById(id, deps.store)
    const items: LocalWorkItem[] = []
    const sources = new Map<string, { root: string; directory: string; title: string; progress: WorkspaceProgress }>()
    for (const w of listed.items) {
      let canonical = resolve(w.path)
      let isDir = false
      try {
        canonical = realpathSync(w.path)
        isDir = statSync(canonical).isDirectory()
      } catch {
        isDir = false
      }
      const missingDir = !isDir
      const root = researchWorkspaceOf(canonical)
      if (missingDir || !isResearchWorkspace(root)) continue
      const directory = researchDirectoryIdentity(root)
      let progress: WorkspaceProgress | null = null
      try {
        progress = buildWorkspaceProgress(captureProgress(root, skillContent))
      } catch {
      }
      const title = w.title.trim() || basename(canonical)
      const workNameForAttr = researchWorkName(root, title).name
      const identity = publicationIdentity(root)
      const idForAttr = identity.workspaceId
      const fingerprintForAttr = researchRootFingerprint(root)
      const published = await (async () => {
        const rows: LocalWorkItem['published'] = []
        if (identity.conflict) return rows
        for (const direction of PROJECT_DIRECTIONS) {
          const record = publishedStore.get(root, direction)
          if (!record) continue
          const mine = await attributeRecord(root, record, idForAttr, fingerprintForAttr, workNameForAttr)
          if (mine !== 'mine') continue
          rows.push({
            direction,
            projectId: record.projectId,
            version: record.version,
            updatedAt: record.updatedAt,
            serverUrl: record.serverUrl,
            accountId: record.accountId,
          })
        }
        return rows
      })()
      if (progress && directory) sources.set(w.id, { root, directory, title, progress })
      const workName = researchWorkName(root, title).name
      const workId = identity.workspaceId
      items.push({
        id: w.id,
        title,
        workName,
        workId,
        path: w.path,
        researchRoot: root,
        missingDir,
        stage: progress?.progress.stage ?? null,
        overall: progress?.overall ?? 0,
        counts: progress?.counts ?? [],
        paper: progress?.paper ?? false,
        clarity: progress?.need.clarity ?? 'unknown',
        updatedAt: w.updatedAt,
        published,
      })
    }
    return {
      available: listed.available,
      ...(listed.reason ? { reason: listed.reason } : {}),
      items,
      sources,
    }
  }

  const verifyPublished = async (
    items: LocalWorkItem[],
    apiKey: string | null,
    base: string,
  ): Promise<LocalWorkItem[]> => {
    const baseKey = serverAddressKey(base)
    const scoped = items.map((it) => ({
      ...it,
      published: it.published.filter((r) => serverAddressKey(r.serverUrl) === baseKey),
    }))
    if (!apiKey) return scoped
    const targets = scoped.flatMap((it) => it.published.map((r) => ({ item: it, record: r })))
    if (targets.length === 0) return scoped
    const checkedAt = new Date().toISOString()
    const checks = await Promise.all(
      targets.map(async ({ item, record }) => {
        try {
          const project = await fetchProject(base, apiKey, record.projectId, netOptions())
          return { item, record, visibility: project.visibility, workspaceId: project.workspaceId, gone: false }
        } catch (e) {
          return {
            item,
            record,
            visibility: null,
            workspaceId: undefined,
            gone: e instanceof ServerError && e.code === 'not-found',
          }
        }
      }),
    )
    for (const c of checks) {
      if (c.visibility === null && !c.gone) continue
      const record = publishedStore.get(c.item.researchRoot, c.record.direction)
      if (!record || record.projectId !== c.record.projectId || publicationIdentity(c.item.researchRoot).conflict) continue
      if (c.gone) publishedStore.remove(c.item.researchRoot, c.record.direction)
      else publishedStore.set(c.item.researchRoot, { ...record, serverVisibility: c.visibility!, checkedAt })
    }
    for (const c of checks) {
      if (!c.workspaceId) continue
      try {
        const identityOnDisk = publicationIdentity(c.item.researchRoot)
        if (identityOnDisk.workspaceId || identityOnDisk.conflict) continue
        if (publishedStore.get(c.item.researchRoot, c.record.direction)?.projectId !== c.record.projectId) continue
        const identity = makeWorkIdentity({
          workspaceId: c.workspaceId,
          projectId: c.record.projectId,
          serverUrl: base,
          accountId: c.record.accountId,
          role: 'owner',
          ...(researchRootFingerprint(c.item.researchRoot)
            ? { rootFingerprint: researchRootFingerprint(c.item.researchRoot) as string }
            : {}),
        })
        deps.workIdentity?.set(c.item.researchRoot, identity)
        writeWorkMarker(c.item.researchRoot, identity)
      } catch {
      }
    }
    for (const c of checks) {
      const visible = !c.gone && (c.visibility === null || c.visibility === 'PUBLISHED')
      if (!visible) c.item.published = c.item.published.filter((r) => r !== c.record)
    }
    for (const it of scoped) {
      if (it.workId) continue
      it.workId = publicationIdentity(it.researchRoot).workspaceId
    }
    const serverHasIds = checks.some((c) => c.workspaceId !== undefined)
    if (serverHasIds) {
      for (const it of scoped) {
        if (!it.workId && it.published.length > 0) it.published = []
      }
    }
    return scoped
  }

  const recordOn = async (
    item: { root: string; title: string },
    base: string,
    direction: ProjectDirection,
    workId: string | null,
  ): Promise<PublishedRecord | undefined> => {
    const root = item.root
    const record = publishedStore.get(root, direction)
    if (!record) return undefined
    if (serverAddressKey(record.serverUrl) !== serverAddressKey(base)) return undefined
    /** 归属不明时禁止沿用发布记录，避免把新研究写入同一路径的旧项目。 */
    const mine = await attributeRecord(
      root,
      record,
      workId,
      researchRootFingerprint(root),
      researchWorkName(root, item.title).name,
    )
    return mine === 'mine' ? record : undefined
  }

  const syncRecordsFromWorkList = (items: WorkItem[]): void => {
    if (items.length === 0) return
    const ids = new Set(items.map((it) => it.projectId))
    const checkedAt = new Date().toISOString()
    for (const record of Object.values(publishedStore.all())) {
      if (!ids.has(record.projectId)) continue
      if (record.serverVisibility === 'PUBLISHED' && record.checkedAt) continue
      publishedStore.updateByProject(record.projectId, { serverVisibility: 'PUBLISHED', checkedAt })
    }
  }

  const dispatch = async (endpoint: string, payload: unknown, downloadControl?: SettingsDownloadControl, upload?: UploadControl): Promise<SettingsRpcResult> => {
    const p = (payload ?? {}) as Record<string, unknown>
    try {
      switch (endpoint) {
        case 'state':
          return { ok: true, value: state() }

        case 'dependencies/check':
          return { ok: true, value: describeLocalDependencies() }

        case 'retrieval/saveKey': {
          const apiKey = asString(p.apiKey).trim()
          if (!apiKey) return fail('bad-request', '请填写 OpenAlex API Key。')
          const saved = await persistConfigPatch({ openalexApiKey: apiKey })
          if (!saved.ok) return saved
          return { ok: true, value: { retrieval: retrievalStatus({ ...deps.getConfig(), openalexApiKey: apiKey }) } }
        }

        case 'retrieval/clearKey': {
          const cleared = await persistConfigPatch({ openalexApiKey: '' })
          if (!cleared.ok) return cleared
          return { ok: true, value: { retrieval: retrievalStatus({ ...deps.getConfig(), openalexApiKey: '' }) } }
        }

        case 'version/check':
          return { ok: true, value: await checkGitHubVersion(p.refresh === true) }

        case 'progress/workspace': {
          const sessionId = asString(p.sessionId)
          const sessionWorkspace = deps.resolveSessionWorkspace?.(sessionId)
          const root = sessionWorkspace
            ? (deps.resolveProgressWorkspace ?? researchWorkspaceOf)(sessionWorkspace)
            : undefined
          if (!root || !isResearchWorkspace(root)) {
            return {
              ok: true,
              value: {
                protocol: HOST_PROTOCOL,
                sessionId,
                workspace: sessionWorkspace ?? null,
                research: false,
                report: null,
                lastTurn: null,
              },
            }
          }
          const skillContent = (id: string): string | undefined => effectiveSkillContentById(id, deps.store)
          const snapshot = captureProgress(root, skillContent)
          return {
            ok: true,
            value: {
              protocol: HOST_PROTOCOL,
              sessionId,
              workspace: root,
              research: true,
              report: buildWorkspaceProgress(snapshot),
              lastTurn: latestTurnReport(sessionId) ?? null,
            },
          }
        }

        case 'customization/save': {
          const skillId = asString(p.skillId)
          const section = asString(p.section)
          if (!skillId || !section) return fail('bad-request', 'skillId 与 section 都不能为空。')
          if (!CUSTOMIZABLE_SECTIONS.includes(section)) {
            return fail('not-customizable', `\`${section}\` 不是允许定制的章节。`)
          }
          const text = typeof p.text === 'string' ? p.text : ''
          deps.store.set(skillId, section, text)
          return { ok: true, value: state() }
        }

        case 'customization/reset': {
          const skillId = asString(p.skillId)
          const section = asString(p.section)
          if (!skillId || !section) return fail('bad-request', 'skillId 与 section 都不能为空。')
          deps.store.set(skillId, section, '')
          return { ok: true, value: state() }
        }

        case 'customization/resetSkill': {
          const skillId = asString(p.skillId)
          if (!skillId) return fail('bad-request', 'skillId 不能为空。')
          clearAllCustomizations(deps.store, skillId)
          return { ok: true, value: state() }
        }

        case 'customization/resetAll': {
          clearAllCustomizations(deps.store)
          return { ok: true, value: state() }
        }


        case 'account/state':
          return { ok: true, value: buildAccountState(deps.getConfig(), env(), null) }

        case 'account/gpu-hosts': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          try {
            const base = resolveServerUrl(config, env()).url
            return { ok: true, value: await fetchAssignedGpuHosts(base, apiKey, netOptions()) }
          } catch (e) {
            if (e instanceof ServerError && e.httpStatus === 404) {
              return fail('gpu-hosts-unavailable', '当前服务器暂不支持 GPU 主机列表。')
            }
            return serverFail(e)
          }
        }

        case 'account/email-notifications':
        case 'account/email-notifications/save': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          const accountId = asString(p.accountId)
          const preference = p.preference
          const enabled = p.enabled
          try {
            if (endpoint === 'account/email-notifications/save') {
              if (!accountId || typeof enabled !== 'boolean'
                || (preference !== 'email_research_updates' && preference !== 'email_new_work')) {
                return fail('bad-request', '邮件通知设置参数有误。')
              }
              const value = await fetchEmailNotificationPreferences(base, apiKey, netOptions(), {
                account_id: accountId, preference, enabled,
              })
              return { ok: true, value }
            }
            return { ok: true, value: await fetchEmailNotificationPreferences(base, apiKey, netOptions()) }
          } catch (e) {
            if (e instanceof ServerError && e.httpStatus === 404) {
              return fail('email-notifications-unavailable', '当前服务器暂不支持邮件通知设置。')
            }
            return serverFail(e)
          }
        }

        case 'account/decision-assist': {
          if (typeof p.enabled !== 'boolean') return fail('bad-request', '启用状态必须为布尔值。')
          return await persist({ decisionAssistEnabled: p.enabled }, null)
        }

        case 'account/probe': {
          let base: string
          try {
            base = requestBase(p.serverUrl)
          } catch (e) {
            return serverFail(e)
          }
          try {
            const opts = netOptions() ?? {}
            await probeServerHealth(base, {
              ...opts,
              timeoutMs: Math.min(opts.timeoutMs ?? SERVER_TIMEOUT_MS, SERVER_TIMEOUT_MS),
            })
            return { ok: true, value: { reachable: true, url: base, reason: null } }
          } catch (e) {
            return {
              ok: true,
              value: { reachable: false, url: base, reason: e instanceof Error ? e.message : String(e) },
            }
          }
        }

        case 'account/serverUrl': {
          const raw = asString(p.serverUrl).trim()
          let base = ''
          if (raw) {
            try {
              base = requestBase(raw)
            } catch (e) {
              return serverFail(e)
            }
          }
          return await persist({ serverUrl: base }, null)
        }

        case 'account/login': {
          const apiKey = normalizeApiKey(asString(p.apiKey))
          if (!apiKey) return fail('bad-request', '请填写 ConvFusion.com 的 API Key（cf_live_…）。')
          let base: string
          try {
            base = requestBase(p.serverUrl)
          } catch (e) {
            return serverFail(e)
          }
          try {
            const account = await fetchAccount(base, apiKey, netOptions())
            const tokens = await tryBalance(base, apiKey)
            const result = await persist(credentialPatch(deps.getConfig(), base, apiKey), account, tokens)
            if (result.ok) deps.onAccountVerified?.(base, apiKey, account.id)
            return result
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'account/register': {
          const invitationCode = asString(p.invitationCode)
          const email = asString(p.email)
          const displayName = asString(p.displayName)
          if (!invitationCode) return fail('bad-request', '请填写邀请码（cf_inv_…）。')
          if (!email) return fail('bad-request', '请填写邮箱（必须与邀请码指定的邮箱一致）。')
          if (!displayName) return fail('bad-request', '请填写显示名。')
          let base: string
          try {
            base = requestBase(p.serverUrl)
          } catch (e) {
            return serverFail(e)
          }
          try {
            const { account, apiKey } = await acceptInvitation(
              base,
              { invitationCode, email, displayName },
              netOptions(),
            )
            const tokens = await tryBalance(base, apiKey)
            const result = await persist(credentialPatch(deps.getConfig(), base, apiKey), account, tokens)
            if (result.ok) deps.onAccountVerified?.(base, apiKey, account.id)
            return result
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'account/verify': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          try {
            const account = await fetchAccount(base, apiKey, netOptions())
            deps.onAccountVerified?.(base, apiKey, account.id)
            const tokens = await tryBalance(base, apiKey)
            return { ok: true, value: buildAccountState(config, env(), account, { tokens }) }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'account/tokens': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          try {
            const tokens = await fetchTokenBalance(base, apiKey, netOptions())
            return { ok: true, value: { tokens } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'account/usage': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          const usage = await fetchUsage(base, apiKey, netOptions())
          return { ok: true, value: { usage } }
        }

        case 'account/storage-purchase': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          const { gb, bytesPerToken } = p
          const accountId = asString(p.accountId)
          const intentKey = asString(p.intentKey)
          if (typeof gb !== 'number' || !Number.isInteger(gb) || gb < 1 || gb > 10_000
            || typeof bytesPerToken !== 'number' || !Number.isSafeInteger(bytesPerToken) || bytesPerToken <= 0
            || !accountId || !/^[a-zA-Z0-9-]{1,128}$/.test(intentKey)) {
            return fail('bad-request', '存储购买参数有误。')
          }
          if (p.serverUrl !== base) return fail('storage-account-changed', '服务器已切换，请重新确认购买。')

          try {
            const account = await fetchAccount(base, apiKey, netOptions())
            if (account.id !== accountId) return fail('storage-account-changed', '登录账号已切换，请重新确认购买。')
          } catch (e) {
            return serverFail(e)
          }
          const usage = await fetchUsage(base, apiKey, netOptions())
          if (!usage) return fail('storage-price-unavailable', '暂时无法读取存储价格。')
          if (usage.storage.bytesPerToken !== bytesPerToken) {
            return fail('storage-price-changed', '存储单价已更新，请核对费用后再购买。')
          }

          try {
            const receipt = await purchaseStorage(base, apiKey, gb, intentKey, netOptions())
            return { ok: true, value: receipt }
          } catch (e) {
            if (e instanceof ServerError && e.httpStatus === 404) {
              return fail('storage-purchase-unavailable', '当前服务器暂不支持购买存储空间。')
            }
            if (e instanceof ServerError && e.httpStatus && e.httpStatus < 500) return serverFail(e)
            return fail('storage-purchase-unconfirmed', '暂时无法确认购买结果。')
          }
        }

        case 'account/logout': {
          /** 只清当前服务器的凭据。清开发槽时同时清旧单值字段，避免凭据从回退路径恢复。 */
          const config = deps.getConfig()
          const slot = serverSlotOf(resolveServerUrl(config, env()).url, env())
          return await persist(
            slot === 'development'
              ? { convfusionDevApiKey: '', convfusionApiKey: '' }
              : { convfusionProdApiKey: '' },
            null,
          )
        }

        case 'account/recharge-request': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const amount = Number(p.amount)
          if (!Number.isInteger(amount) || amount <= 0) {
            return fail('bad-request', '申请数量必须是正整数。')
          }
          const reason = asString(p.reason).trim()
          if (reason.length > 500) {
            return fail('bad-request', '申请理由最多 500 字。')
          }
          const base = resolveServerUrl(config, env()).url
          try {
            const request = await submitRechargeRequest(
              base,
              apiKey,
              { amount, ...(reason ? { reason } : {}) },
              netOptions(),
            )
            return { ok: true, value: { request } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'account/recharge-requests': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const base = resolveServerUrl(config, env()).url
          try {
            const items = await fetchRechargeRequests(base, apiKey, netOptions())
            return { ok: true, value: { items } }
          } catch (e) {
            return serverFail(e)
          }
        }


        case 'work/mine': {
          const listed = await collectLocalWorks()
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          const base = resolveServerUrl(config, env()).url
          const items = await verifyPublished(listed.items, apiKey, base)
          const serverProjects = apiKey
            ? await fetchProjects(base, apiKey, netOptions()).catch(() => [])
            : []
          if (apiKey && serverProjects.length > 0) {
            await Promise.all(items.map(async (item) => {
              const record = await recoverPublication(
                { root: item.researchRoot, title: item.title }, base, apiKey, async () => serverProjects,
              ).catch(() => undefined)
              if (record?.workId) item.workId = record.workId
            }))
          }
          const publishedRemote = serverProjects.filter((p) => p.visibility === 'PUBLISHED')
          const attachedProjects = new Set(items.flatMap((it) => it.published.map((r) => r.projectId)))
          const baseKey = serverAddressKey(base)
          const detachedById = new Map<string, LocalWorkItem>()
          const servedProjects = new Set<string>()

          const byWorkId = new Map<string, LocalWorkItem>()
          for (const it of items) {
            if (it.workId) byWorkId.set(it.workId, it)
          }
          for (const p of publishedRemote) {
            const workId = p.workspaceId ?? null
            const local = workId ? byWorkId.get(workId) : undefined
            const recordRow = {
              direction: p.direction,
              projectId: p.id,
              version: 0,
              updatedAt: p.updatedAt,
              serverUrl: base,
              accountId: '',
            }
            if (local) {
              if (!local.published.some((r) => r.projectId === p.id)) local.published.push(recordRow)
              attachedProjects.add(p.id)
              continue
            }
            const name = (p.workName ?? '').trim() || p.title || workId || p.id
            const key = workId ?? `project:${p.id}`
            servedProjects.add(p.id)
            const existing = detachedById.get(key)
            if (existing) {
              if (!existing.published.some((r) => r.projectId === p.id)) existing.published.push(recordRow)
              continue
            }
            detachedById.set(key, {
              id: `published:${key}`,
              title: name,
              workName: name,
              workId,
              path: '',
              researchRoot: '',
              missingDir: true,
              stage: null,
              overall: 0,
              counts: [],
              paper: false,
              clarity: 'unknown',
              updatedAt: p.updatedAt,
              published: [recordRow],
              detached: true,
            })
          }
          for (const record of Object.values(publishedStore.all())) {
            if (attachedProjects.has(record.projectId)) continue
            if (servedProjects.has(record.projectId)) continue
            if (serverAddressKey(record.serverUrl) !== baseKey) continue
            servedProjects.add(record.projectId)
            const key = record.workId ?? `project:${record.projectId}`
            const existing = detachedById.get(key)
            const row = {
              direction: record.direction,
              projectId: record.projectId,
              version: record.version,
              updatedAt: record.updatedAt,
              serverUrl: record.serverUrl,
              accountId: record.accountId,
            }
            if (existing) {
              existing.published.push(row)
              continue
            }
            const name = (record.title ?? '').trim() || record.workId || record.projectId
            detachedById.set(key, {
              id: `published:${key}`,
              title: name,
              workName: name,
              workId: record.workId ?? null,
              path: '',
              researchRoot: '',
              missingDir: true,
              stage: null,
              overall: 0,
              counts: [],
              paper: false,
              clarity: 'unknown',
              updatedAt: record.updatedAt,
              published: [row],
              detached: true,
            })
          }
          return {
            ok: true,
            value: {
              items: [...items, ...detachedById.values()],
              registry: {
                available: listed.available,
                ...(listed.reason ? { reason: listed.reason } : {}),
              },
            },
          }
        }

        case 'work/uploadPlan': {
          const id = asString(p.id)
          if (!id) return fail('bad-request', '缺少研究工作 id。')
          const direction = asDirection(p.direction)
          const listed = await collectLocalWorks()
          const source = listed.sources.get(id)
          if (!source) return fail('not-found', '找不到这个本机研究项目（或其研究状态读不出来）。')
          const plan: UploadPlan = buildUploadPlan(source.root)
          const workName = researchWorkName(source.root, source.title)
          const config = deps.getConfig()
          const base = resolveServerUrl(config, env()).url
          const apiKey = resolveConvFusionApiKey(config, env())
          if (apiKey) {
            await recoverPublication(source, base, apiKey, () => fetchProjects(base, apiKey, netOptions())).catch(() => undefined)
          }
          const directory = source.directory
          const localIdentity = publicationIdentity(source.root)
          const fingerprint = researchRootFingerprint(source.root)
          const record = localIdentity.conflict ? undefined : await recordOn(source, base, direction, localIdentity.workspaceId)
          const publicationTarget = createHash('sha256').update(JSON.stringify([
            base, direction, directory, fingerprint, localIdentity.workspaceId, localIdentity.conflict, record?.projectId,
          ])).digest('hex')
          const remembered = record?.selection ?? null
          const recommended = plan.categories
            .filter((c) => c.decision === 'recommended')
            .flatMap((c) => c.files.filter((f) => !f.relPath.endsWith('/')).map((f) => f.relPath))
          const exist = new Set([...recommended, ...plan.categories.filter((c) => c.decision === 'optional').flatMap((c) => c.files.map((f) => f.relPath))])
          const effective =
            remembered === null
              ? recommended
              : [...new Set([...remembered.filter((r) => exist.has(r)), ...recommended])]
          const diff = await diffAgainstUploaded(source.root, record)
          const knownFiles = record?.files ?? {}
          const added = effective.filter((r) => !(r in knownFiles))
          const changedAll = [...new Set([...diff.changed, ...added])]
          const usage = apiKey
            ? await fetchUsage(resolveServerUrl(config, env()).url, apiKey, netOptions())
            : null
          return {
            ok: true,
            value: {
              projectId: id,
              root: source.root,
              title: workName.name,
              workspaceTitle: source.title,
              workNameSource: workName.source,
              direction,
              publicationTarget,
              identityConflict: localIdentity.conflict,
              canPublishAsNew: Boolean(localIdentity.conflict || localIdentity.workspaceId || record),
              plan,
              selection: effective,
              remembered: remembered !== null,
              changed: changedAll,
              unchangedCount: diff.unchanged.filter((r) => effective.includes(r)).length,
              usage,
              askingFee: typeof record?.askingFee === 'number' ? record.askingFee : null,
               priceGuide: apiKey
                 ? await fetchPriceGuide(resolveServerUrl(config, env()).url, apiKey, netOptions())
                 : null,
            },
          }
        }

        case 'work/publish': {
          const config = upload?.config ?? deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const id = asString(p.id)
          if (!id) return fail('bad-request', '缺少研究工作 id。')
          const direction = asDirection(p.direction)
          const askingFeeRaw = (p as { askingFee?: unknown }).askingFee
          let askingFee: number | undefined
          if (askingFeeRaw !== undefined && askingFeeRaw !== null) {
            const n = typeof askingFeeRaw === 'number' ? askingFeeRaw :
              typeof askingFeeRaw === 'string' && /^\d+$/.test(askingFeeRaw.trim()) ? Number(askingFeeRaw) : NaN
            if (!Number.isInteger(n) || n < 1) {
              return fail('bad-request', '挂牌价必须是 ≥ 1 的整数 Token（不支持免费）。')
            }
            if (n > 1_000_000) return fail('bad-request', '挂牌价超出了服务器允许的上限。')
            askingFee = n
          }
          const listed = await collectLocalWorks()
          const source = listed.sources.get(id)
          if (!source) return fail('not-found', '找不到这个本机研究项目（或其研究状态读不出来）。')
          const base = resolveServerUrl(config, env()).url
          const directory = source.directory
          const publishAsNew = p.publishAsNew === true
          if (!publishAsNew) {
            try {
              await recoverPublication(source, base, apiKey, () => fetchProjects(base, apiKey, netOptions()))
            } catch (error) {
              return serverFail(error)
            }
          }
          const fingerprint = researchRootFingerprint(source.root)
          const localIdentity = publicationIdentity(source.root)
          const target = asString(p.publicationTarget)
          if (publishAsNew && !target) return fail('bad-request', '请打开发布确认窗口后选择「作为新研究发布」。')
          if (localIdentity.conflict && !publishAsNew) {
            return fail('work-identity-conflict', '无法确认本机研究标识属于当前目录。确认是另一项研究后，请选择「作为新研究发布」。')
          }
          const selectionProvided = Array.isArray(p.selection)
          const remember = p.remember !== false
          try {
            const me = await fetchAccount(base, apiKey, netOptions())
            const { content, missing, workName } = buildPublishContent({
              researchRoot: source.root,
              workspaceTitle: source.title,
              progress: source.progress,
              generatedAt: new Date().toISOString(),
            })
            const savedRecord = localIdentity.conflict ? undefined : await recordOn(source, base, direction, localIdentity.workspaceId)
            const expectedTarget = createHash('sha256').update(JSON.stringify([
              base, direction, directory, fingerprint, localIdentity.workspaceId, localIdentity.conflict, savedRecord?.projectId,
            ])).digest('hex')
            const checkDirectory = (): void => {
              if (directory !== researchDirectoryIdentity(source.root) || fingerprint !== researchRootFingerprint(source.root)) {
                throw new ServerError('bad-request', '研究目录已变更，请重新打开发布确认窗口。')
              }
            }
            if (target && target !== expectedTarget) {
              return fail('publication-target-changed', '研究目录或发布记录已变更，请重新打开发布确认窗口。')
            }
            const previous = publishAsNew ? undefined : savedRecord
            const otherDirection = PROJECT_DIRECTIONS.find((d) => d !== direction)
            const otherRecord = !publishAsNew && otherDirection
              ? await recordOn(source, base, otherDirection, localIdentity.workspaceId)
              : undefined
            if (otherRecord && !previous) {
              const otherLabel = otherDirection === 'SEEK_STUDENT' ? '导师出题（招学生）' : '学生发布工作（求指导）'
              return fail(
                'already-published',
                `这项工作已经以「${otherLabel}」发布过了。一个研究工作只能属于一个方向 —— ` +
                  `要继续更新请点同一个按钮（【更新】），不能改发到另一个方向。`,
              )
            }
            const reusable = previous && previous.serverUrl === base && previous.accountId === me.id
            let projectId = reusable ? previous.projectId : ''
            let retiredProjectId: string | undefined
            let created = false
            let renameFailed: string | null = null
            /** 状态、附件和发布请求都携带工作身份，供服务器拒绝跨研究写入。 */
            let workIdForWrite: string | null = publishAsNew ? null : localIdentity.workspaceId

            const rememberIdentity = (workspaceId: string | null | undefined): void => {
              const id = normalizeWorkspaceId(workspaceId)
              if (!id) return
              checkDirectory()
              const identity = makeWorkIdentity({
                workspaceId: id,
                projectId,
                serverUrl: base,
                accountId: me.id,
                role: 'owner',
                ...(fingerprint ? { rootFingerprint: fingerprint } : {}),
              })
              try {
                deps.workIdentity?.set(source.root, identity)
              } catch {
              }
              writeWorkMarker(source.root, identity)
            }

            const create = async (): Promise<string> => {
              upload?.signal.throwIfAborted()
              checkDirectory()
              const creationId = upload || publishAsNew ? createHash('sha256').update(JSON.stringify([
                base, me.id, direction, directory, fingerprint, retiredProjectId, publishAsNew ? target : workIdForWrite,
              ])).digest('hex').slice(0, 32) : undefined
              const project = await createProject(
                base,
                apiKey,
                {
                  title: workName,
                  ...(creationId ? { creationId } : {}),
                  description: content.summary ? content.summary : undefined,
                  ...(direction === 'SEEK_STUDENT' ? { direction } : {}),
                  ...(workIdForWrite ? { workspaceId: workIdForWrite } : {}),
                  ...(askingFee !== undefined ? { askingFee } : {}),
                },
                netOptions(),
              )
              created = true
              workIdForWrite = normalizeWorkspaceId(project.workspaceId) ?? workIdForWrite
              if (publishAsNew && (!workIdForWrite || workIdForWrite === localIdentity.workspaceId)) {
                throw new ServerError('bad-response', '服务器未返回新的研究身份。')
              }
              return project.id
            }
            checkDirectory()
            if (!projectId) projectId = await create()
            if (!created && !localIdentity.workspaceId) {
              try {
                const project = await fetchProject(base, apiKey, projectId, netOptions())
                rememberIdentity(project.workspaceId)
                workIdForWrite = workIdForWrite ?? normalizeWorkspaceId(project.workspaceId)
              } catch {
              }
            }
            let uploaded: { version: number; contentHash: string }
            let digests: Record<string, string>
            let skipped: ReturnType<typeof planUploadBatches>['skipped']
            let skippedExisting: number
            let uploadedFiles = 0
            let uploadedBytes = 0
            const plan = buildUploadPlan(source.root)
            const recommendedFiles = plan.categories
              .filter((c) => c.decision === 'recommended')
              .flatMap((c) => c.files.filter((f) => !f.relPath.endsWith('/')).map((f) => f.relPath))
            const optionalFiles = plan.categories
              .filter((c) => c.decision === 'optional')
              .flatMap((c) => c.files.map((f) => f.relPath))
            const selectable = new Set([...recommendedFiles, ...optionalFiles])
            const selected = selectionProvided
              ? (p.selection as unknown[]).filter((x): x is string => typeof x === 'string')
              : (previous?.selection ?? []).length > 0
                ? [...new Set([...(previous?.selection ?? []).filter((r) => selectable.has(r)), ...recommendedFiles])]
                : recommendedFiles
            if (upload) {
              upload.signal.throwIfAborted()
              if (reusable && !created) {
                try {
                  await fetchProject(base, apiKey, projectId, netOptions())
                } catch (error) {
                  if (!(error instanceof ServerError) || error.code !== 'not-found') throw error
                  retiredProjectId = projectId
                  projectId = await create()
                }
              }
              const baseVersion = await readStateVersion(base, apiKey, projectId, netOptions())
              checkDirectory()
              if (selected.some((path) => !selectable.has(path))) {
                return fail('bad-request', '所选文件已变更，请重新打开上传清单。')
              }
              const result = await transferWorkspace(
                base, apiKey, projectId, source.root, selected, netOptions(workIdForWrite) ?? {},
                upload, uploadTimeoutForBytes, { content, baseVersion, checkSource: checkDirectory },
              )
              const receipt = result.receipt
              if (receipt.version === null || receipt.content_hash === null) {
                return fail('bad-response', '服务器未返回研究状态版本。')
              }
              uploaded = { version: receipt.version, contentHash: receipt.content_hash }
              uploadedFiles = receipt.uploaded
              uploadedBytes = receipt.uploaded_bytes
              skippedExisting = receipt.skipped_existing
              skipped = result.skipped
              digests = Object.fromEntries(result.manifest.map((file) => [file.path, file.sha256]))
            } else {
              // 同一次保存复用幂等键。409 重基改变请求正文后换新键。
              const saveState = async (baseVersion: number | null) => {
                checkDirectory()
                return uploadResearchState(
                  base,
                  apiKey,
                  projectId,
                  {
                    baseVersion,
                    content: content as unknown as Record<string, unknown>,
                    intentKey: crypto.randomUUID(),
                  },
                  netOptions(workIdForWrite),
                )
              }
              const saveStateWithRebase = async (version: number | null) => {
                try {
                  return await saveState(version)
                } catch (e) {
                  if (!(e instanceof ServerError) || e.code !== 'version-conflict') throw e
                  const latest =
                    e.currentVersion ?? (await readStateVersion(base, apiKey, projectId, netOptions()))
                  return await saveState(latest)
                }
              }

              try {
                uploaded = await saveStateWithRebase(
                  await readStateVersion(base, apiKey, projectId, netOptions()),
                )
              } catch (e) {
                if (!reusable || !(e instanceof ServerError) || e.code !== 'not-found') throw e
                checkDirectory()
                publishedStore.remove(source.root, direction)
                projectId = await create()
                uploaded = await saveStateWithRebase(
                  await readStateVersion(base, apiKey, projectId, netOptions()),
                )
              }
              const previousFiles = previous?.files ?? {}
              const toUpload: string[] = []
              digests = { ...previousFiles }
              for (const relPath of selected) {
                const abs = resolve(source.root, relPath)
                let digest: string
                try {
                  digest = await fileDigest(abs)
                } catch {
                  continue
                }
                digests[relPath] = digest
                if (previousFiles[relPath] !== digest) toUpload.push(relPath)
              }
              const { batches, skipped: oversize } = planUploadBatches(source.root, toUpload)
              skipped = oversize
              skippedExisting = selected.length - toUpload.length
              const sizes = new Map<string, number>()
              for (const c of plan.categories) for (const f of c.files) sizes.set(f.relPath, f.size)
              const skippedSet = new Set(skipped.map((x) => x.relPath))
              const sending = toUpload.filter((rel) => !skippedSet.has(rel))
              const progress = beginUploadProgress(
                [projectId, id],
                sending.length,
                sending.reduce((n, rel) => n + (sizes.get(rel) ?? 0), 0),
              )
              for (const batch of batches) {
                checkDirectory()
                const payload: Array<{ relPath: string; bytes: Uint8Array }> = []
                for (const relPath of batch) {
                  try {
                    const { readFile } = await import('node:fs/promises')
                    payload.push({ relPath, bytes: await readFile(resolve(source.root, relPath)) })
                  } catch {
                  }
                }
                if (payload.length === 0) continue
                checkDirectory()
                const results = await uploadProjectFiles(base, apiKey, projectId, payload, {
                  stateVersion: uploaded.version,
                  ...netOptions(workIdForWrite),
                })
                uploadedFiles += results.length
                uploadedBytes += results.reduce((n, r) => n + r.size, 0)
                progress.doneFiles = uploadedFiles
                progress.sentBytes = uploadedBytes
              }
              progress.running = false

            }

            checkDirectory()
            const { visibility, chargedTokens } = await publishProject(base, apiKey, projectId, {
              intentKey: `convfusion-dsh-publish-${projectId}-v${uploaded.version}`,
              ...netOptions(workIdForWrite),
            })
            const priceChanged = reusable && askingFee !== undefined && previous?.askingFee !== askingFee
            if (reusable && (previous?.title !== workName || priceChanged)) {
              try {
                await updateProject(
                  base,
                  apiKey,
                  projectId,
                  {
                    title: workName,
                    ...(priceChanged && askingFee !== undefined ? { askingFee } : {}),
                  },
                  netOptions(),
                )
              } catch (e) {
                if (!(e instanceof ServerError && e.code === 'not-found')) {
                  renameFailed = e instanceof ServerError ? e.message : String(e)
                }
              }
            }
            const now = new Date().toISOString()
            const record: PublishedRecord = {
              direction,
              projectId,
              title: renameFailed ? previous?.title : workName,
              serverUrl: base,
              accountId: me.id,
              version: uploaded.version,
              contentHash: uploaded.contentHash,
              publishedAt: reusable ? previous?.publishedAt || now : now,
              updatedAt: now,
              files: digests,
              ...(askingFee !== undefined && !renameFailed
                ? { askingFee }
                : reusable && !created && previous?.askingFee !== undefined ? { askingFee: previous.askingFee } : {}),
              ...(remember ? { selection: selected } : {}),
            }
            checkDirectory()
            if (created) rememberIdentity(workIdForWrite)
            publishedStore.set(source.root, record)
            return {
              ok: true,
              value: {
                published: {
                  direction,
                  title: workName,
                  ...(renameFailed ? { renameFailed } : {}),
                  projectId,
                  version: uploaded.version,
                  visibility,
                  created,
                  updatedAt: now,
                  chargedTokens,
                },
                attachments: {
                  selected: selected.length,
                  uploaded: uploadedFiles,
                  uploadedBytes,
                  skippedExisting,
                  oversize: skipped,
                },
                missing,
              },
            }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'work/list': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const direction = p.direction === undefined ? undefined : asDirection(p.direction)
          try {
            const base = resolveServerUrl(config, env()).url
            const items: WorkItem[] = await fetchWorkList(base, apiKey, netOptions(), direction)
            syncRecordsFromWorkList(items)
            return { ok: true, value: { items: await annotateOpenedBriefs(base, apiKey, items) } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'work/summary': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          try {
            const base = resolveServerUrl(config, env()).url
            const work: WorkItem = await fetchWorkSummary(base, apiKey, projectId, netOptions())
            return { ok: true, value: { work } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'work/brief': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          const intentKey = asString(p.intentKey)
          if (!intentKey) return fail('bad-request', '缺少 intentKey（一次查看意图的幂等键）。')
          try {
            const base = resolveServerUrl(config, env()).url
            const brief: WorkBrief = await fetchWorkBrief(base, apiKey, projectId, intentKey, netOptions())
            const accountId = await resolveAccountId(base, apiKey)
            if (accountId) deps.paidBriefStore?.mark(base, accountId, projectId)
            return { ok: true, value: { brief } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/fee-suggestion': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const jcr = asJcrLevel(p.jcrLevel)
          const ccf = asCcfLevel(p.ccfLevel)
          const level: PaperLevel | null =
            jcr !== null ? { system: 'JCR', level: jcr } : ccf !== null ? { system: 'CCF', level: ccf } : null
          if (level === null && (p.jcrLevel !== undefined || p.ccfLevel !== undefined)) {
            return fail('bad-request', '论文等级不合法：JCR 只能填 1–4，CCF 只能填 A/B/C。')
          }
          try {
            const base = resolveServerUrl(config, env()).url
            const suggestion: FeeSuggestion = await fetchFeeSuggestion(base, apiKey, netOptions(), level)
            return { ok: true, value: { suggestion } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/propose': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          const guidanceScope = asString(p.guidanceScope)
          if (!guidanceScope) return fail('bad-request', '指导范围不能为空。')
          const totalFee = asInt(p.totalFee)
          const depositAmount = asInt(p.depositAmount)
          const successPaymentAmount = asInt(p.successPaymentAmount)
          const condition = asRecordLike(p.successCondition)
          if (!totalFee || !depositAmount || !condition) {
            return fail('bad-request', '费用或成功条件不完整。')
          }
          if (depositAmount + successPaymentAmount !== totalFee) {
            return fail('bad-request', '押金 + 成功付款必须等于总费用。')
          }
          const type = asString(condition.type)
          if (!type) return fail('bad-request', '缺少成功条件类型。')
          const jcr = asJcrLevel(condition.jcrLevel)
          const ccf = asCcfLevel(condition.ccfLevel)
          if ((condition.jcrLevel !== undefined && jcr === null) || (condition.ccfLevel !== undefined && ccf === null)) {
            return fail('bad-request', '论文等级不合法：JCR 只能填 1–4，CCF 只能填 A/B/C。')
          }
          try {
            const base = resolveServerUrl(config, env()).url
            const proposal: MentorshipProposal = await fetchPropose(base, apiKey, projectId, {
              guidanceScope,
              totalFee,
              depositAmount,
              successPaymentAmount,
              successCondition: {
                type,
                description: asString(condition.description) || null,
                ...(jcr === null ? {} : { jcrLevel: jcr }),
                ...(ccf === null ? {} : { ccfLevel: ccf }),
              },
            }, netOptions())
            return { ok: true, value: { proposal } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/list': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          try {
            const base = resolveServerUrl(config, env()).url
            const proposals: MentorshipProposal[] = await fetchProposals(base, apiKey, netOptions())
            const withReview = await Promise.all(
              proposals.map(async (p) => {
                if (p.status !== 'ACCEPTED') return p
                if (p.reviewFiles !== undefined) return p
                try {
                  const files = await fetchProjectFiles(base, apiKey, p.projectId, {
                    source: 'mentor',
                    ...netOptions(),
                  })
                  return { ...p, reviewFiles: files.filter((f) => f.relativePath.startsWith('review/')).length }
                } catch {
                  return { ...p, reviewFiles: null }
                }
              }),
            )
            const withSync = withReview.map((p) => {
              if (p.status !== 'ACCEPTED') return p
              if (!deps.syncStore) return { ...p, syncBySide: null }
              return {
                ...p,
                syncBySide: {
                  owner: checkSideChange(
                    deps.syncStore.get(base, p.projectId, 'owner'),
                    p.workspaceUpdatedAt,
                    p.workspaceFiles,
                  ),
                  mentor: checkSideChange(
                    deps.syncStore.get(base, p.projectId, 'mentor'),
                    p.counterpartUpdatedAt,
                    p.reviewFiles,
                  ),
                },
              }
            })
            return { ok: true, value: { proposals: withSync } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/accept': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const proposalId = asString(p.proposalId)
          if (!proposalId) return fail('bad-request', '缺少 proposalId。')
          const intentKey = asString(p.intentKey)
          if (!intentKey) return fail('bad-request', '缺少 intentKey（一次接受意图的幂等键）。')
          try {
            const base = resolveServerUrl(config, env()).url
            const contract: MentorshipContract = await fetchAcceptProposal(
              base, apiKey, proposalId, intentKey, netOptions(),
            )
            return { ok: true, value: { contract } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/reject': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const proposalId = asString(p.proposalId)
          if (!proposalId) return fail('bad-request', '缺少 proposalId。')
          try {
            const base = resolveServerUrl(config, env()).url
            const proposal: MentorshipProposal = await fetchRejectProposal(
              base, apiKey, proposalId, netOptions(),
            )
            return { ok: true, value: { proposal } }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/uploadState': {
          const listed = deps.listLocalWorkspaces ? await deps.listLocalWorkspaces() : null
          const items: Array<{ id: string; title: string; path: string; root: string; matchesProject?: boolean }> = []
          for (const w of listed?.items ?? []) {
            let canonical = resolve(w.path)
            try {
              canonical = realpathSync(w.path)
              if (!statSync(canonical).isDirectory()) continue
            } catch {
              continue
            }
            const root = researchWorkspaceOf(canonical)
            if (!isResearchWorkspace(root)) continue
            items.push({ id: w.id, title: w.title, path: canonical, root })
          }
          const projectId = asString(p.projectId)
          if (projectId && items.length) {
            const config = deps.getConfig()
            const apiKey = resolveConvFusionApiKey(config, env())
            if (apiKey) {
              try {
                const base = resolveServerUrl(config, env()).url
                const { workspaceId } = await fetchProjectFilesWithIdentity(base, apiKey, projectId, {
                  ...netOptions(),
                  timeoutMs: Math.min(deps.serverTimeoutMs ?? 5000, 5000),
                })
                if (workspaceId) {
                  for (const item of items) {
                    const local = readLocalIdentity(item.root, deps.workIdentity, { requireVerifiedMarker: true })
                    item.matchesProject = local.workspaceId === workspaceId
                  }
                }
              } catch {
              }
            }
          }
          const sessionId = asString(p.sessionId)
          const sessionWorkspace = sessionId ? deps.resolveSessionWorkspace?.(sessionId) : undefined
          let currentCanonical: string | null = null
          if (sessionWorkspace) {
            try {
              currentCanonical = realpathSync(sessionWorkspace)
            } catch {
              currentCanonical = null
            }
          }
          const current = currentCanonical ? items.find((it) => it.path === currentCanonical) : undefined
          return {
            ok: true,
            value: {
              available: listed?.available ?? false,
              reason: listed?.reason ?? (listed ? null : '宿主未提供工作区注册表读取接口'),
              items,
              currentWorkspaceId: current?.id ?? null,
            },
          }
        }

        case 'mentor/uploadPlan': {
          const workspaceId = asString(p.workspaceId)
          if (!workspaceId) return fail('bad-request', '请先选择要回传的工作区。')
          const listed = deps.listLocalWorkspaces ? await deps.listLocalWorkspaces() : null
          const target = listed?.items.find((it) => it.id === workspaceId)
          if (!target) return fail('not-found', '找不到这个工作区（可能已被删除）。刷新后重试。')
          let canonical = resolve(target.path)
          try {
            canonical = realpathSync(target.path)
          } catch {
            return fail('not-found', '这个工作区的目录已经不存在了。')
          }
          const root = researchWorkspaceOf(canonical)
          if (!isResearchWorkspace(root)) {
            return fail(
              'no-research',
              '这个工作区里没有研究工作（需要 <工作区>/workspace/ 下有 project.md 或 research-state.md）。',
            )
          }
          try {
            const plan: UploadPlan = buildUploadPlan(root, 'mentor')
            return {
              ok: true,
              value: { workspaceId, title: target.title, path: canonical, root, plan },
            }
          } catch (e) {
            return fail('bad-request', e instanceof Error ? e.message : String(e))
          }
        }

        case 'mentor/upload': {
          const config = upload?.config ?? deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          const workspaceId = asString(p.workspaceId)
          if (!workspaceId) return fail('bad-request', '请先选择要回传的工作区。')
          const wanted = Array.isArray(p.paths) ? p.paths.map((x) => asString(x)).filter(Boolean) : []
          if (wanted.length === 0) return fail('bad-request', '没有选择要回传的文件。')

          const listed = deps.listLocalWorkspaces ? await deps.listLocalWorkspaces() : null
          const target = listed?.items.find((it) => it.id === workspaceId)
          if (!target) return fail('not-found', '找不到这个工作区（可能已被删除）。刷新后重试。')
          let canonical = resolve(target.path)
          try {
            canonical = realpathSync(target.path)
          } catch {
            return fail('not-found', '这个工作区的目录已经不存在了。')
          }
          const root = researchWorkspaceOf(canonical)
          if (!isResearchWorkspace(root)) {
            return fail('no-research', '这个工作区里没有研究工作，无法回传。')
          }

          try {
            const plan = buildUploadPlan(root, 'mentor')
            const allowed = new Set(
              plan.categories
                .filter((c) => c.decision !== 'excluded')
                .flatMap((c) => c.files.map((f) => f.relPath))
                .filter((rel) => !rel.endsWith('/')),
            )
            const picked = wanted.filter((rel) => allowed.has(rel))
            if (picked.length === 0) {
              return fail('bad-request', '选择的文件不在这个工作区的研究目录里（或属于机器产物）。')
            }

            const base = resolveServerUrl(config, env()).url
            if (upload) {
              if (picked.length !== wanted.length) {
                return fail('bad-request', '所选文件已变更，请重新打开上传清单。')
              }
              const result = await transferWorkspace(base, apiKey, projectId, root, picked,
                netOptions(readLocalIdentity(root, deps.workIdentity).workspaceId) ?? {}, upload, uploadTimeoutForBytes)
              return { ok: true, value: {
                selected: picked.length, uploaded: result.receipt.uploaded,
                uploadedBytes: result.receipt.uploaded_bytes,
                skippedExisting: result.receipt.skipped_existing, oversize: result.skipped,
              } }
            }

            const source = asSource(p.source)
            const remote = await fetchProjectFiles(base, apiKey, projectId, { source, ...netOptions() })
            const onServer = new Map<string, string>()
            for (const f of remote) onServer.set(f.relativePath, f.sha256)

            const changed: string[] = []
            let unchanged = 0
            const sizes = new Map<string, number>()
            for (const c of plan.categories) for (const f of c.files) sizes.set(f.relPath, f.size)
            for (const rel of picked) {
              let digest: string
              try {
                digest = await fileDigest(resolve(root, rel))
              } catch {
                continue
              }
              if (onServer.get(rel) === digest) unchanged += 1
              else changed.push(rel)
            }

            const { batches, skipped } = planUploadBatches(root, changed)
            const totalBytes = changed.reduce((n, rel) => n + (sizes.get(rel) ?? 0), 0)
            const progress = beginUploadProgress([projectId], changed.length - skipped.length, totalBytes)
            let uploadedFiles = 0
            let uploadedBytes = 0
            try {
              for (const batch of batches) {
                const payload: Array<{ relPath: string; bytes: Uint8Array }> = []
                let batchBytes = 0
                for (const rel of batch) {
                  try {
                    payload.push({ relPath: rel, bytes: readResearchFile(root, rel) })
                    batchBytes += sizes.get(rel) ?? 0
                  } catch {
                  }
                }
                if (payload.length === 0) continue
                const results = await uploadWorkspaceFiles(base, apiKey, projectId, payload, {
                  timeoutMs: uploadTimeoutForBytes(batchBytes),
                  ...netOptions(),
                })
                uploadedFiles += results.length
                uploadedBytes += results.reduce((n, r) => n + r.size, 0)
                progress.doneFiles = uploadedFiles
                progress.sentBytes = uploadedBytes
              }
            } finally {
              progress.running = false
            }
            return {
              ok: true,
              value: {
                selected: picked.length,
                uploaded: uploadedFiles,
                uploadedBytes,
                skippedExisting: unchanged,
                oversize: skipped,
              },
            }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/uploadProgress': {
          const projectId = asString(p.projectId)
          const mine = uploadProgress && projectId && uploadProgress.keys.includes(projectId) ? uploadProgress : null
          return {
            ok: true,
            value: mine
              ? {
                  doneFiles: mine.doneFiles,
                  totalFiles: mine.totalFiles,
                  sentBytes: mine.sentBytes,
                  totalBytes: mine.totalBytes,
                  running: mine.running,
                }
              : { doneFiles: 0, totalFiles: 0, sentBytes: 0, totalBytes: 0, running: false },
          }
        }

        case 'mentor/downloadState': {
          const config = deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          try {
            const base = resolveServerUrl(config, env()).url
            const source = asSource(p.source)
            const page = await fetchProjectFilesWithIdentity(base, apiKey, projectId, {
              source,
              ...netOptions(),
            })
            const files = page.files
            const remoteWorkspaceId = page.workspaceId
            const latest = new Map<string, (typeof files)[number]>()
            for (const f of files) latest.set(f.relativePath, f)
            const archiveName = localArchiveName(p.prefix, p.archiveSide)
            const downloadRevision = createHash('sha256').update(JSON.stringify([
              remoteWorkspaceId,
              [...latest.values()].sort((a, b) => a.relativePath.localeCompare(b.relativePath)),
              ...(archiveName ? [archiveName] : []),
            ])).digest('hex')
            const listed = deps.listLocalWorkspaces ? await deps.listLocalWorkspaces() : null
            const built = (listed?.items ?? []).map((it) =>
              buildDownloadTarget(it, remoteWorkspaceId, deps.workIdentity),
            )
            const sessionId = asString(p.sessionId)
            const sessionWorkspace = sessionId ? deps.resolveSessionWorkspace?.(sessionId) : undefined
            const currentCanonical = sessionWorkspace
              ? inspectDownloadTarget(sessionWorkspace).canonical
              : null
            const current = currentCanonical
              ? built.find((it) => it.canonical === currentCanonical)
              : undefined
            return {
              ok: true,
              value: {
                files: latest.size,
                bytes: [...latest.values()].reduce((sum, file) => sum + file.size, 0),
                downloadRevision,
                available: listed?.available ?? false,
                reason: listed?.reason ?? null,
                expectedName: archiveName ?? `${safeDirName(asString(p.prefix), 'workspace')}${source === 'mentor' ? '-mentor' : ''}.zip`,
                items: built.map(toWireTarget),
                remoteWorkspaceId,
                currentWorkspaceId: current?.id ?? null,
                [HOST_PROTOCOL_FIELD]: HOST_PROTOCOL,
              },
            }
          } catch (e) {
            return serverFail(e)
          }
        }

        case 'mentor/download': {
          const config = downloadControl?.config ?? deps.getConfig()
          const apiKey = resolveConvFusionApiKey(config, env())
          if (!apiKey) return fail('not-configured', '尚未登录 ConvFusion.com。')
          const projectId = asString(p.projectId)
          if (!projectId) return fail('bad-request', '缺少 projectId。')
          const workspaceId = asString(p.workspaceId)
          if (!workspaceId) return fail('bad-request', '请先选择要保存到的工作区。')
          const chosen = downloadControl?.destination
          const target = chosen?.id === workspaceId ? chosen
            : (await deps.listLocalWorkspaces?.())?.items.find((it) => it.id === workspaceId)
          if (!target) {
            return fail('not-found', '找不到这个工作区（可能已被删除）。刷新后重试。')
          }
          const remoteClaimed = normalizeWorkspaceId(p.remoteWorkspaceId)
          const inspected = buildDownloadTarget(
            { id: target.id, title: target.title, path: target.path },
            remoteClaimed,
            deps.workIdentity,
          )
          const fallback = `${safeDirName(asString(p.prefix), 'workspace')}.zip`
          const source = asSource(p.source)
          const part = openDownloadPart(target.path, fallback)
          const progress = { projectId, received: 0, running: true }
          downloadProgress = progress
          try {
            downloadControl?.onPart(part.path)
            downloadControl?.check()
            const base = resolveServerUrl(config, env()).url
            const {
              received,
              filename,
              fileCount,
              sourceUpdatedAt,
              workspaceId: archivedId,
              sourceSide,
            } = await fetchProjectArchive(base, apiKey, projectId, part, {
              source,
              ...netOptions(),
              signal: downloadControl?.signal,
              check: downloadControl?.check,
              onHeaders: downloadControl?.onHeaders,
              onProgress: (n) => {
                progress.received = n
                downloadControl?.onProgress(n)
              },
            })
            const authoritative = archivedId ?? remoteClaimed
            const settled =
              archivedId && remoteClaimed && archivedId !== remoteClaimed
                ? buildDownloadTarget(
                    { id: target.id, title: target.title, path: target.path },
                    archivedId,
                    deps.workIdentity,
                  )
                : inspected
            downloadControl?.validating()
            downloadControl?.check()
            const servedSide = sourceSide ?? (source === 'counterpart' ? null : source)
            const archiveName = localArchiveName(p.prefix, p.archiveSide, servedSide)
            const saved = part.commit(archiveName ?? filename ?? fallback, { fileCount })
            downloadControl?.onSaved({ dir: target.path, ...saved, researchRoot: settled.researchRoot,
              workspaceStatus: settled.status, workspaceLayout: settled.layout, workspaceId: authoritative })
            /** 水位只取本次 ZIP 的响应头，并按实际交付侧保存，避免漏报传输期间的更新。 */
            if (sourceUpdatedAt && servedSide !== null) {
              try { deps.syncStore?.set(base, projectId, servedSide, {
                updatedAt: sourceUpdatedAt,
                fileCount,
                downloadedAt: new Date().toISOString(),
              }) } catch {   }
            }
            const identityId = authoritative
            /** 只有远端与本地是同一项研究时才写身份记录，换入另一项之前须保留本地原身份。 */
            try {
              if (identityId && servedSide !== null && settled.status === 'same' && settled.layout !== null && settled.researchRoot) {
                const identity = makeWorkIdentity({
                  workspaceId: identityId,
                  projectId,
                  serverUrl: base,
                  accountId: (await resolveAccountId(base, apiKey)) ?? '',
                  role: servedSide === 'owner' ? 'mentor' : 'owner',
                  ...(researchRootFingerprint(settled.researchRoot)
                    ? { rootFingerprint: researchRootFingerprint(settled.researchRoot) as string }
                    : {}),
                })
                try {
                  deps.workIdentity?.set(settled.researchRoot, identity)
                } catch {
                }
                writeWorkMarker(settled.researchRoot, identity)
              }
            } catch {   }
            try {
              deps.syncNotes?.put({
                zipPath: saved.path,
                remoteWorkspaceId: identityId,
                projectId,
                projectTitle: asString(p.projectTitle) || null,
                serverUrl: base,
                source: servedSide,
                savedAt: new Date().toISOString(),
              })
            } catch {
            }
            progress.received = received
            progress.running = false
            return {
              ok: true,
              value: {
                dir: target.path,
                ...saved,
                researchRoot: settled.researchRoot,
                workspaceStatus: settled.status,
                workspaceLayout: settled.layout,
                workspaceId: identityId,
              },
            }
          } catch (e) {
            part.abort()
            progress.running = false
            return serverFail(e)
          }
        }

        case 'mentor/downloadProgress': {
          const projectId = asString(p.projectId)
          const mine = downloadProgress && downloadProgress.projectId === projectId ? downloadProgress : null
          return {
            ok: true,
            value: { received: mine?.received ?? 0, running: mine?.running ?? false },
          }
        }

        default:
          return fail('unknown-endpoint', `未知端点：${endpoint}`)
      }
    } catch (e) {
      return fail('internal', e instanceof Error ? e.message : String(e))
    }
  }
  type Job = { intent: string; control: UploadControl; abort: AbortController; result?: SettingsRpcResult; cancellation?: Promise<void> }
  const jobs = new Map<string, Job>()
  return async (endpoint, payload, downloadControl) => {
    if (!deps.workspaceUploads || !endpoint.startsWith('upload/')) {
      return dispatch(endpoint, payload, downloadControl)
    }
    const p = (payload ?? {}) as Record<string, unknown>
    const kind = asString(p.kind)
    if (kind !== 'mentor' && kind !== 'publish') return fail('bad-request', '未知的上传类型。')
    const id = asString(kind === 'mentor' ? p.projectId : p.id)
    if (!id) return fail('bad-request', '缺少研究工作标识。')
    const config = deps.getConfig()
    const key = resolveConvFusionApiKey(config, env())
    if (!key) return fail('not-configured', '尚未登录 ConvFusion.com。')
    const scope = JSON.stringify([resolveServerUrl(config, env()).url, createHash('sha256').update(key).digest('hex'), kind, id])
    let job = jobs.get(scope)
    const intent = asString(p.intent)
    if (endpoint === 'upload/start' && !intent) return fail('bad-request', '缺少上传请求标识。')
    if (endpoint === 'upload/start' && (!job || (job.intent !== intent && job.result && !job.control.cancelRemote && !job.cancellation))) {
      const abort = new AbortController()
      const control: UploadControl = {
        config, signal: abort.signal, finishing: false,
        progress: { doneFiles: 0, totalFiles: 0, sentBytes: 0, totalBytes: 0, running: true },
      }
      const current: Job = { intent, abort, control }
      jobs.set(scope, current)
      job = current
      void dispatch(kind === 'mentor' ? 'mentor/upload' : 'work/publish', payload, undefined, control)
        .then((result) => {
          current.result = result
          if (result.ok) control.cancelRemote = undefined
          control.finishing = false
        }).finally(() => { control.progress.running = false })
    }
    if (!job && kind === 'mentor' && (endpoint === 'upload/status' || endpoint === 'upload/cancel')) {
      try {
        const base = resolveServerUrl(config, env()).url
        const remote = await workspaceUploadRequest(base, key, id, 'GET', '/active', undefined, netOptions())
        if (remote) {
          if (endpoint === 'upload/cancel') {
            const cancelled = await workspaceUploadRequest(base, key, id, 'DELETE', `/${remote.id}`, undefined, netOptions())
            if (cancelled.status === 'completed') return fail('upload-completed', '服务器已提交本次上传。')
            return { ok: true, value: null }
          }
          return { ok: true, value: {
            progress: { doneFiles: remote.received.length, totalFiles: remote.needed.length, sentBytes: remote.received_bytes, totalBytes: remote.total_bytes, running: false },
            result: null, cancelling: false, canCancel: true, canResume: true,
          } }
        }
      } catch (error) {
        if (!(error instanceof ServerError && error.httpStatus === 404)) return serverFail(error)
      }
    }
    if (!job) return { ok: true, value: null }
    if (endpoint === 'upload/cancel' && !job.control.finishing && (!job.result || job.control.cancelRemote)) {
      const current = job
      current.abort.abort()
      if (!current.cancellation) {
        const cleanup = async () => {
          while (!current.result) await new Promise((resolve) => setTimeout(resolve, 50))
          if (current.control.cancelRemote) {
            try {
              const remote = await current.control.cancelRemote()
              if (remote.status === 'completed') throw new Error('服务器已提交本次上传。')
            } catch (error) {
              if (!(error instanceof ServerError && error.httpStatus === 404)) throw error
            }
          }
          current.control.cancelRemote = undefined
          current.result = fail('upload-cancelled', '上传已取消。')
        }
        current.cancellation = cleanup().catch((error) => {
          current.result = serverFail(error)
        }).finally(() => { current.cancellation = undefined })
      }
    }
    return { ok: true, value: {
      progress: job.control.progress, result: job.result ?? null,
      cancelling: Boolean(job.cancellation), canCancel: !job.control.finishing && (!job.result || Boolean(job.control.cancelRemote)),
    } }
  }

}




interface RouteRequest {
  method?: string | undefined
  url?: string | undefined
  headers: Record<string, string | string[] | undefined>
  [Symbol.asyncIterator](): AsyncIterator<Uint8Array>
}
interface RouteResponse {
  statusCode: number
  setHeader(name: string, value: string): void
  writeHead(status: number, headers?: Record<string, string>): void
  write(chunk: Uint8Array): void
  end(payload?: string | Uint8Array): void
}

export interface SettingsRouteDeps extends SettingsRpcDeps {
  reject?: (req: RouteRequest) => number | undefined
}

export type SettingsRouteHandler = (req: RouteRequest, res: RouteResponse) => Promise<void>

function sendJson(res: RouteResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(payload)),
    'cache-control': 'no-store',
  })
  res.end(payload)
}

export function endpointFromPath(pathname: string): string | undefined {
  if (!pathname.startsWith(SETTINGS_ROUTE_PREFIX)) return undefined
  const rest = pathname.slice(SETTINGS_ROUTE_PREFIX.length).replace(/^\/+|\/+$/g, '')
  if (!rest || rest.includes('..')) return undefined
  return decodeURIComponent(rest)
}

async function readBody(req: RouteRequest, maxBytes: number): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > maxBytes) throw new Error(`请求体超过 ${maxBytes} 字节上限`)
    chunks.push(Buffer.from(chunk))
  }
  if (total === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  const parsed = JSON.parse(text) as unknown
  if (parsed && typeof parsed === 'object' && 'payload' in (parsed as Record<string, unknown>)) {
    return (parsed as Record<string, unknown>).payload
  }
  return parsed
}

export function createSettingsRouteHandler(deps: SettingsRouteDeps): SettingsRouteHandler {
  const dispatch = createSettingsRpcHandler(deps)

  return async (req: RouteRequest, res: RouteResponse): Promise<void> => {
    const method = (req.method ?? 'GET').toUpperCase()
    const pathname = new URL(req.url ?? '/', 'http://dsh.internal').pathname

    const endpoint = endpointFromPath(pathname)
    if (endpoint === undefined) {
      sendJson(res, 404, { ok: false, error: { code: 'not-found', message: '未知路径。' } })
      return
    }
    if (deps.reject) {
      const rejection = deps.reject(req)
      if (rejection !== undefined) {
        sendJson(res, rejection, {
          ok: false,
          error: { code: 'rejected', message: rejection === 401 ? '未认证。' : '不受信任的来源。' },
        })
        return
      }
    }

    if (method !== 'POST') {
      sendJson(res, 405, { ok: false, error: { code: 'method-not-allowed', message: '只接受 POST。' } })
      return
    }

    let payload: unknown
    try {
      payload = await readBody(req, SETTINGS_MAX_BODY_BYTES)
    } catch (e) {
      sendJson(res, 400, {
        ok: false,
        error: { code: 'bad-body', message: e instanceof Error ? e.message : String(e) },
      })
      return
    }

    const result = await dispatch(endpoint, payload)
    sendJson(res, 200, result)
  }
}
