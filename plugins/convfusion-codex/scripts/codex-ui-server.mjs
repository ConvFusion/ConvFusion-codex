/** Codex adapter for the shared settings/community service. No DSH runtime is started. */
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { accessSync, constants, existsSync, lstatSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, isAbsolute, join, resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildDownloadTarget, createSettingsRpcHandler, SETTINGS_MAX_BODY_BYTES, toWireTarget } from '../lib/settings-rpc.js'
import { createFileCustomizationStore } from '../lib/research/skill-customization.js'
import { createFilePaidBriefStore } from '../lib/research/paid-briefs.js'
import { createFilePublishedStore } from '../lib/research/published-store.js'
import { createFileSyncWatermarkStore } from '../lib/research/sync-watermarks.js'
import { createFileSyncNoteStore } from '../lib/research/sync-note.js'
import { createFileWorkIdentityStore, readLocalIdentity, researchDirectoryIdentity, researchRootFingerprint } from '../lib/research/work-identity.js'
import { effectiveSkillContentById } from '../lib/research/library.js'
import { listSystemSkills } from '../lib/research/skills.js'
import { codexResearchTarget, codexResearchWorkspace } from '../lib/codex/workspace.js'
import { codexResearchContext } from '../lib/codex/context.js'
import { codexHome, stateKey, readPrivateJson as readJson, writePrivateJson, readCodexWorkspaces, registerCodexWorkspace, resolveCodexThreadWorkspace } from '../lib/codex/storage.js'
import { latestCodexTurn } from '../lib/codex/lifecycle.js'
import { DEFAULT_AUTO_CONTINUE } from '../lib/research/advance.js'
import { buildMethodsExport, writeMethodsExport } from '../lib/research/methods-export.js'
import { collectSyncFacts, buildSyncText, resolveZipReference } from '../lib/research/sync-request.js'
import { createDownloadJobs } from '../lib/codex/downloads.js'
import { pickDownloadFolder, pickMarkdownSaveFile } from '../lib/codex/folder-picker.js'
import { gpuWorkspaceAccess, summarizeGpuWorkspaces } from '../lib/codex/gpu-workspaces.js'
import { GPU_PROBE_TTL_MS } from '../lib/client/gpu-host-types.js'
import { fetchAccount, fetchAssignedGpuHosts, ServerError } from '../lib/server-client.js'
import { resolveConvFusionApiKey, resolveServerUrl } from '../lib/config.js'
import { createTrajectoryUploader } from '../lib/codex/trajectory.js'

const pluginRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(pluginRoot, 'package.json'), 'utf8'))
export const UI_URI = 'ui://convfusion/workbench-v1.html'
export const UI_MIME = 'text/html;profile=mcp-app'
const failure = (code, message) => ({ ok: false, error: { code, message, details: {} } })
const gpuActions = { 'gpu/workspaces': 'list', 'gpu/workspace-request': 'request',
  'gpu/workspace-connection': 'connection', 'gpu/workspace-activity': 'activity', 'gpu/workspace-usage': 'usage' }
const fileSide = (source) => source === 'mentor' || source === 'counterpart' ? source : 'owner'
const inside = (parent, child) => {
  const subpath = relative(parent, child)
  return subpath !== '..' && !subpath.startsWith(`..${sep}`) && !isAbsolute(subpath)
}

export function createCodexUiHost(options = {}) {
  const env = options.env ?? process.env
  const home = resolve(options.home ?? codexHome(env))
  const path = (name) => join(home, name)
  const workspaces = new Map()
  const downloads = createDownloadJobs(home)
  const pickFolder = options.pickDownloadFolder ?? pickDownloadFolder
  const pickSaveFile = options.pickMarkdownSaveFile ?? pickMarkdownSaveFile
  let pickerOpen = false
  const saved = readJson(path('workspaces.json'), [])
  if (Array.isArray(saved)) for (const row of saved) {
    if (typeof row?.path === 'string' && isAbsolute(row.path) && existsSync(row.path)) workspaces.set(row.id, row)
  }
  const store = createFileCustomizationStore(() => path('skill-customizations.json'))
  const syncNotes = createFileSyncNoteStore(() => path('sync-notes.json'))
  const workIdentity = createFileWorkIdentityStore(() => path('work-identities.json'))
  let server
  let launch
  // Codex may replace its extension-host thread while retaining the app's tool
  // result. Keep page capabilities in private, shared adapter state rather than
  // binding their lifetime to one STDIO process. Read on every call so concurrent
  // hosts also observe directory changes without a second in-memory authority.
  const sessionPath = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
    ? path(join('ui-sessions', `${createHash('sha256').update(token).digest('hex')}.json`))
    : null
  const readSession = (token) => {
    const file = sessionPath(token)
    if (!file) return null
    try {
      const state = readJson(file, null)
      if (state?.version !== 1 || typeof state.selectable !== 'boolean') return null
      if (state.root !== null && (typeof state.root !== 'string' || !isAbsolute(state.root))) return null
      if (!state.selectable && state.root === null) return null
      return { root: state.root, selectable: state.selectable, progressOnly: state.progressOnly === true }
    } catch { return null }
  }
  const saveSession = (token, state) => writePrivateJson(sessionPath(token), { version: 1, ...state })
  // Grants are separate from workspaces.json and only authorize this download scope.
  const pickedPath = (token, scope) => token && path(join('download-destinations', `${stateKey(JSON.stringify([token, scope]))}.json`))
  const downloadScope = (config, key, payload) => [
    resolveServerUrl(config, env).url, stateKey(key), payload.projectId.trim(), fileSide(payload.source),
  ]
  const readPickedDestination = (file) => {
    if (!file) return null
    try {
      const saved = readJson(file, null)
      if (typeof saved?.path !== 'string' || !isAbsolute(saved.path) || realpathSync(saved.path) !== saved.path) return null
      const identity = researchDirectoryIdentity(saved.path)
      if (!identity || saved.identity !== identity) return null
      return { id: stateKey(saved.path), title: basename(saved.path) || saved.path, path: saved.path }
    } catch { return null }
  }
  const inspectPicked = (row, remoteId) => toWireTarget(buildDownloadTarget(row, remoteId, workIdentity))
  const chooseDestination = async (token, payload) => {
    const config = getConfig()
    const key = resolveConvFusionApiKey(config, env)
    if (!key || typeof payload?.projectId !== 'string' || !payload.projectId.trim()) return failure('bad-request', '请选择研究项目。')
    const saved = pickedPath(token, downloadScope(config, key, payload))
    if (pickerOpen) return failure('folder-picker', '系统文件选择窗口已打开。')
    pickerOpen = true
    try {
      let picked
      try { picked = await pickFolder() } catch { return failure('folder-picker', '无法打开系统文件夹选择器。') }
      if (picked === null) return { ok: true, value: { target: null } }
      try {
        if (typeof picked !== 'string' || !isAbsolute(picked)) throw new Error('Invalid path')
        const directory = realpathSync(picked)
        if (inside(realpathSync(pluginRoot), directory) || inside(existsSync(home) ? realpathSync(home) : home, directory)) {
          throw new Error('Private plugin directory')
        }
        const identity = researchDirectoryIdentity(directory)
        if (!identity) throw new Error('Not a directory')
        accessSync(directory, constants.W_OK)
        writePrivateJson(saved, { path: directory, identity })
        return { ok: true, value: { target: inspectPicked({
          id: stateKey(directory), title: basename(directory) || directory, path: directory,
        }, payload.remoteWorkspaceId) } }
      } catch { return failure('folder-location', '无法使用所选文件夹。') }
    } finally {
      pickerOpen = false
    }
  }
  let origin
  let persistQueue = Promise.resolve()
  const getConfig = () => ({
    customizationFile: 'skill-customizations.json',
    openalexApiKey: '', serverUrl: '', convfusionDevApiKey: '', convfusionProdApiKey: '',
    convfusionApiKey: '', decisionAssistEnabled: true, autoContinue: DEFAULT_AUTO_CONTINUE.enabled, autoContinueMaxRounds: DEFAULT_AUTO_CONTINUE.maxRounds,
    ...readJson(path('config.json'), {}),
    customizationDir: home,
  })
  const autoCheckUpdates = () => getConfig().autoCheckUpdates !== false
  const setConfig = (patch) => {
    const update = persistQueue.then(() => {
      const config = { ...getConfig(), ...patch, customizationDir: home }
      writePrivateJson(path('config.json'), config)
      if (gpuListCache && gpuListCache.scope !== gpuListScope(config)) gpuListCache = undefined
    })
    persistQueue = update.catch(() => {})
    return update
  }
  const trajectory = createTrajectoryUploader({
    home,
    pluginVersion: pkg.version,
    getConfig,
    env,
    net: { fetchImpl: options.fetchImpl },
    pollIntervalMs: options.trajectoryPollMs ?? 30_000,
  })
  let gpuListCache
  const gpuScopeKey = (base, key) => JSON.stringify([base, stateKey(key)])
  const gpuListScope = (config) => {
    const key = resolveConvFusionApiKey(config, env)
    return key ? gpuScopeKey(resolveServerUrl(config, env).url, key) : null
  }
  const rememberGpuAccount = (base, key, id) => {
    const scope = gpuScopeKey(base, key)
    if (gpuListScope(getConfig()) !== scope) return
    if (gpuListCache?.scope !== scope) gpuListCache = { scope }
    gpuListCache.accountId = id
    void trajectory.refreshCapability(true)
  }
  const dispatchGpu = async (action, payload) => {
    const config = getConfig()
    const apiKey = resolveConvFusionApiKey(config, env)
    if (!apiKey) {
      gpuListCache = undefined
      return failure('not-configured', '尚未登录 ConvFusion.com。')
    }
    const base = resolveServerUrl(config, env).url
    const scope = gpuScopeKey(base, apiKey)
    if (gpuListCache?.scope !== scope) gpuListCache = { scope }
    const cache = gpuListCache
    const net = { fetchImpl: options.fetchImpl }
    const isCurrent = () => gpuListCache === cache && gpuListScope(getConfig()) === scope
    const requireCurrent = () => {
      if (!isCurrent()) throw new ServerError('gpu-list-invalidated', '主机列表的查询条件已变化，请刷新。')
    }
    const loadHosts = () => {
      cache.hostsPending ??= fetchAssignedGpuHosts(base, apiKey, net)
        .finally(() => { cache.hostsPending = undefined })
      return cache.hostsPending
    }
    const resolveAccountId = async () => {
      requireCurrent()
      if (cache.accountId) return cache.accountId
      cache.accountPending ??= fetchAccount(base, apiKey, net)
        .then(({ id }) => {
          requireCurrent()
          cache.accountId = id
          return id
        }).finally(() => { cache.accountPending = undefined })
      return cache.accountPending
    }
    const summarize = (hosts) => summarizeGpuWorkspaces(hosts, base, env, cache.accountId)
    const displayList = (hosts, refreshFailed = false) => {
      const result = { ok: true, value: summarize(hosts), ...(refreshFailed ? { refreshFailed } : {}) }
      if (payload?.includeActivity !== true) return result
      const now = Date.now()
      const currentIds = new Set(hosts.map(({ id }) => id))
      const recentActivity = {}
      for (const [id, sample] of cache.activity ?? []) {
        if (now - sample.checkedAt >= GPU_PROBE_TTL_MS || !currentIds.has(id)) cache.activity.delete(id)
        else recentActivity[id] = sample
      }
      return { ...result, recentActivity }
    }
    try {
      if (action === 'list') {
        const hosts = cache.hosts && payload?.refresh !== true ? cache.hosts : await loadHosts()
        requireCurrent()
        cache.hosts = hosts
        if (payload?.deferIdentity !== true && !cache.accountId && hosts.some((host) => host.workspace)) {
          try { await resolveAccountId() } catch (error) {
            if (error.httpStatus === 401 || error.httpStatus === 403) throw error
          }
          requireCurrent()
        }
        return displayList(cache.hosts)
      }
      const rememberActivity = action === 'activity' && payload?.remember === true
      if (rememberActivity) cache.activity?.delete(payload.hostId)
      const result = await gpuWorkspaceAccess(base, apiKey, env, {
        ...net, probeUsage: options.probeGpuUsage, resolveAccountId,
        loadHosts: async () => {
          const hosts = await loadHosts()
          requireCurrent()
          return hosts
        },
      }, action, payload?.hostId)
      if (action === 'request' && result.ok) {
        if (isCurrent()) gpuListCache = { scope, accountId: cache.accountId, hosts: result.inventory, activity: cache.activity }
        return { ok: true, value: result.value }
      }
      if (rememberActivity && result.ok) {
        requireCurrent()
        const sample = { checkedAt: Date.now(), activity: result.value }
        cache.activity ??= new Map()
        cache.activity.set(payload.hostId, sample)
        return { ...result, checkedAt: sample.checkedAt }
      }
      return result
    } catch (error) {
      if (error instanceof ServerError) {
        if ((error.code === 'unreachable' || error.httpStatus >= 500) && action === 'list' && cache.hosts && isCurrent()) {
          return displayList(cache.hosts, true)
        }
        if (gpuListCache?.scope === scope && (error.httpStatus === 401 || error.httpStatus === 403 || error.httpStatus === 404)) {
          gpuListCache = undefined
        }
        if (error.httpStatus === 404) return failure('gpu-hosts-unavailable', '当前服务器暂不支持此 GPU 功能。')
        if (error.code === 'invalid-key') return failure('invalid-key', '请重新登录 ConvFusion.com。')
        return failure(error.code, '无法完成 GPU 实验环境请求。')
      }
      return failure('gpu-local-error', error instanceof Error ? error.message : 'GPU 实验环境本机配置失败。')
    }
  }
  const registerWorkspace = (root, persist = false) => {
    if (typeof root !== 'string' || !isAbsolute(root)) throw new Error('请输入项目文件夹的绝对路径')
    const canonical = realpathSync(root)
    if (!statSync(canonical).isDirectory()) throw new Error('请选择现有的项目文件夹')
    const fromPlugin = relative(realpathSync(pluginRoot), canonical)
    if (!fromPlugin || (!fromPlugin.startsWith(`..${sep}`) && fromPlugin !== '..' && !isAbsolute(fromPlugin))) throw new Error('请选择研究项目目录，不能使用插件安装目录')
    const id = stateKey(canonical)
    workspaces.set(id, { id, title: basename(canonical), path: canonical, updatedAt: new Date().toISOString() })
    if (persist) registerCodexWorkspace(home, canonical)
    return workspaces.get(id)
  }
  const handler = createSettingsRpcHandler({
    getConfig, setConfig, store, version: pkg.version, env, workspaceUploads: true,
    onAccountVerified: rememberGpuAccount,
    fetchImpl: options.fetchImpl ?? globalThis.fetch,
    resolvePath: () => path('skill-customizations.json'),
    resolveSessionWorkspace: (id) => workspaces.get(id)?.path,
    resolveProgressWorkspace: codexResearchWorkspace,
    listLocalWorkspaces: async () => ({ available: true, items: workspaceRows() }),
    paidBriefStore: createFilePaidBriefStore(() => path('paid-briefs.json')),
    publishedStore: createFilePublishedStore(() => path('published.json'), {
      workIdOf: (root) => readLocalIdentity(root, workIdentity, { requireVerifiedMarker: true }).workspaceId,
      fingerprintOf: researchRootFingerprint,
    }),
    syncStore: createFileSyncWatermarkStore(() => path('sync-watermarks.json')),
    syncNotes, workIdentity,
  })
  const checkForUpdates = async (manual = false) => {
    if (manual || autoCheckUpdates()) return handler('version/check', { refresh: true })
    return { ok: true, value: { current: pkg.version, latest: null, outdated: false, url: null, checkedAt: null } }
  }
  const workspaceRows = () => {
    for (const row of readCodexWorkspaces(home)) workspaces.set(row.id, row)
    return [...workspaces.values()].filter((row) => { try { return statSync(row.path).isDirectory() } catch { return false } })
  }
  const exportMethods = (root, full = false) => {
    const researchRoot = codexResearchTarget(root)
    const { markdown, ...result } = writeMethodsExport(researchRoot, { store, full })
    return { ...result, path: isAbsolute(result.path) ? result.path : join(researchRoot, result.path) }
  }
  const saveMethodsExport = async (full) => {
    if (pickerOpen) return failure('save-picker', '系统文件选择窗口已打开。')
    pickerOpen = true
    try {
      let picked
      const filename = full ? 'methods-full-export.md' : 'methods-export.md'
      try { picked = await pickSaveFile(filename) } catch { return failure('save-picker', '无法打开系统保存窗口，请重试。') }
      if (picked === null) return { ok: true, value: { path: null } }
      if (!isAbsolute(picked) || extname(picked).toLowerCase() !== '.md') {
        return failure('save-location', '请选择保存位置，并使用 .md 文件名。')
      }
      try {
        const directory = realpathSync(dirname(picked))
        const destination = join(directory, basename(picked))
        const existing = lstatSync(destination, { throwIfNoEntry: false })
        if (inside(realpathSync(pluginRoot), directory) ||
            inside(existsSync(home) ? realpathSync(home) : home, directory) ||
            (existing && !existing.isFile())) {
          return failure('save-location', '请选择其他保存位置。')
        }
        const { markdown, ...result } = buildMethodsExport({ store, full })
        const temp = join(directory, '.convfusion-export-' + randomBytes(16).toString('hex') + '.tmp')
        try {
          writeFileSync(temp, markdown, { flag: 'wx', mode: 0o600 })
          renameSync(temp, destination)
        } finally {
          rmSync(temp, { force: true })
        }
        return { ok: true, value: { ...result, path: destination } }
      } catch { return failure('save-write', '无法保存导出文件，请选择其他位置后重试。') }
    } finally {
      pickerOpen = false
    }
  }
  const bootstrap = (root) => {
    const row = root ? registerWorkspace(root) : null
    let research = false
    try { research = Boolean(row && codexResearchWorkspace(row.path)) } catch { /* Keep the default view available. */ }
    return {
      workspaceRoot: row?.path ?? null, sessionId: row?.id ?? null, title: row?.title ?? '研究工作台',
      version: pkg.version, autoCheckUpdates: autoCheckUpdates(), downloadTasks: true,
      pickDownloadFolder: true, uploadTasks: true, isResearchWorkspace: research,
      initialTab: research ? 'progress' : 'community',
    }
  }
  const dispatch = async (root, endpoint, payload, token) => {
    if (root) registerWorkspace(root)
    if (endpoint === 'codex/bootstrap') return { ok: true, value: bootstrap(root) }
    if (endpoint === 'version/check') return checkForUpdates(payload?.manual === true)
    if (Object.hasOwn(gpuActions, endpoint)) return dispatchGpu(gpuActions[endpoint], payload)
    if (endpoint === 'codex/settings') {
      if (payload?.field === 'autoContinue' && typeof payload.value === 'boolean') await setConfig({ autoContinue: payload.value })
      else if (payload?.field === 'autoContinueMaxRounds' && Number.isInteger(payload.value) && payload.value >= 0 && payload.value <= 100) await setConfig({ autoContinueMaxRounds: payload.value })
      else if (payload?.field === 'autoCheckUpdates' && typeof payload.value === 'boolean') await setConfig({ autoCheckUpdates: payload.value })
      else return failure('field', 'Unsupported setting')
      return { ok: true, value: { configured: Boolean(getConfig().openalexApiKey) } }
    }
    if (endpoint === 'codex/continuation') return { ok: true, value: { enabled: getConfig().autoContinue, maxRounds: getConfig().autoContinueMaxRounds } }
    if (endpoint === 'codex/trajectory/state') {
      return { ok: true, value: await trajectory.getStatus(root, payload?.refresh === true) }
    }
    if (endpoint === 'codex/trajectory/consent') {
      if (typeof payload?.enabled !== 'boolean') return failure('bad-request', '缺少有效的授权状态。')
      try {
        await trajectory.setConsent(payload.enabled)
        return { ok: true, value: await trajectory.getStatus(root, false) }
      } catch (error) {
        if (error instanceof ServerError) return failure(error.code, error.message)
        return failure('trajectory-consent', error instanceof Error ? error.message : '更新轨迹采集授权失败。')
      }
    }
    if (endpoint === 'codex/trajectory/workspace-policy') {
      if (!root) return failure('bad-request', '当前页面未绑定研究工作区。')
      if (payload?.policy !== 'inherit_account' && payload?.policy !== 'disabled') return failure('bad-request', '无效的工作区采集策略。')
      try {
        trajectory.setWorkspacePolicy(root, payload.policy)
        return { ok: true, value: await trajectory.getStatus(root, false) }
      } catch (error) {
        return failure('trajectory-policy', error instanceof Error ? error.message : '更新工作区采集设置失败。')
      }
    }
    if (endpoint === 'codex/trajectory/flush') {
      const flushResult = await trajectory.flushNow(true)
      return { ok: true, value: { ...(await trajectory.getStatus(root, false)), flushResult } }
    }
    if (['mentor/downloadStart', 'mentor/downloadStatus', 'mentor/downloadCancel'].includes(endpoint)) {
      const config = getConfig()
      const apiKey = resolveConvFusionApiKey(config, env)
      if (!apiKey) return failure('not-configured', '尚未登录 ConvFusion.com。')
      if (typeof payload?.projectId !== 'string' || !payload.projectId.trim()) return failure('bad-request', '请选择研究项目和目标工作区。')
      const selectionScope = downloadScope(config, apiKey, payload)
      const grant = pickedPath(token, selectionScope)
      const picked = readPickedDestination(grant)
      const fromPicker = picked && picked.id === payload.workspaceId
      const target = fromPicker ? picked : workspaceRows().find((row) => row.id === payload.workspaceId)
      if (!target) return failure('not-found', '请选择可用的下载文件夹。')
      payload = { ...payload, projectId: payload.projectId.trim() }
      const directory = realpathSync(target.path)
      const source = fileSide(payload.source)
      const intent = typeof payload.intent === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(payload.intent) ? payload.intent : undefined
      const scope = JSON.stringify([resolveServerUrl(config, env).url, createHash('sha256').update(apiKey).digest('hex'), payload.projectId, source, directory])
      if (endpoint === 'mentor/downloadCancel') {
        if (typeof payload.jobId !== 'string' && !intent) return failure('bad-request', '缺少下载任务标识。')
        return { ok: true, value: { job: downloads.cancel(scope, payload.jobId, intent) } }
      }
      if (endpoint === 'mentor/downloadStatus') return { ok: true, value: { job: downloads.get(scope, payload.revision, payload.jobId, intent) } }
      const preflight = await handler('mentor/downloadState', { ...payload, source })
      if (!preflight.ok) return preflight
      if (fromPicker && readPickedDestination(grant)?.id !== target.id) return failure('not-found', '所选下载文件夹已不可用。')
      const revision = preflight.value.downloadRevision
      const job = downloads.start(scope, revision, directory,
        (control) => handler('mentor/download', { ...payload, source, remoteWorkspaceId: preflight.value.remoteWorkspaceId },
          { ...control, config, destination: target }),
        async () => {
          const after = await handler('mentor/downloadState', { ...payload, source })
          return after.ok ? after.value.downloadRevision : null
        }, intent)
      return { ok: true, value: { job } }
    }
    // Never accept host transport/directory callbacks from UI input: only the shared RPC dispatcher.
    const result = await handler(String(endpoint), payload ?? {})
    if (token && endpoint === 'mentor/downloadState' && result.ok) {
      result.value.items = result.value.items.filter((row) => row.status === 'same')
      const config = getConfig()
      const apiKey = resolveConvFusionApiKey(config, env)
      const picked = apiKey && typeof payload?.projectId === 'string'
        ? readPickedDestination(pickedPath(token, downloadScope(config, apiKey, payload))) : null
      if (picked) result.value.pickedDestination = inspectPicked(picked, result.value.remoteWorkspaceId)
    }
    if (endpoint === 'progress/workspace' && root && result.ok && result.value?.research) {
      const latest = latestCodexTurn(home, root)
      result.value.lastTurn = latest?.report ?? null
      result.value.lastTurnSessionId = latest?.sessionId ?? null
    }
    return result
  }
  const prepareSync = (root, zip) => {
    const resolved = resolveZipReference(String(zip), root)
    if (!resolved.ok) return { ok: false, ...resolved }
    const researchRoot = codexResearchTarget(root)
    const facts = collectSyncFacts({ zip: resolved.path, sessionWorkspace: root, researchRoot, noteStore: syncNotes, identityStore: workIdentity })
    return { ok: facts.zipOk, facts, instructions: buildSyncText(facts, researchRoot === root ? '' : 'workspace') }
  }
  const uiHtml = () => readFileSync(join(pluginRoot, 'lib/codex-ui.html'), 'utf8')
  const sessionInfo = (token, state) => ({
    ...bootstrap(state.root), uiScope: state.selectable ? 'global' : 'workspace',
    uiSession: token, progressOnly: state.progressOnly,
  })
  const dispatchSession = async (token, root, endpoint, payload) => {
    const state = readSession(token)
    if (!state) return failure('auth', '界面连接已失效，请重新打开 ConvFusion')
    if (root !== undefined && root !== state.root) return failure('workspace', 'Workspace is not registered')
    if (endpoint === 'codex/bootstrap') return { ok: true, value: sessionInfo(token, state) }
    if (state.progressOnly && endpoint !== 'progress/workspace') return failure('scope', 'This panel only reads workspace research progress')
    if (endpoint === 'codex/pickDownloadFolder') return chooseDestination(token, payload)
    if (endpoint === 'codex/export-methods') return saveMethodsExport(payload?.full === true)
    // Progress always follows this page's task, never an arbitrary session ID from the UI.
    if (endpoint === 'progress/workspace') payload = { ...payload, sessionId: bootstrap(state.root).sessionId ?? '' }
    return dispatch(state.root, endpoint, payload, token)
  }
  const open = async (root, requestMeta, { progressOnly = false } = {}) => {
    let selected = root === undefined ? null : registerWorkspace(root, true).path
    if (root === undefined) {
      const inferred = resolveCodexThreadWorkspace(home, requestMeta)
      try {
        if (inferred && codexResearchWorkspace(inferred)) selected = registerWorkspace(inferred).path
      } catch { /* An invalid automatic binding leaves the page without a workspace. */ }
    }
    if (!launch) launch = (async () => {
      server = createServer(async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Referrer-Policy', 'no-referrer')
        const finish = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(value)) }
        if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) return finish(403, failure('origin', 'Request origin is not allowed'))
        if (req.method === 'GET' && req.url === '/') {
          // Authentication stays in the fragment and browser memory, never in HTML or request logs.
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'" })
          return res.end(uiHtml())
        }
        if (req.method !== 'POST' || req.url !== '/rpc') return finish(404, failure('route', 'Not found'))
        const token = (req.headers.authorization ?? '').replace(/^Bearer /, '')
        const browserState = readSession(token)
        if (!browserState) return finish(403, failure('auth', 'Open this page from the current ConvFusion tool result'))
        try {
          const chunks = []
          let bytes = 0
          for await (const chunk of req) {
            bytes += chunk.length
            if (bytes > SETTINGS_MAX_BODY_BYTES) return finish(413, failure('size', 'Request too large'))
            chunks.push(chunk)
          }
          const request = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          if (request.workspaceRoot !== undefined && request.workspaceRoot !== browserState.root) return finish(403, failure('workspace', 'Workspace is not registered'))
          finish(200, await dispatchSession(token, request.workspaceRoot, request.endpoint, request.payload))
        } catch { finish(500, failure('request', 'Request failed; check the local configuration and retry')) }
      })
      await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
      origin = `http://127.0.0.1:${server.address().port}`
      server.unref()
    })().catch((error) => { launch = undefined; throw error })
    await launch
    const token = randomBytes(32).toString('hex')
    const state = { root: selected, selectable: selected === null, progressOnly }
    saveSession(token, state)
    return { ...sessionInfo(token, state), url: `${origin}/#${token}` }
  }
  return {
    home, store, getConfig, registerWorkspace, bootstrap, dispatch, dispatchSession, open, uiHtml, prepareSync, exportMethods, checkForUpdates, trajectory,
    context(root, input = '') { return codexResearchContext(root, input, store, getConfig()) },
    methods(id) { return id ? { id, content: effectiveSkillContentById(id, store) ?? null } : listSystemSkills().map(({ id, name, category, kind, code, label }) => ({ id, name, category, kind, code, label })) },
    async close() { trajectory.stop(); await downloads.close(); if (server) await new Promise((resolve) => server.close(resolve)); server = undefined; launch = undefined },
    ref() { server?.ref() },
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const flag = process.argv.indexOf('--workspace')
  if (flag < 0 || !process.argv[flag + 1]) throw new Error('Usage: node scripts/codex-ui-server.mjs --workspace /absolute/task/path')
  const host = createCodexUiHost()
  const result = await host.open(resolve(process.argv[flag + 1]))
  host.ref()
  process.stdout.write(JSON.stringify(result) + '\n')
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => host.close().then(() => process.exit(0)))
}
