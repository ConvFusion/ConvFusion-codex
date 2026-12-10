/** 服务端请求只在宿主发起，浏览器不持有用于请求的 API Key。 */

import { defaultServerUrl } from './config.js'
import { serverAddressKey } from './server-env.js'
import type { SideSyncCheck } from './research/sync-watermarks.js'
import { normalizeWorkspaceId } from './research/work-identity.js'

export const SERVER_API_PREFIX = '/api/v1'

export const SERVER_TIMEOUT_MS = 8000

export type FetchLike = (
  input: string,
  init?: {
    method?: string
    headers?: Record<string, string>
    /** FormData 的 Content-Type 由运行时补上 multipart boundary。 */
    body?: string | FormData | Uint8Array
    signal?: AbortSignal
  },
) => Promise<{
  ok: boolean
  status: number
  json(): Promise<unknown>
  arrayBuffer(): Promise<ArrayBuffer>
  headers?: { get(name: string): string | null }
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null
}>

export interface ServerAccount {
  id: string
  email: string
  displayName: string
  status: string
  roles: string[]
}

export interface TokenBalance {
  available: number
  frozen: number
  total: number
  grant: number | null
  funded: number | null
}

export type ProjectDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT'

export const PROJECT_DIRECTIONS: readonly ProjectDirection[] = ['SEEK_MENTOR', 'SEEK_STUDENT']

export function parseDirection(raw: unknown): ProjectDirection {
  return asString(raw) === 'SEEK_STUDENT' ? 'SEEK_STUDENT' : 'SEEK_MENTOR'
}

export interface WorkOwner {
  id: string
  displayName: string
}

export interface WorkItem {
  projectId: string
  title: string
  researchFields: string[]
  stage: string | null
  progress: number
  researchQuestion: string | null
  summary: string | null
  updatedAt: string
  workName?: string | null
  direction: ProjectDirection
  owner?: WorkOwner | null
  briefPaid?: boolean | null
  briefOpened?: boolean
  askingFee?: number | null
}

export interface WorkBrief {
  projectId: string
  title: string
  researchFields: string[]
  stage: string | null
  progress: number
  researchQuestion: string | null
  motivation: string | null
  coreIdea: string | null
  hypothesis: string | null
  methodOverview: string | null
  keyEvidence: string[]
  openProblems: string[]
  updatedAt: string
  chargedTokens: number | null
}

export type ServerErrorCode =
  | 'invalid-key'
  | 'account-inactive'
  | 'invalid-invitation'
  | 'invitation-used'
  | 'email-taken'
  | 'rate-limited'
  | 'bad-request'
  | 'bad-url'
  | 'unreachable'
  | 'server-error'
  | 'bad-response'
  | 'insufficient-tokens'
  | 'no-relationship'
  | 'not-found'
  | 'idempotency-reused'
  | 'version-conflict'
  | 'proposal-state'
  | 'path-reserved'

export class ServerError extends Error {
  readonly code: ServerErrorCode
  readonly httpStatus?: number
  readonly serverCode?: string
  readonly retryAfterSeconds?: number
  readonly requiredTokens?: number
  readonly availableTokens?: number
  readonly fundedTokens?: number
  readonly grantTokens?: number
  readonly currentVersion?: number

  constructor(
    code: ServerErrorCode,
    message: string,
    extra: {
      httpStatus?: number
      serverCode?: string
      retryAfterSeconds?: number
      requiredTokens?: number
      availableTokens?: number
      fundedTokens?: number
      grantTokens?: number
      currentVersion?: number
    } = {},
  ) {
    super(message)
    this.name = 'ServerError'
    this.code = code
    this.httpStatus = extra.httpStatus
    this.serverCode = extra.serverCode
    this.retryAfterSeconds = extra.retryAfterSeconds
    this.requiredTokens = extra.requiredTokens
    this.availableTokens = extra.availableTokens
    this.fundedTokens = extra.fundedTokens
    this.grantTokens = extra.grantTokens
    this.currentVersion = extra.currentVersion
  }
}


export function normalizeBaseUrl(raw: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return defaultServerUrl()
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw new ServerError('bad-url', `服务器地址不是合法 URL：${trimmed}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ServerError('bad-url', `服务器地址必须以 http:// 或 https:// 开头：${trimmed}`)
  }
  return serverAddressKey(trimmed)
}

function apiBase(base: string): string {
  return `${normalizeBaseUrl(base)}${SERVER_API_PREFIX}`
}

export function apiUrl(base: string, path: string): string {
  const suffix = path.startsWith('/') ? path : `/${path}`
  return `${normalizeBaseUrl(base)}${SERVER_API_PREFIX}${suffix}`
}

export function normalizeApiKey(raw: string): string {
  return (raw ?? '')
    .trim()
    .replace(/^Bearer\s+/i, '')
    .trim()
}


export interface ServerRequestOptions {
  signal?: AbortSignal
  fetchImpl?: FetchLike
  timeoutMs?: number
  workspaceId?: string | null
}

export type FileSource = 'owner' | 'mentor' | 'counterpart'

function sourceQuery(source?: FileSource): string {
  return source === undefined || source === 'owner' ? '' : `?source=${source}`
}

export const STALL_TIMEOUT_MS = 30_000

export interface BinaryStreamOptions extends ServerRequestOptions {
  signal?: AbortSignal
  /** Worker ownership/cancellation must be checked before writing or publishing. */
  check?: () => void
  onHeaders?: (totalBytes: number | null) => void
  onChunk?: (chunk: Uint8Array) => void
  onProgress?: (received: number) => void
  stallTimeoutMs?: number
}

function errorBodyMessage(body: unknown): {
  serverCode?: string
  message?: string
  retryAfterSeconds?: number
} {
  if (!body || typeof body !== 'object') return {}
  const error = (body as { error?: unknown }).error
  if (!error || typeof error !== 'object') return {}
  const e = error as { code?: unknown; message?: unknown; details?: unknown }
  const details = (e.details && typeof e.details === 'object' ? e.details : {}) as Record<string, unknown>
  const retry = details.retry_after_seconds
  return {
    ...(typeof e.code === 'string' ? { serverCode: e.code } : {}),
    ...(typeof e.message === 'string' ? { message: e.message } : {}),
    ...(typeof retry === 'number' ? { retryAfterSeconds: retry } : {}),
  }
}

function errorBodyDetails(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object') return {}
  const error = (body as { error?: unknown }).error
  if (!error || typeof error !== 'object') return {}
  const details = (error as { details?: unknown }).details
  return details && typeof details === 'object' ? (details as Record<string, unknown>) : {}
}

function mapHttpError(status: number, body: unknown): ServerError {
  const { serverCode, message, retryAfterSeconds } = errorBodyMessage(body)
  const where = (fallback: string): string => (message ? `${fallback}（服务器：${message}）` : fallback)
  const withCode = { httpStatus: status, ...(serverCode ? { serverCode } : {}) }

  if (status === 401) {
    return new ServerError(
      'invalid-key',
      serverCode === 'API_KEY_REVOKED'
        ? '这个 API Key 已被撤销，请换一份有效的 Key。'
        : where('API Key 无效或不存在，请核对后重试。'),
      withCode,
    )
  }
  if (status === 402) {
    const details = errorBodyDetails(body)
    const required = typeof details.required === 'number' ? details.required : undefined
    const available = typeof details.available === 'number' ? details.available : undefined
    const funded = typeof details.funded === 'number' ? details.funded : undefined
    const grant = typeof details.grant === 'number' ? details.grant : undefined
    const balance =
      required === undefined || available === undefined
        ? 'Token 余额不足。'
        : funded === undefined
          ? `Token 余额不足：本次需要 ${required} 个，当前可用 ${available} 个。`
          :
            `资金池不足：本次需要 ${required} 个，资金池可用 ${funded} 个（` +
            (grant === undefined ? '' : `另有赠送额度 ${grant} 个，`) +
            '赠送额度不能付给导师、也不能提现）。'
    return new ServerError(
      'insufficient-tokens',
      `${balance}测试阶段请联系管理员发放 Token；` +
        '拿到后重试即可，不会重复扣费。',
      {
        ...withCode,
        ...(required === undefined ? {} : { requiredTokens: required }),
        ...(available === undefined ? {} : { availableTokens: available }),
        ...(funded === undefined ? {} : { fundedTokens: funded }),
        ...(grant === undefined ? {} : { grantTokens: grant }),
      },
    )
  }
  if (status === 403) {
    if (serverCode === 'FULL_STATE_ACCESS_REQUIRED') {
      return new ServerError(
        'no-relationship',
        '完整研究状态需要有效的导师关系；当前账号与该研究还没有关系。',
        withCode,
      )
    }
    if (serverCode === 'FILE_PATH_RESERVED') {
      return new ServerError(
        'path-reserved',
        `当前服务器只允许导师写 ${MENTOR_REVIEW_PREFIX}/ 目录下的文件；回传整份工作区需要服务器放开这条限制（其余路径由学生本人维护）。`,
        { ...withCode, serverCode },
      )
    }
    return new ServerError(
      'account-inactive',
      where('账号未激活或被停用，请联系 ConvFusion.com 管理员。'),
      withCode,
    )
  }
  if (status === 404) {
    return new ServerError('not-found', '这项研究工作不存在，或尚未公开、对你不可见。', withCode)
  }
  if (status === 429) {
    const wait = retryAfterSeconds ?? 0
    const hint =
      wait >= 60 ? `请约 ${Math.ceil(wait / 60)} 分钟后再试。` : wait > 0 ? `请 ${wait} 秒后再试。` : '请稍后再试。'
    return new ServerError('rate-limited', `请求过于频繁。${hint}`, {
      ...withCode,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    })
  }
  if (status === 409) {
    if (serverCode === 'UPLOAD_IN_PROGRESS') {
      return new ServerError('bad-request', '这项研究已有上传任务，请等待完成或取消后再上传。', withCode)
    }
    if (serverCode === 'INVITATION_USED') {
      return new ServerError('invitation-used', '这个邀请码已经被使用过了；如果你已经注册，请改用 API Key 登录。', {
        ...withCode,
        serverCode,
      })
    }
    if (serverCode === 'CONFLICT') {
      return new ServerError('email-taken', '这个邮箱已经注册过了；请改用 API Key 登录。', {
        ...withCode,
        serverCode,
      })
    }
    if (serverCode === 'STATE_VERSION_CONFLICT') {
      const details = errorBodyDetails(body)
      const current = typeof details.current_version === 'number' ? details.current_version : undefined
      return new ServerError(
        'version-conflict',
        '研究状态已被更新（版本冲突）。请基于最新版本重试。',
        { ...withCode, ...(current === undefined ? {} : { currentVersion: current }) },
      )
    }
    if (serverCode === 'IDEMPOTENCY_KEY_REUSED') {
      return new ServerError(
        'idempotency-reused',
        '同一个请求标识被用于了不同的内容（客户端问题）。请重新发起这次查看。',
        withCode,
      )
    }
    if (serverCode === 'PROPOSAL_INVALID_STATE') {
      return new ServerError(
        'proposal-state',
        '这条指导申请已经不在可接受的状态了（可能已被处理、或已过期）。列表已刷新。',
        { ...withCode, serverCode },
      )
    }
    if (serverCode === 'PROJECT_ALREADY_HAS_ACTIVE_MENTORSHIP') {
      return new ServerError(
        'proposal-state',
        '这个项目已经有生效的指导关系了。请刷新列表。',
        { ...withCode, serverCode },
      )
    }
  }
  if (status === 400 || status === 422) {
    if (serverCode === 'INVALID_INVITATION' || serverCode === 'INVITATION_EXPIRED') {
      return new ServerError(
        'invalid-invitation',
        serverCode === 'INVITATION_EXPIRED'
          ? '邀请码已过期，请向管理员索取新的邀请码。'
          : where('邀请码无效，或与填写的邮箱不匹配。'),
        { ...withCode, serverCode },
      )
    }
    return new ServerError('bad-request', where('请求被服务器拒绝，请检查填写的内容。'), withCode)
  }
  if (status >= 500) {
    return new ServerError('server-error', where('服务器内部错误，请稍后重试。'), withCode)
  }
  return new ServerError('bad-request', where(`请求失败（HTTP ${status}）。`), withCode)
}

async function requestJson(
  base: string,
  path: string,
  init: { method: string; body?: unknown; apiKey?: string; idempotencyKey?: string },
  options: ServerRequestOptions,
  label: string,
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined)
  if (typeof fetchImpl !== 'function') {
    throw new ServerError('unreachable', '当前运行环境没有可用的 fetch。')
  }
  options.signal?.throwIfAborted()
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once: true })
  const timeoutMs = options.timeoutMs ?? SERVER_TIMEOUT_MS
  const url = apiUrl(base, path)

  // 同时使用 abort 和超时竞速，避免传输层忽略 signal 时一直等待。
  const timeoutError = new ServerError(
    'unreachable',
    `连接 ${base} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）。请确认服务器已启动、地址与端口正确。`,
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(timeoutError)
    }, timeoutMs)
  })

  let res: Awaited<ReturnType<FetchLike>>
  try {
    res = await Promise.race([
      fetchImpl(url, {
        method: init.method,
        headers: {
          accept: 'application/json',
          ...(init.body === undefined || init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
          ...(init.apiKey ? { authorization: `Bearer ${init.apiKey}` } : {}),
          // 同一次业务意图重试时复用幂等键，避免重复扣费。
          ...(init.idempotencyKey ? { 'idempotency-key': init.idempotencyKey } : {}),
          ...(options.workspaceId ? { 'x-workspace-id': options.workspaceId } : {}),
        },
        ...(init.body === undefined ? {} : { body: init.body instanceof FormData ? init.body : JSON.stringify(init.body) }),
        signal: controller.signal,
      }),
      timeout,
    ])
  } catch (e) {
    options.signal?.throwIfAborted()
    if (e instanceof ServerError) throw e
    throw new ServerError(
      'unreachable',
      `无法连接 ${base}：${e instanceof Error ? e.message : String(e)}。请确认服务器已启动。`,
    )
  } finally {
    options.signal?.removeEventListener('abort', abort)
    if (timer !== undefined) clearTimeout(timer)
  }

  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }

  if (!res.ok) {
    if (process.env.CF_NET_DEBUG) {
      const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code
      console.error('[net] %s %s → %d %s', init.method, path, res.status, String(code ?? ''))
    }
    throw mapHttpError(res.status, body)
  }
  if (body === undefined) {
    throw new ServerError('bad-response', `${label}：服务器返回的不是 JSON。`)
  }
  return body
}

/** 连通性探针必须匿名，切换地址时现有凭据可能属于另一台服务器。 */
export async function probeServerHealth(
  base: string,
  options: ServerRequestOptions = {},
): Promise<void> {
  await requestJson(base, '/health', { method: 'GET' }, options, '服务器连通性检查')
}


function asString(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function parseAccount(body: unknown): ServerAccount {
  if (!body || typeof body !== 'object') {
    throw new ServerError('bad-response', '账号信息格式不正确（不是对象）。')
  }
  const b = body as Record<string, unknown>
  const id = asString(b.id)
  const email = asString(b.email)
  if (!id || !email) {
    throw new ServerError('bad-response', '账号信息缺少 id / email 字段。')
  }
  return {
    id,
    email,
    displayName: asString(b.display_name) || email.split('@')[0] || email,
    status: asString(b.status) || 'ACTIVE',
    roles: Array.isArray(b.roles) ? b.roles.filter((r): r is string => typeof r === 'string') : [],
  }
}

export interface EmailNotificationPreferences {
  email_research_updates: boolean
  email_new_work: boolean
}

export interface EmailNotificationPreferenceUpdate {
  account_id: string
  preference: keyof EmailNotificationPreferences
  enabled: boolean
}

export async function fetchEmailNotificationPreferences(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
  update?: EmailNotificationPreferenceUpdate,
): Promise<EmailNotificationPreferences> {
  const body = await requestJson(
    base,
    '/notifications/preferences',
    update ? { method: 'PATCH', apiKey, body: update } : { method: 'GET', apiKey },
    options,
    '邮件通知设置',
  ) as Partial<EmailNotificationPreferences> | null
  if (typeof body?.email_research_updates !== 'boolean' || typeof body?.email_new_work !== 'boolean') {
    throw new ServerError('bad-response', '邮件通知设置格式不正确。')
  }
  return { email_research_updates: body.email_research_updates, email_new_work: body.email_new_work }
}

export async function fetchDecisionAssist(
  base: string, apiKey: string, body: unknown, options: ServerRequestOptions = {},
): Promise<unknown> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const controller = new AbortController()
  const fetchImpl = options.fetchImpl ?? globalThis.fetch as unknown as FetchLike
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => { controller.abort(); reject(new ServerError('unreachable', '决策辅助超时。')) }, timeoutMs)
  })
  try {
    return await Promise.race([requestJson(base, '/decision-model/assist', { method: 'POST', apiKey, body }, {
      ...options, timeoutMs,
      fetchImpl: (url, init) => fetchImpl(url, { ...init, signal: controller.signal }),
    }, '决策辅助'), timeout])
  } finally { if (timer !== undefined) clearTimeout(timer) }
}

export async function fetchAccount(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<ServerAccount> {
  const key = normalizeApiKey(apiKey)
  if (!key) throw new ServerError('bad-request', 'API Key 不能为空。')
  const body = await requestJson(base, '/auth/me', { method: 'GET', apiKey: key }, options, '身份验证')
  return parseAccount(body)
}

export async function acceptInvitation(
  base: string,
  input: { invitationCode: string; email: string; displayName: string },
  options: ServerRequestOptions = {},
): Promise<{ account: ServerAccount; apiKey: string }> {
  const invitationCode = input.invitationCode.trim()
  const email = input.email.trim()
  const displayName = input.displayName.trim()
  if (!invitationCode) throw new ServerError('bad-request', '邀请码不能为空。')
  if (!email) throw new ServerError('bad-request', '邮箱不能为空。')
  if (!displayName) throw new ServerError('bad-request', '显示名不能为空。')

  const body = await requestJson(
    base,
    '/auth/invitations/accept',
    {
      method: 'POST',
      body: { invitation_code: invitationCode, email, display_name: displayName },
    },
    options,
    '邀请码注册',
  )
  const b = (body ?? {}) as Record<string, unknown>
  const apiKey = normalizeApiKey(asString(b.api_key))
  if (!apiKey) {
    throw new ServerError('bad-response', '注册成功但服务器没有返回 API Key；请用 API Key 登录重试。')
  }
  const account = await fetchAccount(base, apiKey, options)
  return { account, apiKey }
}

export async function fetchTokenBalance(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<TokenBalance> {
  const key = requireKey(apiKey)
  const body = await requestJson(base, '/tokens', { method: 'GET', apiKey: key }, options, 'Token 余额')
  const b = asObject(body, 'Token 余额')
  const available = asNumber(b.available_balance)
  const frozen = asNumber(b.frozen_balance)
  return {
    available,
    frozen,
    total: b.total_balance === undefined ? available + frozen : asNumber(b.total_balance),
    grant: optionalNumber(b.grant_balance),
    funded: optionalNumber(b.funded_balance),
  }
}

export async function fetchAssignedGpuHosts(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<import('./client/gpu-host-types.js').AssignedGpuHost[]> {
  const body = await requestJson(base, '/gpu/hosts', { method: 'GET', apiKey: requireKey(apiKey) }, options, 'GPU 主机')
  if (!Array.isArray(body)) throw new ServerError('bad-response', 'GPU 主机列表格式有误。')
  const networkStates = ['existing', 'pending', 'accepted', 'account-mismatch', 'unavailable', 'preparing'] as const
  return body.map((raw) => {
    const host = asObject(raw, 'GPU 主机')
    const id = asString(host.id)
    const name = asString(host.name)
    const tailscaleIp = asString(host.tailscale_ip)
    const sshPort = asNumber(host.ssh_port)
    const sshUsername = asString(host.ssh_username)
    const networkAccess = networkStates.find((state) => state === host.network_access) ?? 'unavailable'
    if (!id || !name || !tailscaleIp || !sshUsername || !Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535) {
      throw new ServerError('bad-response', 'GPU 主机连接信息有误。')
    }
    return {
      id, name, tailscaleIp, sshPort, sshUsername,
      tailscaleDnsName: asString(host.tailscale_dns_name) || null,
      gpuModel: asString(host.gpu_model) || null,
      gpuCount: optionalNumber(host.gpu_count),
      networkAccess,
      ...('workspace' in host ? { workspace: parseGpuWorkspace(host.workspace) } : {}),
    }
  })
}

function parseGpuWorkspace(value: unknown): NonNullable<import('./client/gpu-host-types.js').AssignedGpuHost['workspace']> | null {
  if (value === null) return null
  const workspace = asObject(value, 'GPU 实验环境')
  const id = asString(workspace.id)
  const status = workspace.status
  const keyFingerprint = asString(workspace.key_fingerprint)
  if (!id || !keyFingerprint || (status !== 'requested' && status !== 'ready')) {
    throw new ServerError('bad-response', 'GPU 实验环境信息有误。')
  }
  return {
    id, status, keyFingerprint,
    sshPort: optionalNumber(workspace.ssh_port),
    hostPublicKey: asString(workspace.host_public_key) || null,
  }
}

export async function requestGpuWorkspace(
  base: string, apiKey: string, hostId: string, publicKey: string, options: ServerRequestOptions = {},
): Promise<NonNullable<import('./client/gpu-host-types.js').AssignedGpuHost['workspace']> | null> {
  const body = await requestJson(base, `/gpu/hosts/${encodeURIComponent(hostId)}/workspace`, {
    method: 'PUT', apiKey: requireKey(apiKey), body: { public_key: publicKey },
  }, options, '申请 GPU 实验环境')
  try { return parseGpuWorkspace(body) } catch (error) {
    if (error instanceof ServerError && error.code === 'bad-response') return null
    throw error
  }
}

export type RechargeStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export interface RechargeRequest {
  id: string
  amount: number
  reason: string | null
  status: RechargeStatus
  note: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  grantTxId: string | null
  createdAt: string
  updatedAt: string
}

function parseRechargeRequest(raw: unknown): RechargeRequest {
  const b = asObject(raw, '续费申请')
  const id = asString(b.id)
  if (!id) throw new ServerError('bad-response', '续费申请缺少 id 字段。')
  return {
    id,
    amount: asNumber(b.amount),
    reason: asString(b.reason) || null,
    status: (asString(b.status) || 'PENDING') as RechargeStatus,
    note: asString(b.note) || null,
    reviewedBy: asString(b.reviewed_by) || null,
    reviewedAt: asString(b.reviewed_at) || null,
    grantTxId: asString(b.grant_tx_id) || null,
    createdAt: asString(b.created_at),
    updatedAt: asString(b.updated_at),
  }
}

/** 提交申请不改余额。每次请求都会新增待处理记录，调用方应拦截重复提交。 */
export async function submitRechargeRequest(
  base: string,
  apiKey: string,
  input: { amount: number; reason?: string },
  options: ServerRequestOptions = {},
): Promise<RechargeRequest> {
  const key = requireKey(apiKey)
  const amount = input.amount
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new ServerError('bad-request', '申请数量必须是正整数。')
  }
  const reason = (input.reason ?? '').trim()
  const body = await requestJson(
    base,
    '/tokens/recharge-requests',
    {
      method: 'POST',
      apiKey: key,
      body: { amount, ...(reason ? { reason } : {}) },
    },
    options,
    '提交续费申请',
  )
  return parseRechargeRequest(body)
}

export async function fetchRechargeRequests(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<RechargeRequest[]> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    '/tokens/recharge-requests',
    { method: 'GET', apiKey: key },
    options,
    '续费申请记录',
  )
  const b = asObject(body, '续费申请记录')
  const items = b.items
  if (!Array.isArray(items)) {
    throw new ServerError('bad-response', '续费申请记录缺少 items 字段。')
  }
  return items.map(parseRechargeRequest)
}

export interface ServerUsage {
  nextPublishCost: number
  paidProjects: number
  tier: number
  storage: {
    usedBytes: number
    capacityBytes: number
    availableBytes: number
    bytesPerToken: number
  }
}

export async function fetchUsage(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<ServerUsage | null> {
  const key = requireKey(apiKey)
  try {
    const body = await requestJson(base, '/usage', { method: 'GET', apiKey: key }, options, '用量与配额')
    const root = asObject(body, '用量与配额')
    const projects = asObject(root.projects, '项目用量')
    const storage = asObject(root.storage, '存储用量')
    return {
      nextPublishCost: asNumber(projects.next_publish_cost, 0),
      paidProjects: asNumber(projects.paid_alive, 0),
      tier: asNumber(projects.tier, 1),
      storage: {
        usedBytes: asNumber(storage.used_bytes, 0),
        capacityBytes: asNumber(storage.capacity_bytes, 0),
        availableBytes: asNumber(storage.available_bytes, 0),
        bytesPerToken: asNumber(storage.bytes_per_token, 0),
      },
    }
  } catch {
    return null
  }
}

export async function purchaseStorage(
  base: string,
  apiKey: string,
  gb: number,
  intentKey: string,
  options: ServerRequestOptions = {},
): Promise<{ purchasedGb: number; capacityBytes: number; cost: number }> {
  const body = asObject(await requestJson(
    base,
    '/tokens/storage/purchase',
    { method: 'POST', apiKey: requireKey(apiKey), body: { gb }, idempotencyKey: intentKey },
    options,
    '购买存储空间',
  ), '存储购买结果')
  const purchasedGb = asNumber(body.purchased_gb, -1)
  const capacityBytes = asNumber(body.capacity_bytes, -1)
  const cost = asNumber(body.cost, -1)
  if (purchasedGb !== gb || !Number.isSafeInteger(capacityBytes) || capacityBytes <= 0
    || !Number.isSafeInteger(cost) || cost <= 0) {
    throw new ServerError('bad-response', '服务器返回的存储购买回执不完整。')
  }
  return { purchasedGb, capacityBytes, cost }
}

export async function fetchPriceGuide(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<PriceGuide | null> {
  try {
    const key = requireKey(apiKey)
    const body = await requestJson(base, '/mentorship/price-guide', { method: 'GET', apiKey: key }, options, '价目参考')
    const root = asObject(body, '价目参考')
    const tiers: PriceGuide['tiers'] = []
    const rawTiers = Array.isArray(root.tiers) ? root.tiers : []
    for (const raw of rawTiers) {
      const t = asObject(raw, '价目档位')
      const tokens = asNumber(t.tokens, 0)
      const label = asString(t.label)
      if (!Number.isInteger(tokens) || tokens < 1 || !label) continue
      tiers.push({
        jcrLevel: Math.trunc(asNumber(t.jcr_level, 0)),
        ccfLevel: asString(t.ccf_level) || null,
        label,
        tokens,
      })
    }
    return {
      minAllowed: Math.max(1, Math.trunc(asNumber(root.min_allowed, 1))),
      recommendedMin: Math.trunc(asNumber(root.recommended_min, 0)),
      recommendedMax: Math.trunc(asNumber(root.recommended_max, 0)),
      tokenValueFen: Math.trunc(asNumber(root.token_value_fen, 0)),
      tiers,
    }
  } catch {
    return null
  }
}

export interface UploadManifestFile {
  path: string
  size: number
  sha256: string
}

export interface WorkspaceUploadStatus {
  id: string
  status: 'pending' | 'completed' | 'cancelled'
  received: number[]
  received_bytes: number
  total_bytes: number
  needed: number[]
  receipt: {
    uploaded: number
    uploaded_bytes: number
    skipped_existing: number
    version: number | null
    content_hash: string | null
  } | null
}

export async function workspaceUploadRequest(
  base: string, apiKey: string, projectId: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE', suffix: string, body: unknown,
  options: ServerRequestOptions = {},
): Promise<WorkspaceUploadStatus> {
  return await requestJson(base, `/projects/${encodeURIComponent(projectId)}/uploads${suffix}`,
    { method, apiKey, body }, options, '工作区上传') as WorkspaceUploadStatus
}

export async function stageWorkspaceFiles(
  base: string, apiKey: string, projectId: string, taskId: string,
  files: ReadonlyArray<{ index: number; path: string; bytes: Uint8Array }>,
  options: ServerRequestOptions,
): Promise<void> {
  const body = new FormData()
  for (const file of files) {
    const bytes = file.bytes
    const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    body.append('files', new Blob([data]), file.path.split('/').at(-1))
    body.append('indexes', String(file.index))
  }
  await workspaceUploadRequest(base, apiKey, projectId, 'PUT', `/${taskId}/files`, body, options)
}

export interface UploadedFile {
  id: string
  relativePath: string
  size: number
  sha256: string
}

function joinRelativePath(prefix: string, name: string): string {
  const clean = name.replace(/^[./\\]+/, '').replace(/\\/g, '/')
  return prefix ? `${prefix}/${clean}` : clean
}

async function postProjectFiles(
  base: string,
  apiKey: string,
  projectId: string,
  files: ReadonlyArray<{ relPath: string; bytes: Uint8Array }>,
  options: { stateVersion?: number } & ServerRequestOptions,
  timeoutMessage: string,
): Promise<UploadedFile[]> {
  const { stateVersion, fetchImpl: fetchOption, timeoutMs, workspaceId } = options
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  if (files.length === 0) return []
  const fetchImpl = fetchOption ?? (globalThis.fetch as unknown as FetchLike | undefined)
  if (typeof fetchImpl !== 'function') throw new ServerError('unreachable', '当前运行环境没有可用的 fetch。')

  const form = new FormData()
  for (const f of files) {
    const name = f.relPath.slice(f.relPath.lastIndexOf('/') + 1)
    const view = f.bytes
    const buf = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer
    form.append('files', new Blob([buf]), name)
    form.append('relative_paths', f.relPath)
  }
  if (stateVersion !== undefined) form.append('state_version', String(stateVersion))

  const timeout = timeoutMs ?? SERVER_TIMEOUT_MS
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(
        new ServerError('unreachable', `${timeoutMessage}到 ${base} 超时（${Math.round(timeout / 1000)} 秒）。`),
      )
    }, timeout)
  })
  let res: Awaited<ReturnType<FetchLike>>
  try {
    res = await Promise.race([
      fetchImpl(`${apiBase(base)}/projects/${encodeURIComponent(id)}/files`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          ...(workspaceId ? { 'x-workspace-id': workspaceId } : {}),
        },
        body: form,
        signal: controller.signal,
      }),
      timeoutPromise,
    ])
  } catch (e) {
    if (e instanceof ServerError) throw e
    throw new ServerError(
      'unreachable',
      `${timeoutMessage}失败：${e instanceof Error ? e.message : String(e)}`,
    )
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }

  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }
  if (!res.ok) throw mapHttpError(res.status, body)
  if (!Array.isArray(body)) throw new ServerError('bad-response', '附件上传的响应不是数组。')
  return body.map((raw) => {
    const b = asObject(raw, '附件元数据')
    return {
      id: asString(b.id),
      relativePath: asString(b.relative_path),
      size: asNumber(b.size, 0),
      sha256: asString(b.sha256),
    }
  })
}

export async function uploadProjectFiles(
  base: string,
  apiKey: string,
  projectId: string,
  files: ReadonlyArray<{ relPath: string; bytes: Uint8Array }>,
  options: { stateVersion?: number } & ServerRequestOptions = {},
): Promise<UploadedFile[]> {
  return await postProjectFiles(base, apiKey, projectId, files, options, '上传附件')
}

export const MENTOR_REVIEW_PREFIX = 'review'

export async function uploadWorkspaceFiles(
  base: string,
  apiKey: string,
  projectId: string,
  files: ReadonlyArray<{ relPath: string; bytes: Uint8Array }>,
  options: ServerRequestOptions = {},
): Promise<UploadedFile[]> {
  for (const f of files) {
    const rel = (f.relPath ?? '').trim()
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) {
      throw new ServerError('bad-request', `回传路径不合法：${f.relPath}`)
    }
  }
  return await postProjectFiles(base, apiKey, projectId, files, options, '回传研究进展')
}

export interface RemoteProjectFile {
  id: string
  relativePath: string
  size: number
  sha256: string
}

/** 同一路径可有多个历史版本，清单取最新版本。 */
export async function fetchProjectFiles(
  base: string,
  apiKey: string,
  projectId: string,
  options: ServerRequestOptions & { source?: FileSource } = {},
): Promise<RemoteProjectFile[]> {
  return (await fetchProjectFilesWithIdentity(base, apiKey, projectId, options)).files
}

export async function fetchProjectFilesWithIdentity(
  base: string,
  apiKey: string,
  projectId: string,
  options: ServerRequestOptions & { source?: FileSource } = {},
): Promise<{ files: RemoteProjectFile[]; workspaceId: string | null }> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/files${sourceQuery(options.source)}`,
    { method: 'GET', apiKey: key },
    options,
    '项目文件列表',
  )
  const record = asRecord(body)
  const items = record?.items
  if (!Array.isArray(items)) {
    throw new ServerError('bad-response', '项目文件列表缺少 items 字段。')
  }
  const workspaceId = normalizeWorkspaceId(record?.workspace_id)
  const files = items.map((raw) => {
    const b = asRecord(raw) ?? {}
    const fileId = asString(b.id)
    const relativePath = asString(b.relative_path)
    if (!fileId || !relativePath) {
      throw new ServerError('bad-response', '项目文件条目缺少 id / relative_path。')
    }
    return { id: fileId, relativePath, size: asNumber(b.size), sha256: asString(b.sha256) }
  })
  return { files, workspaceId }
}

async function waitForAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) { promise.catch(() => {}); signal.throwIfAborted() }
  let abort: () => void = () => {}
  const cancelled = new Promise<never>((_resolve, reject) => {
    abort = () => reject(signal.reason ?? new Error('Cancelled'))
    signal.addEventListener('abort', abort, { once: true })
  })
  try { return await Promise.race([promise, cancelled]) }
  finally { signal.removeEventListener('abort', abort) }
}

async function fetchBinary(
  base: string,
  path: string,
  apiKey: string,
  options: BinaryStreamOptions,
  label: string,
): Promise<{
  bytes: Uint8Array
  contentDisposition: string | null
  fileCount: number | null
  sourceUpdatedAt: string | null
  workspaceId: string | null
  /** 下载水位按响应的实际交付侧记录。counterpart 由服务端按调用者解析。 */
  sourceSide: 'owner' | 'mentor' | null
  received: number
}> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined)
  if (typeof fetchImpl !== 'function') throw new ServerError('unreachable', '当前运行环境没有可用的 fetch。')
  const timeoutMs = options.timeoutMs ?? SERVER_TIMEOUT_MS
  const controller = new AbortController()
  const abort = () => controller.abort(options.signal?.reason)
  options.signal?.addEventListener('abort', abort, { once: true })
  try {
    options.signal?.throwIfAborted()
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new ServerError('unreachable', `${label}超时（${Math.round(timeoutMs / 1000)} 秒）。`))
      }, timeoutMs)
    })
    let res: Awaited<ReturnType<FetchLike>>
    try {
      res = await waitForAbort(Promise.race([
        fetchImpl(apiUrl(base, path), {
          method: 'GET',
          headers: { authorization: `Bearer ${apiKey}` },
          signal: controller.signal,
        }),
        timeout,
      ]), options.signal)
    } catch (e) {
      if (e instanceof ServerError) throw e
      throw new ServerError('unreachable', `${label}失败：${e instanceof Error ? e.message : String(e)}`)
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
    if (!res.ok) {
      let body: unknown
      try {
        body = await waitForAbort(res.json(), options.signal)
      } catch {
        body = undefined
      }
      throw mapHttpError(res.status, body)
    }
    const rawLength = res.headers?.get('content-length')
    const length = rawLength ? Number(rawLength) : NaN
    options.onHeaders?.(Number.isSafeInteger(length) && length >= 0 ? length : null)
    const contentDisposition = res.headers?.get('content-disposition') ?? null
    const fileCount = asNumberOrNull(res.headers?.get('x-file-count'))
    const sourceUpdatedAt = res.headers?.get('x-source-updated-at') ?? null
    const workspaceId = normalizeWorkspaceId(res.headers?.get('x-workspace-id'))
    const sourceSideRaw = (res.headers?.get('x-source') ?? '').trim().toLowerCase()
    const sourceSide = sourceSideRaw === 'owner' || sourceSideRaw === 'mentor' ? sourceSideRaw : null
    const received = await readBody(res, options, label, controller)
    return {
      bytes: received.bytes,
      contentDisposition,
      fileCount,
      sourceUpdatedAt,
      workspaceId,
      sourceSide,
      received: received.total,
    }
  } finally { options.signal?.removeEventListener('abort', abort) }
}

function asNumberOrNull(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined) return null
  const n = Number.parseInt(raw.trim(), 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

function humanBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  if (n >= 1024) return `${Math.round(n / 1024)} KB`
  return `${n} B`
}

async function readBody(
  res: Awaited<ReturnType<FetchLike>>,
  options: BinaryStreamOptions,
  label: string,
  controller: AbortController,
): Promise<{ bytes: Uint8Array; total: number }> {
  const stallMs = options.stallTimeoutMs ?? STALL_TIMEOUT_MS
  const onChunk = options.onChunk
  const onProgress = options.onProgress
  const chunks: Uint8Array[] = []
  let total = 0

  let stalled = false
  /** 正文超时按等待下一块数据的时间计算，与响应头超时各自独立。 */
  const withStall = async <T>(p: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const stall = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        stalled = true
        controller.abort()
        reject(
          new ServerError(
            'unreachable',
            `${label}中断：${Math.round(stallMs / 1000)} 秒没有收到数据（已收 ${humanBytes(total)}）—— 网络不稳或服务器中断，请重试。`,
          ),
        )
      }, stallMs)
    })
    stall.catch(() => {})
    try {
      return await waitForAbort(Promise.race([p, stall]), options.signal)
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }
  const take = (chunk: Uint8Array): void => {
    options.signal?.throwIfAborted()
    options.check?.()
    total += chunk.byteLength
    if (onChunk) onChunk(chunk)
    else chunks.push(chunk)
    onProgress?.(total)
  }

  try {
    const reader = res.body?.getReader?.()
    if (reader) {
      for (;;) {
        const { done, value } = await withStall(reader.read())
        if (done) break
        if (value && value.byteLength > 0) take(value)
      }
    } else {
      const buf = new Uint8Array(await withStall(res.arrayBuffer()))
      if (buf.byteLength > 0) take(buf)
    }
  } catch (e) {
    controller.abort()
    if (stalled) {
      throw new ServerError(
        'unreachable',
        `${label}中断：${Math.round(stallMs / 1000)} 秒没有收到数据（已收 ${humanBytes(total)}）—— 网络不稳或服务器中断，请重试。`,
      )
    }
    throw new ServerError('unreachable', `${label}失败：${e instanceof Error ? e.message : String(e)}`)
  }
  if (onChunk) return { bytes: new Uint8Array(0), total }
  const merged = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    merged.set(c, at)
    at += c.byteLength
  }
  return { bytes: merged, total }
}

function filenameFromDisposition(value: string | null): string | null {
  if (!value) return null
  const star = /filename\*=UTF-8''([^;]+)/i.exec(value)
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim())
    } catch {
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(value)
  return plain?.[1]?.trim() || null
}

export async function fetchProjectArchive(
  base: string,
  apiKey: string,
  projectId: string,
  sink: { write(chunk: Uint8Array): void },
  options: BinaryStreamOptions & { source?: FileSource } = {},
): Promise<{
  received: number
  filename: string | null
  fileCount: number | null
  sourceUpdatedAt: string | null
  workspaceId: string | null
  sourceSide: 'owner' | 'mentor' | null
}> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const { contentDisposition, fileCount, sourceUpdatedAt, workspaceId, sourceSide, received } = await fetchBinary(
    base,
    `/projects/${encodeURIComponent(id)}/files/archive${sourceQuery(options.source)}`,
    key,
    { ...options, timeoutMs: options.timeoutMs ?? 120_000, onChunk: (chunk) => sink.write(chunk) },
    '下载工作区快照',
  )
  return {
    received,
    filename: filenameFromDisposition(contentDisposition),
    fileCount,
    sourceUpdatedAt,
    workspaceId,
    sourceSide,
  }
}

export async function fetchProjectFileBytes(
  base: string,
  apiKey: string,
  projectId: string,
  fileId: string,
  options: ServerRequestOptions = {},
): Promise<Uint8Array> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  const fid = (fileId ?? '').trim()
  if (!id || !fid) throw new ServerError('bad-request', '缺少 projectId / fileId。')
  const { bytes } = await fetchBinary(
    base,
    `/projects/${encodeURIComponent(id)}/files/${encodeURIComponent(fid)}`,
    key,
    options,
    '下载文件',
  )
  return bytes
}


export interface ServerProject {
  id: string
  title: string
  description: string | null
  status: string
  visibility: string
  direction: ProjectDirection
  workName?: string | null
  workspaceId?: string | null
  askingFee?: number | null
  updatedAt: string
}

export interface PriceGuide {
  minAllowed: number
  recommendedMin: number
  recommendedMax: number
  tokenValueFen: number
  tiers: Array<{ jcrLevel: number; ccfLevel: string | null; label: string; tokens: number }>
}

export interface UploadStateInput {
  baseVersion: number | null
  content: Record<string, unknown>
  intentKey: string
}

function parseProject(raw: unknown): ServerProject {
  const b = asObject(raw, '研究项目')
  const id = asString(b.id)
  if (!id) throw new ServerError('bad-response', '研究项目缺少 id 字段。')
  return {
    id,
    title: asString(b.title),
    description: asString(b.description) || null,
    status: asString(b.status) || 'ACTIVE',
    visibility: asString(b.visibility) || 'PRIVATE',
    direction: parseDirection(b.direction),
    workName: parseTriText(b.work_name),
    ...(b.workspace_id === undefined
      ? {}
      : { workspaceId: normalizeWorkspaceId(b.workspace_id) }),
    ...(b.asking_fee === undefined
      ? {}
      : { askingFee: parseTriFee(b.asking_fee) }),
    updatedAt: asString(b.updated_at),
  }
}

export async function createProject(
  base: string,
  apiKey: string,
  input: {
    title: string
    description?: string
    direction?: ProjectDirection
    workspaceId?: string
    creationId?: string
    askingFee?: number | null
  },
  options: ServerRequestOptions = {},
): Promise<ServerProject> {
  const key = requireKey(apiKey)
  const title = (input.title ?? '').trim()
  if (!title) throw new ServerError('bad-request', '项目标题不能为空。')
  const body = await requestJson(
    base,
    '/projects',
    {
      method: 'POST',
      apiKey: key,
      body: {
        title,
        ...(input.creationId ? { creation_id: input.creationId } : {}),
        ...(input.description ? { description: input.description } : {}),
        ...(input.direction ? { direction: input.direction } : {}),
        ...(input.workspaceId ? { workspace_id: input.workspaceId } : {}),
        ...(typeof input.askingFee === 'number' ? { asking_fee: input.askingFee } : {}),
      },
    },
    options,
    '建项目',
  )
  return parseProject(body)
}

export async function updateProject(
  base: string,
  apiKey: string,
  projectId: string,
  input: { title?: string; askingFee?: number | null },
  options: ServerRequestOptions = {},
): Promise<ServerProject> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const title = (input.title ?? '').trim()
  if (!title) throw new ServerError('bad-request', '标题不能为空。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}`,
    {
      method: 'PUT',
      apiKey: key,
      body: {
        title,
        ...(typeof input.askingFee === 'number' ? { asking_fee: input.askingFee } : {}),
      },
    },
    options,
    '改项目',
  )
  return parseProject(body)
}

export async function fetchProjects(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<ServerProject[]> {
  const key = requireKey(apiKey)
  const body = await requestJson(base, '/projects', { method: 'GET', apiKey: key }, options, '读取我的项目')
  const list = Array.isArray(body)
    ? body
    : Array.isArray((body as { items?: unknown } | undefined)?.items)
      ? ((body as { items: unknown[] }).items as unknown[])
      : []
  const out: ServerProject[] = []
  for (const raw of list) {
    try {
      out.push(parseProject(raw))
    } catch {
    }
  }
  return out
}

export async function fetchProject(
  base: string,
  apiKey: string,
  projectId: string,
  options: ServerRequestOptions = {},
): Promise<ServerProject> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}`,
    { method: 'GET', apiKey: key },
    options,
    '读取项目',
  )
  return parseProject(body)
}

export async function readStateVersion(
  base: string,
  apiKey: string,
  projectId: string,
  options: ServerRequestOptions = {},
): Promise<number | null> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  try {
    const body = await requestJson(
      base,
      `/projects/${encodeURIComponent(id)}/state`,
      { method: 'GET', apiKey: key },
      options,
      '读取研究状态',
    )
    const version = asObject(body, '研究状态').version
    return typeof version === 'number' ? version : null
  } catch (e) {
    if (e instanceof ServerError && e.code === 'not-found') return null
    throw e
  }
}

export async function uploadResearchState(
  base: string,
  apiKey: string,
  projectId: string,
  input: UploadStateInput,
  options: ServerRequestOptions = {},
): Promise<{ version: number; contentHash: string }> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const intentKey = (input.intentKey ?? '').trim()
  if (!intentKey) throw new ServerError('bad-request', '缺少幂等键（intentKey）。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/state`,
    {
      method: 'POST',
      apiKey: key,
      idempotencyKey: intentKey,
      body: { base_version: input.baseVersion, content: input.content },
    },
    options,
    '上传研究状态',
  )
  const b = asObject(body, '研究状态')
  const version = typeof b.version === 'number' ? b.version : null
  if (version === null) throw new ServerError('bad-response', '上传研究状态后没有返回版本号。')
  return { version, contentHash: asString(b.content_hash) }
}

export async function publishProject(
  base: string,
  apiKey: string,
  projectId: string,
  options: { intentKey?: string } & ServerRequestOptions = {},
): Promise<{ visibility: string; chargedTokens: number }> {
  const { intentKey, ...net } = options
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少 projectId。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/publish`,
    { method: 'POST', apiKey: key, ...(intentKey ? { idempotencyKey: intentKey } : {}) },
    net,
    '发布项目',
  )
  const parsed = asObject(body, '发布结果')
  return {
    visibility: asString(parsed.visibility) || 'PUBLISHED',
    chargedTokens: typeof parsed.charged_tokens === 'number' ? parsed.charged_tokens : 0,
  }
}


function asNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback
}

function optionalNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function asStringArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

function asObject(v: unknown, label: string): Record<string, unknown> {
  if (!v || typeof v !== 'object') {
    throw new ServerError('bad-response', `${label}的响应格式不正确（不是对象）。`)
  }
  return v as Record<string, unknown>
}

function parseWorkItem(raw: unknown): WorkItem {
  const b = asObject(raw, '研究工作')
  const projectId = asString(b.project_id) || asString(b.id)
  const title = asString(b.title)
  if (!projectId || !title) {
    throw new ServerError('bad-response', '研究工作缺少 project_id / title 字段。')
  }
  const stage = asString(b.stage)
  return {
    projectId,
    title,
    researchFields: asStringArray(b.research_fields),
    stage: stage || null,
    progress: asNumber(b.progress),
    researchQuestion: asString(b.research_question) || null,
    summary: asString(b.summary) || null,
    updatedAt: asString(b.updated_at),
    direction: parseDirection(b.direction),
    workName: parseTriText(b.work_name),
    briefPaid: typeof b.brief_paid === 'boolean' ? b.brief_paid : null,
    owner: parseWorkOwner(b.owner),
    ...(b.asking_fee === undefined ? {} : { askingFee: parseTriFee(b.asking_fee) }),
  }
}

function parseWorkOwner(raw: unknown): WorkOwner | null {
  const b = asRecord(raw)
  const id = b ? asString(b.id) : ''
  if (!id) return null
  const displayName = b ? asString(b.display_name) : ''
  return { id, displayName: displayName || id.slice(0, 8) }
}

function parseWorkBrief(raw: unknown): WorkBrief {
  const b = asObject(raw, '简报')
  const base = parseWorkItem(raw)
  return {
    ...base,
    motivation: asString(b.motivation) || null,
    coreIdea: asString(b.core_idea) || null,
    hypothesis: asString(b.hypothesis) || null,
    methodOverview: asString(b.method_overview) || null,
    keyEvidence: asStringArray(b.key_evidence),
    openProblems: asStringArray(b.open_problems),
    chargedTokens:
      typeof b.charged_tokens === 'number' && Number.isFinite(b.charged_tokens) && b.charged_tokens >= 0
        ? b.charged_tokens
        : null,
  }
}

function requireKey(apiKey: string): string {
  const key = normalizeApiKey(apiKey)
  if (!key) throw new ServerError('bad-request', 'API Key 不能为空。')
  return key
}

export async function fetchWorkList(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
  direction?: ProjectDirection,
): Promise<WorkItem[]> {
  const key = requireKey(apiKey)
  const query = direction ? `?direction=${encodeURIComponent(direction)}` : ''
  const body = await requestJson(
    base,
    `/discovery/random${query}`,
    { method: 'GET', apiKey: key },
    options,
    '研究工作列表',
  )
  const items = asObject(body, '研究工作列表').items
  if (!Array.isArray(items)) {
    throw new ServerError('bad-response', '研究工作列表缺少 items 字段。')
  }
  return items.map(parseWorkItem)
}

export async function fetchWorkSummary(
  base: string,
  apiKey: string,
  projectId: string,
  options: ServerRequestOptions = {},
): Promise<WorkItem> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少研究工作 id。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/summary`,
    { method: 'GET', apiKey: key },
    options,
    '研究工作摘要',
  )
  return parseWorkItem(body)
}

export async function fetchWorkBrief(
  base: string,
  apiKey: string,
  projectId: string,
  intentKey: string,
  options: ServerRequestOptions = {},
): Promise<WorkBrief> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少研究工作 id。')
  const intent = (intentKey ?? '').trim()
  if (!intent) throw new ServerError('bad-request', '缺少幂等键（intentKey）。')
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/brief`,
    { method: 'GET', apiKey: key, idempotencyKey: intent },
    options,
    '研究工作简报',
  )
  return parseWorkBrief(body)
}


export interface MentorProfile {
  institution: string | null
  department: string | null
  bio: string | null
  researchFields: string[]
  researchInterests: string[]
  researchExpertise: string[]
}

export interface ProposalParty {
  id: string
  displayName: string
  profile?: MentorProfile | null
}

export type ProposalStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED'

export interface MentorshipProposal {
  id: string
  projectId: string
  direction: ProjectDirection
  proposedById: string | null
  projectTitle: string | null
  workName?: string | null
  askingFee?: number | null
  mentor: ProposalParty | null
  researcher: ProposalParty | null
  guidanceScope: string
  totalFee: number
  depositAmount: number
  successPaymentAmount: number
  successCondition: MentorshipSuccessCondition
  status: ProposalStatus
  reviewFiles?: number | null
  workspaceFiles?: number | null
  workspaceUpdatedAt?: string | null
  counterpartUpdatedAt?: string | null
  syncBySide?: {
    owner: SideSyncCheck | null
    mentor: SideSyncCheck | null
  } | null
  sync?: SideSyncCheck | null
  expiresAt: string
  createdAt: string
}

export interface FeeSuggestion {
  suggestedFee: number
  suggestedDeposit: number
  suggestedSuccessPayment: number
}


export const PAPER_CONDITION_TYPES = ['PAPER_ACCEPTED', 'PAPER_PUBLISHED'] as const

export function isPaperCondition(type: string | null | undefined): boolean {
  return (PAPER_CONDITION_TYPES as readonly string[]).includes(type ?? '')
}

export type PaperLevelSystem = 'JCR' | 'CCF'

export interface PaperLevel {
  system: PaperLevelSystem
  level: number | string
}

export const JCR_LEVELS: readonly number[] = [1, 2, 3, 4]

export const CCF_LEVELS: readonly string[] = ['A', 'B', 'C']

export function asJcrLevel(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number.NaN
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : null
}

export function asCcfLevel(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toUpperCase()
  return (CCF_LEVELS as readonly string[]).includes(s) ? s : null
}

export function successConditionLevel(condition: {
  jcrLevel?: number | null
  ccfLevel?: string | null
} | null | undefined): PaperLevel | null {
  const jcr = asJcrLevel(condition?.jcrLevel)
  if (jcr !== null) return { system: 'JCR', level: jcr }
  const ccf = asCcfLevel(condition?.ccfLevel)
  if (ccf !== null) return { system: 'CCF', level: ccf }
  return null
}

export interface MentorshipSuccessCondition {
  type: string
  description: string | null
  jcrLevel: number | null
  ccfLevel: string | null
}

export const SUCCESS_CONDITION_TYPES = [
  'PAPER_ACCEPTED',
  'PAPER_PUBLISHED',
  'RESEARCH_COMPLETED',
  'PATENT_GRANTED',
  'TECHNICAL_OUTCOME',
  'MUTUAL_COMPLETION',
] as const

export interface MentorshipContract {
  id: string
  researcherId: string
  mentorId: string
  projectId: string
  direction: ProjectDirection
  totalFee: number
  depositAmount: number
  successPaymentAmount: number
  guidanceScope: string
  successCondition: MentorshipSuccessCondition
  status: string
  createdAt: string
  acceptedAt: string | null
  startedAt: string | null
  completedAt: string | null
  settledAt: string | null
}

export interface ResearchRelationship {
  id: string
  projectId: string
  researcherId: string
  mentorId: string
  contractId: string
  status: string
  createdAt: string
  startedAt: string | null
  endedAt: string | null
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null
}

function parseProfile(raw: unknown): MentorProfile | null {
  const b = asRecord(raw)
  if (!b) return null
  return {
    institution: asString(b.institution) || null,
    department: asString(b.department) || null,
    bio: asString(b.bio) || null,
    researchFields: asStringArray(b.research_fields),
    researchInterests: asStringArray(b.research_interests),
    researchExpertise: asStringArray(b.research_expertise),
  }
}

function parseParty(raw: unknown, fallbackId?: unknown): ProposalParty | null {
  const b = asRecord(raw)
  const id = (b ? asString(b.id) : '') || asString(fallbackId)
  if (!id) return null
  const displayName = b ? asString(b.display_name) : ''
  return {
    id,
    displayName: displayName || id.slice(0, 8),
    ...(b && 'profile' in b ? { profile: parseProfile(b.profile) } : {}),
  }
}

function parseSuccessCondition(raw: unknown): MentorshipSuccessCondition {
  const b = asRecord(raw)
  return {
    type: asString(b?.type) || 'MUTUAL_COMPLETION',
    description: asString(b?.description) || null,
    jcrLevel: asJcrLevel(b?.jcr_level),
    ccfLevel: asCcfLevel(b?.ccf_level),
  }
}

function parseTriCount(raw: unknown): number | null | undefined {
  if (raw === null) return null
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.trunc(raw)
  return undefined
}

function parseTriText(raw: unknown): string | null | undefined {
  if (raw === null) return null
  const text = asString(raw)
  return text ? text : undefined
}

function parseTriFee(raw: unknown): number | null {
  if (raw === null) return null
  const n = asNumber(raw, 0)
  return Number.isInteger(n) && n >= 1 ? n : null
}

function parseTriIso(raw: unknown): string | null | undefined {
  if (raw === null) return null
  if (typeof raw === 'string' && raw.trim()) return raw.trim()
  return undefined
}

function parseProposal(raw: unknown): MentorshipProposal {
  const b = asRecord(raw)
  if (!b) throw new ServerError('bad-response', '指导提案：响应格式不对。')
  const id = asString(b.id)
  if (!id) throw new ServerError('bad-response', '指导提案缺少 id。')
  return {
    id,
    projectId: asString(b.project_id),
    direction: parseDirection(b.direction),
    proposedById: asString(b.proposed_by_id) || null,
    projectTitle: asString(b.project_title) || null,
    workName: parseTriText(b.work_name),
    ...(b.asking_fee === undefined ? {} : { askingFee: parseTriFee(b.asking_fee) }),
    mentor: parseParty(b.mentor, b.mentor_id),
    researcher: parseParty(b.researcher, b.researcher_id),
    guidanceScope: asString(b.guidance_scope),
    totalFee: asNumber(b.total_fee),
    depositAmount: asNumber(b.deposit_amount),
    successPaymentAmount: asNumber(b.success_payment_amount),
    successCondition: parseSuccessCondition(b.success_condition),
    status: (asString(b.status) || 'PROPOSED') as ProposalStatus,
    reviewFiles: parseTriCount(b.review_files),
    workspaceFiles: parseTriCount(b.workspace_files),
    workspaceUpdatedAt: parseTriIso(b.workspace_updated_at),
    counterpartUpdatedAt: parseTriIso(b.counterpart_updated_at),
    expiresAt: asString(b.expires_at),
    createdAt: asString(b.created_at),
  }
}

function parseContract(raw: unknown): MentorshipContract {
  const b = asRecord(raw)
  if (!b) throw new ServerError('bad-response', '指导合同：响应格式不对。')
  const id = asString(b.id)
  if (!id) throw new ServerError('bad-response', '指导合同缺少 id。')
  return {
    id,
    researcherId: asString(b.researcher_id),
    mentorId: asString(b.mentor_id),
    projectId: asString(b.project_id),
    direction: parseDirection(b.direction),
    totalFee: asNumber(b.total_fee),
    depositAmount: asNumber(b.deposit_amount),
    successPaymentAmount: asNumber(b.success_payment_amount),
    guidanceScope: asString(b.guidance_scope),
    successCondition: parseSuccessCondition(b.success_condition),
    status: asString(b.status) || 'ACCEPTED',
    createdAt: asString(b.created_at),
    acceptedAt: asString(b.accepted_at) || null,
    startedAt: asString(b.started_at) || null,
    completedAt: asString(b.completed_at) || null,
    settledAt: asString(b.settled_at) || null,
  }
}

function parseRelationship(raw: unknown): ResearchRelationship {
  const b = asRecord(raw)
  if (!b) throw new ServerError('bad-response', '研究关系：响应格式不对。')
  const id = asString(b.id)
  if (!id) throw new ServerError('bad-response', '研究关系缺少 id。')
  return {
    id,
    projectId: asString(b.project_id),
    researcherId: asString(b.researcher_id),
    mentorId: asString(b.mentor_id),
    contractId: asString(b.contract_id),
    status: asString(b.status) || 'ACTIVE',
    createdAt: asString(b.created_at),
    startedAt: asString(b.started_at) || null,
    endedAt: asString(b.ended_at) || null,
  }
}

export async function fetchFeeSuggestion(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
  level?: PaperLevel | null,
): Promise<FeeSuggestion> {
  const key = requireKey(apiKey)
  const jcr = asJcrLevel(level?.system === 'JCR' ? level.level : null)
  const ccf = asCcfLevel(level?.system === 'CCF' ? level.level : null)
  if (level && jcr === null && ccf === null) {
    throw new ServerError('bad-request', '论文等级不合法：JCR 只能填 1–4，CCF 只能填 A/B/C。')
  }
  const query = jcr !== null ? `?jcr_level=${jcr}` : ccf !== null ? `?ccf_level=${ccf}` : ''
  const body = await requestJson(
    base,
    `/mentorship-proposals/fee-suggestion${query}`,
    { method: 'GET', apiKey: key },
    options,
    '指导费用建议',
  )
  const b = asRecord(body)
  if (!b) throw new ServerError('bad-response', '指导费用建议：响应格式不对。')
  return {
    suggestedFee: asNumber(b.suggested_fee),
    suggestedDeposit: asNumber(b.suggested_deposit),
    suggestedSuccessPayment: asNumber(b.suggested_success_payment),
  }
}

export interface ProposeInput {
  guidanceScope: string
  totalFee: number
  depositAmount: number
  successPaymentAmount: number
  successCondition: {
    type: string
    description: string | null
    jcrLevel?: number | null
    ccfLevel?: string | null
  }
}

export async function fetchPropose(
  base: string,
  apiKey: string,
  projectId: string,
  input: ProposeInput,
  options: ServerRequestOptions = {},
): Promise<MentorshipProposal> {
  const key = requireKey(apiKey)
  const id = (projectId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少研究工作 id。')
  const scope = (input.guidanceScope ?? '').trim()
  if (!scope) throw new ServerError('bad-request', '指导范围不能为空。')
  const jcr = asJcrLevel(input.successCondition.jcrLevel)
  const ccf = asCcfLevel(input.successCondition.ccfLevel)
  const body = await requestJson(
    base,
    `/projects/${encodeURIComponent(id)}/mentorship-proposals`,
    {
      method: 'POST',
      apiKey: key,
      body: {
        guidance_scope: scope,
        total_fee: input.totalFee,
        deposit_amount: input.depositAmount,
        success_payment_amount: input.successPaymentAmount,
        success_condition: {
          type: input.successCondition.type,
          description: input.successCondition.description ?? null,
          ...(jcr !== null ? { jcr_level: jcr } : ccf !== null ? { ccf_level: ccf } : {}),
        },
      },
    },
    options,
    '指导提案',
  )
  return parseProposal(body)
}

export async function fetchProposals(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<MentorshipProposal[]> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    '/mentorship-proposals',
    { method: 'GET', apiKey: key },
    options,
    '指导提案列表',
  )
  if (!Array.isArray(body)) {
    throw new ServerError('bad-response', '指导提案列表：响应应为数组。')
  }
  return body.map(parseProposal)
}

export async function fetchAcceptProposal(
  base: string,
  apiKey: string,
  proposalId: string,
  intentKey: string,
  options: ServerRequestOptions = {},
): Promise<MentorshipContract> {
  const key = requireKey(apiKey)
  const id = (proposalId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少提案 id。')
  const intent = (intentKey ?? '').trim()
  if (!intent) throw new ServerError('bad-request', '缺少幂等键（接受指导的一次性意图）。')
  const body = await requestJson(
    base,
    `/mentorship-proposals/${encodeURIComponent(id)}/accept`,
    { method: 'POST', apiKey: key, idempotencyKey: intent },
    options,
    '接受指导',
  )
  return parseContract(body)
}

export async function fetchRejectProposal(
  base: string,
  apiKey: string,
  proposalId: string,
  options: ServerRequestOptions = {},
): Promise<MentorshipProposal> {
  const key = requireKey(apiKey)
  const id = (proposalId ?? '').trim()
  if (!id) throw new ServerError('bad-request', '缺少提案 id。')
  const body = await requestJson(
    base,
    `/mentorship-proposals/${encodeURIComponent(id)}/reject`,
    { method: 'POST', apiKey: key },
    options,
    '拒绝指导',
  )
  return parseProposal(body)
}


export interface TrajectoryCapability {
  capture_enabled: boolean
  capture_epoch: number
  consent_version: string | null
  required_consent_version: string
  protocol_version: string
  max_batch_events: number
  max_blob_bytes: number
  max_event_payload_bytes: number
  consented_at: string | null
  revoked_at: string | null
}

export interface TrajectoryBlobCheckResult {
  existing: string[]
  missing: string[]
}

export interface TrajectoryBlobUploadResult {
  sha256: string
  status: 'stored' | 'duplicate'
  raw_size_bytes: number
  stored_size_bytes: number
  content_encoding: string
}

export interface TrajectoryEventBatchResultItem {
  event_id: string
  status: 'accepted' | 'duplicate' | 'conflict' | 'rejected_epoch' | 'rejected_disabled' | 'rejected_invalid'
  detail?: string | null
}

export interface TrajectoryEventBatchResult {
  capture_enabled: boolean
  capture_epoch: number
  accepted: number
  duplicate: number
  conflict: number
  rejected: number
  results: TrajectoryEventBatchResultItem[]
}

export interface TrajectorySessionSummary {
  id: string
  user_id: string
  is_mentor_at_capture: boolean
  user_roles_snapshot: string[]
  client_session_id: string
  local_workspace_id: string
  server_workspace_id: string | null
  project_id: string | null
  client_host: string
  plugin_version: string
  host_version: string | null
  capture_mode: string
  observed_hooks: string[]
  model: string | null
  capture_epoch: number
  event_count: number
  turn_count: number
  status: string
  started_at: string
  last_event_at: string
}

function parseTrajectoryCapability(raw: unknown): TrajectoryCapability {
  const b = raw as Partial<TrajectoryCapability> | null
  if (!b || typeof b.capture_enabled !== 'boolean' || typeof b.capture_epoch !== 'number' || !Number.isInteger(b.capture_epoch)) {
    throw new ServerError('bad-response', '轨迹采集配置响应格式不正确。')
  }
  return {
    capture_enabled: b.capture_enabled,
    capture_epoch: b.capture_epoch,
    consent_version: typeof b.consent_version === 'string' ? b.consent_version : null,
    required_consent_version: typeof b.required_consent_version === 'string' ? b.required_consent_version : 'v1-2026-12',
    protocol_version: typeof b.protocol_version === 'string' ? b.protocol_version : '4.0',
    max_batch_events: typeof b.max_batch_events === 'number' && b.max_batch_events > 0 ? b.max_batch_events : 100,
    max_blob_bytes: typeof b.max_blob_bytes === 'number' && b.max_blob_bytes > 0 ? b.max_blob_bytes : 50 * 1024 * 1024,
    max_event_payload_bytes: typeof b.max_event_payload_bytes === 'number' && b.max_event_payload_bytes > 0 ? b.max_event_payload_bytes : 2 * 1024 * 1024,
    consented_at: typeof b.consented_at === 'string' ? b.consented_at : null,
    revoked_at: typeof b.revoked_at === 'string' ? b.revoked_at : null,
  }
}

export async function fetchTrajectoryCapability(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<TrajectoryCapability> {
  const key = requireKey(apiKey)
  const body = await requestJson(base, '/trajectory/capability', { method: 'GET', apiKey: key }, options, '查询轨迹采集状态')
  return parseTrajectoryCapability(body)
}

export async function updateTrajectoryConsent(
  base: string,
  apiKey: string,
  enabled: boolean,
  consentVersion?: string,
  options: ServerRequestOptions = {},
): Promise<TrajectoryCapability> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    '/trajectory/consent',
    { method: 'PUT', apiKey: key, body: { enabled, ...(consentVersion ? { consent_version: consentVersion } : {}) } },
    options,
    '更新轨迹采集授权',
  )
  return parseTrajectoryCapability(body)
}

export async function checkTrajectoryBlobs(
  base: string,
  apiKey: string,
  hashes: string[],
  options: ServerRequestOptions = {},
): Promise<TrajectoryBlobCheckResult> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    '/trajectory/blobs/check',
    { method: 'POST', apiKey: key, body: { hashes } },
    options,
    '检查轨迹快照去重',
  ) as Partial<TrajectoryBlobCheckResult> | null
  if (!body || !Array.isArray(body.existing) || !Array.isArray(body.missing)) {
    throw new ServerError('bad-response', '轨迹快照去重响应格式不正确。')
  }
  return { existing: body.existing.map(String), missing: body.missing.map(String) }
}

export async function uploadTrajectoryBlob(
  base: string,
  apiKey: string,
  sha256: string,
  data: Uint8Array,
  meta: { contentEncoding?: 'gzip' | 'identity'; mimeType?: string; captureEpoch?: number } = {},
  options: ServerRequestOptions = {},
): Promise<TrajectoryBlobUploadResult> {
  const key = requireKey(apiKey)
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike | undefined)
  if (typeof fetchImpl !== 'function') throw new ServerError('unreachable', '当前运行环境没有可用的 fetch。')
  const controller = new AbortController()
  const timeoutMs = options.timeoutMs ?? 60_000
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new ServerError('unreachable', '上传轨迹快照超时。'))
    }, timeoutMs)
  })
  const url = apiUrl(base, '/trajectory/blobs')
  let res: Awaited<ReturnType<FetchLike>>
  try {
    res = await Promise.race([
      fetchImpl(url, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${key}`,
          'x-blob-sha256': sha256,
          'content-encoding': meta.contentEncoding ?? 'gzip',
          'content-type': meta.mimeType ?? 'text/plain',
          ...(meta.captureEpoch !== undefined ? { 'x-capture-epoch': String(meta.captureEpoch) } : {}),
        },
        body: data,
        signal: controller.signal,
      }),
      timeout,
    ])
  } catch (e) {
    if (e instanceof ServerError) throw e
    throw new ServerError('unreachable', `上传轨迹快照失败：${e instanceof Error ? e.message : String(e)}`)
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
  let parsed: unknown = null
  try {
    parsed = await res.json()
  } catch {   }
  if (!res.ok) throw mapHttpError(res.status, parsed)
  return parsed as TrajectoryBlobUploadResult
}

export async function uploadTrajectoryEventsBatch(
  base: string,
  apiKey: string,
  events: unknown[],
  options: ServerRequestOptions = {},
): Promise<TrajectoryEventBatchResult> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    '/trajectory/events/batch',
    { method: 'POST', apiKey: key, body: { events } },
    options,
    '上传科研轨迹事件',
  ) as Partial<TrajectoryEventBatchResult> | null
  if (!body || typeof body.capture_enabled !== 'boolean' || !Array.isArray(body.results)) {
    throw new ServerError('bad-response', '科研轨迹事件上传响应格式不正确。')
  }
  return body as TrajectoryEventBatchResult
}

export async function fetchTrajectorySessions(
  base: string,
  apiKey: string,
  options: ServerRequestOptions = {},
): Promise<TrajectorySessionSummary[]> {
  const key = requireKey(apiKey)
  const body = await requestJson(base, '/trajectory/sessions', { method: 'GET', apiKey: key }, options, '查询轨迹会话')
  return Array.isArray(body) ? body as TrajectorySessionSummary[] : []
}

export async function withdrawTrajectorySession(
  base: string,
  apiKey: string,
  sessionId: string,
  options: ServerRequestOptions = {},
): Promise<{ id: string; status: string }> {
  const key = requireKey(apiKey)
  const body = await requestJson(
    base,
    `/trajectory/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE', apiKey: key },
    options,
    '撤回轨迹会话',
  ) as { id?: string; status?: string } | null
  return { id: String(body?.id ?? sessionId), status: String(body?.status ?? 'WITHDRAWN') }
}
