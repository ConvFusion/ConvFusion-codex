
import React from 'react'
import { Markdown } from './markdown-view.js'
import {
  categoryText,
  sectionText,
  skillText,
  translateEnglish,
  translateOr,
  type Translate,
} from './i18n/index.js'
import { syncCommandLine } from './sync-command.js'
import {
  defaultPriceOf,
  formatTokenYuan,
  normalizePrice,
  priceOptionsOf,
  validatePrice,
  type PriceGuideLike,
  type PriceOption,
} from './price-guide.js'
import {
  buildUploadTree,
  flattenSingleRoot,
  folderState,
  nodeFilePaths,
  type UploadTreeNode,
} from './upload-tree.js'
import { publishActionPlan, type PublishActionItem } from './publish-actions.js'
import { acceptedProgressKey } from './mentorship-labels.js'
import { mentorshipView, type MentorshipView } from './mentorship-view.js'
import {
  decodeLevel,
  isPaperCondition,
  levelOptions,
  levelQuery,
  paperLevelOf,
  paperLevelText,
  type PaperLevel,
  type PaperLevelSystem,
} from './paper-level.js'


interface ScopeSnapshot {
  status: 'loading' | 'ready' | 'unavailable'
}

interface SettingsScopeLike {
  getSnapshot(): ScopeSnapshot
  subscribe(listener: () => void): () => void
  set(field: string, value: unknown): Promise<void>
  unset(field: string): Promise<void>
}

interface RpcResult {
  ok: boolean
  value?: unknown
  error?: { code?: string; message?: string }
}

function rpcErrorDetail(t: Translate, error: RpcResult['error']): string {
  if (!error) return t('settings.error.unknown')
  if (error.code) {
    const key = `settings.error.code.${error.code}`
    const localized = t(key)
    if (localized !== key) return localized
  }
  return error.message ?? t('settings.error.unknown')
}

export const SETTINGS_ROUTE_PREFIX = '/dsh-convfusion'

export type SettingsSend = (
  endpoint: string,
  payload: unknown,
  signal?: AbortSignal,
) => Promise<RpcResult>

export interface ConvFusionSettingsProps {
  session?: SessionBridge | undefined
  scope?: SettingsScopeLike
  t: Translate
  send?: SettingsSend | undefined
  showCommunityTab?: boolean | undefined
  view?: 'methods' | 'system' | undefined
}


interface HostSection {
  section: string
  base: string
  overridden: boolean
  userText?: string
}
// 一个 Skill 不等于一套研究方法。研究方法可以由多项能力及其定制组成。
interface HostSkill {
  skillId: string
  skillName: string
  code?: string
  label?: string
  sections: HostSection[]
  overriddenCount: number
}
interface HostCategory {
  categoryId: string
  categoryName: string
  code?: string
  label?: string
  skills: HostSkill[]
  overriddenCount: number
  pointCount: number
}
interface HostState {
  protocol?: number
  version?: string
  library: { root: string; skillCount: number }
  customizableSections: string[]
  categories: HostCategory[]
  retrieval: { configured: boolean; source: 'settings' | 'env' | 'none'; envVar: string }
  account?: HostAccountState
  dependencies?: {
    tectonic: HostDependency
  }
}

interface HostAccount {
  id: string
  email: string
  displayName: string
  status: string
  roles: string[]
}

export interface HostAccountState {
  decisionAssistEnabled?: boolean
  serverUrl: string
  defaultServerUrl: string
  serverUrlSource: 'settings' | 'env' | 'config' | 'default'
  serverPresets?: { development: string; production: string }
  environment?: 'development' | 'production'
  serverUrlMismatch?: boolean
  keyConfigured: boolean
  keySource: 'settings' | 'env' | 'none'
  apiKeyEnvVar: string
  account: HostAccount | null
  /** 赠送额度只能购买平台服务。导师费用和押金使用资金池。 */
  tokens?: {
    available: number
    frozen: number
    total: number
    grant: number | null
    funded: number | null
  } | null
}

interface HostUsage {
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

interface HostRechargeRequest {
  id: string
  amount: number
  reason: string | null
  status: 'PENDING' | 'APPROVED' | 'REJECTED'
  note: string | null
  reviewedAt: string | null
  grantTxId: string | null
  createdAt: string
}

interface HostDependency {
  name: string
  available: boolean
  path?: string
  version?: string
  viaEnv: boolean
  envVar: string
  purposeCode: string
}

type SettingsTab = 'local' | 'community' | 'retrieval'


export function preferredSection(sections: HostSection[] | undefined): string {
  if (!sections?.length) return ''
  return (sections.find((s) => s.overridden) ?? sections[0])?.section ?? ''
}

export function preferredSkill(skills: HostSkill[] | undefined): HostSkill | undefined {
  if (!skills?.length) return undefined
  return skills.find((s) => s.overriddenCount > 0) ?? skills[0]
}

export function preferredCategory(categories: HostCategory[] | undefined): HostCategory | undefined {
  if (!categories?.length) return undefined
  return categories.find((c) => c.overriddenCount > 0) ?? categories[0]
}


export type SettingsLoad =
  | { kind: 'ok'; state: HostState }
  | { kind: 'error'; message: string }

export const SETTINGS_LOAD_TIMEOUT_MS = 15000

export const fetchSettingsSend: SettingsSend = async (endpoint, payload, signal) => {
  const res = await fetch(`${SETTINGS_ROUTE_PREFIX}/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ payload }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`)
  }
  return (await res.json()) as RpcResult
}

export async function loadSettingsState(
  send: SettingsSend = fetchSettingsSend,
  options: { timeoutMs?: number } = {},
  t: Translate = translateEnglish,
): Promise<SettingsLoad> {
  if (typeof send !== 'function') {
    return { kind: 'error', message: t('settings.error.missingTransport') }
  }
  const timeoutMs = options.timeoutMs ?? SETTINGS_LOAD_TIMEOUT_MS
  const ac = new AbortController()
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      ac.abort()
      reject(new Error(`timeout after ${timeoutMs}ms`))
    }, timeoutMs)
  })
  try {
    const res = await Promise.race([send('state', {}, ac.signal), timeout])
    if (!res || res.ok !== true) {
      return {
        kind: 'error',
        message: t('settings.error.service', {
          detail: rpcErrorDetail(t, res?.error),
        }),
      }
    }
    const value = res.value as HostState | undefined
    if (!value || !Array.isArray(value.categories)) {
      return {
        kind: 'error',
        message: t('settings.error.incomplete'),
      }
    }
    return { kind: 'ok', state: value }
  } catch (e) {
    return {
      kind: 'error',
      message: timedOut
        ? t('settings.error.timeout', {
            seconds: Math.round(timeoutMs / 1000),
            route: SETTINGS_ROUTE_PREFIX,
          })
        : t('settings.error.connection', {
            detail: e instanceof Error ? e.message : String(e),
            route: `${SETTINGS_ROUTE_PREFIX}/state`,
          }),
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}


const S = {
  page: { display: 'flex', flexDirection: 'column', gap: 'var(--cf-section-gap, 14px)' } as React.CSSProperties,
  hero: {
    display: 'flex',
    alignItems: 'center',
    gap: 14,
    padding: 'var(--cf-card-padding, 16px 18px)',
    borderRadius: 14,
    border: '1px solid var(--dsw-alias-border-l1)',
    background:
      'var(--cf-method-intro, linear-gradient(120deg, var(--dsw-alias-state-business-tertiary), var(--dsw-alias-bg-layer-1)))',
  } as React.CSSProperties,
  heroSub: {
    fontSize: 'var(--cf-type-body, 12px)',
    color: 'var(--dsw-alias-label-secondary)',
    marginTop: 2,
    lineHeight: 1.5,
  } as React.CSSProperties,
  tabs: {
    display: 'flex',
    gap: 3,
    padding: 3,
    borderRadius: 11,
    background: 'var(--dsw-alias-bg-layer-2)',
  } as React.CSSProperties,
  card: {
    border: '1px solid var(--dsw-alias-border-l1)',
    borderRadius: 'var(--cf-card-radius, 12px)',
    background: 'var(--dsw-alias-bg-layer-1)',
    overflow: 'hidden',
  } as React.CSSProperties,
  overlay: {
    position: 'fixed',
    inset: 0,
    background: 'rgba(0,0,0,.45)',
    display: 'grid',
    placeItems: 'center',
    zIndex: 1000,
    padding: 20,
  } as React.CSSProperties,
  cardHead: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: 'var(--cf-card-head-padding, 10px 14px)',
    background: 'var(--cf-card-head, transparent)',
    borderBottom: '1px solid var(--dsw-alias-border-l1)',
    fontSize: 'var(--cf-type-card, 12.5px)',
    fontWeight: 700,
    color: 'var(--dsw-alias-label-primary)',
  } as React.CSSProperties,
  cardBody: { padding: 'var(--cf-card-padding, 12px 14px)', display: 'flex', flexDirection: 'column', gap: 'var(--cf-card-gap, 10px)' } as React.CSSProperties,
  list: {
    display: 'flex',
    flexDirection: 'column',
    border: '1px solid var(--dsw-alias-border-l1)',
    borderRadius: 10,
    overflow: 'hidden',
  } as React.CSSProperties,
  listRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 12,
    padding: '10px 12px',
    background: 'var(--dsw-alias-bg-layer-1)',
  } as React.CSSProperties,
  listTitle: {
    fontSize: 'var(--cf-type-body, 12.5px)',
    fontWeight: 600,
    color: 'var(--dsw-alias-label-primary)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } as React.CSSProperties,
  row: { display: 'flex', gap: 12, flexWrap: 'wrap' } as React.CSSProperties,
  field: { display: 'flex', flexDirection: 'column', gap: 5, flex: '1 1 200px', minWidth: 0 } as React.CSSProperties,
  label: { fontSize: 'var(--cf-type-label, 11.5px)', fontWeight: 600, color: 'var(--dsw-alias-label-secondary)' } as React.CSSProperties,
  sectionLabel: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    fontSize: 'var(--cf-type-label, 11.5px)',
    fontWeight: 700,
    color: 'var(--dsw-alias-label-secondary)',
    marginTop: 6,
  } as React.CSSProperties,
  hint: { fontSize: 'var(--cf-type-meta, 11px)', color: 'var(--dsw-alias-label-tertiary)', lineHeight: 1.5 } as React.CSSProperties,
  select: {
    appearance: 'none',
    width: '100%',
    padding: '7px 28px 7px 10px',
    borderRadius: 8,
    border: '1px solid var(--cf-control-border, var(--dsw-alias-border-l2))',
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 'var(--cf-type-body, 12.5px)',
    fontWeight: 600,
    backgroundImage:
      'linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%)',
    backgroundPosition: 'calc(100% - 15px) 52%, calc(100% - 10px) 52%',
    backgroundSize: '5px 5px, 5px 5px',
    backgroundRepeat: 'no-repeat',
  } as React.CSSProperties,
  input: {
    width: '100%',
    padding: '7px 10px',
    borderRadius: 8,
    border: '1px solid var(--cf-control-border, var(--dsw-alias-border-l2))',
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 'var(--cf-type-body, 12.5px)',
    fontWeight: 600,
  } as React.CSSProperties,
  textarea: {
    width: '100%',
    minHeight: 190,
    resize: 'vertical',
    padding: 11,
    borderRadius: 9,
    border: '1px solid var(--cf-control-border, var(--dsw-alias-border-l2))',
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 'var(--cf-type-body, 12.5px)',
    lineHeight: 1.65,
    fontFamily: 'var(--ds-font-family-code)',
  } as React.CSSProperties,
  base: {
    whiteSpace: 'pre-wrap',
    maxHeight: 190,
    overflow: 'auto',
    padding: 11,
    borderRadius: 9,
    border: '1px solid var(--dsw-alias-border-l1)',
    background: 'var(--dsw-alias-bg-layer-3)',
    color: 'var(--dsw-alias-label-secondary)',
    fontSize: 'var(--cf-type-label, 11.5px)',
    lineHeight: 1.6,
    fontFamily: 'var(--ds-font-family-code)',
  } as React.CSSProperties,
  footer: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
  } as React.CSSProperties,
  primaryBtn: {
    padding: '6px 16px',
    borderRadius: 8,
    border: '1px solid transparent',
    background: 'var(--dsw-alias-button-primary-fill)',
    color: '#fff',
    fontSize: 'var(--cf-type-label, 12.5px)',
    fontWeight: 600,
    cursor: 'pointer',
  } as React.CSSProperties,
  ghostBtn: {
    padding: '6px 14px',
    borderRadius: 8,
    border: '1px solid var(--dsw-alias-border-l2)',
    background: 'transparent',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 'var(--cf-type-label, 12.5px)',
    fontWeight: 600,
    cursor: 'pointer',
  } as React.CSSProperties,
  mono: { fontFamily: 'var(--ds-font-family-code)', fontSize: 'var(--cf-type-code, 11.5px)' } as React.CSSProperties,
  inlineRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  } as React.CSSProperties,
  accentBtn: {
    padding: '6px 14px',
    borderRadius: 8,
    border: '1px solid var(--dsw-alias-state-business-primary)',
    background: 'var(--dsw-alias-state-business-tertiary)',
    color: 'var(--dsw-alias-state-business-primary)',
    fontSize: 'var(--cf-type-label, 12.5px)',
    fontWeight: 600,
    cursor: 'pointer',
  } as React.CSSProperties,
  compactInput: {
    width: 'auto',
    flex: '1 1 150px',
    minWidth: 110,
    padding: '5px 9px',
    borderRadius: 8,
    border: '1px solid var(--cf-control-border, var(--dsw-alias-border-l2))',
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'var(--dsw-alias-label-primary)',
    fontSize: 'var(--cf-type-body, 12px)',
  } as React.CSSProperties,
  tokenBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    height: 20,
    padding: '0 9px',
    borderRadius: 10,
    border: '1px solid var(--dsw-alias-border-l2)',
    background: 'var(--dsw-alias-bg-layer-2)',
    color: 'var(--dsw-alias-state-business-primary)',
    fontSize: 'var(--cf-type-meta, 11px)',
    fontWeight: 700,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  } as React.CSSProperties,
  rowBetween: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  } as React.CSSProperties,
  tokenNum: {
    fontSize: 13,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  } as React.CSSProperties,
  iconBtn: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 26,
    height: 26,
    padding: 0,
    borderRadius: 8,
    border: '1px solid var(--dsw-alias-border-l2)',
    background: 'transparent',
    color: 'var(--dsw-alias-label-secondary)',
    fontSize: 13,
    lineHeight: 1,
    cursor: 'pointer',
  } as React.CSSProperties,
  iconBtnActive: {
    border: '1px solid var(--dsw-alias-state-business-primary)',
    background: 'var(--dsw-alias-state-business-tertiary)',
    color: 'var(--dsw-alias-state-business-primary)',
  } as React.CSSProperties,
  iconBtnOk: {
    border: '1px solid var(--dsw-alias-state-success-primary)',
    background: 'var(--dsw-alias-state-success-tertiary)',
    color: 'var(--dsw-alias-state-success-primary)',
  } as React.CSSProperties,
  accountName: {
    fontSize: 'var(--cf-type-card, 13px)',
    fontWeight: 700,
    color: 'var(--dsw-alias-label-primary)',
  } as React.CSSProperties,
  miniTabs: {
    display: 'inline-flex',
    gap: 2,
    padding: 2,
    borderRadius: 8,
    background: 'var(--dsw-alias-bg-layer-2)',
    alignSelf: 'flex-start',
  } as React.CSSProperties,
  linkBtn: {
    padding: '2px 4px',
    border: 'none',
    background: 'transparent',
    color: 'var(--dsw-alias-state-business-primary)',
    fontSize: 'var(--cf-type-label, 11.5px)',
    fontWeight: 600,
    cursor: 'pointer',
  } as React.CSSProperties,
  chevron: {
    display: 'inline-block',
    flex: '0 0 auto',
    width: 14,
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 1,
    color: 'var(--dsw-alias-label-secondary)',
    transition: 'transform .15s',
  } as React.CSSProperties,
  dash: {
    display: 'flex',
    flexWrap: 'wrap',
    gap: 10,
  } as React.CSSProperties,
  dashTile: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    flex: '1 1 190px',
    minWidth: 170,
    padding: '8px 12px',
    borderRadius: 10,
    border: '1px solid var(--dsw-alias-border-l1)',
    background: 'var(--dsw-alias-bg-layer-2)',
  } as React.CSSProperties,
  dashTitle: {
    fontSize: 11,
    fontWeight: 600,
    color: 'var(--dsw-alias-label-secondary)',
  } as React.CSSProperties,
  dashValue: {
    fontSize: 15,
    fontWeight: 700,
    lineHeight: 1.2,
    color: 'var(--dsw-alias-label-primary)',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  } as React.CSSProperties,
  dashUnit: {
    fontSize: 11,
    fontWeight: 600,
    color: 'var(--dsw-alias-label-tertiary)',
    marginLeft: 3,
  } as React.CSSProperties,
  dashSub: {
    fontSize: 10.5,
    color: 'var(--dsw-alias-label-tertiary)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  } as React.CSSProperties,
  dashStat: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: '0 0 auto',
    width: 54,
    height: 54,
    borderRadius: 27,
    background: 'var(--dsw-alias-state-business-tertiary)',
    color: 'var(--dsw-alias-state-business-primary)',
    fontSize: 18,
    fontWeight: 700,
    fontVariantNumeric: 'tabular-nums',
  } as React.CSSProperties,
}

function Badge({
  tone = 'neutral',
  children,
}: {
  tone?: 'neutral' | 'brand' | 'success' | 'warn' | 'error'
  children: React.ReactNode
}): JSX.Element {
  const tones: Record<string, { fg: string; bg: string }> = {
    neutral: { fg: 'var(--dsw-alias-label-secondary)', bg: 'var(--dsw-alias-bg-layer-3)' },
    brand: { fg: 'var(--dsw-alias-state-business-primary)', bg: 'var(--dsw-alias-state-business-tertiary)' },
    success: { fg: 'var(--dsw-alias-state-success-primary)', bg: 'var(--dsw-alias-state-success-tertiary)' },
    warn: { fg: 'var(--dsw-alias-state-warn-primary)', bg: 'var(--dsw-alias-state-warn-tertiary)' },
    error: { fg: 'var(--dsw-alias-state-error-primary)', bg: 'var(--cf-state-error-bg, var(--dsw-alias-bg-layer-3))' },
  }
  const c = tones[tone] ?? tones.neutral
  return (
    <span
      className="cf-badge"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 18,
        padding: '0 8px',
        borderRadius: 9,
        fontSize: 10.5,
        fontWeight: 600,
        color: c.fg,
        background: c.bg,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </span>
  )
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '6px 14px',
        borderRadius: 9,
        border: '1px solid transparent',
        background: active ? 'var(--dsw-alias-bg-layer-1)' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-secondary)',
        fontSize: 12.5,
        fontWeight: active ? 700 : 500,
        cursor: 'pointer',
        boxShadow: active ? '0 1px 3px rgba(0,0,0,.14)' : 'none',
        transition: 'background var(--ds-transition-duration) var(--ds-ease-in-out)',
      }}
    >
      {children}
    </button>
  )
}

function MiniTab({
  active,
  onClick,
  count,
  children,
}: {
  active: boolean
  onClick: () => void
  count?: number | null
  children: React.ReactNode
}): JSX.Element {
  return (
    <button
      type="button"
      className="cf-minitab"
      data-active={active ? 'true' : undefined}
      onClick={onClick}
      style={{
        padding: '3px 10px',
        borderRadius: 6,
        border: active ? '1px solid var(--cf-subnav-border, transparent)' : '1px solid transparent',
        background: active ? 'var(--cf-subnav-active, var(--dsw-alias-bg-layer-1))' : 'transparent',
        color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
        fontSize: 'var(--cf-type-label, 11.5px)',
        fontWeight: active ? 700 : 500,
        cursor: 'pointer',
      }}
    >
      {children}
      {typeof count === 'number' ? ` (${count})` : ''}
    </button>
  )
}


export function ConvFusionProjectSettings({
  session,
  t,
  send = fetchSettingsSend,
  showCommunityTab = true,
  view,
}: ConvFusionSettingsProps): JSX.Element {
  const [state, setState] = React.useState<HostState | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [tab, setTab] = React.useState<SettingsTab>('local')
  const activeTab = view === 'system' ? 'retrieval' : view === 'methods' ? 'local' : tab
  const [staleHost, setStaleHost] = React.useState(false)
  const [update, setUpdate] = React.useState<{ latest: string; url: string } | null>(null)

  const [categoryId, setCategoryId] = React.useState<string>('')
  const [skillId, setSkillId] = React.useState<string>('')
  const [section, setSection] = React.useState<string>('')
  const [draft, setDraft] = React.useState<string>('')
  const [saving, setSaving] = React.useState(false)
  const [notice, setNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null)


  const call = React.useCallback(
    async (endpoint: string, payload: unknown): Promise<HostState | null> => {
      try {
        if (endpoint === 'state') {
          const outcome = await loadSettingsState(send, {}, t)
          if (outcome.kind === 'error') {
            setError(outcome.message)
            return null
          }
          setError(null)
          setState(outcome.state)
          setStaleHost(outcome.state.protocol !== __HOST_PROTOCOL__)
          return outcome.state
        }
        const res = await send(endpoint, payload)
        if (!res || res.ok !== true) {
          setError(
            t('settings.error.service', {
              detail: rpcErrorDetail(t, res?.error),
            }),
          )
          return null
        }
        setError(null)
        const next = res.value as HostState
        setState(next)
        return next
      } catch (e) {
        setError(
          t('settings.error.call', {
            endpoint,
            detail: e instanceof Error ? e.message : String(e),
          }),
        )
        return null
      }
    },
    [send, t],
  )

  const reload = React.useCallback(async (): Promise<void> => {
    setLoading(true)
    try {
      const next = await call('state', {})
      if (next?.categories?.length) {
        const first = preferredCategory(next.categories)
        const firstSkill = preferredSkill(first?.skills)
        if (first && firstSkill) {
          setCategoryId(first.categoryId)
          setSkillId(firstSkill.skillId)
          setSection(preferredSection(firstSkill.sections))
        }
      }
    } finally {
      setLoading(false)
    }
  }, [call])

  React.useEffect(() => {
    let alive = true
    void (async () => {
      await reload()
      if (!alive) return
    })()
    return () => {
      alive = false
    }
  }, [reload])

  /** 凭据由宿主落盘。DSH 在非回环页面会静默忽略浏览器侧写入。 */
  const writeRetrievalKey = React.useCallback(
    async (endpoint: 'retrieval/saveKey' | 'retrieval/clearKey', payload: unknown): Promise<string | null> => {
      try {
        const res = await send(endpoint, payload)
        if (!res || res.ok !== true) {
          return res?.error?.code === 'unknown-endpoint'
            ? t('community.error.hostRestart')
            : (res?.error?.message ?? t('community.error.unknown'))
        }
        const next = (res.value as { retrieval?: HostState['retrieval'] } | undefined)?.retrieval
        if (next) setState((prev) => (prev ? { ...prev, retrieval: next } : prev))
        return null
      } catch (e) {
        return e instanceof Error ? e.message : String(e)
      }
    },
    [send, t],
  )

  React.useEffect(() => {
    if (view) return
    let alive = true
    void (async () => {
      try {
        const res = await send('version/check', {})
        if (!alive || !res || res.ok !== true) return
        const v = res.value as { latest?: unknown; outdated?: unknown; url?: unknown }
        if (v?.outdated === true && typeof v.latest === 'string') {
          setUpdate({ latest: v.latest, url: typeof v.url === 'string' ? v.url : '' })
        }
      } catch {
      }
    })()
    return () => {
      alive = false
    }
  }, [send, view])

  const recheckDependencies = React.useCallback(async (): Promise<HostDependency | null> => {
    try {
      const res = await send('dependencies/check', {})
      if (!res || res.ok !== true) return null
      const report = res.value as { tectonic?: HostDependency }
      const tectonic = report?.tectonic
      if (!tectonic) return null
      setState((prev) => (prev ? { ...prev, dependencies: { tectonic } } : prev))
      return tectonic
    } catch {
      return null
    }
  }, [send])

  const category = state?.categories.find((c) => c.categoryId === categoryId) ?? null
  const skill = category?.skills.find((s) => s.skillId === skillId) ?? null
  const point = skill?.sections.find((s) => s.section === section) ?? null

  const onCategory = (id: string): void => {
    setCategoryId(id)
    setNotice(null)
    const cat = state?.categories.find((c) => c.categoryId === id)
    const s0 = preferredSkill(cat?.skills)
    setSkillId(s0?.skillId ?? '')
    setSection(preferredSection(s0?.sections))
  }
  const onSkill = (id: string): void => {
    setSkillId(id)
    setNotice(null)
    const s0 = category?.skills.find((s) => s.skillId === id)
    setSection(preferredSection(s0?.sections))
  }
  const onSection = (name: string): void => {
    setSection(name)
    setNotice(null)
  }

  React.useEffect(() => {
    setDraft(point?.userText ?? '')
  }, [skillId, section, point?.userText])

  const dirty = point !== null && draft !== (point.userText ?? '')

  const save = async (): Promise<void> => {
    if (!skill || !point) return
    setSaving(true)
    const next = await call('customization/save', {
      skillId: skill.skillId,
      section: point.section,
      text: draft,
    })
    setSaving(false)
    if (next) {
      setNotice({
        tone: 'success',
        text: draft.trim() ? t('settings.editor.saved') : t('settings.editor.restoredDefault'),
      })
    }
  }

  const reset = async (): Promise<void> => {
    if (!skill || !point) return
    if (!window.confirm(t('settings.editor.confirmSection', { section: sectionText(t, point.section) }))) return
    setSaving(true)
    const next = await call('customization/reset', { skillId: skill.skillId, section: point.section })
    setSaving(false)
    if (next) {
      setDraft('')
      setNotice({ tone: 'success', text: t('settings.editor.restoredDefault') })
    }
  }

  const resetSkill = async (): Promise<void> => {
    if (!skill) return
    const displaySkill = skillText(t, skill.skillId, skill.skillName)
    if (!window.confirm(t('settings.editor.confirmSkill', { skill: displaySkill }))) return
    setSaving(true)
    const next = await call('customization/resetSkill', { skillId: skill.skillId })
    setSaving(false)
    if (next) {
      setDraft('')
      setNotice({ tone: 'success', text: t('settings.editor.restoredSkill', { skill: displaySkill }) })
    }
  }

  const totalOverridden = state ? state.categories.reduce((n, c) => n + c.overriddenCount, 0) : 0
  const totalPoints = state ? state.categories.reduce((n, c) => n + c.pointCount, 0) : 0

  return (
    <div style={S.page}>
      {view !== 'system' && view !== 'methods' ? <div className="cf-hero" style={S.hero}>
        <div style={{ flex: '1 1 auto', minWidth: 0 }}>
          <div style={S.heroSub}>{t('settings.hero.subtitle')}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {update ? (
              <a
                href={update.url || undefined}
                target="_blank"
                rel="noreferrer"
                title={t('settings.version.updateHint')}
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--dsw-alias-state-business-primary)',
                  textDecoration: 'none',
                }}
              >
                {t('settings.version.updateAvailable', { version: update.latest })}
              </a>
            ) : null}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {totalOverridden > 0 ? (
            <Badge tone="brand">{t('settings.badge.customized', { count: totalOverridden })}</Badge>
          ) : (
            <Badge tone="neutral">{t('settings.badge.systemDefaults')}</Badge>
          )}
        </div>
      </div> : null}

      {!view && <div style={S.tabs}>
        <TabButton active={tab === 'local'} onClick={() => setTab('local')}>
          ⚙ {t('settings.tab.local')}
        </TabButton>
        {showCommunityTab && <TabButton active={tab === 'community'} onClick={() => setTab('community')}>
          ◈ {t('settings.tab.community')}
        </TabButton>}
        <TabButton active={tab === 'retrieval'} onClick={() => setTab('retrieval')}>
          ⚙ {t('settings.tab.system')}
          {state && (!state.retrieval.configured || state.dependencies?.tectonic.available === false) ? (
            <span style={{ ...S.hint, marginLeft: 6 }}>{t('settings.status.needsConfiguration')}</span>
          ) : null}
        </TabButton>
      </div>}

      {staleHost ? (
        <div className="cf-card" style={S.card}>
          <div className="workbench-card-heading" style={S.cardHead}>
            {t('settings.stale.title')}
            <span style={{ flex: '1 1 auto' }} />
            <Badge tone="warn">{t('settings.stale.badge')}</Badge>
          </div>
          <div style={S.cardBody}>
            <div style={{ ...S.hint, lineHeight: 1.7 }}>
              {t('settings.stale.body')}
              <br />
              {t('settings.stale.action')}
            </div>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="cf-card" style={S.card}>
          <div className="workbench-card-heading" style={S.cardHead}>
            {t('settings.error.title')}
            <span style={{ flex: '1 1 auto' }} />
            <Badge tone="error">{t('settings.error.badge')}</Badge>
          </div>
          <div style={S.cardBody}>
            <div
              style={{
                color: 'var(--dsw-alias-state-error-primary)',
                fontSize: 'var(--cf-type-label, 12.5px)',
                whiteSpace: 'pre-wrap',
                lineHeight: 1.6,
              }}
            >
              {error}
            </div>
            <div className="cf-footer" style={S.footer}>
              <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={() => void reload()}>
                {t('settings.action.retry')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {loading && !state ? (
        <div className="cf-card" style={S.card}>
          <div style={S.cardBody}>
            <div style={S.hint}>{t('settings.status.loading')}</div>
          </div>
        </div>
      ) : null}

      {showCommunityTab && activeTab === 'community' ? (
        <CommunityTab session={session} send={send} initial={state?.account ?? null} t={t} />
      ) : null}

      {activeTab === 'retrieval' && (!view || state) ? (
        <SystemTab
          retrieval={state?.retrieval ?? { configured: false, source: 'none', envVar: 'OPENALEX_API_KEY' }}
          tectonic={state?.dependencies?.tectonic ?? null}
          onRecheck={recheckDependencies}
          onSaveKey={(key) => writeRetrievalKey('retrieval/saveKey', { apiKey: key })}
          onClearKey={() => writeRetrievalKey('retrieval/clearKey', {})}
          t={t}
        />
      ) : null}

      {state && activeTab === 'local' ? (
        <>
          <div className="cf-card cf-library-card" style={S.card}>
            <div className="workbench-card-heading" style={S.cardHead}>
              {t('settings.library.title')}
              <Badge tone="neutral">{t('settings.library.localOnly')}</Badge>
              <span style={{ flex: '1 1 auto' }} />
              {view === 'methods' ? (
                <div className="cf-library-summary">
                  <span style={{ ...S.hint, fontWeight: 500 }}>
                    {t('settings.library.totalCount', { total: totalPoints })}
                  </span>
                  {totalOverridden > 0 ? (
                    <Badge tone="brand">{t('settings.badge.customized', { count: totalOverridden })}</Badge>
                  ) : (
                    <Badge tone="neutral">{t('settings.badge.systemDefaults')}</Badge>
                  )}
                </div>
              ) : (
                <span style={{ ...S.hint, fontWeight: 400 }}>
                  {t('settings.library.summary', { total: totalPoints, customized: totalOverridden })}
                </span>
              )}
            </div>
            <div style={S.cardBody}>
              <div className="cf-library-grid" style={S.row}>
                <div className="cf-library-step" style={S.field}>
                  <div className="cf-library-step-label" style={S.label}>{t('settings.library.category')}</div>
                  <select className="cf-select" style={S.select} value={categoryId} onChange={(e) => onCategory(e.target.value)}>
                    {state.categories.map((c) => (
                      <option key={c.categoryId} value={c.categoryId}>
                        {c.code ? `${c.code} ` : ''}
                        {categoryText(t, c.categoryId, c.categoryName)} ({c.skills.length})
                        {c.overriddenCount > 0
                          ? t('settings.library.customizedSuffix', { count: c.overriddenCount })
                          : ''}
                      </option>
                    ))}
                  </select>
                  <div className="cf-library-step-hint" style={S.hint}>
                    {category
                      ? t('settings.library.categoryHint', { count: category.skills.length })
                      : t('settings.library.emptyCategory')}
                  </div>
                </div>
                <div className="cf-library-step" style={S.field}>
                  <div className="cf-library-step-label" style={S.label}>{t('settings.library.skill')}</div>
                  <select className="cf-select" style={S.select} value={skillId} onChange={(e) => onSkill(e.target.value)}>
                    {category?.skills.map((s) => (
                      <option key={s.skillId} value={s.skillId}>
                        {s.code ? `${s.code} · ` : ''}
                        {skillText(t, s.skillId, s.skillName)}
                        {s.overriddenCount > 0
                          ? t('settings.library.customizedSuffix', { count: s.overriddenCount })
                          : ''}
                      </option>
                    ))}
                  </select>
                  <div className="cf-library-step-hint" style={S.hint}>
                    {skill ? t('settings.library.sectionCount', { count: skill.sections.length }) : ''}
                  </div>
                </div>
                <div className="cf-library-step" style={S.field}>
                  <div className="cf-library-step-label" style={S.label}>{t('settings.library.section')}</div>
                  <select className="cf-select" style={S.select} value={section} onChange={(e) => onSection(e.target.value)}>
                    {skill?.sections.map((s) => (
                      <option key={s.section} value={s.section}>
                        {sectionText(t, s.section)}
                        {s.overridden ? t('settings.library.sectionCustomizedSuffix') : ''}
                      </option>
                    ))}
                  </select>
                  <div className="cf-library-step-hint" style={S.hint}>
                    {skill
                      ? `${t('settings.library.sectionHint', { count: skill.sections.length })} · ${t('settings.library.emptyUsesDefault')}`
                      : t('settings.library.emptyUsesDefault')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {skill && point ? (
            <div className="cf-card" style={S.card}>
              <div className="workbench-card-heading" style={S.cardHead}>
                <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {skill.code ? `${skill.code} · ` : ''}
                  {skillText(t, skill.skillId, skill.skillName)} · {sectionText(t, point.section)}
                </span>
                <span style={{ flex: '1 1 auto' }} />
                {point.overridden ? (
                  <Badge tone="brand">{t('settings.editor.customized')}</Badge>
                ) : (
                  <Badge tone="neutral">{t('settings.editor.systemDefault')}</Badge>
                )}
              </div>
              <div style={S.cardBody}>
                <div style={S.hint}>
                  {category?.code ? `${category.code} ` : ''}
                  {category ? categoryText(t, category.categoryId, category.categoryName) : ''} ·{' '}
                  {skillText(t, skill.skillId, skill.skillName)} · {sectionText(t, point.section)}
                </div>
                <div style={S.label}>{t('settings.editor.requirements')}</div>
                <textarea
                  className="cf-textarea"
                  style={S.textarea}
                  spellCheck={false}
                  value={draft}
                  placeholder={t('settings.editor.placeholder')}
                  onChange={(e) => setDraft(e.target.value)}
                />
                <details className="cf-details">
                  <summary style={{ ...S.label, cursor: 'pointer' }}>
                    {t('settings.editor.base', { count: point.base.length })}
                  </summary>
                  <div style={{ ...S.base, marginTop: 8 }}>{point.base}</div>
                </details>
                <div className="cf-footer" style={S.footer}>
                  {notice ? (
                    <span
                      style={{
                        marginRight: 'auto',
                        fontSize: 'var(--cf-type-label, 12px)',
                        color:
                          notice.tone === 'success'
                            ? 'var(--dsw-alias-state-success-primary)'
                            : 'var(--dsw-alias-state-error-primary)',
                      }}
                    >
                      {notice.text}
                    </span>
                  ) : (
                    <span style={{ ...S.hint, marginRight: 'auto' }}>
                      {t('settings.editor.characterCount', { count: draft.length })}
                    </span>
                  )}
                  <button
                    type="button"
                    className="cf-btn-ghost"
                    style={{ ...S.ghostBtn, opacity: point.overridden && !saving ? 1 : 0.55 }}
                    disabled={!point.overridden || saving}
                    onClick={() => void reset()}
                  >
                    {t('settings.editor.resetSection')}
                  </button>
                  <button
                    type="button"
                    className="cf-btn-ghost"
                    style={{ ...S.ghostBtn, opacity: skill.overriddenCount > 0 && !saving ? 1 : 0.55 }}
                    disabled={skill.overriddenCount === 0 || saving}
                    onClick={() => void resetSkill()}
                  >
                    {t('settings.editor.resetSkill')}
                  </button>
                  <button
                    type="button"
                    className="cf-btn-primary"
                    style={{ ...S.primaryBtn, opacity: dirty && !saving ? 1 : 0.55 }}
                    disabled={!dirty || saving}
                    onClick={() => void save()}
                  >
                    {saving ? t('settings.editor.saving') : t('settings.editor.save')}
                  </button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  )
}


const ROLE_LABEL_KEYS: Record<string, string> = {
  RESEARCHER: 'community.role.RESEARCHER',
  MENTOR: 'community.role.MENTOR',
  ADMIN: 'community.role.ADMIN',
}
const STATUS_LABEL_KEYS: Record<string, string> = {
  ACTIVE: 'community.status.ACTIVE',
  SUSPENDED: 'community.status.SUSPENDED',
  DEACTIVATED: 'community.status.DEACTIVATED',
}
const STAGE_LABEL_KEYS: Record<string, string> = {
  IDEA: 'community.stage.IDEA',
  LITERATURE: 'community.stage.LITERATURE',
  HYPOTHESIS: 'community.stage.HYPOTHESIS',
  PLANNING: 'community.stage.PLANNING',
  IMPLEMENTATION: 'community.stage.IMPLEMENTATION',
  EXPERIMENT: 'community.stage.EXPERIMENT',
  ANALYSIS: 'community.stage.ANALYSIS',
  WRITING: 'community.stage.WRITING',
  COMPLETED: 'community.stage.COMPLETED',
}

function enumText(t: Translate, keys: Record<string, string>, value: string | null): string {
  if (!value) return ''
  return translateOr(t, keys[value] ?? value, value)
}

const PROPOSAL_STATUS_KEYS: Record<string, string> = {
  PROPOSED: 'community.mentor.status.PROPOSED',
  ACCEPTED: 'community.mentor.status.ACCEPTED',
  REJECTED: 'community.mentor.status.REJECTED',
  EXPIRED: 'community.mentor.status.EXPIRED',
  CANCELLED: 'community.mentor.status.CANCELLED',
}

const SUCCESS_CONDITION_KEYS: Record<string, string> = {
  PAPER_ACCEPTED: 'community.mentor.condition.PAPER_ACCEPTED',
  PAPER_PUBLISHED: 'community.mentor.condition.PAPER_PUBLISHED',
  RESEARCH_COMPLETED: 'community.mentor.condition.RESEARCH_COMPLETED',
  PATENT_GRANTED: 'community.mentor.condition.PATENT_GRANTED',
  TECHNICAL_OUTCOME: 'community.mentor.condition.TECHNICAL_OUTCOME',
  MUTUAL_COMPLETION: 'community.mentor.condition.MUTUAL_COMPLETION',
}

function proposalTone(status: HostProposalStatus): 'brand' | 'success' | 'warn' | 'neutral' {
  if (status === 'PROPOSED') return 'brand'
  if (status === 'ACCEPTED') return 'success'
  if (status === 'EXPIRED') return 'warn'
  return 'neutral'
}


interface HostProposalView extends MentorshipView {
  mySide: HostFileSide
  otherSide: HostFileSide
  counterparty: HostProposalParty | null
  counterpartyIsMentor: boolean
}

function proposalView(p: HostProposal, myAccountId: string | null): HostProposalView {
  const base = mentorshipView(
    {
      direction: p.direction,
      mentorId: p.mentor?.id ?? null,
      researcherId: p.researcher?.id ?? null,
      proposedById: p.proposedById,
    },
    myAccountId,
  )
  return {
    ...base,
    mySide: base.mySide,
    otherSide: base.otherSide,
    counterparty: base.myRole === 'mentor' ? p.researcher : p.mentor,
    counterpartyIsMentor: base.myRole === 'researcher',
  }
}

function progressLabelKey(p: HostProposal, view: HostProposalView): string {
  const accepted = acceptedProgressKey(p, view)
  return accepted ?? PROPOSAL_STATUS_KEYS[p.status] ?? p.status
}

export function downloadSideCount(
  p: HostProposal,
  view: HostProposalView,
): number | null | undefined {
  return view.otherSide === 'owner' ? p.workspaceFiles : p.reviewFiles
}

export function canDownloadProposal(p: HostProposal, view: HostProposalView): boolean {
  if (p.status !== 'ACCEPTED') return false
  const count = downloadSideCount(p, view)
  return typeof count !== 'number' ? true : count > 0
}

function sideSyncHint(t: Translate, p: HostProposal, view: HostProposalView): string | null {
  const sync: HostSyncCheck | undefined = p.syncBySide ? p.syncBySide[view.otherSide] : p.sync
  if (!sync) return null
  if ('neverDownloaded' in sync) {
    const count = downloadSideCount(p, view)
    if (typeof count !== 'number' || count === 0) return null
    return t('community.mentor.peerNeverDownloaded')
  }
  if (!sync.changed) return null
  return t(sync.reason === 'deleted' ? 'community.mentor.peerDeleted' : 'community.mentor.peerUpdated')
}

const DEFAULT_DEPOSIT_RATIO = 0.2

const PROPOSE_SCOPE_PLACEHOLDER = '-'

const PROPOSE_DEFAULT_CONDITION = 'MUTUAL_COMPLETION'

function roleText(t: Translate, roles: string[]): string {
  if (!roles.length) return '—'
  return roles.map((r) => translateOr(t, ROLE_LABEL_KEYS[r] ?? r, r)).join(' · ')
}

interface HostWork {
  projectId: string
  title: string
  workName?: string | null
  direction: HostProjectDirection
  askingFee?: number | null
  owner?: { id: string; displayName: string } | null
  researchFields: string[]
  stage: string | null
  progress: number
  researchQuestion: string | null
  summary: string | null
  updatedAt: string
  briefPaid?: boolean | null
  briefOpened?: boolean
  chargedTokens?: number
}

type HostProjectDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT'

interface HostLocalWork {
  id: string
  title: string
  workName?: string
  workId?: string | null
  detached?: boolean
  path: string
  researchRoot: string
  missingDir: boolean
  stage: { id: string; label: string } | null
  overall: number
  counts: Array<{ key: string; value: number; detail?: { code: string; count: number } }>
  published: Array<{
    direction: HostProjectDirection
    projectId: string
    version: number
    updatedAt: string
    serverUrl: string
    accountId: string
  }>
  paper: boolean
  clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
  updatedAt: string
}

function workLabelOf(source: { workName?: string | null; title: string }): string {
  return source.workName?.trim() || source.title
}

export function askingFeeText(
  t: Translate,
  direction: HostProjectDirection,
  askingFee: number | null | undefined,
): string | null {
  if (typeof askingFee !== 'number' || !Number.isInteger(askingFee) || askingFee < 1) return null
  return t(direction === 'SEEK_STUDENT' ? 'community.work.askingPrice' : 'community.work.budget', {
    tokens: askingFee,
  })
}

function proposalWorkLabel(p: HostProposal): string | null {
  return p.workName?.trim() || p.projectTitle
}

function publishedIn(
  w: HostLocalWork,
  direction: HostProjectDirection,
): HostLocalWork['published'][number] | null {
  return w.published.find((r) => r.direction === direction) ?? null
}


interface HostUploadPlan {
  publicationTarget?: string
  identityConflict?: boolean
  canPublishAsNew?: boolean
  projectId: string
  root: string
  title: string
  workspaceTitle: string
  workNameSource: 'paper' | 'topic' | 'fallback'
  direction: HostProjectDirection
  plan: {
    categories: Array<{
      id: string
      decision: 'recommended' | 'optional' | 'excluded'
      files: Array<{ relPath: string; size: number }>
      bytes: number
    }>
    totals: {
      allBytes: number
      allFiles: number
      recommendedBytes: number
      recommendedFiles: number
      optionalBytes: number
      optionalFiles: number
      excludedBytes: number
      excludedFiles: number
    }
    limits: { maxFileBytes: number; maxFilesPerRequest: number; maxRequestBytes: number }
    defaultSelection: string[]
    oversize: Array<{ relPath: string; size: number }>
    requestCount: number
  }
  selection: string[]
  remembered: boolean
  changed: string[]
  unchangedCount: number
  usage: {
    nextPublishCost: number
    storage: { usedBytes: number; capacityBytes: number; availableBytes: number }
  } | null
  askingFee: number | null
  priceGuide: PriceGuideLike | null
}

interface HostMentorUploadPlan {
  workspaceId: string
  title: string
  path: string
  root: string
  plan: HostUploadPlan['plan']
}

interface HostUploadWorkspace {
  id: string
  title: string
  path: string
  root: string
  matchesProject?: boolean
}

function preferredMatchingWorkspace(matches: ReadonlyArray<{ id: string }>, currentId?: string | null): string {
  return matches.find((w) => w.id === currentId)?.id ?? (matches.length === 1 ? matches[0]!.id : '')
}

const HOST_PROTOCOL_MIN_FOR_CHECK = 23

interface HostDownloadTarget {
  id: string
  title: string
  path: string
  exists: boolean
  researchRoot: string | null
  layout: 'nested' | 'legacy' | null
  status: 'new' | 'same' | 'other' | 'unknown' | 'unverifiable' | 'missing'
  localWorkspaceId: string | null
  identityConflict: boolean
}

type HostFileSide = 'owner' | 'mentor'

type HostFileSource = HostFileSide | 'counterpart'

const PUBLISH_BUTTON_WIDTH = 128

function PublishButton({
  t,
  item,
  more,
  busyHere,
  busyLabel,
  disabled,
  onPick,
}: {
  t: Translate
  item: PublishActionItem
  more: readonly PublishActionItem[]
  busyHere: boolean
  busyLabel: string | null
  disabled: boolean
  onPick: (direction: HostProjectDirection) => void
}): JSX.Element {
  const [open, setOpen] = React.useState(false)
  const label = (it: PublishActionItem): string =>
    it.kind === 'update'
      ? t('community.action.republish')
      : it.direction === 'SEEK_STUDENT'
        ? t('community.action.seekStudent')
        : t('community.action.seekMentor')
  const tip = (it: PublishActionItem): string =>
    it.kind === 'update'
      ? t(it.direction === 'SEEK_STUDENT' ? 'community.tip.republishTopic' : 'community.tip.republish')
      : t(it.direction === 'SEEK_STUDENT' ? 'community.tip.publishTopic' : 'community.tip.publish')

  React.useEffect(() => {
    if (!open) return
    const close = (): void => setOpen(false)
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])

  const main = (withCaret: boolean): JSX.Element => (
    <button
      type="button"
      className="cf-btn-ghost"
      style={{
        ...S.ghostBtn,
        ...(withCaret
          ? { flex: '1 1 auto', padding: '6px 8px', borderTopRightRadius: 0, borderBottomRightRadius: 0 }
          : { width: PUBLISH_BUTTON_WIDTH }),
      }}
      disabled={disabled}
      title={tip(item)}
      onClick={() => onPick(item.direction)}
    >
      {busyHere ? (busyLabel ?? t('community.action.loading')) : label(item)}
    </button>
  )

  if (more.length === 0) return main(false)

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'stretch',
        width: PUBLISH_BUTTON_WIDTH,
      }}
    >
      {main(true)}
      <button
        type="button"
        className="cf-btn-ghost"
        style={{
          ...S.ghostBtn,
          padding: '6px 6px',
          borderLeft: 'none',
          borderTopLeftRadius: 0,
          borderBottomLeftRadius: 0,
        }}
        disabled={disabled}
        title={t('community.tip.morePublish')}
        aria-label={t('community.tip.morePublish')}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
        }}
      >
        ▾
      </button>
      {open ? (
        <div
          className="cf-menu"
          style={{
            position: 'absolute',
            top: '100%',
            right: 0,
            marginTop: 4,
            zIndex: 30,
            display: 'flex',
            flexDirection: 'column',
            padding: 4,
            minWidth: 132,
            borderRadius: 8,
            border: '1px solid var(--dsw-alias-border-l2)',
            background: 'var(--dsw-alias-bg-layer-1)',
            boxShadow: '0 6px 20px rgba(0,0,0,.16)',
          }}
        >
          {more.map((it) => (
            <button
              key={it.direction}
              type="button"
              style={{ ...S.ghostBtn, border: 'none', textAlign: 'left', padding: '6px 8px' }}
              disabled={disabled}
              title={tip(it)}
              onClick={() => {
                setOpen(false)
                onPick(it.direction)
              }}
            >
              {label(it)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function TransferProgress({
  t,
  busy,
  progress,
}: {
  t: Translate
  busy: boolean
  progress: HostUploadProgress | null
}): JSX.Element | null {
  if (!busy) return null
  const pct =
    progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.sentBytes / progress.totalBytes) * 100))
      : null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <div style={S.hint}>
        {progress && progress.totalFiles > 0
          ? t('community.exchange.uploading', {
              done: progress.doneFiles,
              files: progress.totalFiles,
              sent: formatBytes(progress.sentBytes),
              total: formatBytes(progress.totalBytes),
            })
          : t('community.action.loading')}
      </div>
      <div style={{ height: 4, borderRadius: 2, background: 'var(--dsw-alias-border-l1)', overflow: 'hidden' }}>
        <div
          style={{
            height: '100%',
            width: `${pct ?? 0}%`,
            background: 'var(--dsw-alias-brand-primary, #4a43ea)',
            transition: 'width 400ms linear',
          }}
        />
      </div>
    </div>
  )
}

interface HostUploadProgress {
  doneFiles: number
  totalFiles: number
  sentBytes: number
  totalBytes: number
  running: boolean
}

interface HostWorkBrief extends HostWork {
  motivation: string | null
  coreIdea: string | null
  hypothesis: string | null
  methodOverview: string | null
  keyEvidence: string[]
  openProblems: string[]
}


interface HostMentorProfile {
  institution: string | null
  department: string | null
  bio: string | null
  researchFields: string[]
  researchInterests: string[]
  researchExpertise: string[]
}

interface HostProposalParty {
  id: string
  displayName: string
  profile?: HostMentorProfile | null
}

type HostProposalStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED'

interface HostProposal {
  id: string
  projectId: string
  direction: HostProjectDirection
  proposedById: string | null
  projectTitle: string | null
  workName?: string | null
  askingFee?: number | null
  mentor: HostProposalParty | null
  researcher: HostProposalParty | null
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
  status: HostProposalStatus
  reviewFiles?: number | null
  workspaceFiles?: number | null
  workspaceUpdatedAt?: string | null
  counterpartUpdatedAt?: string | null
  syncBySide?: {
    owner: HostSyncCheck
    mentor: HostSyncCheck
  } | null
  sync?: HostSyncCheck
  expiresAt: string
  createdAt: string
}

type HostSyncCheck =
  | { neverDownloaded: true }
  | { changed: boolean; reason: 'uploaded' | 'deleted' | null }
  | null

interface HostFeeSuggestion {
  suggestedFee: number
  suggestedDeposit: number
  suggestedSuccessPayment: number
}

const SAMPLE_WORKS: ReadonlyArray<{
  titleKey: string
  fieldsKey: string
  stage: string
  progress: number
}> = [
  {
    titleKey: 'community.sample.retrieval.title',
    fieldsKey: 'community.sample.retrieval.fields',
    stage: 'EXPERIMENT',
    progress: 0.5,
  },
  {
    titleKey: 'community.sample.robotFailure.title',
    fieldsKey: 'community.sample.robotFailure.fields',
    stage: 'ANALYSIS',
    progress: 0.7,
  },
  {
    titleKey: 'community.sample.lidar.title',
    fieldsKey: 'community.sample.lidar.fields',
    stage: 'IMPLEMENTATION',
    progress: 0.4,
  },
]

function ProgressBar({ value }: { value: number }): JSX.Element {
  const pct = Math.round(Math.min(Math.max(value, 0), 1) * 100)
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span
        style={{
          display: 'inline-block',
          width: 56,
          height: 5,
          borderRadius: 999,
          background: 'var(--cf-ring-track, var(--dsw-alias-bg-layer-3))',
          overflow: 'hidden',
        }}
      >
        <span
          style={{
            display: 'block',
            width: `${pct}%`,
            height: '100%',
            borderRadius: 999,
            background: 'var(--dsw-alias-state-business-primary)',
          }}
        />
      </span>
      <span style={{ ...S.mono, fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
    </span>
  )
}

const BRIEF_BADGE_MIN_WIDTH = 64

function briefFree(w: { briefPaid?: boolean | null; briefOpened?: boolean }): boolean {
  if (typeof w.briefPaid === 'boolean') return w.briefPaid
  if (w.briefOpened === true) return true
  return false
}

function WorkRow({
  t,
  title,
  fields,
  stage,
  progress,
  updatedAt,
  author,
  price,
  disabled,
  busy,
  expanded,
  briefFree,
  onSummary,
  onBrief,
  below,
}: {
  t: Translate
  title: string
  author?: string | null
  price?: string | null
  fields: string[]
  stage: string | null
  progress: number
  updatedAt?: string
  disabled: boolean
  busy: 'summary' | 'brief' | null
  expanded: boolean
  briefFree?: boolean
  onSummary: () => void
  onBrief: () => void
  below?: React.ReactNode
}): JSX.Element {
  return (
    <div className="cf-list-row" style={{ ...S.listRow, alignItems: 'flex-start' }}>
      <div style={{ minWidth: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
        <div style={S.listTitle}>{title}</div>
        <div style={{ ...S.hint, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {author ? <span>{t('community.work.byAuthor', { name: author })}</span> : null}
          {fields.length ? <span>{fields.join(' · ')}</span> : null}
          {stage ? <span>{enumText(t, STAGE_LABEL_KEYS, stage)}</span> : null}
          <ProgressBar value={progress} />
          {price ? <span style={{ color: 'var(--dsw-alias-brand-primary)', fontWeight: 600 }}>{price}</span> : null}
          {updatedAt ? <span>{updatedAt.slice(0, 10)}</span> : null}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '0 0 auto', alignItems: 'flex-end' }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          type="button"
          className="cf-btn-ghost"
          style={{ ...S.ghostBtn, opacity: disabled || busy ? 0.55 : 1 }}
          disabled={disabled || busy !== null}
          title={t('community.tip.summary')}
          onClick={onSummary}
        >
          {busy === 'summary' ? t('community.action.loading') : expanded ? t('community.action.collapse') : t('community.action.summary')}
        </button>
        <button
          type="button"
          className="cf-btn-ghost"
          style={{
            ...S.ghostBtn,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            opacity: disabled || busy ? 0.55 : 1,
          }}
          disabled={disabled || busy !== null}
          title={
            disabled
              ? t('community.tip.briefDisabled')
              : briefFree
                ? t('community.tip.briefUnlocked')
                : t('community.tip.briefCost')
          }
          onClick={onBrief}
        >
          {busy === 'brief' ? (
            t('community.action.loading')
          ) : (
            <>
              {t('community.action.brief')}
              <span
                style={{ display: 'inline-flex', minWidth: BRIEF_BADGE_MIN_WIDTH, justifyContent: 'center' }}
              >
                <Badge tone={briefFree ? 'success' : 'brand'}>
                  {briefFree ? t('community.briefState.paid') : t('community.briefState.cost')}
                </Badge>
              </span>
            </>
          )}
        </button>
      </div>
      {below}
      </div>
    </div>
  )
}

function WorkDetail({
  t,
  work,
  brief,
}: {
  t: Translate
  work: HostWork
  brief?: HostWorkBrief | undefined
}): JSX.Element {
  const line = (label: string, value: string | null | undefined): JSX.Element | null =>
    value ? (
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
        <span style={{ ...S.label, flex: '0 0 72px' }}>{label}</span>
        <span style={{ fontSize: 'var(--cf-type-label, 12px)', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)', whiteSpace: 'pre-wrap' }}>{value}</span>
      </div>
    ) : null
  const block = (label: string, value: string | null | undefined): JSX.Element | null =>
    value && value.trim() !== '' ? (
      <div style={{ display: 'flex', gap: 12, alignItems: 'baseline' }}>
        <span style={{ ...S.label, flex: '0 0 72px' }}>{label}</span>
        <div style={{ fontSize: 'var(--cf-type-label, 12px)', lineHeight: 1.6, minWidth: 0, flex: '1 1 auto', color: 'var(--dsw-alias-label-secondary)' }}>
          <Markdown text={value} />
        </div>
      </div>
    ) : null
  return (
    <div
      className="cf-work-detail"
      style={{
        margin: '0 12px 10px',
        padding: 10,
        borderRadius: 9,
        border: '1px solid var(--dsw-alias-border-l1)',
        background: 'var(--dsw-alias-bg-layer-2)',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      {block(t('community.detail.researchQuestion'), brief ? brief.researchQuestion : work.researchQuestion)}
      {block(t('community.detail.summary'), work.summary)}
      {brief ? (
        <>
          {block(t('community.detail.motivation'), brief.motivation)}
          {block(t('community.detail.coreIdea'), brief.coreIdea)}
          {block(t('community.detail.hypothesis'), brief.hypothesis)}
          {block(t('community.detail.methodOverview'), brief.methodOverview)}
          {brief.keyEvidence.length ? line(t('community.detail.keyEvidence'), brief.keyEvidence.join('；')) : null}
          {brief.openProblems.length
            ? brief.openProblems
                .map((p, i) => block(i === 0 ? t('community.detail.openProblems') : '', p))
                .filter(Boolean)
            : null}
        </>
      ) : null}
    </div>
  )
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = (globalThis as { navigator?: { clipboard?: { writeText?(t: string): Promise<void> } } })
      .navigator?.clipboard
    if (clipboard?.writeText) {
      await clipboard.writeText(text)
      return true
    }
  } catch {
  }
  try {
    const doc = (globalThis as { document?: Document }).document
    if (!doc?.body) return false
    const area = doc.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    doc.body.appendChild(area)
    area.select()
    const okText = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false
    doc.body.removeChild(area)
    return Boolean(okText)
  } catch {
    return false
  }
}

function UploadCategoryList({
  t,
  categories,
  maxFileBytes,
  selection,
  expanded,
  onToggleFiles,
  onToggleExpand,
}: {
  t: Translate
  categories: HostUploadPlan['plan']['categories']
  maxFileBytes: number
  selection: ReadonlySet<string>
  expanded: ReadonlySet<string>
  /** onToggleFiles 同时处理整组选中（旧 onToggleCategory）和单文件选中（旧 onToggleFile）。 */
  onToggleFiles: (relPaths: string[], next: boolean) => void
  onToggleExpand: (categoryId: string) => void
}): JSX.Element {
  const visible = categories.filter((c) => c.decision !== 'excluded' && c.files.length > 0)
  return (
    <div className="cf-list" style={S.list}>
      {visible.map((cat, i) => {
        const files = cat.files
        const all = files.every((f) => selection.has(f.relPath))
        const some = !all && files.some((f) => selection.has(f.relPath))
        const isOpen = expanded.has(cat.id)
        return (
          <div
            key={cat.id}
            style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
          >
            <div className="cf-list-row" style={{ ...S.listRow, alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={all}
                ref={(el) => {
                  if (el) el.indeterminate = some
                }}
                onChange={(e) => onToggleFiles(files.map((f) => f.relPath), e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <div style={{ minWidth: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={S.listTitle}>
                  {t(`upload.category.${cat.id}`)}
                  <span style={{ ...S.hint, marginLeft: 8 }}>
                    {formatBytes(cat.bytes)} · {files.length}
                  </span>
                </div>
                <div style={S.hint}>{t(`upload.reason.${cat.id}`)}</div>
              </div>
              <button type="button" className="cf-btn-link" style={S.linkBtn} onClick={() => onToggleExpand(cat.id)}>
                {isOpen ? t('community.publish.collapse') : t('community.publish.expand')}
              </button>
            </div>
            {isOpen ? (
              <div style={{ maxHeight: 240, overflow: 'auto', padding: '4px 12px 10px 34px' }}>
                <CategoryFileTree
                  t={t}
                  categoryId={cat.id}
                  files={files}
                  selection={selection}
                  maxFileBytes={maxFileBytes}
                  onToggleFiles={onToggleFiles}
                />
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function CategoryFileTree({
  t,
  categoryId,
  files,
  selection,
  maxFileBytes,
  onToggleFiles,
}: {
  t: Translate
  categoryId: string
  files: HostUploadPlan['plan']['categories'][number]['files']
  selection: ReadonlySet<string>
  maxFileBytes: number
  onToggleFiles: (relPaths: string[], next: boolean) => void
}): JSX.Element {
  const tree = React.useMemo(() => flattenSingleRoot(buildUploadTree(files)), [files])
  const [open, setOpen] = React.useState<ReadonlySet<string>>(() => new Set<string>())
  const toggleOpen = (path: string): void =>
    setOpen((prev) => {
      const next = new Set(prev)
      const key = `${categoryId}::${path}`
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  return (
    <CategoryFileTreeView
      t={t}
      nodes={tree.nodes}
      prefix={tree.prefix}
      open={open}
      categoryId={categoryId}
      selection={selection}
      maxFileBytes={maxFileBytes}
      onToggleFiles={onToggleFiles}
      onToggleOpen={toggleOpen}
    />
  )
}

const MAX_CHILD_ROWS = 200

export function CategoryFileTreeView({
  t,
  nodes,
  prefix = '',
  open,
  categoryId,
  selection,
  maxFileBytes,
  onToggleFiles,
  onToggleOpen,
}: {
  t: Translate
  nodes: readonly UploadTreeNode[]
  prefix?: string
  open: ReadonlySet<string>
  categoryId: string
  selection: ReadonlySet<string>
  maxFileBytes: number
  onToggleFiles: (relPaths: string[], next: boolean) => void
  onToggleOpen: (path: string) => void
}): JSX.Element {
  const renderNodes = (list: readonly UploadTreeNode[], depth: number): JSX.Element[] => {
    const shown = list.slice(0, MAX_CHILD_ROWS)
    const hidden = list.length - shown.length
    const rows = shown.flatMap((node) => {
      const pad = 8 + depth * 14
      if (node.kind === 'dir') {
        const isOpen = open.has(`${categoryId}::${node.path}`)
        const state = folderState(node, selection)
        const rows: JSX.Element[] = [
          <div
            key={`d:${node.path}`}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', paddingLeft: pad }}
          >
            {node.placeholder ? (
              <span style={{ width: 14 }} />
            ) : (
              <button
                type="button"
                aria-label={isOpen ? t('community.publish.collapse') : t('community.publish.expand')}
                onClick={() => onToggleOpen(node.path)}
                style={{
                  ...S.linkBtn,
                  width: 14,
                  height: 14,
                  lineHeight: '14px',
                  padding: 0,
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                  fontSize: 13,
                  textAlign: 'center',
                  color: 'var(--dsw-alias-label-secondary)',
                }}
              >
                {isOpen ? '−' : '+'}
              </button>
            )}
            {node.placeholder ? (
              <span style={{ width: 13 }} />
            ) : (
              <input
                type="checkbox"
                checked={state === 'all'}
                ref={(el) => {
                  if (el) el.indeterminate = state === 'some'
                }}
                onChange={(e) => onToggleFiles(nodeFilePaths(node), e.target.checked)}
              />
            )}
            <button
              type="button"
              onClick={() => onToggleOpen(node.path)}
              disabled={node.placeholder}
              style={{
                ...S.mono,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                background: 'none',
                border: 'none',
                padding: 0,
                textAlign: 'left',
                cursor: node.placeholder ? 'default' : 'pointer',
                color: node.placeholder ? 'var(--dsw-alias-label-secondary)' : 'inherit',
                font: 'inherit',
                fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
              }}
            >
              {node.name}/
            </button>
            <span style={{ ...S.hint, marginLeft: 'auto', whiteSpace: 'nowrap' }}>
              {node.placeholder
                ? t('community.publish.skippedDir')
                : `${node.count} · ${formatBytes(node.bytes)}`}
            </span>
          </div>,
        ]
        if (isOpen && node.children.length > 0) rows.push(...renderNodes(node.children, depth + 1))
        return rows
      }
      return [
        <label
          key={`f:${node.path}`}
          style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0', paddingLeft: pad + 33 }}
        >
          <input
            type="checkbox"
            checked={selection.has(node.path)}
            onChange={(e) => onToggleFiles([node.path], e.target.checked)}
          />
          <span
            style={{ ...S.mono, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
            title={node.path}
          >
            {node.name}
          </span>
          <span style={{ ...S.hint, marginLeft: 'auto', whiteSpace: 'nowrap' }}>
            {formatBytes(node.bytes)}
            {node.bytes > maxFileBytes ? ` ⚠ ${t('community.publish.tooLarge')}` : ''}
          </span>
        </label>,
      ]
    })
    if (hidden > 0) {
      rows.push(
        <div
          key={`more:${depth}:${list.length}`}
          style={{ ...S.hint, padding: '2px 0', paddingLeft: 8 + depth * 14 + 33 }}
        >
          {t('community.publish.moreItems', { count: hidden })}
        </div>,
      )
    }
    return rows
  }

  if (nodes.length === 0) return <div style={S.hint}>{t('community.exchange.noUploadFiles')}</div>
  return (
    <div>
      {prefix ? (
        <div style={{ ...S.hint, ...S.mono, padding: '2px 0 4px 8px', opacity: 0.75 }}>
          {prefix}/
        </div>
      ) : null}
      {renderNodes(nodes, 0)}
    </div>
  )
}

export function PriceGuideRow({
  t,
  direction,
  guide,
  options,
  mode,
  tokens,
  text,
  onSelectPreset,
  onSelectCustom,
  onText,
}: {
  t: Translate
  direction: HostProjectDirection
  guide: PriceGuideLike | null
  options: PriceOption[]
  mode: 'preset' | 'custom'
  tokens: number | null
  text: string
  onSelectPreset: (tokens: number) => void
  onSelectCustom: () => void
  onText: (next: string) => void
}): JSX.Element {
  const error = !guide && tokens === null && text.trim() === '' ? null : validatePrice(tokens, guide)
  const yuan = formatTokenYuan(tokens, guide?.tokenValueFen ?? null)
  const minAllowed = Math.max(1, Math.trunc(guide?.minAllowed ?? 1))
  const isMentorSide = direction === 'SEEK_STUDENT'
  const label = t(isMentorSide ? 'community.publish.priceMentor' : 'community.publish.priceResearcher')
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ ...S.listTitle, fontSize: 'var(--cf-type-label, 12.5px)' }}>{label}</span>
        <select
          className="cf-select"
          style={{ ...S.input, minWidth: 190, padding: '4px 6px' }}
          value={mode === 'custom' ? 'custom' : String(tokens ?? '')}
          onChange={(e) => {
            if (e.target.value === 'custom') onSelectCustom()
            else onSelectPreset(Number(e.target.value))
          }}
        >
          {options.map((o) => (
            <option key={o.tokens} value={String(o.tokens)}>
              {o.label ? `${o.tokens} Token · ${o.label}` : `${o.tokens} Token`}
            </option>
          ))}
          <option value="custom">{t('community.publish.priceCustom')}</option>
        </select>
        {mode === 'custom' ? (
          <input
            type="number"
            min={minAllowed}
            step={1}
            inputMode="numeric"
            className="cf-input"
            style={{ ...S.input, width: 110, padding: '4px 6px' }}
            value={text}
            onChange={(e) => onText(e.target.value)}
            placeholder={String(minAllowed)}
            aria-label={label}
          />
        ) : null}
        {yuan ? <span style={S.hint}>≈ {yuan}</span> : null}
      </div>
      <div style={S.hint}>
        {error === 'tooHigh'
          ? t('community.publish.priceTooHigh')
          : error === 'empty'
            ? t('community.publish.priceInvalid', { min: minAllowed })
            : guide
              ? t(isMentorSide ? 'community.publish.priceHintMentor' : 'community.publish.priceHintResearcher', {
                  min: guide.recommendedMin,
                  max: guide.recommendedMax,
                })
              : t('community.publish.priceUnknown')}
      </div>
    </div>
  )
}

export function PublishDialog({
  t,
  data,
  selection,
  remember,
  expanded,
  busy,
  progress,
  onToggleFiles,
  onToggleExpand,
  onRemember,
  priceMode,
  priceTokens,
  priceText,
  onSelectPricePreset,
  onSelectPriceCustom,
  onPriceText,
  publishAsNew = false,
  onPublishAsNew,
  onCancel,
  onConfirm,
  onCancelUpload,
  canCloseWhileUploading,
  notice,
}: {
  t: Translate
  data: HostUploadPlan
  selection: ReadonlySet<string>
  remember: boolean
  expanded: ReadonlySet<string>
  busy: boolean
  progress: HostUploadProgress | null
  onToggleFiles: (relPaths: string[], next: boolean) => void
  onToggleExpand: (categoryId: string) => void
  onRemember: (next: boolean) => void
  priceMode: 'preset' | 'custom'
  priceTokens: number | null
  priceText: string
  onSelectPricePreset: (tokens: number) => void
  onSelectPriceCustom: () => void
  onPriceText: (next: string) => void
  onCancel: () => void
  publishAsNew?: boolean
  onPublishAsNew?: (enabled: boolean) => void
  onConfirm: () => void
  onCancelUpload?: (() => void) | undefined
  canCloseWhileUploading?: boolean
  notice?: string | undefined
}): JSX.Element {
  const selectable = data.plan.categories
    .filter((c) => c.decision !== 'excluded')
    .flatMap((c) => c.files)
  const selectedFiles = selectable.map((f) => f.relPath).filter((r) => selection.has(r))
  const selectedBytes = selectable
    .filter((f) => selection.has(f.relPath))
    .reduce((n, f) => n + f.size, 0)
  const batches = Math.max(1, Math.ceil(selectedFiles.length / data.plan.limits.maxFilesPerRequest))
  const storage = data.usage?.storage
  const priceInvalid =
    (data.priceGuide != null || priceText.trim() !== '') && validatePrice(priceTokens, data.priceGuide) !== null
  const publishDisabled = busy || priceInvalid || (data.identityConflict === true && !publishAsNew)
  const oversizeSelected = selectable.filter(
    (f) => selection.has(f.relPath) && f.size > data.plan.limits.maxFileBytes,
  )

  return (
    <div
      className="cf-overlay"
      style={S.overlay}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="cf-card cf-dialog-card"
        style={{
          ...S.card,
          width: 'min(760px, 96vw)',
          maxHeight: '88vh',
          overflow: 'auto',
          background: 'var(--dsw-alias-bg-layer-1)',
        }}
      >
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.publish.title', { title: data.title })}
          <Badge tone="neutral">
            {t(data.direction === 'SEEK_STUDENT' ? 'community.action.seekStudent' : 'community.action.seekMentor')}
          </Badge>
          <span style={{ flex: '1 1 auto' }} />
          {data.usage ? (
            <Badge tone={data.usage.nextPublishCost > 0 ? 'brand' : 'neutral'}>
              {t('community.publish.cost', { tokens: data.usage.nextPublishCost })}
            </Badge>
          ) : (
            <Badge tone="neutral">{t('community.publish.costUnknown')}</Badge>
          )}
        </div>
        <div style={{ ...S.cardBody, gap: 12 }}>
          {data.workspaceTitle && data.workspaceTitle !== data.title ? (
            <div style={S.hint}>{t('community.publish.workspaceHint', { workspace: data.workspaceTitle })}</div>
          ) : null}
          <div style={S.hint}>
            {t('community.publish.storage', {
              selected: formatBytes(selectedBytes),
              available: storage ? formatBytes(storage.availableBytes) : t('community.publish.unknown'),
            })}
            {publishAsNew ? '' : data.changed.length > 0
              ? ` · ${t('community.publish.changed', { count: data.changed.length })}`
              : data.remembered
                ? ` · ${t('community.publish.unchanged')}`
                : ''}
          </div>

          <PriceGuideRow
            t={t}
            direction={data.direction}
            guide={data.priceGuide}
            options={priceOptionsOf(data.priceGuide)}
            mode={priceMode}
            tokens={priceTokens}
            text={priceText}
            onSelectPreset={onSelectPricePreset}
            onSelectCustom={onSelectPriceCustom}
            onText={onPriceText}
          />

          <UploadCategoryList
            t={t}
            categories={data.plan.categories}
            maxFileBytes={data.plan.limits.maxFileBytes}
            selection={selection}
            expanded={expanded}
            onToggleFiles={onToggleFiles}
            onToggleExpand={onToggleExpand}
          />

          {oversizeSelected.length > 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--dsw-alias-state-warn-primary)', lineHeight: 1.6 }}>
              {t('community.publish.oversizeWarning', { count: oversizeSelected.length })}
            </div>
          ) : null}

          {data.canPublishAsNew ? (
            <div>
              {data.identityConflict ? <p role="alert" style={S.hint}>{t('community.publish.identityConflict')}</p> : null}
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={publishAsNew} disabled={busy} onChange={(e) => onPublishAsNew?.(e.target.checked)} />
                {t('community.publish.asNew')}
              </label>
              <div style={S.hint}>{t('community.publish.asNewHint')}</div>
            </div>
          ) : null}
          <div className="cf-footer" style={S.footer}>
            <span style={{ ...S.hint, marginRight: 'auto' }}>
              {t('community.publish.summary', {
                files: selectedFiles.length,
                size: formatBytes(selectedBytes),
                batches,
              })}
            </span>
            <label style={{ ...S.hint, display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={remember} onChange={(e) => onRemember(e.target.checked)} />
              {t('community.publish.remember')}
            </label>
            {onCancelUpload ? <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancelUpload}>
              {t('community.upload.cancel')}
            </button> : null}
            {notice ? <span role="alert" style={S.hint}>{notice}</span> : null}
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} disabled={busy && !canCloseWhileUploading} onClick={onCancel}>
              {t('community.action.cancel')}
            </button>
            <button
              type="button"
              className="cf-btn-primary"
              style={{ ...S.primaryBtn, opacity: publishDisabled ? 0.55 : 1 }}
              disabled={publishDisabled}
              onClick={onConfirm}
            >
              {busy ? t('community.action.publishing') : publishAsNew ? t('community.publish.asNew') : t('community.publish.confirm')}
            </button>
            <div style={{ flexBasis: '100%' }}>
              <TransferProgress t={t} busy={busy} progress={progress} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SignOutConfirmDialog({
  t,
  accountLabel,
  busy,
  onCancel,
  onConfirm,
}: {
  t: Translate
  accountLabel: string
  busy: boolean
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onCancel])

  return (
    <div
      className="cf-overlay"
      style={S.overlay}
      role="dialog"
      aria-modal="true"
      aria-label={t('community.signOutConfirm.title')}
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel()
      }}
    >
      <div
        className="cf-card cf-dialog-card"
        style={{ ...S.card, width: 'min(400px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}
      >
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.signOutConfirm.title')}
        </div>
        <div style={{ ...S.cardBody, gap: 10 }}>
          {accountLabel ? <div style={S.listTitle}>{accountLabel}</div> : null}
          <div style={S.hint}>{t('community.signOutConfirm.body')}</div>
          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} disabled={busy} onClick={onCancel}>
              {t('community.action.cancel')}
            </button>
            <button
              type="button"
              className="cf-btn-danger"
              style={{
                ...S.primaryBtn,
                background: 'var(--dsw-alias-state-error-primary)',
                color: '#fff',
              }}
              disabled={busy}
              onClick={onConfirm}
            >
              {t('community.signOutConfirm.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function BriefConfirmDialog({
  t,
  title,
  balance,
  onCancel,
  onConfirm,
}: {
  t: Translate
  title: string
  balance: number | null
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  return (
    <div
      className="cf-overlay"
      style={S.overlay}
      role="dialog"
      aria-modal="true"
    >
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(430px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.briefConfirm.title')}
          <span style={{ flex: '1 1 auto' }} />
          <Badge tone="brand">{t('community.briefState.cost')}</Badge>
        </div>
        <div style={{ ...S.cardBody, gap: 9 }}>
          <div style={S.listTitle}>{title}</div>
          <div style={S.hint}>{t('community.briefConfirm.scope')}</div>
          <div style={S.hint}>
            {t('community.briefConfirm.cost')}
            {' · '}
            {typeof balance === 'number'
              ? t('community.briefConfirm.balance', { balance })
              : t('community.briefConfirm.balanceUnknown')}
          </div>
          <div style={S.hint}>{t('community.briefConfirm.idempotent')}</div>
          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancel}>
              {t('community.action.cancel')}
            </button>
            <button type="button" className="cf-btn-primary" style={S.primaryBtn} onClick={onConfirm}>
              {t('community.briefConfirm.confirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 接受指导会冻结押金，只有用户在对话框中确认后才发请求。 */
export function AcceptConfirmDialog({
  t,
  proposal,
  party,
  partyIsMentor,
  iPayer,
  balance,
  funded,
  grant,
  onCancel,
  onConfirm,
}: {
  t: Translate
  proposal: HostProposal
  party: HostProposalParty
  partyIsMentor: boolean
  iPayer: boolean
  balance: number | null
  funded: number | null
  grant: number | null
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  const affiliation = [party.profile?.institution, party.profile?.department]
    .filter(Boolean)
    .join(' · ')
  const payable = funded === null ? null : funded >= proposal.depositAmount
  const short = iPayer && payable === false
  const level = paperLevelOf(proposal.successCondition)
  const levelText = paperLevelText(level)
  return (
    <div
      className="cf-overlay"
      style={S.overlay}
      role="dialog"
      aria-modal="true"
    >
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(460px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t(iPayer ? 'community.mentor.acceptConfirmTitle' : 'community.mentor.acceptConfirmTitleOther')}
          <span style={{ flex: '1 1 auto' }} />
          {levelText ? <Badge tone="neutral">{t(levelText.key, levelText.params)}</Badge> : null}
          <Badge tone="brand">
            {t(
              iPayer ? 'community.mentor.acceptConfirmBadge' : 'community.mentor.acceptConfirmBadgeOther',
              { deposit: proposal.depositAmount },
            )}
          </Badge>
        </div>
        <div style={{ ...S.cardBody, gap: 9 }}>
          <div style={S.listTitle}>
            {t(
              partyIsMentor ? 'community.mentor.mentorIs' : 'community.mentor.researcherIs',
              { name: party.displayName || t('community.mentor.unknownParty') },
            )}
          </div>
          {affiliation ? <div style={S.hint}>{affiliation}</div> : null}
          <div style={S.hint}>
            {t('community.mentor.feeText', {
              total: proposal.totalFee,
              deposit: proposal.depositAmount,
              success: proposal.successPaymentAmount,
            })}
          </div>
          <div style={S.hint}>
            {t(
              iPayer ? 'community.mentor.acceptFreezeNote' : 'community.mentor.acceptFreezeNoteOther',
              { deposit: proposal.depositAmount },
            )}
          </div>
          {iPayer ? (
            <div style={S.hint}>
              {typeof funded === 'number'
                ? typeof grant === 'number'
                  ? t('community.mentor.acceptPools', { funded, grant })
                  : t('community.mentor.acceptFundedOnly', { funded })
                : typeof balance === 'number'
                  ? t('community.mentor.acceptBalance', { balance })
                  : t('community.briefConfirm.balanceUnknown')}
            </div>
          ) : null}
          {short ? (
            <div style={{ ...S.hint, color: 'var(--dsw-alias-state-warn-primary)' }}>
              {t('community.mentor.acceptNoFunded', {
                funded: funded ?? 0,
                grant: grant ?? 0,
                deposit: proposal.depositAmount,
              })}
            </div>
          ) : null}
          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancel}>
              {t('community.action.cancel')}
            </button>
            <button
              type="button"
              className="cf-btn-primary"
              style={{ ...S.primaryBtn, opacity: short ? 0.55 : 1 }}
              disabled={short}
              onClick={onConfirm}
            >
              {t('community.mentor.acceptConfirm')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function TokenDonut({
  funded,
  grant,
  frozen,
  total,
  size = 100,
}: {
  funded: number | null
  grant: number | null
  frozen: number
  total: number
  size?: number
}): JSX.Element {
  const r = 64
  const cx = 80
  const cy = 80
  const circumference = 2 * Math.PI * r
  const denom = total > 0 ? total : 1
  const segments: Array<{ value: number; stroke: string }> =
    funded === null || grant === null
      ? [{ value: Math.max(0, total - frozen), stroke: 'var(--dsw-alias-state-business-primary)' }]
      : [
          { value: funded, stroke: 'var(--dsw-alias-state-business-primary)' },
          { value: grant, stroke: 'var(--cf-token-grant-arc, var(--dsw-alias-state-business-tertiary))' },
        ]
  if (frozen > 0) segments.push({ value: frozen, stroke: 'var(--dsw-alias-label-secondary)' })

  let offset = 0
  const arcs = segments
    .filter((s) => s.value > 0)
    .map((s, i) => {
      const dash = circumference * (s.value / denom)
      const arc = (
        <circle
          key={i}
          cx={cx}
          cy={cy}
          r={r}
          fill="none"
          stroke={s.stroke}
          strokeWidth={14}
          strokeLinecap="butt"
          strokeDasharray={`${dash} ${circumference}`}
          strokeDashoffset={-offset}
          transform={`rotate(90 ${cx} ${cy})`}
        />
      )
      offset += dash
      return arc
    })

  return (
    <svg width={size} height={size} viewBox="0 0 160 160" aria-hidden="true">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--cf-ring-track, var(--dsw-alias-bg-layer-3))" strokeWidth={14} />
      {arcs}
    </svg>
  )
}

function TokenLegendRow({
  color,
  label,
  value,
  hint,
}: {
  color: string
  label: string
  value: string
  hint?: string
}): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: 4,
          background: color,
          flex: '0 0 auto',
        }}
      />
      <span style={{ ...S.hint, flex: '0 0 auto' }}>{label}</span>
      <span style={{ fontSize: 'var(--cf-type-label, 12px)', fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: 'var(--dsw-alias-label-primary)' }}>{value}</span>
      {hint ? <span style={S.hint}>{hint}</span> : null}
    </div>
  )
}

function UsageRing({
  fraction,
  size = 54,
  tone = 'brand',
}: {
  fraction: number
  size?: number
  tone?: 'brand' | 'warn' | 'neutral'
}): JSX.Element {
  const r = 64
  const c = 80
  const circumference = 2 * Math.PI * r
  const f = Math.max(0, Math.min(1, Number.isFinite(fraction) ? fraction : 0))
  const stroke =
    tone === 'warn'
      ? 'var(--dsw-alias-state-warn-primary)'
      : tone === 'neutral'
        ? 'var(--dsw-alias-label-tertiary)'
        : 'var(--dsw-alias-state-business-primary)'
  return (
    <svg width={size} height={size} viewBox="0 0 160 160" aria-hidden="true" style={{ flex: '0 0 auto' }}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="var(--cf-ring-track, var(--dsw-alias-bg-layer-3))" strokeWidth={14} />
      {f > 0 ? (
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth={14}
          strokeLinecap="round"
          strokeDasharray={`${circumference * f} ${circumference}`}
          transform={`rotate(90 ${c} ${c})`}
        />
      ) : null}
    </svg>
  )
}

function DashTile({
  title,
  chart,
  value,
  unit,
  sub,
  action,
}: {
  title: string
  chart: React.ReactNode
  value?: string | null
  unit?: string | null
  sub?: string | null
  action?: React.ReactNode
}): JSX.Element {
  return (
    <div className="cf-dash-tile" style={S.dashTile}>
      {chart}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <span className="cf-dash-title" style={S.dashTitle}>{title}</span>
        {value ? (
          <span className="cf-dash-value" style={S.dashValue}>
            {value}
            {unit ? <span style={S.dashUnit}>{unit}</span> : null}
          </span>
        ) : null}
        {sub ? <span className="cf-dash-sub" style={S.dashSub}>{sub}</span> : null}
        {action}
      </div>
    </div>
  )
}

interface StoragePurchaseReceipt {
  purchasedGb: number
  capacityBytes: number
  cost: number
}

interface PendingStoragePurchase {
  gb: number
  intentKey: string
  startedAt: number
}

const storagePurchases = new Map<string, PendingStoragePurchase>()
const storagePurchaseRetryMs = 24 * 60 * 60 * 1000

function readStoragePurchase(key: string): PendingStoragePurchase | null {
  if (storagePurchases.has(key)) return storagePurchases.get(key) ?? null
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null') as PendingStoragePurchase | null
    if (value && Number.isInteger(value.gb) && value.gb >= 1 && value.gb <= 10_000
      && typeof value.intentKey === 'string' && /^[a-zA-Z0-9-]{1,128}$/.test(value.intentKey)
      && Number.isFinite(value.startedAt)) return value
  } catch {   }
  return null
}

function saveStoragePurchase(key: string, purchase: PendingStoragePurchase | null): void {
  if (purchase) storagePurchases.set(key, purchase)
  else storagePurchases.delete(key)
  try {
    if (purchase) sessionStorage.setItem(key, JSON.stringify(purchase))
    else sessionStorage.removeItem(key)
  } catch {   }
}

function StoragePurchaseDialog({
  t, account, serverUrl, storage, balance, post, onPurchased, onRefresh, onClose,
}: {
  t: Translate
  account: HostAccount
  serverUrl: string
  storage: HostUsage['storage'] | null
  balance: number | null
  post: (endpoint: string, payload: unknown) => Promise<{
    ok: boolean
    value?: unknown
    error?: { code: string; message: string }
  }>
  onPurchased: (receipt: StoragePurchaseReceipt) => void
  onRefresh: () => void
  onClose: () => void
}): JSX.Element {
  const key = `convfusion.storage-purchase:${JSON.stringify([serverUrl, account.id])}`
  const [pending, setPending] = React.useState(() => readStoragePurchase(key))
  const [amount, setAmount] = React.useState(() => pending ? String(pending.gb) : '')
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [receipt, setReceipt] = React.useState<StoragePurchaseReceipt | null>(null)
  const inFlight = React.useRef(false)
  const titleId = React.useId()
  const gb = Number(amount)
  const validAmount = Number.isInteger(gb) && gb >= 1 && gb <= 10_000
  const bytesPerToken = storage?.bytesPerToken ?? 0
  const extraBytes = gb * 1024 ** 3
  const cost = validAmount && bytesPerToken > 0 ? Math.ceil(extraBytes / bytesPerToken) : null
  const insufficient = !pending && cost !== null && balance !== null && balance < cost
  const expired = pending !== null && Date.now() - pending.startedAt >= storagePurchaseRetryMs
  const canSubmit = cost !== null && !insufficient && !expired && !submitting && !receipt

  const submit = async (): Promise<void> => {
    if (!canSubmit || inFlight.current) return
    const previous = readStoragePurchase(key) ?? pending
    if (previous && Date.now() - previous.startedAt >= storagePurchaseRetryMs) {
      setPending(previous)
      return
    }
    if (previous && previous.gb !== gb) {
      setAmount(String(previous.gb))
      setPending(previous)
      return
    }
    const purchase = previous ?? { gb, intentKey: crypto.randomUUID(), startedAt: Date.now() }
    saveStoragePurchase(key, purchase)
    inFlight.current = true
    setSubmitting(true)
    setError(null)
    const result = await post('account/storage-purchase', {
      gb, bytesPerToken, intentKey: purchase.intentKey, accountId: account.id, serverUrl,
    })
    inFlight.current = false
    setSubmitting(false)

    if (result.ok) {
      saveStoragePurchase(key, null)
      const bought = result.value as StoragePurchaseReceipt
      setReceipt(bought)
      onPurchased(bought)
      return
    }

    const code = result.error?.code
    const uncertain = !code || ['storage-purchase-unconfirmed', 'transport', 'internal', 'unknown'].includes(code)
    const unresolved = uncertain || (previous !== null && code !== 'insufficient-tokens')
    saveStoragePurchase(key, unresolved ? purchase : null)
    setPending(unresolved ? purchase : null)
    if (code === 'storage-price-changed' || code === 'storage-price-unavailable' || code === 'insufficient-tokens') onRefresh()
    if (uncertain) setError(t('community.storagePurchase.unconfirmed'))
    else if (code === 'insufficient-tokens') setError(t('community.storagePurchase.insufficient'))
    else if (code === 'storage-price-changed') setError(t('community.storagePurchase.priceChanged'))
    else if (code === 'storage-price-unavailable') setError(t('community.storagePurchase.priceUnavailable'))
    else if (code === 'storage-purchase-unavailable') setError(t('community.storagePurchase.unavailable'))
    else if (code === 'storage-account-changed') setError(t('community.storagePurchase.accountChanged'))
    else setError(result.error?.message ?? t('community.error.unknown'))
  }

  return (
    <dialog
      ref={(node) => { if (node && !node.open) node.showModal() }}
      aria-labelledby={titleId}
      className="cf-card cf-dialog-card"
      onCancel={(event) => {
        event.preventDefault()
        if (!inFlight.current) onClose()
      }}
      style={{
        ...S.card, width: 'min(420px, 92vw)', maxHeight: '90vh', overflowY: 'auto', padding: 0,
        color: 'var(--dsw-alias-label-primary)',
      }}
    >
      <div id={titleId} className="workbench-card-heading" style={S.cardHead}>{t('community.storagePurchase.title')}</div>
      <div style={S.cardBody}>
        {receipt ? (
          <div role="status">
            {t('community.storagePurchase.receipt', {
              gb: receipt.purchasedGb, total: formatBytes(receipt.capacityBytes), cost: receipt.cost,
            })}
          </div>
        ) : (
          <>
            <div style={S.hint}>{account.email}</div>
            <label style={S.inlineRow}>
              {t('community.storagePurchase.amount')}
              <input
                type="number"
                min={1}
                max={10_000}
                step={1}
                value={amount}
                disabled={submitting || pending !== null}
                onChange={(event) => { setAmount(event.currentTarget.value); setError(null) }}
                className="cf-input"
                style={{ ...S.compactInput, width: 96, flex: '0 0 auto' }}
              />
            </label>
            {cost !== null && storage && !pending ? (
              <div style={S.hint} aria-live="polite">
                {t('community.storagePurchase.quote', { total: formatBytes(storage.capacityBytes + extraBytes), cost })}
                {balance === null ? '' : ` · ${t('community.storagePurchase.balance', { balance })}`}
              </div>
            ) : null}
            {cost !== null && pending && !expired ? (
              <div style={S.hint}>{t('community.storagePurchase.retryCost', { cost })}</div>
            ) : null}
            {bytesPerToken <= 0 && !error ? (
              <div style={S.hint}>{t('community.storagePurchase.priceUnavailable')}</div>
            ) : null}
            {expired || error || pending || insufficient ? (
              <div role="alert" style={{ color: 'var(--dsw-alias-state-error-primary)' }}>
                {expired ? t('community.storagePurchase.retryExpired')
                  : error ?? t(pending ? 'community.storagePurchase.unconfirmed' : 'community.storagePurchase.insufficient')}
              </div>
            ) : null}
          </>
        )}
        <div className="cf-footer" style={S.footer}>
          <button type="button" className="cf-btn-ghost" style={S.ghostBtn} disabled={submitting} onClick={onClose}>
            {t(receipt ? 'community.action.close' : 'community.action.cancel')}
          </button>
          {expired ? (
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={() => {
              saveStoragePurchase(key, null)
              setPending(null)
              setAmount('')
              setError(null)
              onRefresh()
            }}>
              {t('community.storagePurchase.startNew')}
            </button>
          ) : !receipt && (
            <button type="button" className="cf-btn-primary" style={{ ...S.primaryBtn, opacity: canSubmit ? 1 : 0.55 }}
              disabled={!canSubmit} onClick={() => void submit()}>
              {t(submitting ? 'community.storagePurchase.buying'
                : pending ? 'community.storagePurchase.retry' : 'community.storagePurchase.confirm')}
            </button>
          )}
        </div>
      </div>
    </dialog>
  )
}

export function TokenDialog({
  t,
  tokens,
  requests,
  loading,
  amount,
  reason,
  submitting,
  error,
  receipt,
  onAmount,
  onReason,
  onApply,
  onRefresh,
  onClose,
}: {
  t: Translate
  tokens: {
    available: number
    frozen: number
    total: number
    grant: number | null
    funded: number | null
  } | null
  requests: HostRechargeRequest[] | null
  loading: boolean
  amount: string
  reason: string
  submitting: boolean
  error: string | null
  receipt: string | null
  onAmount: (v: string) => void
  onReason: (v: string) => void
  onApply: () => void
  onRefresh: () => void
  onClose: () => void
}): JSX.Element {
  const pending = (requests ?? []).find((r) => r.status === 'PENDING') ?? null
  const parsed = Number(amount)
  const amountValid = Number.isInteger(parsed) && parsed > 0
  const canApply = !pending && amountValid && !submitting && !loading
  const pools = tokens !== null && tokens.funded !== null && tokens.grant !== null

  return (
    <div className="cf-overlay" style={S.overlay} role="dialog" aria-modal="true">
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(500px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.token.dialogTitle')}
          <span style={{ flex: '1 1 auto' }} />
          <RefreshIconButton t={t} busy={loading} onClick={onRefresh} />
        </div>
        <div style={{ ...S.cardBody, gap: 12 }}>
          {tokens ? (
            <div className="cf-token-layout" style={{ display: 'flex', alignItems: 'flex-start', gap: 16 }}>
              <div style={{ flex: '0 0 auto', display: 'flex', alignItems: 'center', gap: 12 }}>
                <TokenDonut
                  funded={tokens.funded}
                  grant={tokens.grant}
                  frozen={tokens.frozen}
                  total={tokens.total}
                  size={92}
                />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {pools ? (
                    <>
                      <TokenLegendRow
                        color="var(--dsw-alias-state-business-primary)"
                        label={t('community.token.funded')}
                        value={String(tokens.funded)}
                        hint={t('community.token.fundedHint')}
                      />
                      <TokenLegendRow
                        color="var(--cf-token-grant-arc, var(--dsw-alias-state-business-tertiary))"
                        label={t('community.token.grant')}
                        value={String(tokens.grant)}
                        hint={t('community.token.grantHint')}
                      />
                    </>
                  ) : (
                    <TokenLegendRow
                      color="var(--dsw-alias-state-business-primary)"
                      label={t('community.token.available')}
                      value={String(tokens.available)}
                    />
                  )}
                  {tokens.frozen > 0 ? (
                    <TokenLegendRow
                      color="var(--dsw-alias-label-secondary)"
                      label={t('community.token.frozen')}
                      value={String(tokens.frozen)}
                    />
                  ) : null}
                  <TokenLegendRow
                    color="var(--dsw-alias-border-l2)"
                    label={t('community.token.total')}
                    value={String(tokens.total)}
                  />
                </div>
              </div>
              <div style={{ flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={S.hint}>{t('community.token.renewHint')}</div>
                {pending ? (
                  <div style={{ ...S.hint, color: 'var(--dsw-alias-state-business-primary)' }}>
                    {t('community.token.pendingLine', { amount: pending.amount })}
                  </div>
                ) : (
                  <>
                    <div style={S.inlineRow}>
                      <span style={S.label}>{t('community.token.amountLabel')}</span>
                      <input
                        className="cf-input"
                        style={S.compactInput}
                        type="text"
                        inputMode="numeric"
                        spellCheck={false}
                        autoComplete="off"
                        value={amount}
                        placeholder={t('community.token.amountPlaceholder')}
                        onChange={(e) => onAmount(e.target.value)}
                      />
                    </div>
                    <div style={S.inlineRow}>
                      <span style={S.label}>{t('community.token.reasonLabel')}</span>
                      <input
                        className="cf-input"
                        style={S.compactInput}
                        type="text"
                        spellCheck={false}
                        autoComplete="off"
                        maxLength={500}
                        value={reason}
                        placeholder={t('community.token.reasonPlaceholder')}
                        onChange={(e) => onReason(e.target.value)}
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div style={S.hint}>{t('community.briefConfirm.balanceUnknown')}</div>
          )}

          {error ? (
            <div style={{ fontSize: 'var(--cf-type-label, 12px)', lineHeight: 1.6, color: 'var(--dsw-alias-state-error-primary)' }}>
              {error}
            </div>
          ) : null}
          {receipt ? (
            <div style={{ fontSize: 'var(--cf-type-label, 12px)', lineHeight: 1.6, color: 'var(--dsw-alias-state-success-primary)' }}>
              {receipt}
            </div>
          ) : null}

          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onClose}>
              {t('community.token.close')}
            </button>
            {!pending ? (
              <button
                type="button"
                className="cf-btn-primary"
                style={{ ...S.primaryBtn, opacity: canApply ? 1 : 0.55 }}
                disabled={!canApply}
                onClick={onApply}
              >
                {submitting ? t('community.token.applying') : t('community.token.apply')}
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

function ProposeDialog({
  t,
  title,
  fee,
  feeLoading,
  busy,
  error,
  onCancel,
  onSubmit,
  onTermsChange,
  variant = 'mentor',
}: {
  t: Translate
  title: string
  fee: HostFeeSuggestion | null
  feeLoading: boolean
  busy: boolean
  error: string | null
  onCancel: () => void
  onSubmit: (input: {
    totalFee: number
    depositAmount: number
    successPaymentAmount: number
    successCondition: { type: string; jcrLevel?: number; ccfLevel?: string }
  }) => void
  onTermsChange: (terms: { condition: string; level: PaperLevel | null }) => void
  variant?: 'mentor' | 'researcher'
}): JSX.Element {
  const [total, setTotal] = React.useState(String(fee?.suggestedFee ?? 100))
  const [condition, setCondition] = React.useState<string>(PROPOSE_DEFAULT_CONDITION)
  const [levelKey, setLevelKey] = React.useState<string>('')
  const level = decodeLevel(levelKey)
  const paper = isPaperCondition(condition)
  const levelText = paperLevelText(level)

  const ratio = fee && fee.suggestedFee > 0 ? fee.suggestedDeposit / fee.suggestedFee : DEFAULT_DEPOSIT_RATIO

  const touched = React.useRef(false)
  React.useEffect(() => {
    if (!fee || touched.current) return
    setTotal(String(fee.suggestedFee))
  }, [fee])

  const totalNum = Number.parseInt(total, 10)
  const valid = Number.isInteger(totalNum) && totalNum > 0 && (!paper || level !== null)
  const deposit = valid ? Math.max(1, Math.round(totalNum * ratio)) : 0
  const success = valid ? totalNum - deposit : 0

  const input = S.compactInput

  return (
    <div
      className="cf-overlay"
      style={S.overlay}
      role="dialog"
      aria-modal="true"
    >
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(420px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t(variant === 'researcher' ? 'community.mentor.bidTitle' : 'community.mentor.proposeTitle')}
          <span style={{ flex: '1 1 auto' }} />
          {levelText ? <Badge tone="neutral">{t(levelText.key, levelText.params)}</Badge> : null}
          <Badge tone="neutral">{t('community.mentor.proposeFree')}</Badge>
        </div>
        <div style={{ ...S.cardBody, gap: 10 }}>
          <div style={S.listTitle}>{title}</div>

          <div style={S.inlineRow}>
            <span style={S.label}>{t('community.mentor.conditionLabel')}</span>
            <select
              className="cf-select"
              style={input}
              value={condition}
              onChange={(e) => {
                setCondition(e.target.value)
                setLevelKey('')
                onTermsChange({ condition: e.target.value, level: null })
              }}
            >
              {Object.keys(SUCCESS_CONDITION_KEYS).map((type) => (
                <option key={type} value={type}>
                  {enumText(t, SUCCESS_CONDITION_KEYS, type)}
                </option>
              ))}
            </select>
          </div>

          {paper ? (
            <div style={S.inlineRow}>
              <span style={S.label}>{t('community.mentor.levelLabel')}</span>
              <select
                className="cf-select"
                style={input}
                value={levelKey}
                onChange={(e) => {
                  setLevelKey(e.target.value)
                  onTermsChange({ condition, level: decodeLevel(e.target.value) })
                }}
              >
                <option value="">{t('community.mentor.levelNone')}</option>
                {(['JCR', 'CCF'] as PaperLevelSystem[]).map((system) => (
                  <optgroup key={system} label={t(`community.mentor.levelSystem.${system}`)}>
                    {levelOptions(system).map((lv) => {
                      const key = `${system}:${String(lv)}`
                      const text = paperLevelText({ system, level: lv })
                      return (
                        <option key={key} value={key}>
                          {text ? t(text.key, text.params) : key}
                        </option>
                      )
                    })}
                  </optgroup>
                ))}
              </select>
            </div>
          ) : null}

          <div style={S.inlineRow}>
            <span style={S.label}>{t('community.mentor.feeTotal')}</span>
            <input
              className="cf-input"
              style={input}
              value={total}
              inputMode="numeric"
              autoFocus
              onChange={(e) => {
                touched.current = true
                setTotal(e.target.value)
              }}
            />
          </div>
          <div style={S.hint}>
            {paper && !level
              ? t('community.mentor.levelRequired')
              : valid
                ? t(
                    variant === 'researcher' ? 'community.mentor.bidNote' : 'community.mentor.feeNote',
                    { percent: Math.round(ratio * 100), deposit, success },
                  )
                : t('community.mentor.feeInvalid')}
          </div>

          {error ? (
            <div style={{ ...S.hint, color: 'var(--dsw-alias-state-error-primary)' }}>{error}</div>
          ) : null}

          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancel}>
              {t('community.action.cancel')}
            </button>
            <button
              type="button"
              className="cf-btn-primary"
              style={{ ...S.primaryBtn, opacity: valid && !busy && !feeLoading ? 1 : 0.55 }}
              disabled={!valid || busy || feeLoading}
              onClick={() =>
                onSubmit({
                  totalFee: totalNum,
                  depositAmount: deposit,
                  successPaymentAmount: success,
                  successCondition: {
                    type: condition,
                    ...levelQuery(level),
                  },
                })
              }
            >
              {busy || feeLoading
                ? t('community.action.loading')
                : t(variant === 'researcher' ? 'community.action.bid' : 'community.action.propose')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function PartyProfileDialog({
  t,
  party,
  isMentor,
  status,
  onClose,
}: {
  t: Translate
  party: HostProposalParty
  isMentor: boolean
  status: HostProposalStatus
  onClose: () => void
}): JSX.Element {
  const profile = party.profile
  const title = t(isMentor ? 'community.mentor.profileTitle' : 'community.mentor.profileTitleResearcher')
  const affiliation = [profile?.institution, profile?.department].filter(Boolean).join(' · ')
  const line = (label: string, value: string | null | undefined): JSX.Element | null =>
    value ? (
      <div style={{ display: 'flex', gap: 8 }}>
        <span style={{ ...S.label, flex: '0 0 64px' }}>{label}</span>
        <span style={{ ...S.hint, flex: '1 1 auto', minWidth: 0 }}>{value}</span>
      </div>
    ) : null

  return (
    <div className="cf-overlay" style={S.overlay} role="dialog" aria-modal="true" aria-label={title}>
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(440px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {title}
          <span style={{ flex: '1 1 auto' }} />
          <Badge tone={proposalTone(status)}>{enumText(t, PROPOSAL_STATUS_KEYS, status)}</Badge>
        </div>
        <div style={{ ...S.cardBody, gap: 10 }}>
          <div style={S.listTitle}>{party.displayName || t('community.mentor.unknownParty')}</div>
          {affiliation ? <div style={S.hint}>{affiliation}</div> : null}
          {profile ? (
            <>
              {line(t('community.mentor.profileBio'), profile.bio)}
              {line(t('community.mentor.profileFields'), profile.researchFields.join(' · '))}
              {line(t('community.mentor.profileInterests'), profile.researchInterests.join(' · '))}
              {line(t('community.mentor.profileExpertise'), profile.researchExpertise.join(' · '))}
            </>
          ) : (
            <div style={S.hint}>
              {profile === undefined
                ? t(isMentor ? 'community.mentor.profileUnavailable' : 'community.mentor.profileUnavailableResearcher')
                : t(isMentor ? 'community.mentor.profileEmpty' : 'community.mentor.profileEmptyResearcher')}
            </div>
          )}
          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onClose}>
              {t('community.action.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function stripSlash(url: string): string {
  return url.replace(/\/+$/, '')
}

function downloadPrefix(p: HostProposal): string {
  const owner = p.direction === 'SEEK_STUDENT' ? p.mentor : p.researcher
  const parts = [owner?.displayName, proposalWorkLabel(p)].filter((s) => s?.trim())
  return parts.join('-')
}

function mergeStateOf(
  status: HostDownloadTarget['status'] | undefined,
): 'new' | 'same' | 'other' | 'unknown' | 'unverifiable' {
  switch (status) {
    case 'same':
      return 'same'
    case 'other':
      return 'other'
    case 'unknown':
      return 'unknown'
    case 'new':
    case 'missing':
      return 'new'
    default:
      return 'unverifiable'
  }
}

function chosenTargetLayout(
  status: HostDownloadTarget['status'] | undefined,
  researchRoot: string,
  workspace: string,
): 'nested' | 'legacy' | null {
  if (status === 'new') return null
  return researchRoot.replace(/\/+$/, '') === workspace.replace(/\/+$/, '') ? 'legacy' : 'nested'
}

function statusBadge(
  t: Translate,
  target: HostDownloadTarget,
): { label: string; hint: string; tone: 'neutral' | 'brand' | 'success' | 'warn' | 'error' } {
  switch (target.status) {
    case 'same':
      return {
        label: t('community.exchange.ws.same'),
        hint: t('community.exchange.ws.sameHint'),
        tone: 'success',
      }
    case 'other':
      return {
        label: t('community.exchange.ws.other'),
        hint: t('community.exchange.ws.otherHint'),
        tone: 'error',
      }
    case 'missing':
      return {
        label: t('community.exchange.ws.missing'),
        hint: t('community.exchange.ws.missingHint'),
        tone: 'warn',
      }
    case 'unknown':
      return {
        label: t('community.exchange.ws.unknown'),
        hint: target.identityConflict
          ? t('community.exchange.ws.conflictHint')
          : t('community.exchange.ws.unknownHint'),
        tone: 'warn',
      }
    case 'unverifiable':
      return {
        label: t('community.exchange.ws.unverifiable'),
        hint: t('community.exchange.ws.unverifiableHint'),
        tone: 'warn',
      }
    default:
      return {
        label: t('community.exchange.ws.new'),
        hint: t('community.exchange.ws.newHint'),
        tone: 'neutral',
      }
  }
}

function downloadWarning(
  t: Translate,
  target: HostDownloadTarget,
): { text: string; tone: 'warn' | 'error' } | null {
  switch (target.status) {
    case 'other':
      return { text: t('community.exchange.ws.otherWarn'), tone: 'error' }
    case 'unknown':
      return {
        text: target.identityConflict
          ? t('community.exchange.ws.conflictWarn')
          : t('community.exchange.ws.unknownWarn'),
        tone: 'warn',
      }
    case 'unverifiable':
      return { text: t('community.exchange.ws.unverifiableWarn'), tone: 'warn' }
    case 'missing':
      return { text: t('community.exchange.ws.missingWarn'), tone: 'warn' }
    default:
      return null
  }
}

export function DownloadDialog({
  t,
  proposal,
  fileName,
  workspaces,
  workspacesAvailable,
  workspacesReason,
  selection,
  files,
  bytes,
  busy,
  received,
  totalBytes,
  phase,
  onCancel,
  notice,
  targets,
  currentWorkspaceId,
  pickingFolder,
  onBrowse,
  done,
  onSelect,
  onDownload,
  onClose,
  onFill,
  onCopy,
  onRequest,
}: {
  t: Translate
  proposal: HostProposal
  fileName: string
  workspaces: Array<{ id: string; title: string; path: string }> | null
  workspacesAvailable: boolean
  workspacesReason: string | null
  selection: string
  files: number | null
  bytes: number | null
  busy: boolean
  received: number | null
  totalBytes?: number | null
  phase?: string
  onCancel?: (() => void) | undefined
  notice: { tone: 'success' | 'error'; text: string } | null
  targets: HostDownloadTarget[] | null
  currentWorkspaceId: string | null
  pickingFolder?: boolean
  onBrowse?: (() => void) | undefined
  done: {
    phase: 'ready'
    dir: string
    name: string
    plan: string
    prompt: string
    canFill: boolean
    filled: boolean
    fillHint: string | null
  } | null
  onSelect: (id: string) => void
  onDownload: () => void
  onClose: () => void
  onFill: () => void
  onCopy: () => void
  onRequest?: (() => void) | undefined
}): JSX.Element {
  const targetOf = (id: string): HostDownloadTarget | undefined => targets?.find((x) => x.id === id)
  const chosen = workspaces?.find((w) => w.id === selection)
  const chosenTarget = chosen ? targetOf(chosen.id) : undefined
  const chosenBadge = chosenTarget ? statusBadge(t, chosenTarget) : null
  const warning = chosenTarget ? downloadWarning(t, chosenTarget) : null
  const dest = chosen ? `${chosen.path}/${fileName}` : ''
  const ready = Boolean(chosen) && files !== null && files > 0 && !busy && !pickingFolder
  const isMatch = (id: string) => targetOf(id)?.status === 'same'
  const matching = (workspaces ?? []).filter((w) => isMatch(w.id))
  const other = (workspaces ?? []).filter((w) => !isMatch(w.id))
  const workspaceSelect = (options: NonNullable<typeof workspaces>, label: string) => (
    <label style={S.field}>
      <span style={S.label}>{label}</span>
      <select
        className="cf-select"
        style={{ ...S.select, minWidth: 0, boxSizing: 'border-box', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
        title={options.find((w) => w.id === selection)?.title}
        value={options.some((w) => w.id === selection) ? selection : ''}
        disabled={busy || Boolean(pickingFolder)}
        onChange={(e) => onSelect(e.target.value)}
      >
        <option value="" disabled>{t('community.exchange.chooseDestination')}</option>
        {options.map((w) => {
          const target = targetOf(w.id)
          const marks = [
            currentWorkspaceId === w.id ? t('community.exchange.ws.current') : '',
            target && target.status !== 'same' ? statusBadge(t, target).label : '',
          ].filter(Boolean)
          return (
            <option key={w.id} value={w.id}>
              {marks.length > 0 ? `${w.title}（${marks.join(' · ')}）` : w.title}
            </option>
          )
        })}
      </select>
    </label>
  )
  const pct = busy && totalBytes && totalBytes > 0 && received !== null
    ? Math.min(100, Math.round((received / totalBytes) * 100))
    : null
  return (
    <div className="cf-overlay" style={S.overlay} role="dialog" aria-modal="true">
      <div className="cf-card cf-dialog-card" style={{ ...S.card, width: 'min(520px, 94vw)', background: 'var(--dsw-alias-bg-layer-1)' }}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.exchange.downloadTitle')}
          <span style={{ flex: '1 1 auto' }} />
          {files === null ? null : (
            <Badge tone="neutral">{t('community.exchange.sizeBadge', { files, size: formatBytes(bytes ?? 0) })}</Badge>
          )}
        </div>
        <div style={{ ...S.cardBody, gap: 10 }}>
          <div style={S.listTitle}>
            {proposalWorkLabel(proposal) ?? t('community.mentor.untitledProject')}
          </div>
          <div style={S.hint}>{t('community.exchange.zipOnly')}</div>

          {files === 0 ? <div style={S.hint}>{t('community.exchange.noSourceFiles')}</div> : null}
          {!onBrowse && !workspacesAvailable ? (
            <div style={S.hint}>{workspacesReason ?? t('community.exchange.noWorkspaces')}</div>
          ) : workspaces === null ? (
            <div style={S.hint}>{t('community.action.loading')}</div>
          ) : workspaces.length === 0 && !onBrowse ? (
            <div style={S.hint}>{t('community.exchange.noWorkspaces')}</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {matching.length === 0 && !chosen && (
                <div style={{
                  ...S.hint,
                  color: 'var(--dsw-alias-state-warn-primary)',
                  background: 'var(--dsw-alias-state-warn-tertiary)',
                  borderInlineStart: '3px solid currentColor',
                  borderRadius: 6,
                  padding: '8px 10px',
                  fontWeight: 600,
                }}>
                  {t('community.exchange.noMatchingDestination')}
                </div>
              )}
              {(matching.length > 0 || onBrowse) && (
                <div style={{ ...S.inlineRow, alignItems: 'flex-end' }}>
                  {matching.length > 0 && workspaceSelect(matching, t('community.exchange.matchingDestinations'))}
                  {onBrowse && (
                    <button type="button" className="cf-btn-ghost" style={S.ghostBtn} disabled={busy || pickingFolder} onClick={onBrowse}>
                      {t('community.exchange.otherDestinations')}
                    </button>
                  )}
                </div>
              )}
              {onBrowse && pickingFolder ? <div role="status" style={S.hint}>{t('community.exchange.pickingFolder')}</div> : null}
              {!onBrowse && other.length > 0 ? (
                <details className="cf-details">
                  <summary style={{ ...S.label, cursor: 'pointer', marginBottom: 5 }}>
                    {t('community.exchange.otherDestinations')}
                  </summary>
                  {workspaceSelect(other, t('community.exchange.workspaceLabel'))}
                </details>
              ) : null}
              {chosen ? (
                <div style={{ ...S.hint, wordBreak: 'break-all' }}>{chosen.path}</div>
              ) : null}
              {chosenBadge ? (
                <div style={S.hint}>
                  <Badge tone={chosenBadge.tone}>{chosenBadge.label}</Badge> {chosenBadge.hint}
                </div>
              ) : null}
            </div>
          )}

          {done ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
              <div style={S.listTitle}>{t('community.merge.title')}</div>
              <div style={S.hint}>{t('community.exchange.downloadDone', { dir: done.dir, name: done.name })}</div>
              <div style={S.hint}>{done.plan}</div>
              <div style={S.hint}>{t('community.merge.hint')}</div>
              {done.canFill && !done.filled ? <div style={S.hint}>{t('community.merge.fillHint')}</div> : null}
              {done.filled ? (
                <div style={S.hint}>{t('community.merge.filled')}</div>
              ) : done.fillHint ? (
                <div style={S.hint}>{done.fillHint}</div>
              ) : null}
            </div>
          ) : null}

          {!(done && done.phase === 'ready') && dest ? (
            <div style={{ ...S.hint, wordBreak: 'break-all' }}>
              {t('community.exchange.destHint', { dest })}
            </div>
          ) : null}
          {!(done && done.phase === 'ready') && warning ? (
            <div
              style={{
                ...S.hint,
                color:
                  warning.tone === 'error'
                    ? 'var(--dsw-alias-state-error-primary)'
                    : 'var(--dsw-alias-state-warn-primary)',
              }}
            >
              {warning.text}
            </div>
          ) : null}
          {busy ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={S.hint}>
                {phase && phase !== 'downloading'
                  ? t(`community.download.${phase}`)
                  : t('community.download.received', { done: formatBytes(received ?? 0) })}
                {pct === null ? null : ` · ${pct}%`}
              </div>
              <div
                style={{
                  height: 4,
                  borderRadius: 2,
                  background: 'var(--dsw-alias-border-l1)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${pct ?? 0}%`,
                    background: 'var(--dsw-alias-brand-primary, #4a43ea)',
                    transition: 'width 400ms linear',
                  }}
                />
              </div>
            </div>
          ) : null}
          {notice ? (
            <div
              style={{
                ...S.hint,
                color:
                  notice.tone === 'success'
                    ? 'var(--dsw-alias-label-secondary)'
                    : 'var(--dsw-alias-state-error-primary)',
              }}
            >
              {notice.text}
            </div>
          ) : null}
          <div className="cf-footer" style={S.footer}>
            <span style={{ flex: '1 1 auto' }} />
            {busy && onCancel ? <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancel} disabled={phase === 'cancelling' || phase === 'finalizing'}>{t('community.download.cancel')}</button> : null}
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onClose}>
              {t(busy && onCancel && phase !== 'checking' && phase !== 'reconnecting' ? 'community.download.close' : 'community.action.close')}
            </button>
            {done ? (
              <>
                <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCopy}>
                  {t('community.merge.copy')}
                </button>
                {onRequest && done.phase === 'ready' && !busy ? <button type="button" className="cf-btn-primary" style={S.primaryBtn} onClick={onRequest}>{t('community.merge.prepare')}</button> : null}
                {done.canFill && !done.filled ? (
                  <button type="button" className="cf-btn-primary" style={S.primaryBtn} onClick={onFill}>
                    {t('community.merge.fill')}
                  </button>
                ) : null}
              </>
            ) : (
              <button
                type="button"
                className="cf-btn-primary"
                style={{ ...S.primaryBtn, opacity: ready ? 1 : 0.55 }}
                disabled={!ready}
                onClick={onDownload}
              >
                {busy ? t('community.exchange.downloadingBtn') : t('community.action.download')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function UploadDialog({
  t,
  proposal,
  workspaces,
  workspacesAvailable,
  workspacesReason,
  workspaceId,
  currentWorkspaceId,
  plan,
  planLoading,
  selection,
  expanded,
  busy,
  progress,
  notice,
  onSelectWorkspace,
  onToggleFiles,
  onToggleExpand,
  onUpload,
  onCancelUpload,
  onClose,
}: {
  t: Translate
  proposal: HostProposal
  workspaces: HostUploadWorkspace[] | null
  workspacesAvailable: boolean
  workspacesReason: string | null
  workspaceId: string
  currentWorkspaceId: string | null
  plan: HostMentorUploadPlan | null
  planLoading: boolean
  selection: ReadonlySet<string>
  expanded: ReadonlySet<string>
  busy: boolean
  progress: HostUploadProgress | null
  notice: { tone: 'success' | 'error'; text: string } | null
  onSelectWorkspace: (id: string) => void
  onToggleFiles: (relPaths: string[], next: boolean) => void
  onToggleExpand: (categoryId: string) => void
  onUpload: () => void
  onCancelUpload?: (() => void) | undefined
  onClose: () => void
}): JSX.Element {
  const chosen = workspaces?.find((w) => w.id === workspaceId) ?? null
  const selectable = (plan?.plan.categories ?? [])
    .filter((c) => c.decision !== 'excluded')
    .flatMap((c) => c.files.filter((f) => !f.relPath.endsWith('/')))
  const selected = selectable.filter((f) => selection.has(f.relPath))
  const selectedBytes = selected.reduce((n, f) => n + f.size, 0)
  const limits = plan?.plan.limits ?? null
  const batches = limits ? Math.max(1, Math.ceil(selected.length / limits.maxFilesPerRequest)) : 1
  const oversize = limits ? selected.filter((f) => f.size > limits.maxFileBytes) : []
  const ready = Boolean(chosen && plan?.workspaceId === chosen.id) && selected.length > 0 && !busy && !planLoading
  const pct =
    busy && progress && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.sentBytes / progress.totalBytes) * 100))
      : null
  return (
    <div className="cf-overlay" style={S.overlay} role="dialog" aria-modal="true">
      <div
        className="cf-card cf-dialog-card"
        style={{
          ...S.card,
          width: 'min(760px, 96vw)',
          maxHeight: '88vh',
          overflow: 'auto',
          background: 'var(--dsw-alias-bg-layer-1)',
        }}
      >
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('community.exchange.uploadTitle')}
          <span style={{ flex: '1 1 auto' }} />
          <Badge tone="neutral">{t('community.mentor.status.ACCEPTED')}</Badge>
        </div>
        <div style={{ ...S.cardBody, gap: 11 }}>
          <div style={S.listTitle}>
            {proposalWorkLabel(proposal) ?? t('community.mentor.untitledProject')}
          </div>

          {!workspacesAvailable ? (
            <div style={S.hint}>{workspacesReason ?? t('community.exchange.noWorkspaces')}</div>
          ) : workspaces === null ? (
            <div style={S.hint}>{t('community.action.loading')}</div>
          ) : workspaces.length === 0 ? (
            <div style={S.hint}>{t('community.exchange.noUploadWorkspaces')}</div>
          ) : (
            <div style={S.inlineRow}>
              <span style={S.label} aria-hidden="true">{t('community.exchange.workspaceLabel')}</span>
              <select
                aria-label={t('community.exchange.workspaceLabel')}
                className="cf-select"
                style={{ ...S.compactInput, flex: '1 1 auto' }}
                value={workspaceId}
                disabled={busy}
                onChange={(e) => onSelectWorkspace(e.target.value)}
              >
                <option value="" disabled>{t('community.exchange.workspacePlaceholder')}</option>
                {workspaces.map((w) => {
                  const marks = [
                    currentWorkspaceId === w.id ? t('community.exchange.ws.current') : '',
                    w.matchesProject ? t('community.exchange.ws.same') : '',
                  ].filter(Boolean)
                  return (
                    <option key={w.id} value={w.id}>
                      {marks.length > 0 ? `${w.title}（${marks.join(' · ')}）` : w.title}
                    </option>
                  )
                })}
              </select>
            </div>
          )}
          {chosen ? (
            <div style={{ ...S.hint, wordBreak: 'break-all' }}>
              {t('community.exchange.fromHint', { root: chosen.root })}
            </div>
          ) : null}

          {planLoading ? (
            <div style={S.hint}>{t('community.action.loading')}</div>
          ) : plan === null ? (
            <div style={S.hint}>{t('community.exchange.selectWorkspaceFirst')}</div>
          ) : selectable.length === 0 ? (
            <div style={S.hint}>{t('community.exchange.noUploadFiles')}</div>
          ) : (
            <UploadCategoryList
              t={t}
              categories={plan.plan.categories}
              maxFileBytes={plan.plan.limits.maxFileBytes}
              selection={selection}
              expanded={expanded}
              onToggleFiles={onToggleFiles}
              onToggleExpand={onToggleExpand}
            />
          )}
          {plan && plan.plan.totals.excludedFiles > 0 ? (
            <div style={S.hint}>
              {t('community.exchange.skippedMachine', { count: plan.plan.totals.excludedFiles })}
            </div>
          ) : null}

          {oversize.length > 0 ? (
            <div style={{ fontSize: 11.5, color: 'var(--dsw-alias-state-warn-primary)', lineHeight: 1.6 }}>
              {t('community.exchange.oversizeWarning', { count: oversize.length })}
            </div>
          ) : null}

          <TransferProgress t={t} busy={busy} progress={progress} />

          {notice ? (
            <div
              style={{
                ...S.hint,
                color:
                  notice.tone === 'success'
                    ? 'var(--dsw-alias-label-secondary)'
                    : 'var(--dsw-alias-state-error-primary)',
              }}
            >
              {notice.text}
            </div>
          ) : null}

          <div className="cf-footer" style={S.footer}>
            <span style={{ ...S.hint, marginRight: 'auto' }}>
              {plan
                ? t('community.exchange.uploadSummary', {
                    files: selected.length,
                    size: formatBytes(selectedBytes),
                    batches,
                  })
                : ''}
            </span>
            {onCancelUpload ? <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onCancelUpload}>
              {t('community.upload.cancel')}
            </button> : null}
            <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={onClose}>
              {t('community.action.close')}
            </button>
            <button
              type="button"
              className="cf-btn-primary"
              style={{ ...S.primaryBtn, opacity: ready ? 1 : 0.55 }}
              disabled={!ready}
              onClick={onUpload}
            >
              {busy ? t('community.action.loading') : t('community.action.upload')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function RefreshIconButton({
  t,
  busy,
  onClick,
}: {
  t: Translate
  busy: boolean
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      className="cf-btn-icon"
      style={{ ...S.iconBtn, flex: '0 0 auto', opacity: busy ? 0.55 : 1 }}
      disabled={busy}
      title={busy ? t('community.action.loading') : t('community.action.refresh')}
      aria-label={t('community.action.refresh')}
      onClick={onClick}
    >
      ↻
    </button>
  )
}

function DevServerGlyph(): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="1.75" y="2.75" width="12.5" height="8.25" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 11v2.75" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M5.25 13.75h5.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  )
}

function InternetGlyph(): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="6.25" stroke="currentColor" strokeWidth="1.3" />
      <path d="M1.75 8h12.5" stroke="currentColor" strokeWidth="1.3" />
      <ellipse cx="8" cy="8" rx="3.1" ry="6.25" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  )
}

function InviteCodeGlyph(): JSX.Element {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect x="2" y="3.75" width="12" height="8.5" rx="1.2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M9.25 3.75v8.5" stroke="currentColor" strokeWidth="1.3" strokeDasharray="1.5 1.4" />
    </svg>
  )
}

function ServerPresetButton({
  t,
  icon,
  label,
  url,
  result,
  active,
  onPick,
}: {
  t: Translate
  icon: React.ReactNode
  label: string
  url: string
  result: { state: 'idle' | 'busy' | 'ok' | 'fail'; reason: string | null }
  active: boolean
  onPick: (url: string) => void
}): JSX.Element {
  const status =
    result.state === 'busy'
      ? t('community.server.probing')
      : result.state === 'ok'
        ? t('community.server.probeOk')
        : result.state === 'fail'
          ? t('community.server.probeFail')
          : ''
  const title = [label, status, result.reason ?? '', url].filter((s) => s !== '').join(' · ')
  const skin: React.CSSProperties =
    result.state === 'busy'
      ? { opacity: 0.55 }
      : result.state === 'ok'
        ? S.iconBtnOk
        : result.state === 'fail'
          ? S.iconBtn
          : active
            ? S.iconBtnActive
            : S.iconBtn
  const stateAttr =
    result.state === 'ok' ? 'ok' : result.state === 'idle' && active ? 'active' : undefined
  return (
    <button
      type="button"
      className="cf-btn-icon"
      data-state={stateAttr}
      style={{ ...S.iconBtn, flex: '0 0 auto', ...skin }}
      title={title}
      aria-label={label}
      onClick={() => onPick(url)}
    >
      {icon}
    </button>
  )
}

interface HostEmailNotificationPreferences {
  email_research_updates: boolean
  email_new_work: boolean
}

export function DecisionAssistControl({ checked, disabled, onChange, t }: {
  checked: boolean
  disabled: boolean
  onChange: (enabled: boolean) => void
  t: Translate
}): JSX.Element {
  return (
    <label style={{ ...S.inlineRow, alignItems: 'flex-start', flexWrap: 'nowrap' }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(event) => onChange(event.currentTarget.checked)} />
      <span>
        <span style={S.label}>{t('community.decisionAssist.title')}</span>
        <span style={{ ...S.hint, display: 'block' }}>{t('community.decisionAssist.description')}</span>
      </span>
    </label>
  )
}

function EmailNotificationSettings({ accountId, canMentor, post, t }: {
  accountId: string
  canMentor: boolean
  post: (endpoint: string, payload: unknown) => Promise<RpcResult>
  t: Translate
}) {
  const [preferences, setPreferences] = React.useState<HostEmailNotificationPreferences | null>(null)
  const [error, setError] = React.useState<RpcResult['error']>()
  const [busy, setBusy] = React.useState(true)
  const [reload, setReload] = React.useState(0)

  React.useEffect(() => {
    let mounted = true
    setBusy(true)
    setError(undefined)
    void post('account/email-notifications', {}).then((res) => {
      if (!mounted) return
      if (res.ok) setPreferences(res.value as HostEmailNotificationPreferences)
      else setError(res.error)
      setBusy(false)
    })
    return () => { mounted = false }
  }, [post, reload])

  async function save(preference: keyof HostEmailNotificationPreferences, enabled: boolean) {
    setBusy(true)
    setError(undefined)
    const res = await post('account/email-notifications/save', { accountId, preference, enabled })
    if (res.ok) setPreferences(res.value as HostEmailNotificationPreferences)
    else setError(res.error)
    setBusy(false)
  }

  const unavailable = error?.code === 'email-notifications-unavailable'
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0 }} disabled={busy || unavailable}>
      <legend style={S.label}>{t('community.emailNotifications.title')}</legend>
      {preferences ? (
        <>
          <label style={S.inlineRow}>
            <input type="checkbox" checked={preferences.email_research_updates}
              onChange={(event) => void save('email_research_updates', event.currentTarget.checked)} />
            {t('community.emailNotifications.researchUpdates')}
          </label>
          {canMentor ? (
            <label style={S.inlineRow}>
              <input type="checkbox" checked={preferences.email_new_work}
                onChange={(event) => void save('email_new_work', event.currentTarget.checked)} />
              {t('community.emailNotifications.newWork')}
            </label>
          ) : null}
        </>
      ) : busy ? <div role="status" style={S.hint}>{t('community.emailNotifications.loading')}</div> : null}
      {error ? (
        <div role="alert" style={S.hint}>
          {unavailable ? t('community.emailNotifications.unavailable') : rpcErrorDetail(t, error)}
          {!preferences && !unavailable ? <RefreshIconButton t={t} busy={busy} onClick={() => setReload((n) => n + 1)} /> : null}
        </div>
      ) : null}
    </fieldset>
  )
}

export interface SessionBridge {
  downloadTasks?: boolean
  pickDownloadFolder?: boolean
  uploadTasks?: boolean

  prepareSync?: ((text: string) => void) | undefined
  syncCommand?: ((zipPath: string) => string) | undefined
  sessionId: string
  setDraft?: ((text: string) => void) | undefined
  draftEmpty: boolean
}

const COMMUNITY_LIST_CACHE = new Map<string, unknown>()
const communityCacheKey = (server: string, accountId: string | null, kind: string, sessionId = ''): string =>
  JSON.stringify([server, accountId, kind, sessionId])

export function CommunityTab({
  send,
  initial,
  t,
  session,
  view,
}: {
  send: SettingsSend
  initial: HostAccountState | null
  t: Translate
  view?: 'network' | 'user-settings' | 'server-settings'
  session?: SessionBridge | undefined
}): JSX.Element {
  const showResearch = !view || view === 'network'
  const [state, setState] = React.useState<HostAccountState | null>(initial)
  const [phase, setPhase] = React.useState<'loading' | 'ready'>('loading')
  const [busy, setBusy] = React.useState(false)
  const [refreshingBalance, setRefreshingBalance] = React.useState(false)
  const balanceRequest = React.useRef(0)

  const [tokenDialog, setTokenDialog] = React.useState(false)
  const [rechargeRequests, setRechargeRequests] = React.useState<HostRechargeRequest[] | null>(null)
  const [rechargeLoading, setRechargeLoading] = React.useState(false)
  const [rechargeAmount, setRechargeAmount] = React.useState('')
  const [rechargeReason, setRechargeReason] = React.useState('')
  const [rechargeSubmitting, setRechargeSubmitting] = React.useState(false)
  const [rechargeError, setRechargeError] = React.useState<string | null>(null)
  const [rechargeReceipt, setRechargeReceipt] = React.useState<string | null>(null)
  const [failure, setFailure] = React.useState<{ code: string; message: string } | null>(null)

  const [userTab, setUserTab] = React.useState<'account' | 'server'>('account')
  const [userOpen, setUserOpen] = React.useState(false)
  const [usage, setUsage] = React.useState<HostUsage | null>(null)
  const [usagePhase, setUsagePhase] = React.useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle')
  const usageRequest = React.useRef(0)
  const [storagePurchaseScope, setStoragePurchaseScope] = React.useState<string | null>(null)
  const [usageStaleHost, setUsageStaleHost] = React.useState(false)
  const [serverDraft, setServerDraft] = React.useState(initial?.serverUrl ?? '')
  const [serverProbes, setServerProbes] = React.useState<
    Partial<Record<'development' | 'production', { state: 'idle' | 'busy' | 'ok' | 'fail'; reason: string | null }>>
  >({})
  const [apiKey, setApiKey] = React.useState('')
  const [invite, setInvite] = React.useState({ code: '', email: '', displayName: '' })
  const [inviteOpen, setInviteOpen] = React.useState(false)

  const [workTab, setWorkTab] = React.useState<'mine' | 'mentor' | 'joinable' | 'mentorship'>('mine')
  const [mine, setMine] = React.useState<HostLocalWork[] | null>(null)
  const [mineLoading, setMineLoading] = React.useState(false)
  const [mineError, setMineError] = React.useState<{ code: string; message: string } | null>(null)
  const [mineRegistry, setMineRegistry] = React.useState<{ available: boolean; reason?: string } | null>(null)
  const [publishProgress, setPublishProgress] = React.useState<HostUploadProgress | null>(null)
  const [publishing, setPublishing] = React.useState<
    { id: string; direction: HostProjectDirection } | null
  >(null)
  const [publishNotice, setPublishNotice] = React.useState<
    { tone: 'success' | 'error'; code?: string; text: string; missing?: string[] } | null
  >(null)
  const [dialog, setDialog] = React.useState<{
    work: HostLocalWork
    direction: HostProjectDirection
    data: HostUploadPlan
    selection: Set<string>
    remember: boolean
    publishAsNew: boolean
    expanded: Set<string>
    priceMode: 'preset' | 'custom'
    priceTokens: number | null
    priceText: string
  } | null>(null)
  const [dialogLoading, setDialogLoading] = React.useState<
    { id: string; direction: HostProjectDirection } | null
  >(null)
  const [works, setWorks] = React.useState<HostWork[] | null>(null)
  const [worksLoading, setWorksLoading] = React.useState(false)
  const [worksError, setWorksError] = React.useState<{ code: string; message: string } | null>(null)
  const [joinable, setJoinable] = React.useState<HostWork[] | null>(null)
  const [joinableLoading, setJoinableLoading] = React.useState(false)
  const [joinableError, setJoinableError] = React.useState<{ code: string; message: string } | null>(null)
  const [open, setOpen] = React.useState<{ projectId: string; kind: 'summary' | 'brief' } | null>(null)
  const [detail, setDetail] = React.useState<{ projectId: string; work: HostWork; brief?: HostWorkBrief } | null>(
    null,
  )
  const [detailBusy, setDetailBusy] = React.useState<{ projectId: string; kind: 'summary' | 'brief' } | null>(null)
  const [chargeNotice, setChargeNotice] = React.useState<string | null>(null)
  const [briefConfirm, setBriefConfirm] = React.useState<HostWork | null>(null)
  const [signOutConfirm, setSignOutConfirm] = React.useState(false)
  const [intents, setIntents] = React.useState<Record<string, string>>({})

  const [proposals, setProposals] = React.useState<HostProposal[] | null>(null)
  const [proposalsLoading, setProposalsLoading] = React.useState(false)
  const [proposalsError, setProposalsError] = React.useState<{ code: string; message: string } | null>(null)
  const [mentorNotice, setMentorNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [mentorBusy, setMentorBusy] = React.useState<{ id: string; action: 'accept' | 'reject' } | null>(null)
  const [acceptConfirm, setAcceptConfirm] = React.useState<HostProposal | null>(null)
  const [acceptIntents, setAcceptIntents] = React.useState<Record<string, string>>({})

  const [detailRead, setDetailRead] = React.useState<Set<string>>(new Set())
  const [menuFor, setMenuFor] = React.useState<{
    id: string
    proposal: HostProposal
    x: number
    y: number
  } | null>(null)
  const [exchange, setExchange] = React.useState<{
    proposal: HostProposal
    mode: 'upload'
  } | null>(null)
  const [download, setDownload] = React.useState<{
    proposal: HostProposal
    source: HostFileSource
    revision?: string
    jobId?: string
    intent?: string
    pickingFolder?: boolean
    workspaces: Array<{ id: string; title: string; path: string }> | null
    available: boolean
    reason: string | null
    selection: string
    files: number | null
    bytes: number | null
    fileName: string
    notice: { tone: 'success' | 'error'; text: string } | null
    targets: HostDownloadTarget[] | null
    remoteWorkspaceId: string | null
    currentWorkspaceId: string | null
    done: {
      phase: 'ready'
      dir: string
      name: string
      plan: string
      prompt: string
      canFill: boolean
      filled: boolean
      fillHint: string | null
    } | null
  } | null>(null)
  const [downloadBusy, setDownloadBusy] = React.useState(false)
  const [downloadReceived, setDownloadReceived] = React.useState<number | null>(null)
  const [downloadTotal, setDownloadTotal] = React.useState<number | null>(null)
  const [downloadPhase, setDownloadPhase] = React.useState('checking')
  const [downloadRefresh, setDownloadRefresh] = React.useState(0)
  const downloadStarting = React.useRef<string | null>(null)
  const downloadAttempt = React.useRef<string | undefined>()
  const downloadRequest = React.useRef(0)
  const folderPickerRequest = React.useRef<number | null>(null)
  const uploadSelectionRequest = React.useRef(0)

  const [uploadWorkspaces, setUploadWorkspaces] = React.useState<HostUploadWorkspace[] | null>(null)
  const [uploadRegistry, setUploadRegistry] = React.useState<{ available: boolean; reason: string | null } | null>(
    null,
  )
  const [uploadWorkspaceId, setUploadWorkspaceId] = React.useState('')
  const [uploadCurrentWorkspaceId, setUploadCurrentWorkspaceId] = React.useState<string | null>(null)
  const [uploadPlan, setUploadPlan] = React.useState<HostMentorUploadPlan | null>(null)
  const [uploadPlanLoading, setUploadPlanLoading] = React.useState(false)
  const [uploadSelected, setUploadSelected] = React.useState<Set<string>>(new Set())
  const [uploadExpanded, setUploadExpanded] = React.useState<Set<string>>(new Set())
  const [exchangeBusy, setExchangeBusy] = React.useState(false)
  const [exchangeNotice, setExchangeNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [uploadProgress, setUploadProgress] = React.useState<HostUploadProgress | null>(null)
  const [profileTarget, setProfileTarget] = React.useState<{
    proposal: HostProposal
    view: HostProposalView
    party: HostProposalParty
  } | null>(null)
  const [proposeTarget, setProposeTarget] = React.useState<HostWork | null>(null)
  const [proposeFee, setProposeFee] = React.useState<HostFeeSuggestion | null>(null)
  const [proposeFeeLoading, setProposeFeeLoading] = React.useState(false)
  const feeSeq = React.useRef(0)
  const [proposeBusy, setProposeBusy] = React.useState(false)
  const [proposeError, setProposeError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (state?.serverUrl) setServerDraft(state.serverUrl)
  }, [state?.serverUrl])

  const post = React.useCallback(
    async (
      endpoint: string,
      payload: unknown,
    ): Promise<{
      ok: boolean
      value?: unknown
      error?: { code: string; message: string }
    }> => {
      try {
        const res = await send(endpoint, payload)
        if (!res || res.ok !== true) {
          return {
            ok: false,
            error: { code: res?.error?.code ?? 'unknown', message: res?.error?.message ?? t('community.error.unknown') },
          }
        }
        return { ok: true, value: res.value }
      } catch (e) {
        return {
          ok: false,
          error: {
            code: 'transport',
            message: t('community.error.transport', { detail: e instanceof Error ? e.message : String(e) }),
          },
        }
      }
    },
    [send],
  )

  const call = React.useCallback(
    async (endpoint: string, payload: unknown): Promise<HostAccountState | null> => {
      const res = await post(endpoint, payload)
      if (!res.ok) {
        setFailure(res.error ?? { code: 'unknown', message: t('community.error.unknown') })
        setUserOpen(true)
        return null
      }
      const next = res.value as HostAccountState
      setState(next)
      setFailure(null)
      return next
    },
    [post],
  )

  React.useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const res = await send('account/state', {})
        if (!alive) return
        if (!res || res.ok !== true) {
          setFailure({
            code: res?.error?.code ?? 'unknown',
            message: res?.error?.message ?? t('community.error.readAccount'),
          })
          return
        }
        const current = res.value as HostAccountState
        setState(current)
        if (current.keyConfigured && view !== 'server-settings') await call('account/verify', {})
      } catch (e) {
        if (!alive) return
        setFailure({
          code: 'transport',
          message: t('community.error.readAccountDetail', {
            detail: e instanceof Error ? e.message : String(e),
          }),
        })
      } finally {
        if (alive) setPhase('ready')
      }
    })()
    return () => {
      alive = false
    }
  }, [send, call, view])

  const account = state?.account ?? null
  const configured = state?.keyConfigured ?? false
  const activeServer = state?.serverUrl ?? ''
  const listScope = JSON.stringify([activeServer, account?.id, configured, session?.sessionId])
  const currentListScope = React.useRef(listScope)
  currentListScope.current = listScope
  const accountScope = JSON.stringify([activeServer, account?.id])
  const currentAccountScope = React.useRef(accountScope)
  currentAccountScope.current = accountScope
  const downloadKey = download ? JSON.stringify([listScope, download.proposal.projectId, download.source, download.selection]) : ''
  const downloadKeyRef = React.useRef(downloadKey)
  downloadKeyRef.current = downloadKey

  React.useEffect(() => {
    setDownload(null)
    downloadRequest.current += 1
    setExchange(null)
    uploadSelectionRequest.current += 1
  }, [listScope])
  const canMentor = Boolean(
    account && (account.roles.includes('MENTOR') || account.roles.includes('ADMIN')),
  )
  React.useEffect(() => {
    if (workTab === 'mentor' && !canMentor) setWorkTab('mine')
  }, [workTab, canMentor])
  const fromEnv = state?.keySource === 'env'

  const loadWorks = React.useCallback(async (direction: HostProjectDirection): Promise<void> => {
    const toJoinable = direction === 'SEEK_STUDENT'
    const setLoading = toJoinable ? setJoinableLoading : setWorksLoading
    const setError = toJoinable ? setJoinableError : setWorksError
    const setList = toJoinable ? setJoinable : setWorks
    setLoading(true)
    setError(null)
    setChargeNotice(null)
    setOpen(null)
    setDetail(null)
    const [res, proposalsRes] = await Promise.all([
      post('work/list', { direction }),
      post('mentor/list', {}),
    ])
    if (currentListScope.current !== listScope) return
    setLoading(false)
    if (proposalsRes.ok) {
      const items = (proposalsRes.value as { proposals: HostProposal[] }).proposals ?? []
      setProposals(items)
      COMMUNITY_LIST_CACHE.set(communityCacheKey(activeServer, account?.id ?? null, 'proposals', session?.sessionId), items)
    }
    if (!res.ok) {
      setError(res.error ?? { code: 'unknown', message: t('community.error.readWorkList') })
      setList(null)
      return
    }
    const items = (res.value as { items: HostWork[] }).items ?? []
    setList(items)
    COMMUNITY_LIST_CACHE.set(
      communityCacheKey(activeServer, account?.id ?? null, direction === 'SEEK_STUDENT' ? 'joinable' : 'works'),
      items,
    )
  }, [post, activeServer, account?.id, listScope, session?.sessionId])


  const loadProposals = React.useCallback(async (): Promise<void> => {
    setProposalsLoading(true)
    setProposalsError(null)
    const res = await post('mentor/list', {})
    if (currentListScope.current !== listScope) return
    setProposalsLoading(false)
    if (!res.ok) {
      setProposals(null)
      setProposalsError(
        res.error?.code === 'unknown-endpoint'
          ? { code: 'host-restart', message: t('community.error.hostRestart') }
          : (res.error ?? { code: 'unknown', message: t('community.error.readMentor') }),
      )
      return
    }
    const proposals = (res.value as { proposals: HostProposal[] }).proposals ?? []
    setProposals(proposals)
    COMMUNITY_LIST_CACHE.set(communityCacheKey(activeServer, account?.id ?? null, 'proposals', session?.sessionId), proposals)
  }, [post, activeServer, account?.id, listScope, session?.sessionId])

  const requestAccept = (p: HostProposal): void => {
    setMentorNotice(null)
    setAcceptConfirm(p)
  }

  const confirmAccept = async (): Promise<void> => {
    const target = acceptConfirm
    if (!target) return
    const iPayer = viewOf(target).iAmPayer
    const intentKey = acceptIntents[target.id] ?? crypto.randomUUID()
    setAcceptIntents((prev) => ({ ...prev, [target.id]: intentKey }))
    setMentorBusy({ id: target.id, action: 'accept' })
    const res = await post('mentor/accept', { proposalId: target.id, intentKey })
    setMentorBusy(null)
    setAcceptConfirm(null)
    if (!res.ok) {
      setMentorNotice({
        tone: 'error',
        text:
          res.error?.code === 'insufficient-tokens'
            ? t(
                iPayer
                  ? 'community.mentor.acceptNoTokens'
                  : 'community.mentor.acceptNoTokensOther',
                { deposit: target.depositAmount },
              )
            : (res.error?.message ?? t('community.error.unknown')),
      })
      if (res.error?.code === 'proposal-state') await loadProposals()
      return
    }
    setMentorNotice({
      tone: 'success',
      text: t(
        iPayer ? 'community.mentor.acceptDone' : 'community.mentor.acceptDoneOther',
        { deposit: target.depositAmount },
      ),
    })
    await Promise.all([loadProposals(), refreshBalance()])
  }

  const rejectProposal = async (p: HostProposal): Promise<void> => {
    setMentorNotice(null)
    setMentorBusy({ id: p.id, action: 'reject' })
    const res = await post('mentor/reject', { proposalId: p.id })
    setMentorBusy(null)
    if (!res.ok) {
      setMentorNotice({ tone: 'error', text: res.error?.message ?? t('community.error.unknown') })
      return
    }
    setMentorNotice({ tone: 'success', text: t('community.mentor.rejectDone') })
    await loadProposals()
  }

  const requestProposeFee = async (terms: {
    condition: string
    level: PaperLevel | null
  }): Promise<void> => {
    setProposeFee(null)
    if (isPaperCondition(terms.condition) && !terms.level) {
      setProposeFeeLoading(false)
      return
    }
    const seq = ++feeSeq.current
    setProposeFeeLoading(true)
    const res = await post('mentor/fee-suggestion', levelQuery(terms.level))
    if (seq !== feeSeq.current) return
    setProposeFeeLoading(false)
    if (res.ok) setProposeFee((res.value as { suggestion: HostFeeSuggestion }).suggestion ?? null)
  }

  const openPropose = async (w: HostWork): Promise<void> => {
    setProposeError(null)
    setProposeFee(null)
    setProposeTarget(w)
    await requestProposeFee({ condition: PROPOSE_DEFAULT_CONDITION, level: null })
  }

  const submitPropose = async (input: {
    totalFee: number
    depositAmount: number
    successPaymentAmount: number
    successCondition: { type: string; jcrLevel?: number; ccfLevel?: string }
  }): Promise<void> => {
    const target = proposeTarget
    if (!target) return
    setProposeBusy(true)
    setProposeError(null)
    const res = await post('mentor/propose', {
      projectId: target.projectId,
      guidanceScope: PROPOSE_SCOPE_PLACEHOLDER,
      successCondition: { description: null, ...input.successCondition },
      totalFee: input.totalFee,
      depositAmount: input.depositAmount,
      successPaymentAmount: input.successPaymentAmount,
    })
    setProposeBusy(false)
    if (!res.ok) {
      setProposeError(res.error?.message ?? t('community.error.unknown'))
      return
    }
    setProposeTarget(null)
    setMentorNotice({
      tone: 'success',
      text: t(
        target.direction === 'SEEK_STUDENT'
          ? 'community.mentor.bidDone'
          : 'community.mentor.proposeDone',
      ),
    })
    await loadProposals()
  }


  const viewOf = (p: HostProposal): HostProposalView => proposalView(p, myAccountId)

  const selectUploadWorkspace = async (id: string): Promise<void> => {
    const request = ++uploadSelectionRequest.current
    setUploadWorkspaceId(id)
    setUploadPlan(null)
    setUploadSelected(new Set())
    setUploadExpanded(new Set())
    setExchangeNotice(null)
    if (!id) return
    setUploadPlanLoading(true)
    const res = await post('mentor/uploadPlan', { workspaceId: id })
    if (request !== uploadSelectionRequest.current || listScope !== currentListScope.current) return
    setUploadPlanLoading(false)
    if (!res.ok) {
      setExchangeNotice({ tone: 'error', text: res.error?.message ?? t('community.error.unknown') })
      return
    }
    const v = res.value as HostMentorUploadPlan
    setUploadPlan(v)
    setUploadSelected(new Set(v.plan.defaultSelection))
  }

  const openExchange = async (p: HostProposal): Promise<void> => {
    const request = ++uploadSelectionRequest.current
    setExchangeNotice(null)
    setUploadWorkspaces(null)
    setUploadRegistry(null)
    setUploadWorkspaceId('')
    setUploadCurrentWorkspaceId(null)
    setUploadPlan(null)
    setUploadPlanLoading(false)
    setUploadSelected(new Set())
    setUploadExpanded(new Set())
    setExchange({ proposal: p, mode: 'upload' })
    const res = await post('mentor/uploadState', {
      projectId: p.projectId,
      ...(session?.sessionId ? { sessionId: session.sessionId } : {}),
    })
    if (request !== uploadSelectionRequest.current || listScope !== currentListScope.current) return
    if (!res.ok) {
      setUploadWorkspaces([])
      setUploadRegistry({
        available: false,
        reason:
          res.error?.code === 'unknown-endpoint'
            ? t('community.error.hostRestart')
            : (res.error?.message ?? t('community.error.unknown')),
      })
      return
    }
    const v = res.value as {
      available?: boolean
      reason?: string | null
      items?: HostUploadWorkspace[]
      currentWorkspaceId?: string | null
    }
    const items = v.items ?? []
    setUploadWorkspaces(items)
    setUploadCurrentWorkspaceId(v.currentWorkspaceId ?? null)
    setUploadRegistry({ available: v.available ?? false, reason: v.reason ?? null })
    const preferred = preferredMatchingWorkspace(items.filter((w) => w.matchesProject), v.currentWorkspaceId)
    if (preferred) void selectUploadWorkspace(preferred)
  }

  const toggleUploadFiles = (relPaths: string[], next: boolean): void => {
    setUploadSelected((prev) => {
      const out = new Set(prev)
      for (const rel of relPaths) {
        if (next) out.add(rel)
        else out.delete(rel)
      }
      return out
    })
  }

  const toggleUploadExpand = (categoryId: string): void => {
    setUploadExpanded((prev) => {
      const out = new Set(prev)
      if (out.has(categoryId)) out.delete(categoryId)
      else out.add(categoryId)
      return out
    })
  }

  type UploadTask = {
    progress: HostUploadProgress
    result: Awaited<ReturnType<typeof post>> | null
    cancelling: boolean
    canCancel: boolean
    canResume?: boolean
  }
  const [uploadTasks, setUploadTasks] = React.useState<Record<string, UploadTask | null>>({})
  const activeUploadWaits = React.useRef(new Set<string>())
  const waitForUpload = async (
    kind: 'mentor' | 'publish', id: string, payload: Record<string, unknown>,
    onProgress: (progress: HostUploadProgress) => void,
  ): ReturnType<typeof post> => {
    const scope = `${kind}:${id}`
    const target = kind === 'mentor' ? { kind, projectId: id } : { kind, id }
    const intent = globalThis.crypto.randomUUID()
    const start = () => post('upload/start', { ...payload, ...target, intent })
    let response = await start()
    while (true) {
      if (response.ok) {
        const task = response.value as UploadTask | null
        setUploadTasks((current) => ({ ...current, [scope]: task }))
        if (task) {
          onProgress(task.progress)
          if (task.result && !task.cancelling) return task.result
        } else {
          await new Promise((resolve) => setTimeout(resolve, 1000))
          response = await start()
          continue
        }
      } else if (response.error?.code !== 'transport') {
        return response
      }
      await new Promise((resolve) => setTimeout(resolve, 1000))
      response = await post('upload/status', target)
    }
  }
  React.useEffect(() => {
    if (!session?.uploadTasks) return
    const projectId = exchange?.mode === 'upload' ? exchange.proposal.projectId : undefined
    const publishId = dialog?.work.id
    const target = projectId ? { kind: 'mentor', projectId } : publishId ? { kind: 'publish', id: publishId } : null
    if (!target) return
    const scope = `${target.kind}:${projectId ?? publishId}`
    let mounted = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      const response = await post('upload/status', target)
      if (!mounted || activeUploadWaits.current.has(scope)) return
      if (response.ok) {
        const task = response.value as UploadTask | null
        setUploadTasks((current) => ({ ...current, [scope]: task }))
        if (!task?.progress.running && !task?.cancelling) return
      }
      timer = setTimeout(() => void poll(), 1000)
    }
    void poll()
    return () => { mounted = false; if (timer !== undefined) clearTimeout(timer) }
  }, [session?.uploadTasks, exchange?.mode, exchange?.proposal.projectId, dialog?.work.id, post])
  const cancelUpload = async (kind: 'mentor' | 'publish', id: string) => {
    const scope = `${kind}:${id}`
    const target = kind === 'mentor' ? { kind, projectId: id } : { kind, id }
    let response = await post('upload/cancel', target)
    while (response.ok) {
      const task = response.value as UploadTask | null
      setUploadTasks((current) => ({ ...current, [scope]: task }))
      if (!task?.cancelling) break
      await new Promise((resolve) => setTimeout(resolve, 500))
      response = await post('upload/status', target)
    }
    if (!response.ok) {
      const notice = response.error?.message ?? t('community.error.unknown')
      if (kind === 'mentor') setExchangeNotice({ tone: 'error', text: notice })
      else setPublishNotice({ tone: 'error', code: response.error?.code ?? 'unknown', text: notice })
    }
  }

  const runUpload = async (): Promise<void> => {
    const target = exchange?.proposal
    if (!target || !uploadWorkspaceId) return
    if (activeUploadWaits.current.has(`mentor:${target.projectId}`)) return
    setExchangeBusy(true)
    setExchangeNotice(null)
    setUploadProgress(null)
    const scope = `mentor:${target.projectId}`
    activeUploadWaits.current.add(scope)
    let res: Awaited<ReturnType<typeof post>>
    if (session?.uploadTasks) {
      res = await waitForUpload('mentor', target.projectId, {
        workspaceId: uploadWorkspaceId, paths: Array.from(uploadSelected), source: viewOf(target).mySide,
      }, setUploadProgress)
      setExchangeBusy(false)
      setUploadProgress(null)
    } else {
      let timer: ReturnType<typeof setInterval> | undefined
      const stopPoll = (): void => {
        if (timer !== undefined) clearInterval(timer)
        timer = undefined
      }
      timer = setInterval(() => {
        void post('mentor/uploadProgress', { projectId: target.projectId }).then((p) => {
          if (!p.ok) return
          const v = p.value as HostUploadProgress | undefined
          if (v && typeof v.doneFiles === 'number') setUploadProgress(v)
        })
      }, 1000)
      try {
        res = await post('mentor/upload', {
          projectId: target.projectId,
          workspaceId: uploadWorkspaceId,
          paths: Array.from(uploadSelected),
          source: viewOf(target).mySide,
        })
      } finally {
        stopPoll()
        setExchangeBusy(false)
        setUploadProgress(null)
      }
    }
    activeUploadWaits.current.delete(scope)
    if (!res.ok) {
      setExchangeNotice({ tone: 'error', text: res.error?.message ?? t('community.error.unknown') })
      return
    }
    const v = res.value as {
      selected?: number
      uploaded?: number
      uploadedBytes?: number
      skippedExisting?: number
      oversize?: unknown[]
    }
    const skippedOversize = (v.oversize ?? []).length
    setExchange((current) => current?.mode === 'upload' && current.proposal.projectId === target.projectId ? null : current)
    setMentorNotice({
      tone: 'success',
      text:
        (v.uploaded ?? 0) === 0 && (v.skippedExisting ?? 0) > 0
          ? t('community.exchange.uploadNoChange', { count: v.selected ?? 0 })
          : skippedOversize > 0
            ? t('community.exchange.uploadPartial', { uploaded: v.uploaded ?? 0, skipped: skippedOversize })
            : t('community.exchange.uploadDone', { count: v.uploaded ?? 0 }),
    })
    await loadProposals()
  }

  const downloadNaming = (p: HostProposal) => ({
    prefix: downloadPrefix(p),
    ...(session?.downloadTasks ? { archiveSide: viewOf(p).otherSide } : {}),
  })
  const requestDownload = async (p: HostProposal): Promise<void> => {
    const request = ++downloadRequest.current
    const scope = listScope
    const source = 'counterpart'
    const res = await post('mentor/downloadState', {
      projectId: p.projectId,
      ...downloadNaming(p),
      source,
      ...(session?.sessionId ? { sessionId: session.sessionId } : {}),
    })
    if (request !== downloadRequest.current || scope !== currentListScope.current) return
    if (!res.ok) {
      setMentorNotice({ tone: 'error', text: res.error?.message ?? t('community.error.unknown') })
      return
    }
    const v = res.value as {
      downloadRevision?: string
      files: number
      bytes: number
      available: boolean
      reason: string | null
      expectedName: string
      items: Array<{ id: string; title: string; path: string } | HostDownloadTarget>
      targets?: HostDownloadTarget[]
      remoteWorkspaceId?: string | null
      currentWorkspaceId?: string | null
      protocol?: number
      pickedDestination?: HostDownloadTarget
    }
    const supportsCheck = typeof v.protocol === 'number' && v.protocol >= HOST_PROTOCOL_MIN_FOR_CHECK
    const itemTargets = v.items.filter((w): w is HostDownloadTarget => 'status' in w)
    let targets = supportsCheck ? (itemTargets.length ? itemTargets : v.targets ?? null) : null
    const matches = v.items.filter((w) =>
      targets?.some((target) => target.id === w.id && target.status === 'same'),
    )
    const picked = session?.pickDownloadFolder ? v.pickedDestination : undefined
    if (picked) targets = [...(targets ?? []).filter((w) => w.id !== picked.id), picked]
    setDownloadBusy(false)
    setDownload({
      proposal: p,
      source,
      revision: v.downloadRevision,
      workspaces: picked ? [...v.items.filter((w) => w.id !== picked.id), picked] : v.items,
      available: v.available,
      reason: v.reason,
      selection: picked?.id ?? preferredMatchingWorkspace(matches, v.currentWorkspaceId),
      files: v.files,
      bytes: v.bytes,
      fileName: v.expectedName,
      notice: null,
      targets,
      remoteWorkspaceId: v.remoteWorkspaceId ?? null,
      currentWorkspaceId: v.currentWorkspaceId ?? null,
      done: null,
    })
  }

  const browseDownloadFolder = async (): Promise<void> => {
    const target = download
    const request = downloadRequest.current
    if (!target || downloadBusy || downloadStarting.current || folderPickerRequest.current === request) return
    folderPickerRequest.current = request
    setDownload((prev) => prev ? { ...prev, pickingFolder: true } : prev)
    const res = await post('codex/pickDownloadFolder', {
      projectId: target.proposal.projectId, source: target.source, remoteWorkspaceId: target.remoteWorkspaceId,
    })
    if (folderPickerRequest.current === request) folderPickerRequest.current = null
    if (request !== downloadRequest.current || listScope !== currentListScope.current) return
    setDownload((prev) => {
      if (!prev) return prev
      const settled = { ...prev, pickingFolder: false }
      if (!res.ok) return { ...settled, notice: { tone: 'error', text: t(
        res.error?.code === 'folder-location' ? 'community.exchange.folderUnavailable' : 'community.exchange.folderPickerFailed',
      ) } }
      const picked = (res.value as { target: HostDownloadTarget | null }).target
      if (!picked) return settled
      if (picked.id === prev.selection) return { ...settled, notice: null }
      return {
        ...settled,
        workspaces: [...(prev.workspaces ?? []).filter((w) => w.id !== picked.id), picked],
        targets: [...(prev.targets ?? []).filter((w) => w.id !== picked.id), picked],
        selection: picked.id, jobId: undefined, intent: undefined, done: null, notice: null,
      }
    })
  }

  type DownloadTarget = NonNullable<typeof download>
  type Receipt = { dir: string; path: string; name: string; bytes: number; workspaceStatus?: HostDownloadTarget['status'] }
  type Job = { id: string; state: string; phase: string; received: number; totalBytes: number | null; result?: { ok: boolean; value?: Receipt; error?: { code: string; message: string } } }
  const downloadPayload = (target: DownloadTarget) => ({
    projectId: target.proposal.projectId, workspaceId: target.selection,
    ...downloadNaming(target.proposal),
    projectTitle: proposalWorkLabel(target.proposal),
    source: target.source, revision: target.revision, intent: target.intent,
    ...(target.remoteWorkspaceId ? { remoteWorkspaceId: target.remoteWorkspaceId } : {}),
  })
  const finishDownload = (target: DownloadTarget, v: Receipt): void => {
    const canFill = Boolean(session?.setDraft) && target.selection === target.currentWorkspaceId
    const prompt = (session?.syncCommand ?? syncCommandLine)(`${v.dir}/${v.name}`)
    const filled = canFill && session?.draftEmpty === true
    if (filled) session?.setDraft?.(prompt)
    setDownload((prev) => prev ? { ...prev, fileName: v.name, notice: null, done: {
      phase: 'ready', dir: v.dir, name: v.name, prompt,
      plan: t(`community.merge.plan.${mergeStateOf(v.workspaceStatus)}`), canFill, filled,
      fillHint: canFill || session?.prepareSync && target.selection === target.currentWorkspaceId ? null
        : session?.sessionId && target.selection !== target.currentWorkspaceId ? t('community.merge.otherWorkspace', { dir: v.dir }) : t('community.merge.noComposer'),
    } } : prev)
    setMentorNotice({ tone: 'success', text: t('community.exchange.downloadDone', { dir: v.dir, name: v.name }) })
    void loadProposals()
  }

  React.useEffect(() => {
    if (!session?.downloadTasks || !download?.selection) return
    const target = download
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      const res = await post('mentor/downloadStatus', { ...downloadPayload(target), jobId: target.jobId })
      if (stopped) return
      if (!res.ok) {
        if (res.error?.code === 'not-found') {
          setDownloadBusy(false)
          setDownload((prev) => prev ? {
            ...prev, selection: '', jobId: undefined, intent: undefined, done: null,
            notice: { tone: 'error', text: t('community.exchange.folderUnavailable') },
          } : prev)
          return
        }
        setDownloadBusy(true)
        setDownloadPhase('reconnecting')
        setDownload((prev) => prev ? { ...prev, notice: { tone: 'error', text: t('community.download.reconnecting') } } : prev)
        timer = setTimeout(() => void poll(), 2000)
        return
      }
      const job = (res.value as { job: Job | null }).job
      if (!job) {
        if (target.intent && downloadStarting.current === target.intent) {
          setDownloadBusy(true); setDownloadPhase('preparing')
          timer = setTimeout(() => void poll(), 1000)
          return
        }
        setDownloadBusy(false)
        setDownloadReceived(null)
        if (target.jobId || target.intent) setDownload((prev) => prev ? { ...prev, jobId: undefined, notice: prev.notice ?? { tone: 'error', text: t(target.jobId ? 'community.download.interrupted' : 'community.download.unconfirmed') } } : prev)
        return
      }
      setDownloadReceived(job.received)
      setDownloadTotal(job.totalBytes)
      setDownloadPhase(job.state === 'cancelling' ? 'cancelling' : job.state === 'finalizing' ? 'finalizing' : job.phase)
      const running = ['running', 'finalizing', 'cancelling'].includes(job.state)
      setDownloadBusy(running)
      if (running) {
        setDownload((prev) => prev ? { ...prev, jobId: job.id, notice: null } : prev)
        timer = setTimeout(() => void poll(), 1000)
      } else if (job.state === 'succeeded' && job.result?.value) {
        finishDownload(target, job.result.value)
      } else {
        const code = job.result?.error?.code
        const message = job.state === 'cancelled' ? t('community.download.cancelled')
          : code === 'interrupted' ? t('community.download.interrupted')
          : code === 'local-file-changed' ? t('community.download.localChanged')
          : job.result?.error?.message ?? t('community.download.failed')
        setDownload((prev) => prev ? { ...prev, jobId: job.id, done: null, notice: { tone: 'error', text: message } } : prev)
      }
    }
    setDownloadBusy(true)
    setDownloadPhase('checking')
    void poll()
    return () => { stopped = true; if (timer) clearTimeout(timer) }
  }, [downloadKey, download?.jobId, downloadRefresh, session?.downloadTasks, post])

  React.useEffect(() => () => { downloadKeyRef.current = '' }, [])

  const runDownload = async (): Promise<void> => {
    const target = download
    if (!target?.selection || downloadStarting.current || folderPickerRequest.current === downloadRequest.current) return
    const key = downloadKey
    const attempted = { ...target, intent: target.intent && !target.jobId ? target.intent : crypto.randomUUID() }
    downloadStarting.current = attempted.intent
    downloadAttempt.current = attempted.intent
    setDownloadBusy(true)
    setDownloadReceived(null)
    setDownloadTotal(null)
    setDownloadPhase('preparing')
    setDownload((prev) => prev ? { ...prev, jobId: undefined, intent: attempted.intent, notice: null, done: null } : prev)
    let legacyTimer: ReturnType<typeof setInterval> | undefined
    if (!session?.downloadTasks) legacyTimer = setInterval(() => {
      void post('mentor/downloadProgress', { projectId: target.proposal.projectId }).then((res) => {
        if (downloadKeyRef.current !== key || !res.ok) return
        setDownloadReceived((res.value as { received: number }).received)
        setDownloadPhase('downloading')
      })
    }, 1000)
    try {
      const res = await post(session?.downloadTasks ? 'mentor/downloadStart' : 'mentor/download', downloadPayload(attempted))
      if (downloadKeyRef.current !== key || downloadAttempt.current !== attempted.intent) return
      if (session?.downloadTasks) {
        const job = res.ok ? (res.value as { job: Job }).job : null
        setDownload((prev) => prev ? { ...prev, jobId: job?.id, notice: res.ok ? null : { tone: 'error', text: res.error?.code === 'transport' ? t('community.download.reconnecting') : res.error?.message ?? t('community.download.failed') } } : prev)
        if (!res.ok && res.error?.code !== 'transport') setDownloadBusy(false)
        else setDownloadRefresh((n) => n + 1)
      } else {
        setDownloadBusy(false)
        if (res.ok) finishDownload(target, res.value as Receipt)
        else setDownload((prev) => prev ? { ...prev, notice: { tone: 'error', text: res.error?.message ?? t('community.download.failed') } } : prev)
      }
    } finally { if (legacyTimer) clearInterval(legacyTimer); if (downloadStarting.current === attempted.intent) downloadStarting.current = null }
  }
  const cancelDownload = async () => {
    const target = download
    if (!target?.selection) return
    const key = downloadKey
    let jobId = target.jobId
    if (!jobId && !target.intent) {
      const current = await post('mentor/downloadStatus', downloadPayload(target))
      if (downloadKeyRef.current !== key || !current.ok) return
      jobId = (current.value as { job: Job | null }).job?.id
      if (!jobId) return
    }
    setDownloadPhase('cancelling')
    const cancelled = await post('mentor/downloadCancel', { ...downloadPayload(target), jobId })
    if (downloadKeyRef.current !== key || target.intent && downloadAttempt.current !== target.intent) return
    const job = cancelled.ok ? (cancelled.value as { job: Job | null }).job : null
    if (job?.state === 'cancelled' && downloadStarting.current === target.intent) downloadStarting.current = null
    setDownload((prev) => prev ? { ...prev, jobId: job?.id ?? prev.jobId,
      notice: cancelled.ok ? null : { tone: 'error', text: t('community.download.reconnecting') } } : prev)
    setDownloadRefresh((n) => n + 1)
  }




  const loadMine = React.useCallback(async (): Promise<void> => {
    setMineLoading(true)
    setMineError(null)
    const res = await post('work/mine', {})
    if (currentListScope.current !== listScope) return
    setMineLoading(false)
    if (!res.ok) {
      setMine(null)
      setMineError(
        res.error?.code === 'unknown-endpoint'
          ? { code: 'host-restart', message: t('community.error.hostRestart') }
          : (res.error ?? { code: 'unknown', message: t('community.error.readMine') }),
      )
      return
    }
    const value = res.value as {
      items: HostLocalWork[]
      registry?: { available: boolean; reason?: string }
    }
    setMine(value.items ?? [])
    setMineRegistry(value.registry ?? null)
    COMMUNITY_LIST_CACHE.set(communityCacheKey(activeServer, account?.id ?? null, 'mine', session?.sessionId), value)
  }, [post, activeServer, account?.id, listScope, session?.sessionId])

  React.useEffect(() => {
    if (!showResearch) return
    if (!activeServer) {
      setMine(null)
      setMineRegistry(null)
      setMineError(null)
      setMineLoading(false)
      return
    }
    const key = communityCacheKey(activeServer, account?.id ?? null, 'mine', session?.sessionId)
    const hit = COMMUNITY_LIST_CACHE.get(key)
    if (hit !== undefined) {
      const value = hit as { items: HostLocalWork[]; registry?: { available: boolean; reason?: string } }
      setMine(value.items ?? [])
      setMineRegistry(value.registry ?? null)
      setMineError(null)
      setMineLoading(false)
      return
    }
    void loadMine()
  }, [showResearch, activeServer, account?.id, loadMine])

  React.useEffect(() => {
    if (!showResearch) return
    if (!activeServer || !configured) {
      setProposals(null)
      setProposalsError(null)
      setProposalsLoading(false)
      return
    }
    const key = communityCacheKey(activeServer, account?.id ?? null, 'proposals', session?.sessionId)
    const hit = COMMUNITY_LIST_CACHE.get(key)
    if (hit !== undefined) {
      setProposals(hit as HostProposal[])
      setProposalsError(null)
      setProposalsLoading(false)
      return
    }
    void loadProposals()
  }, [showResearch, activeServer, account?.id, configured, loadProposals])

  const openPublish = async (w: HostLocalWork, direction: HostProjectDirection): Promise<void> => {
    setDialogLoading({ id: w.id, direction })
    setPublishNotice(null)
    const res = await post('work/uploadPlan', { id: w.id, direction })
    setDialogLoading(null)
    if (!res.ok) {
      const staleHost = res.error?.code === 'unknown-endpoint'
      setPublishNotice({
        tone: 'error',
        code: staleHost ? 'host-restart' : (res.error?.code ?? 'unknown'),
        text: staleHost ? t('community.error.hostRestart') : (res.error?.message ?? t('community.error.publish')),
      })
      return
    }
    const data = res.value as HostUploadPlan
    const initialPrice = data.askingFee ?? defaultPriceOf(data.priceGuide) ?? null
    const presetHitsTier = initialPrice !== null && priceOptionsOf(data.priceGuide).some((o) => o.tokens === initialPrice)
    setDialog({
      work: w,
      direction,
      data,
      selection: new Set(data.selection),
      remember: true,
      publishAsNew: false,
      expanded: new Set(),
      priceMode: presetHitsTier ? 'preset' : 'custom',
      priceTokens: initialPrice,
      priceText: initialPrice === null ? '' : String(initialPrice),
    })
  }

  const doPublish = async (
    w: HostLocalWork,
    direction: HostProjectDirection,
    selection: string[],
    remember: boolean,
    askingFee: number | undefined,
    publicationTarget: string | undefined,
    publishAsNew: boolean,
  ): Promise<void> => {
    if (activeUploadWaits.current.has(`publish:${w.id}`)) return
    setPublishing({ id: w.id, direction })
    setPublishNotice(null)
    const scope = `publish:${w.id}`
    activeUploadWaits.current.add(scope)
    let res: Awaited<ReturnType<typeof post>>
    if (session?.uploadTasks) {
      res = await waitForUpload('publish', w.id, { direction, selection, remember, askingFee, publicationTarget, publishAsNew }, setPublishProgress)
    } else {
      setPublishProgress(null)
      let publishTimer: ReturnType<typeof setInterval> | undefined
      const stopPublishPoll = (): void => {
        if (publishTimer !== undefined) clearInterval(publishTimer)
        publishTimer = undefined
      }
      publishTimer = setInterval(() => {
        void post('mentor/uploadProgress', { projectId: w.id }).then((p) => {
          if (!p.ok) return
          const v = p.value as HostUploadProgress | undefined
          if (v && typeof v.doneFiles === 'number') setPublishProgress(v)
        })
      }, 1000)
      try {
        res = await post('work/publish', {
          id: w.id,
          direction,
          selection,
          remember,
          publicationTarget,
          publishAsNew,
          ...(askingFee !== undefined ? { askingFee } : {}),
        })
      } finally {
        stopPublishPoll()
      }
    }
    activeUploadWaits.current.delete(scope)
    setPublishing((current) => current?.id === w.id ? null : current)
    if (!res.ok) {
      if (res.error?.code === 'publication-target-changed') setDialog(null)
      const staleHost = res.error?.code === 'unknown-endpoint'
      setPublishNotice({
        tone: 'error',
        code: staleHost ? 'host-restart' : (res.error?.code ?? 'unknown'),
        text: staleHost ? t('community.error.hostRestart') : (res.error?.message ?? t('community.error.publish')),
      })
      return
    }
    const value = res.value as {
      published: {
        version: number
        created: boolean
        chargedTokens: number
        title?: string
        renameFailed?: string
      }
      attachments?: { selected: number; uploaded: number; uploadedBytes: number; skippedExisting: number; oversize: Array<{ relPath: string }> }
      missing?: string[]
    }
    const bits: string[] = [
      t('community.notice.published', {
        title: value.published.title ?? w.title,
        version: value.published.version,
      }),
      t(direction === 'SEEK_STUDENT' ? 'community.action.seekStudent' : 'community.action.seekMentor'),
    ]
    if (value.published.chargedTokens > 0) {
      bits.push(t('community.notice.tokens', { tokens: value.published.chargedTokens }))
    }
    if (value.attachments && value.attachments.uploaded > 0) {
      bits.push(t('community.notice.files', { count: value.attachments.uploaded }))
    }
    if (value.attachments && value.attachments.oversize.length > 0) {
      bits.push(t('community.notice.oversize', { count: value.attachments.oversize.length }))
    }
    if (value.published.renameFailed) {
      bits.push(t('community.notice.renameFailed', { reason: value.published.renameFailed }))
    }
    setPublishNotice({
      tone: 'success',
      text: bits.join(' · '),
      ...(value.missing && value.missing.length ? { missing: value.missing } : {}),
    })
    setDialog((current) => current?.work.id === w.id ? null : current)
    await loadMine()
  }

  React.useEffect(() => {
    if (!showResearch) return
    if (!activeServer || !account) {
      setWorks(null)
      setWorksError(null)
      setJoinable(null)
      setJoinableError(null)
      setOpen(null)
      setDetail(null)
      return
    }
    const keyMentor = communityCacheKey(activeServer, account.id, 'works')
    const keyJoin = communityCacheKey(activeServer, account.id, 'joinable')
    const hitMentor = COMMUNITY_LIST_CACHE.get(keyMentor)
    const hitJoin = COMMUNITY_LIST_CACHE.get(keyJoin)
    setOpen(null)
    setDetail(null)
    if (hitMentor !== undefined) {
      setWorks(hitMentor as HostWork[])
      setWorksError(null)
      setWorksLoading(false)
    }
    if (hitJoin !== undefined) {
      setJoinable(hitJoin as HostWork[])
      setJoinableError(null)
      setJoinableLoading(false)
    }
    if (hitMentor === undefined) void loadWorks('SEEK_MENTOR')
    if (hitJoin === undefined) void loadWorks('SEEK_STUDENT')
  }, [showResearch, account?.id, activeServer, loadWorks])

  const toggleSummary = async (w: HostWork): Promise<void> => {
    if (open?.projectId === w.projectId && open.kind === 'summary') {
      setOpen(null)
      return
    }
    setDetailBusy({ projectId: w.projectId, kind: 'summary' })
    setWorksError(null)
    const res = await post('work/summary', { projectId: w.projectId })
    setDetailBusy(null)
    if (!res.ok) {
      setWorksError(res.error ?? { code: 'unknown', message: t('community.error.readSummary') })
      return
    }
    const fresh = (res.value as { work: HostWork }).work
    setDetail({ projectId: w.projectId, work: fresh })
    setOpen({ projectId: w.projectId, kind: 'summary' })
  }

  const toggleBrief = async (w: HostWork): Promise<void> => {
    if (open?.projectId === w.projectId && open.kind === 'brief') {
      setOpen(null)
      return
    }
    setDetailBusy({ projectId: w.projectId, kind: 'brief' })
    setWorksError(null)
    setChargeNotice(null)
    const intentKey =
      intents[w.projectId] ??
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cf-${Date.now()}-${Math.random().toString(16).slice(2)}`)
    setIntents((prev) => ({ ...prev, [w.projectId]: intentKey }))
    const res = await post('work/brief', { projectId: w.projectId, intentKey })
    setDetailBusy(null)
    if (!res.ok) {
      setWorksError(res.error ?? { code: 'unknown', message: t('community.error.readBrief') })
      return
    }
    const brief = (res.value as { brief: HostWorkBrief }).brief
    setDetail({ projectId: w.projectId, work: brief, brief })
    setOpen({ projectId: w.projectId, kind: 'brief' })
    setDetailRead((prev) => new Set(prev).add(w.projectId))
    setWorks((prev) =>
      prev === null
        ? prev
        : prev.map((it) =>
            it.projectId === w.projectId ? { ...it, briefPaid: true, briefOpened: true } : it,
          ),
    )
    setIntents((prev) => {
      const next = { ...prev }
      delete next[w.projectId]
      return next
    })
    const before = state?.tokens?.available
    const after = await refreshBalance()
    if (typeof after === 'number') {
      const charged = brief.chargedTokens
      if (typeof charged === 'number') {
        setChargeNotice(
          charged > 0
            ? t('community.notice.charged', { tokens: charged, balance: after })
            : t('community.notice.briefRead', { balance: after }),
        )
      } else {
        setChargeNotice(
          typeof before === 'number' && before !== after
            ? t('community.notice.charged', { tokens: before - after, balance: after })
            : t('community.notice.briefRead', { balance: after }),
        )
      }
    }
  }

  const requestBrief = (w: HostWork): void => {
    if (open?.projectId === w.projectId && open.kind === 'brief') {
      void toggleBrief(w)
      return
    }
    if (briefFree(w)) {
      void toggleBrief(w)
      return
    }
    setBriefConfirm(w)
  }

  /** 服务器地址留空时使用宿主地址。 */
  const serverUrl = serverDraft.trim() || state?.serverUrl || undefined
  const serverChanged = serverDraft.trim() !== (state?.serverUrl ?? '')
  const activeServerUrl = stripSlash(serverDraft.trim() || state?.serverUrl || '')

  const openServerHome = (): void => {
    if (!serverUrl) return
    window.open(serverUrl, '_blank', 'noopener,noreferrer')
  }

  const pickServerPreset = async (env: 'development' | 'production', url: string): Promise<void> => {
    setServerDraft(url)
    setServerProbes((prev) => ({ ...prev, [env]: { state: 'busy', reason: null } }))
    const res = await post('account/probe', { serverUrl: url })
    if (!res.ok) {
      setServerProbes((prev) => ({
        ...prev,
        [env]: { state: 'fail', reason: res.error?.message ?? null },
      }))
      return
    }
    const v = res.value as { reachable: boolean; reason: string | null }
    setServerProbes((prev) => ({
      ...prev,
      [env]: { state: v.reachable ? 'ok' : 'fail', reason: v.reason },
    }))
  }

  const saveServerAddress = async (): Promise<void> => {
    setBusy(true)
    const saved = await call('account/serverUrl', { serverUrl: serverDraft.trim() })
    if (saved) {
      setServerDraft(saved.serverUrl ?? '')
      if (saved.keyConfigured) await call('account/verify', {})
    }
    setBusy(false)
  }

  const login = async (): Promise<void> => {
    if (!apiKey.trim()) return
    setBusy(true)
    const next = await call('account/login', { apiKey, ...(serverUrl ? { serverUrl } : {}) })
    setBusy(false)
    setApiKey('')
    if (next) setInvite({ code: '', email: '', displayName: '' })
  }

  const register = async (): Promise<void> => {
    if (!invite.code.trim() || !invite.email.trim() || !invite.displayName.trim()) return
    setBusy(true)
    const next = await call('account/register', {
      invitationCode: invite.code,
      email: invite.email,
      displayName: invite.displayName,
      ...(serverUrl ? { serverUrl } : {}),
    })
    setBusy(false)
    if (next) setInvite({ code: '', email: '', displayName: '' })
  }

  const logout = async (): Promise<void> => {
    setBusy(true)
    await call('account/logout', {})
    setBusy(false)
    setIntents({})
  }

  const verify = async (): Promise<void> => {
    setBusy(true)
    await call('account/verify', {})
    setBusy(false)
    if (userOpen) void loadUsage()
  }

  const loadUsage = React.useCallback(async (keepLast = false): Promise<void> => {
    const scope = currentAccountScope.current
    const request = ++usageRequest.current
    setUsagePhase('loading')
    setUsageStaleHost(false)
    const res = await post('account/usage', {})
    if (scope !== currentAccountScope.current || request !== usageRequest.current) return
    if (!res.ok) {
      setUsagePhase('unavailable')
      setUsageStaleHost(res.error?.code === 'unknown-endpoint')
      return
    }
    const next = (res.value as { usage: HostUsage | null }).usage ?? null
    if (next || !keepLast) setUsage(next)
    setUsagePhase(next ? 'ready' : 'unavailable')
  }, [post])

  React.useEffect(() => {
    setStoragePurchaseScope(null)
    setUsage(null)
    setUsagePhase('idle')
    setUsageStaleHost(false)
  }, [account?.id, activeServer])

  React.useEffect(() => {
    if (!showResearch || !userOpen || !account) return
    void loadUsage()
  }, [showResearch, userOpen, account?.id, activeServer, loadUsage])

  const refreshBalance = async (): Promise<number | null> => {
    const scope = currentAccountScope.current
    const request = ++balanceRequest.current
    setRefreshingBalance(true)
    const res = await post('account/tokens', {})
    if (request !== balanceRequest.current) return null
    setRefreshingBalance(false)
    if (!res.ok || scope !== currentAccountScope.current) return null
    const tokens = (res.value as { tokens: HostAccountState['tokens'] }).tokens
    if (!tokens) return null
    setState((prev) => (prev ? { ...prev, tokens } : prev))
    return tokens.available
  }

  const loadRechargeRequests = async (): Promise<void> => {
    setRechargeLoading(true)
    const res = await post('account/recharge-requests', {})
    setRechargeLoading(false)
    if (!res.ok) return
    const items = (res.value as { items: HostRechargeRequest[] }).items
    setRechargeRequests(items)
  }

  const openTokenDialog = (): void => {
    setTokenDialog(true)
    setRechargeError(null)
    setRechargeReceipt(null)
    setRechargeRequests(null)
    void loadRechargeRequests()
  }

  const applyRecharge = async (): Promise<void> => {
    const amount = Number(rechargeAmount)
    if (!Number.isInteger(amount) || amount <= 0) {
      setRechargeError(t('community.token.amountInvalid'))
      return
    }
    setRechargeSubmitting(true)
    setRechargeError(null)
    const res = await post('account/recharge-request', {
      amount,
      ...(rechargeReason.trim() ? { reason: rechargeReason.trim() } : {}),
    })
    setRechargeSubmitting(false)
    if (!res.ok) {
      setRechargeError(res.error?.message ?? t('community.error.unknown'))
      return
    }
    setRechargeReceipt(t('community.token.receipt', { amount }))
    setRechargeAmount('')
    setRechargeReason('')
    void loadRechargeRequests()
  }

  const myAccountId = account?.id ?? ''
  const trackItems = React.useMemo(
    () =>
      (proposals ?? [])
        .map((p) => ({ p, view: proposalView(p, myAccountId) }))
        .sort((a, b) => {
          const rank: Record<string, number> = { PROPOSED: 0, ACCEPTED: 1 }
          const byStatus = (rank[a.p.status] ?? 9) - (rank[b.p.status] ?? 9)
          if (byStatus !== 0) return byStatus
          const byAction = Number(b.view.iAmAcceptor && b.p.status === 'PROPOSED') - Number(a.view.iAmAcceptor && a.p.status === 'PROPOSED')
          if (byAction !== 0) return byAction
          return (b.p.createdAt ?? '').localeCompare(a.p.createdAt ?? '')
        }),
    [proposals, myAccountId],
  )

  const proposalsByProject = (from: 'mentor' | 'researcher'): Map<string, HostProposal> => {
    const rank: Record<string, number> = { PROPOSED: 0, ACCEPTED: 1 }
    const out = new Map<string, HostProposal>()
    for (const p of proposals ?? []) {
      const view = proposalView(p, myAccountId)
      if (view.myRole !== from || !view.iProposed) continue
      const current = out.get(p.projectId)
      if (!current || (rank[p.status] ?? 9) < (rank[current.status] ?? 9)) out.set(p.projectId, p)
    }
    return out
  }
  const myMentorProposalByProject = proposalsByProject('mentor')
  const myResearcherProposalByProject = proposalsByProject('researcher')

  const feeText = (p: HostProposal): string => {
    const base = t('community.mentor.feeText', {
      total: p.totalFee,
      deposit: p.depositAmount,
      success: p.successPaymentAmount,
    })
    const level = paperLevelOf(p.successCondition)
    const text = paperLevelText(level)
    return text ? `${base} · ${t(text.key, text.params)}` : base
  }

  const tokens = state?.tokens ?? null
  const storage = usage?.storage ?? null
  const tokenFraction = tokens && tokens.total > 0 ? tokens.available / tokens.total : 0
  const storageFraction = storage && storage.capacityBytes > 0 ? storage.usedBytes / storage.capacityBytes : 0
  const pendingMark = usagePhase === 'loading' ? '…' : '—'

  const serverSettings = (
    <>
      <div style={S.inlineRow}>
        <span style={S.label}>{t('community.server.address')}</span>
        <input
          className="cf-input"
          style={S.compactInput}
          type="text"
          spellCheck={false}
          autoComplete="off"
          value={serverDraft}
          aria-label={t('community.server.address')}
          placeholder={state?.defaultServerUrl ?? ''}
          title={t('community.server.title', { url: state?.defaultServerUrl ?? '' })}
          onChange={(e) => setServerDraft(e.target.value)}
        />
        <span className="cf-action-group">
          {state?.serverPresets ? (
            <>
              <ServerPresetButton
                t={t}
                icon={<DevServerGlyph />}
                label={t('community.server.presetDev')}
                url={state.serverPresets.development}
                result={serverProbes.development ?? { state: 'idle', reason: null }}
                active={activeServerUrl === stripSlash(state.serverPresets.development)}
                onPick={(url) => void pickServerPreset('development', url)}
              />
              <ServerPresetButton
                t={t}
                icon={<InternetGlyph />}
                label={t('community.server.presetProd')}
                url={state.serverPresets.production}
                result={serverProbes.production ?? { state: 'idle', reason: null }}
                active={activeServerUrl === stripSlash(state.serverPresets.production)}
                onPick={(url) => void pickServerPreset('production', url)}
              />
            </>
          ) : null}
          <button
            type="button"
            className="cf-btn-icon"
            style={{ ...S.iconBtn, flex: '0 0 auto' }}
            title={`${t('community.server.inviteCode')} · ${t('community.action.applyInviteTip')} · ${serverUrl}`}
            aria-label={t('community.server.inviteCode')}
            onClick={openServerHome}
          >
            <InviteCodeGlyph />
          </button>
        </span>
      </div>
      {serverChanged ? (
        <div className="cf-banner" data-tone="warn" style={S.inlineRow}>
          <Badge tone="warn">{t('community.badge.addressChanged')}</Badge>
          <span style={{ ...S.hint, flex: '1 1 auto' }}>{t('community.hint.addressChanged')}</span>
          <button
            type="button"
            className="cf-btn-primary"
            style={{ ...S.primaryBtn, flex: '0 0 auto', opacity: busy ? 0.55 : 1 }}
            disabled={busy}
            onClick={() => void saveServerAddress()}
          >
            {busy ? t('community.action.saving') : t('community.action.saveAddress')}
          </button>
        </div>
      ) : null}
      {state?.serverUrlMismatch ? (
        <div className="cf-banner" data-tone="warn" style={{ fontSize: 'var(--cf-type-label, 12px)', lineHeight: 1.6, color: 'var(--dsw-alias-state-warn-primary)' }}>
          {state.environment === 'production'
            ? t('community.hint.mismatchProduction')
            : t('community.hint.mismatchDevelopment')}
        </div>
      ) : null}
    </>
  )
  const accountFailure = failure ? (
    <div className="cf-banner" data-tone="error" style={S.inlineRow}>
      <Badge tone="error">{failure.code}</Badge>
      <span
        style={{
          color: 'var(--dsw-alias-state-error-primary)',
          fontSize: 'var(--cf-type-label, 12px)',
          lineHeight: 1.6,
          flex: '1 1 320px',
          minWidth: 0,
        }}
      >
        {failure.message}
      </span>
      {configured ? (
        <button
          type="button"
          className="cf-btn-ghost"
          style={{ ...S.ghostBtn, opacity: busy ? 0.55 : 1 }}
          disabled={busy}
          onClick={() => void verify()}
        >
          {t('community.action.retryVerify')}
        </button>
      ) : null}
    </div>
  ) : null
  const emailNotifications = account ? (
    <EmailNotificationSettings
      key={accountScope}
      accountId={account.id}
      canMentor={canMentor}
      post={post}
      t={t}
    />
  ) : null

  if (view === 'server-settings') {
    return (
      <div className="cf-card" style={S.card}>
        <div style={S.cardBody}>
          {phase === 'loading' ? <div role="status" style={S.hint}>{t('community.badge.checking')}</div> : serverSettings}
          {accountFailure}
        </div>
      </div>
    )
  }

  if (view === 'user-settings') {
    return (
      <div className="cf-card" style={S.card}>
        <div style={S.cardBody}>
          {phase === 'loading' ? <div role="status" style={S.hint}>{t('community.badge.checking')}</div> : emailNotifications ?? (
            <>
              <div className="preferences-row-title" style={S.label}>{t('community.emailNotifications.title')}</div>
              <div style={S.hint}>{t('workbench.settings.notificationsSignIn')}</div>
            </>
          )}
          {accountFailure}
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="cf-card" style={S.card}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={userOpen}
          className="workbench-card-heading"
          style={{ ...S.cardHead, cursor: 'pointer' }}
          title={view === 'network'
            ? t(userOpen ? 'workbench.account.collapse' : 'workbench.account.expand')
            : t(userOpen ? 'community.tip.collapse' : 'community.tip.expand')}
          onClick={() => setUserOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setUserOpen((v) => !v)
            }
          }}
        >
          <span style={{ ...S.chevron, transform: userOpen ? 'rotate(90deg)' : 'none' }}>▸</span>
          {t('community.title')}
          {!userOpen ? (
            <>
              {account ? (
                <span style={{ ...S.accountName, flex: '0 0 auto' }}>{account.displayName}</span>
              ) : phase === 'ready' ? (
                <span style={{ ...S.hint, flex: '0 0 auto' }}>{t('community.tab.signIn')}</span>
              ) : null}
              {tokens ? (
                <button
                  type="button"
                  className="cf-token-badge"
                  style={{ ...S.tokenBadge, flex: '0 0 auto', opacity: busy ? 0.55 : 1 }}
                  disabled={busy}
                  title={t('community.tip.balance')}
                  onClick={(e) => {
                    e.stopPropagation()
                    openTokenDialog()
                  }}
                >
                  ◎ {tokens.available} Token
                </button>
              ) : null}
            </>
          ) : null}
          <span style={{ flex: '1 1 auto' }} />
          {state?.environment === 'production' ? (
            <Badge tone="brand">{t('community.badge.production')}</Badge>
          ) : state?.environment === 'development' ? (
            <Badge tone="neutral">{t('community.badge.development')}</Badge>
          ) : null}
          {state?.serverUrlMismatch ? <Badge tone="warn">{t('community.badge.envMismatch')}</Badge> : null}
          {phase === 'loading' ? (
            <Badge tone="neutral">{t('community.badge.checking')}</Badge>
          ) : account ? (
            <Badge tone="success">{t('community.badge.signedIn')}</Badge>
          ) : configured ? (
            <Badge tone="warn">{t('community.badge.unverified')}</Badge>
          ) : (
            <Badge tone="neutral">{t('community.badge.signedOut')}</Badge>
          )}
        </div>

        {userOpen ? (
          <div style={S.cardBody}>

            {!view && <div style={S.miniTabs}>
              <MiniTab active={userTab === 'account'} onClick={() => setUserTab('account')}>
                {account ? t('community.tab.account') : t('community.tab.signIn')}
              </MiniTab>
              <MiniTab active={userTab === 'server'} onClick={() => setUserTab('server')}>

                {t('community.tab.server')}</MiniTab>
            </div>}

            {!view && (
              <DecisionAssistControl
                checked={state?.decisionAssistEnabled !== false}
                disabled={busy || phase === 'loading'}
                t={t}
                onChange={(enabled) => {
                  setBusy(true)
                  void post('account/decision-assist', { enabled }).then((res) => {
                    if (res.ok) {
                      const saved = res.value as HostAccountState
                      setState((current) => current ? { ...current, decisionAssistEnabled: saved.decisionAssistEnabled } : saved)
                      setFailure(null)
                    } else setFailure(res.error ?? { code: 'unknown', message: t('community.error.unknown') })
                  }).finally(() => setBusy(false))
                }}
              />
            )}

            {view === 'network' || userTab === 'account' ? (
              account ? (
              <>
                <div style={S.inlineRow}>
                  <span style={{ ...S.accountName, flex: '0 0 auto' }}>{account.displayName}</span>
                  <span
                    style={{
                      ...S.mono,
                      color: 'var(--dsw-alias-label-secondary)',
                      flex: '0 1 auto',
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                    title={account.email}
                  >
                    {account.email}
                  </span>
                  <span style={{ ...S.hint, flex: '0 0 auto' }}>
                    {roleText(t, account.roles)} · {enumText(t, STATUS_LABEL_KEYS, account.status)}
                  </span>
                  {state?.tokens ? (
                    <button
                      type="button"
                      className="cf-token-badge"
                      style={{
                        ...S.tokenBadge,
                        flex: '0 0 auto',
                        opacity: busy ? 0.55 : 1,
                      }}
                      disabled={busy}
                      title={
                        state.tokens.funded !== null && state.tokens.grant !== null
                          ? t('community.tip.balancePools', {
                              funded: state.tokens.funded,
                              grant: state.tokens.grant,
                            })
                          : state.tokens.frozen > 0
                            ? t('community.tip.balanceDetail', {
                                available: state.tokens.available,
                                frozen: state.tokens.frozen,
                              })
                            : t('community.tip.balance')
                      }
                      onClick={openTokenDialog}
                    >
                      ◎ {state.tokens.available} Token
                      {state.tokens.frozen > 0 ? (
                        <span style={{ fontWeight: 400, opacity: 0.78 }}>
                          {t('community.balance.frozenNote', { count: state.tokens.frozen })}
                        </span>
                      ) : null}
                    </button>
                  ) : null}
                  <span style={{ flex: '1 1 auto' }} />
                  <span className="cf-action-group">
                    <RefreshIconButton t={t} busy={busy} onClick={() => void verify()} />
                    <span
                      className="cf-action-divider"
                      aria-hidden="true"
                      style={{
                        width: 1,
                        height: 16,
                        background: 'var(--dsw-alias-border-l1)',
                        margin: '0 4px',
                        flex: '0 0 auto',
                      }}
                    />
                    <button
                      type="button"
                      className="cf-btn-signout"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        height: 30,
                        padding: '0 9px',
                        borderRadius: 8,
                        border: '1px solid transparent',
                        background: 'transparent',
                        color: 'var(--dsw-alias-label-secondary)',
                        fontSize: 'var(--cf-type-label, 12.5px)',
                        fontWeight: 560,
                        lineHeight: 1,
                        cursor: busy || fromEnv ? 'default' : 'pointer',
                        whiteSpace: 'nowrap',
                        flex: '0 0 auto',
                        opacity: busy || fromEnv ? 0.48 : 1,
                      }}
                      disabled={busy || fromEnv}
                      title={fromEnv ? t('community.tip.envKey') : t('community.action.signOut')}
                      aria-label={t('community.action.signOut')}
                      onClick={() => setSignOutConfirm(true)}
                    >
                      <svg
                        viewBox="0 0 16 16"
                        width="14"
                        height="14"
                        fill="none"
                        aria-hidden="true"
                        style={{ flex: '0 0 auto' }}
                      >
                        <path
                          d="M6.25 2.5H4a1.5 1.5 0 0 0-1.5 1.5v8A1.5 1.5 0 0 0 4 13.5h2.25M10.5 11.25 13.75 8 10.5 4.75M13.5 8H6"
                          stroke="currentColor"
                          strokeWidth="1.45"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>{t('community.action.signOut')}</span>
                    </button>
                  </span>
                </div>

                {!view && emailNotifications}

                <div className="cf-dash" style={S.dash}>
                  <DashTile
                    title={t('community.dash.token')}
                    chart={<UsageRing fraction={tokenFraction} />}
                    value={tokens ? String(tokens.available) : pendingMark}
                    unit={tokens ? 'Token' : null}
                    sub={
                      tokens
                        ? tokens.funded !== null && tokens.grant !== null
                          ? tokens.frozen > 0
                            ? t('community.dash.tokenPoolsFrozen', {
                                funded: tokens.funded,
                                grant: tokens.grant,
                                frozen: tokens.frozen,
                              })
                            : t('community.dash.tokenPools', {
                                funded: tokens.funded,
                                grant: tokens.grant,
                              })
                          : tokens.frozen > 0
                            ? t('community.dash.tokenFrozen', { frozen: tokens.frozen })
                            : t('community.dash.tokenTotal', { total: tokens.total })
                        : t('community.dash.unknown')
                    }
                  />
                  <DashTile
                    title={t('community.dash.storage')}
                    chart={
                      <UsageRing
                        fraction={storageFraction}
                        tone={storage && storageFraction >= 0.9 ? 'warn' : storage ? 'brand' : 'neutral'}
                      />
                    }
                    value={storage ? `${Math.round(storageFraction * 100)}%` : pendingMark}
                    sub={
                      storage
                        ? t('community.dash.storageSub', {
                            used: formatBytes(storage.usedBytes),
                            total: formatBytes(storage.capacityBytes),
                          })
                        : t('community.dash.unknown')
                    }
                    action={
                      <button
                        type="button"
                        className="cf-btn-link"
                        style={{ ...S.linkBtn, alignSelf: 'flex-start', paddingLeft: 0 }}
                        disabled={busy}
                        onClick={() => {
                          setStoragePurchaseScope(accountScope)
                          if (!storage) void loadUsage()
                          void refreshBalance()
                        }}
                      >
                        {t('community.storagePurchase.open')}
                      </button>
                    }
                  />
                  <DashTile
                    title={t('community.dash.projects')}
                    chart={<div style={S.dashStat}>{usage ? usage.paidProjects : pendingMark}</div>}
                    sub={
                      usage
                        ? t('community.dash.projectsSub', {
                            tier: usage.tier,
                            cost: usage.nextPublishCost,
                          })
                        : t('community.dash.unknown')
                    }
                  />
                </div>
                {usageStaleHost ? <div style={S.hint}>{t('community.error.hostRestart')}</div> : null}
              </>
              ) : (
                <>
                  <div style={S.inlineRow}>
                    <span style={S.label}>{t('community.login.keyLabel')}</span>
                    <input
                      className="cf-input"
                      style={S.compactInput}
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={apiKey}
                      placeholder="cf_live_…"
                      title={t('community.tip.keyPrivacy')}
                      onChange={(e) => setApiKey(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void login()
                      }}
                    />
                    <button
                      type="button"
                      className="cf-btn-primary"
                      style={{ ...S.primaryBtn, opacity: apiKey.trim() && !busy ? 1 : 0.55 }}
                      disabled={!apiKey.trim() || busy}
                      onClick={() => void login()}
                    >
                      {busy ? t('community.action.signingIn') : t('community.action.signIn')}
                    </button>
                    <button
                      type="button"
                      className="cf-btn-link"
                      style={S.linkBtn}
                      onClick={() => setInviteOpen((v) => !v)}
                      aria-expanded={inviteOpen}
                    >
                      {inviteOpen ? t('community.action.inviteHide') : t('community.action.inviteShow')}
                    </button>
                  </div>

                  {inviteOpen ? (
                    <>
                      <div style={S.inlineRow}>
                        <input
                          className="cf-input"
                          style={S.compactInput}
                          type="password"
                          autoComplete="off"
                          spellCheck={false}
                          value={invite.code}
                          placeholder={t('community.placeholder.invitation')}
                          onChange={(e) => setInvite({ ...invite, code: e.target.value })}
                        />
                        <input
                          className="cf-input"
                          style={S.compactInput}
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={invite.email}
                          placeholder={t('community.placeholder.email')}
                          onChange={(e) => setInvite({ ...invite, email: e.target.value })}
                        />
                        <input
                          className="cf-input"
                          style={S.compactInput}
                          type="text"
                          autoComplete="off"
                          spellCheck={false}
                          value={invite.displayName}
                          placeholder={t('community.placeholder.displayName')}
                          onChange={(e) => setInvite({ ...invite, displayName: e.target.value })}
                        />
                        <button
                          type="button"
                          className="cf-btn-primary"
                          style={{
                            ...S.primaryBtn,
                            opacity:
                              invite.code.trim() && invite.email.trim() && invite.displayName.trim() && !busy
                                ? 1
                                : 0.55,
                          }}
                          disabled={
                            !invite.code.trim() || !invite.email.trim() || !invite.displayName.trim() || busy
                          }
                          onClick={() => void register()}
                        >
                          {busy ? t('community.action.registering') : t('community.action.register')}
                        </button>
                        <button
                          type="button"
                          className="cf-btn-ghost"
                          style={S.ghostBtn}
                          title={`${t('community.action.applyInviteTip')}（${serverUrl}）`}
                          onClick={openServerHome}
                        >
                          {t('community.action.applyInvite')}
                        </button>
                      </div>
                      <div style={S.hint}>

                        {t('community.hint.inviteRule')}</div>
                    </>
                  ) : null}
                </>
              )
            ) : serverSettings}

            {accountFailure}
          </div>
        ) : null}
      </div>

      {dialog ? (
        <PublishDialog
          t={t}
          data={dialog.data}
          selection={dialog.selection}
          remember={dialog.remember}
          expanded={dialog.expanded}
          busy={activeUploadWaits.current.has(`publish:${dialog.work.id}`) || Boolean(uploadTasks[`publish:${dialog.work.id}`]?.canCancel || uploadTasks[`publish:${dialog.work.id}`]?.progress.running)}
          onCancelUpload={session?.uploadTasks && uploadTasks[`publish:${dialog.work.id}`]?.canCancel
            ? () => void cancelUpload('publish', dialog.work.id) : undefined}
          canCloseWhileUploading={session?.uploadTasks === true}
          notice={uploadTasks[`publish:${dialog.work.id}`]?.result?.error?.message}
          progress={uploadTasks[`publish:${dialog.work.id}`]?.progress ?? publishProgress}
          onToggleFiles={(relPaths, next) =>
            setDialog((d) => {
              if (!d) return d
              const sel = new Set(d.selection)
              for (const f of relPaths) {
                if (next) sel.add(f)
                else sel.delete(f)
              }
              return { ...d, selection: sel }
            })
          }
          onToggleExpand={(categoryId) =>
            setDialog((d) => {
              if (!d) return d
              const ex = new Set(d.expanded)
              if (ex.has(categoryId)) ex.delete(categoryId)
              else ex.add(categoryId)
              return { ...d, expanded: ex }
            })
          }
          onRemember={(next) => setDialog((d) => (d ? { ...d, remember: next } : d))}
          priceMode={dialog.priceMode}
          priceTokens={dialog.priceTokens}
          priceText={dialog.priceText}
          onSelectPricePreset={(tokens) =>
            setDialog((d) => (d ? { ...d, priceMode: 'preset', priceTokens: tokens } : d))
          }
          onSelectPriceCustom={() => setDialog((d) => (d ? { ...d, priceMode: 'custom', priceTokens: normalizePrice(d.priceText) } : d))}
          onPriceText={(next) =>
            setDialog((d) => (d ? { ...d, priceText: next, priceTokens: normalizePrice(next) } : d))
          }
          onCancel={() => setDialog(null)}
          publishAsNew={dialog.publishAsNew}
          onPublishAsNew={(enabled) => setDialog((d) => d ? { ...d, publishAsNew: enabled } : d)}
          onConfirm={() => {
            if (!dialog) return
            void doPublish(
              dialog.work,
              dialog.direction,
              [...dialog.selection],
              dialog.remember,
              dialog.priceTokens !== null ? dialog.priceTokens : undefined,
              dialog.data.publicationTarget,
              dialog.publishAsNew,
            )
          }}
        />
      ) : null}

      {signOutConfirm && account ? (
        <SignOutConfirmDialog
          t={t}
          accountLabel={
            account.displayName && account.email && account.displayName !== account.email
              ? `${account.displayName} · ${account.email}`
              : account.displayName || account.email || ''
          }
          busy={busy}
          onCancel={() => setSignOutConfirm(false)}
          onConfirm={() => {
            setSignOutConfirm(false)
            void logout()
          }}
        />
      ) : null}

      {briefConfirm ? (
        <BriefConfirmDialog
          t={t}
          title={workLabelOf(briefConfirm)}
          balance={state?.tokens?.available ?? null}
          onCancel={() => setBriefConfirm(null)}
          onConfirm={() => {
            const target = briefConfirm
            setBriefConfirm(null)
            void toggleBrief(target)
          }}
        />
      ) : null}

      {proposeTarget ? (
        <ProposeDialog
          t={t}
          title={workLabelOf(proposeTarget)}
          fee={proposeFee}
          feeLoading={proposeFeeLoading}
          busy={proposeBusy}
          error={proposeError}
          variant={proposeTarget.direction === 'SEEK_STUDENT' ? 'researcher' : 'mentor'}
          onCancel={() => {
            setProposeTarget(null)
            setProposeError(null)
          }}
          onTermsChange={(terms) => void requestProposeFee(terms)}
          onSubmit={(input) => void submitPropose(input)}
        />
      ) : null}

      {/* Split Button 的下拉使用 fixed 定位，避免被卡片容器裁掉。 */}
      {menuFor ? (
        <>
          <div
            style={{ position: 'fixed', inset: 0, zIndex: 998 }}
            onClick={() => setMenuFor(null)}
          />
          <div
            className="cf-menu"
            style={{
              position: 'fixed',
              left: Math.max(8, menuFor.x - 110),
              top: menuFor.y + 4,
              minWidth: 110,
              zIndex: 999,
              background: 'var(--dsw-alias-bg-layer-1)',
              border: '1px solid var(--dsw-alias-border-l2)',
              borderRadius: 8,
              boxShadow: '0 6px 18px rgba(0,0,0,.18)',
              overflow: 'hidden',
            }}
          >
            <button
              type="button"
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '7px 12px',
                border: 'none',
                background: 'transparent',
                color: 'var(--dsw-alias-label-primary)',
                fontSize: 12.5,
                cursor: 'pointer',
              }}
              onClick={() => {
                const target = menuFor.proposal
                setMenuFor(null)
                void rejectProposal(target)
              }}
            >
              {t('community.action.reject')}
            </button>
          </div>
        </>
      ) : null}

      {download ? (
        <DownloadDialog
          t={t}
          proposal={download.proposal}
          fileName={download.fileName}
          workspaces={download.workspaces}
          workspacesAvailable={download.available}
          workspacesReason={download.reason}
          selection={download.selection}
          files={download.files}
          bytes={download.bytes}
          busy={downloadBusy}
          received={downloadReceived}
          totalBytes={downloadTotal}
          phase={downloadPhase}
          onCancel={session?.downloadTasks && (download.intent || download.jobId) ? () => { void cancelDownload() } : undefined}
          notice={download.notice}
          targets={download.targets}
          currentWorkspaceId={download.currentWorkspaceId}
          pickingFolder={download.pickingFolder}
          onBrowse={session?.pickDownloadFolder ? () => void browseDownloadFolder() : undefined}
          done={download.done}
          onSelect={(id) => setDownload((prev) => (prev ? { ...prev, selection: id, jobId: undefined, intent: undefined, done: null, notice: null } : prev))}
          onDownload={() => void runDownload()}
          onClose={() => { downloadRequest.current += 1; setDownload(null) }}
          onFill={() => {
            const prompt = download.done?.prompt
            if (!prompt || !session?.setDraft) return
            session.setDraft(prompt)
            setDownload((prev) =>
              prev?.done ? { ...prev, done: { ...prev.done, filled: true } } : prev,
            )
            setMentorNotice({ tone: 'success', text: t('community.merge.filled') })
          }}
          onCopy={() => {
            const prompt = download.done?.prompt
            if (!prompt) return
            void copyText(prompt).then((copied) => {
              setMentorNotice({
                tone: 'success',
                text: copied ? t('community.merge.copied') : t('community.merge.copyFailed'),
              })
            })
          }}
          onRequest={session?.prepareSync && download.selection === download.currentWorkspaceId ? () => {
            const prompt = download.done?.prompt
            if (!prompt || download.done?.phase !== 'ready') return
            session.prepareSync?.(prompt)
            setDownload(null)
          } : undefined}

        />
      ) : null}

      {exchange?.mode === 'upload' ? (
        <UploadDialog
          t={t}
          proposal={exchange.proposal}
          workspaces={uploadWorkspaces}
          workspacesAvailable={uploadRegistry?.available ?? false}
          workspacesReason={uploadRegistry?.reason ?? null}
          workspaceId={uploadWorkspaceId}
          currentWorkspaceId={uploadCurrentWorkspaceId}
          plan={uploadPlan}
          planLoading={uploadPlanLoading}
          selection={uploadSelected}
          expanded={uploadExpanded}
          busy={session?.uploadTasks
            ? activeUploadWaits.current.has(`mentor:${exchange.proposal.projectId}`) || Boolean(uploadTasks[`mentor:${exchange.proposal.projectId}`]?.progress.running ||
              (uploadTasks[`mentor:${exchange.proposal.projectId}`]?.canCancel && !uploadTasks[`mentor:${exchange.proposal.projectId}`]?.canResume))
            : exchangeBusy}
          progress={uploadTasks[`mentor:${exchange.proposal.projectId}`]?.progress ?? uploadProgress}
          notice={uploadTasks[`mentor:${exchange.proposal.projectId}`]?.canResume
            ? { tone: 'success', text: t('community.upload.resume') }
            : uploadTasks[`mentor:${exchange.proposal.projectId}`]?.result?.error?.message
            ? { tone: 'error', text: uploadTasks[`mentor:${exchange.proposal.projectId}`]!.result!.error!.message }
            : exchangeNotice}
          onSelectWorkspace={(id) => void selectUploadWorkspace(id)}
          onToggleFiles={toggleUploadFiles}
          onToggleExpand={toggleUploadExpand}
          onCancelUpload={session?.uploadTasks && uploadTasks[`mentor:${exchange.proposal.projectId}`]?.canCancel
            ? () => void cancelUpload('mentor', exchange.proposal.projectId) : undefined}
          onUpload={() => void runUpload()}
          onClose={() => {
            uploadSelectionRequest.current += 1
            setExchange(null)
          }}
        />
      ) : null}

      {profileTarget ? (
        <PartyProfileDialog
          t={t}
          party={profileTarget.party}
          isMentor={profileTarget.view.counterpartyIsMentor}
          status={profileTarget.proposal.status}
          onClose={() => setProfileTarget(null)}
        />
      ) : null}

      {acceptConfirm ? (
        <AcceptConfirmDialog
          t={t}
          proposal={acceptConfirm}
          party={viewOf(acceptConfirm).counterparty ?? { id: '', displayName: '' }}
          partyIsMentor={viewOf(acceptConfirm).counterpartyIsMentor}
          iPayer={viewOf(acceptConfirm).iAmPayer}
          balance={state?.tokens?.available ?? null}
          funded={state?.tokens?.funded ?? null}
          grant={state?.tokens?.grant ?? null}
          onCancel={() => setAcceptConfirm(null)}
          onConfirm={() => void confirmAccept()}
        />
      ) : null}

      {account && storagePurchaseScope === accountScope ? (
        <StoragePurchaseDialog
          key={accountScope}
          t={t}
          account={account}
          serverUrl={activeServer}
          storage={storage}
          balance={tokens?.available ?? null}
          post={post}
          onPurchased={(receipt) => {
            if (currentAccountScope.current !== accountScope) return
            setUsage((prev) => prev ? {
              ...prev,
              storage: {
                ...prev.storage,
                capacityBytes: receipt.capacityBytes,
                availableBytes: Math.max(0, receipt.capacityBytes - prev.storage.usedBytes),
              },
            } : prev)
            setState((prev) => prev ? { ...prev, tokens: null } : prev)
            void loadUsage(true)
            void refreshBalance()
          }}
          onRefresh={() => {
            if (currentAccountScope.current !== accountScope) return
            void loadUsage()
            void refreshBalance()
          }}
          onClose={() => setStoragePurchaseScope(null)}
        />
      ) : null}

      {tokenDialog ? (
        <TokenDialog
          t={t}
          tokens={state?.tokens ?? null}
          requests={rechargeRequests}
          loading={rechargeLoading || refreshingBalance}
          amount={rechargeAmount}
          reason={rechargeReason}
          submitting={rechargeSubmitting}
          error={rechargeError}
          receipt={rechargeReceipt}
          onAmount={setRechargeAmount}
          onReason={setRechargeReason}
          onApply={() => void applyRecharge()}
          onRefresh={() => {
            void refreshBalance()
            void loadRechargeRequests()
          }}
          onClose={() => setTokenDialog(false)}
        />
      ) : null}

      <div className="cf-card" style={S.card}>
        <div className="workbench-card-heading network-work-header" style={S.cardHead}>
          <span style={{ marginRight: 4 }}>{t('community.work.title')}</span>
          <MiniTab active={workTab === 'mine'} count={mine?.length ?? null} onClick={() => setWorkTab('mine')}>
            {t('community.tab.mine')}
          </MiniTab>
          {canMentor ? (
            <MiniTab active={workTab === 'mentor'} count={works?.length ?? null} onClick={() => setWorkTab('mentor')}>
              {t('community.tab.mentor')}
            </MiniTab>
          ) : null}
          <MiniTab active={workTab === 'joinable'} count={joinable?.length ?? null} onClick={() => setWorkTab('joinable')}>
            {t('community.tab.joinable')}
          </MiniTab>
          <MiniTab active={workTab === 'mentorship'} count={proposals?.length ?? null} onClick={() => setWorkTab('mentorship')}>
            {t('community.tab.mentorship')}
          </MiniTab>
          <span style={{ flex: '1 1 auto' }} />
          {workTab === 'mine' ? (
            <RefreshIconButton t={t} busy={mineLoading} onClick={() => void loadMine()} />
          ) : null}
          {workTab === 'mentor' && account ? (
            <RefreshIconButton t={t} busy={worksLoading} onClick={() => void loadWorks('SEEK_MENTOR')} />
          ) : null}
          {workTab === 'joinable' && account ? (
            <RefreshIconButton t={t} busy={joinableLoading} onClick={() => void loadWorks('SEEK_STUDENT')} />
          ) : null}
          {workTab === 'mentorship' && account ? (
            <RefreshIconButton t={t} busy={proposalsLoading} onClick={() => void loadProposals()} />
          ) : null}
          {workTab === 'joinable' && !account ? <Badge tone="neutral">{t('community.badge.sample')}</Badge> : null}
        </div>
        <div style={S.cardBody}>
          {publishNotice ? (
            <div className="cf-banner" data-tone={publishNotice.tone === 'success' ? 'success' : 'error'} style={S.inlineRow}>
              <Badge tone={publishNotice.tone === 'success' ? 'success' : 'error'}>
                {publishNotice.tone === 'success'
                  ? t('community.badge.published')
                  : (publishNotice.code ?? t('community.badge.published'))}
              </Badge>
              <span
                style={{
                  color:
                    publishNotice.tone === 'success'
                      ? 'var(--dsw-alias-label-secondary)'
                      : 'var(--dsw-alias-state-error-primary)',
                  fontSize: 'var(--cf-type-label, 12px)',
                  lineHeight: 1.6,
                  flex: '1 1 320px',
                  minWidth: 0,
                }}
              >
                {publishNotice.text}
                {publishNotice.missing && publishNotice.missing.length
                  ? ` ${t('community.hint.publishMissing', { fields: publishNotice.missing.join(' / ') })}`
                  : ''}
              </span>
            </div>
          ) : null}
          {chargeNotice ? (
            <div className="cf-banner" data-tone="brand" style={S.inlineRow}>
              <Badge tone="brand">{t('community.badge.charged')}</Badge>
              <span style={{ ...S.hint, color: 'var(--dsw-alias-label-secondary)' }}>{chargeNotice}</span>
            </div>
          ) : null}
          {mentorNotice ? (
            <div className="cf-banner" data-tone={mentorNotice.tone === 'success' ? 'success' : 'error'} style={S.inlineRow}>
              <Badge tone={mentorNotice.tone === 'success' ? 'success' : 'error'}>
                {mentorNotice.tone === 'success'
                  ? t('community.mentor.badgeDone')
                  : t('community.mentor.badgeFailed')}
              </Badge>
              <span
                style={
                  mentorNotice.tone === 'success'
                    ? S.hint
                    : { ...S.hint, color: 'var(--dsw-alias-state-error-primary)' }
                }
              >
                {mentorNotice.text}
              </span>
            </div>
          ) : null}
          {worksError ? (
            <div className="cf-banner" data-tone="error" style={S.inlineRow}>
              <Badge tone="error">{worksError.code}</Badge>
              <span
                style={{
                  color: 'var(--dsw-alias-state-error-primary)',
                  fontSize: 'var(--cf-type-label, 12px)',
                  lineHeight: 1.6,
                  flex: '1 1 320px',
                  minWidth: 0,
                }}
              >
                {worksError.message}
              </span>
            </div>
          ) : null}
          {joinableError ? (
            <div className="cf-banner" data-tone="error" style={S.inlineRow}>
              <Badge tone="error">{joinableError.code}</Badge>
              <span
                style={{
                  color: 'var(--dsw-alias-state-error-primary)',
                  fontSize: 'var(--cf-type-label, 12px)',
                  lineHeight: 1.6,
                  flex: '1 1 320px',
                  minWidth: 0,
                }}
              >
                {joinableError.message}
              </span>
            </div>
          ) : null}

          {workTab === 'mentorship' ? (
            !account ? (
              <div className="cf-banner" data-tone="warn" style={S.inlineRow}>
                <Badge tone="warn">{t('community.badge.signInRequired')}</Badge>
                <span style={S.hint}>{t('community.hint.mentorSignIn')}</span>
              </div>
            ) : proposalsError ? (
              <div className="cf-banner" data-tone="error" style={S.inlineRow}>
                <Badge tone="error">{proposalsError.code}</Badge>
                <span
                  style={{
                    color: 'var(--dsw-alias-state-error-primary)',
                    fontSize: 'var(--cf-type-label, 12px)',
                    lineHeight: 1.6,
                    flex: '1 1 320px',
                    minWidth: 0,
                  }}
                >
                  {proposalsError.message}
                </span>
                <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={() => void loadProposals()}>
                  {t('community.action.retry')}
                </button>
              </div>
            ) : proposals === null ? (
              <div style={S.hint}>
                {proposalsLoading ? t('community.hint.loading') : t('community.hint.noData')}
              </div>
            ) : trackItems.length === 0 ? (
              <div style={S.hint}>{t('community.hint.mentorEmpty')}</div>
            ) : (
              <div className="cf-list" style={S.list}>
                {trackItems.map(({ p, view }, i) => (
                  <div
                    key={p.id}
                    style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
                  >
                    <div className="cf-list-row" style={S.listRow}>
                      <div
                        style={{
                          minWidth: 0,
                          flex: '1 1 auto',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 3,
                        }}
                      >
                        <div style={S.listTitle}>
                          {proposalWorkLabel(p) ?? t('community.mentor.untitledProject')}
                        </div>
                        <div style={{ ...S.hint, fontSize: 'var(--cf-type-label, 12px)', fontWeight: 560, color: 'var(--dsw-alias-label-secondary)' }}>
                          {view.counterparty?.displayName ?? t('community.mentor.unknownParty')}
                        </div>
                        {typeof p.askingFee === 'number' ? (
                          <div style={S.hint}>
                            {t('community.mentor.askingVsOffer', {
                              asking: p.askingFee,
                              offer: p.totalFee,
                            })}
                          </div>
                        ) : null}
                        <div style={S.hint}>{feeText(p)}</div>
                        {sideSyncHint(t, p, view) ? (
                          <div style={{ ...S.hint, color: 'var(--dsw-alias-state-warn-primary)' }}>
                            {sideSyncHint(t, p, view)}
                          </div>
                        ) : null}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flex: '0 0 auto',
                          flexWrap: 'nowrap',
                        }}
                      >
                      <Badge tone={proposalTone(p.status)}>
                        {translateOr(t, progressLabelKey(p, view), p.status)}
                      </Badge>
                      {canDownloadProposal(p, view) ? (
                        <button
                          type="button"
                          className="cf-btn-ghost"
                          style={S.ghostBtn}
                          title={t('community.tip.download')}
                          onClick={() => void requestDownload(p)}
                        >
                          {t('community.action.download')}
                        </button>
                      ) : null}
                      {p.status === 'ACCEPTED' && !view.iAmOwner ? (
                        <button
                          type="button"
                          className="cf-btn-accent"
                          style={{ ...S.accentBtn, opacity: 0.85 }}
                          title={t('community.tip.upload')}
                          onClick={() => void openExchange(p)}
                        >
                          {t('community.action.upload')}
                        </button>
                      ) : null}
                      {view.counterparty ? (
                        <button
                          type="button"
                          className="cf-btn-ghost"
                          style={S.ghostBtn}
                          title={t(
                            view.counterpartyIsMentor
                              ? 'community.mentor.profileTitle'
                              : 'community.mentor.profileTitleResearcher',
                          )}
                          onClick={() =>
                            setProfileTarget({ proposal: p, view, party: view.counterparty! })
                          }
                        >
                          {t(view.counterpartyIsMentor ? 'community.action.viewMentor' : 'community.action.viewStudent')}
                        </button>
                      ) : null}
                      {view.iAmAcceptor && p.status === 'PROPOSED' ? (
                        <div style={{ display: 'inline-flex', alignItems: 'stretch' }}>
                          <button
                            type="button"
                            className="cf-btn-accent"
                            style={{
                              ...S.accentBtn,
                              borderTopRightRadius: 0,
                              borderBottomRightRadius: 0,
                              opacity: mentorBusy !== null ? 0.55 : 1,
                            }}
                            disabled={mentorBusy !== null}
                            onClick={() => {
                              setMenuFor(null)
                              requestAccept(p)
                            }}
                          >
                            {mentorBusy?.id === p.id && mentorBusy.action === 'accept'
                              ? t('community.action.loading')
                              : t('community.action.accept')}
                          </button>
                          <button
                            type="button"
                            className="cf-btn-accent"
                            style={{
                              ...S.accentBtn,
                              borderLeft: 'none',
                              borderTopLeftRadius: 0,
                              borderBottomLeftRadius: 0,
                              padding: '0 11px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              opacity: mentorBusy !== null ? 0.55 : 1,
                            }}
                            disabled={mentorBusy !== null}
                            title={t('community.action.more')}
                            aria-label={t('community.action.more')}
                            onClick={(e) => {
                              const r = e.currentTarget.getBoundingClientRect()
                              setMenuFor((prev) =>
                                prev?.id === p.id ? null : { id: p.id, proposal: p, x: r.right, y: r.bottom },
                              )
                            }}
                          >
                            ▾
                          </button>
                        </div>
                      ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : workTab === 'mine' ? (
            mineError ? (
              <div className="cf-banner" data-tone="error" style={S.inlineRow}>
                <Badge tone="error">{mineError.code}</Badge>
                <span
                  style={{
                    color: 'var(--dsw-alias-state-error-primary)',
                    fontSize: 'var(--cf-type-label, 12px)',
                    lineHeight: 1.6,
                    flex: '1 1 320px',
                    minWidth: 0,
                  }}
                >
                  {mineError.message}
                </span>
                <button type="button" className="cf-btn-ghost" style={S.ghostBtn} onClick={() => void loadMine()}>

                  {t('community.action.retry')}</button>
              </div>
            ) : mineRegistry && !mineRegistry.available ? (
              <div className="cf-banner" data-tone="warn" style={S.inlineRow}>
                <Badge tone="warn">{t('community.badge.registryUnavailable')}</Badge>
                <span style={S.hint}>
                  {mineRegistry.reason ?? t('community.hint.registryUnavailable')}
                </span>
              </div>
            ) : mine === null ? (
              <div style={S.hint}>{mineLoading ? t('community.hint.loading') : t('community.hint.noData')}</div>
            ) : mine.length === 0 ? (
              <div style={S.hint}>

                {t('community.hint.mineEmpty')}</div>
            ) : (
              <div className="cf-list" style={S.list}>
                {mine.map((w, i) => (
                  <div
                    key={w.id}
                    style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
                  >
                    <div className="cf-list-row" style={{ ...S.listRow, alignItems: 'flex-start' }}>
                      <div style={{ minWidth: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={S.listTitle}>{workLabelOf(w)}</div>
                        <div style={{ ...S.hint, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          {w.stage ? (
                            <span>{translateOr(t, `progress.stage.${w.stage.id}`, w.stage.label)}</span>
                          ) : null}
                          <ProgressBar value={w.overall} />
                          {w.paper ? <span>{t('community.hint.paper')}</span> : null}
                          {w.counts
                            .filter((c) => c.value > 0)
                            .slice(0, 4)
                            .map((c) => (
                              <span key={c.key}>
                                {translateOr(t, `progress.count.${c.key}`, c.key)} {c.value}
                              </span>
                            ))}
                        </div>
                        {w.counts.some((c) => c.value > 0 && c.detail) ? (
                          <div style={{ ...S.hint, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                            {w.counts
                              .filter((c) => c.value > 0 && c.detail)
                              .slice(0, 4)
                              .map((c) => (
                                <span key={`d-${c.key}`}>
                                  {t(`progress.count.${c.detail!.code}`, { count: c.detail!.count })}
                                </span>
                              ))}
                          </div>
                        ) : null}
                        {w.detached ? (
                          <div style={S.hint}>{t('community.hint.detachedWork')}</div>
                        ) : null}
                        <div
                          style={{
                            ...S.mono,
                            color: 'var(--dsw-alias-label-tertiary)',
                            display: 'flex',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                          title={w.researchRoot}
                        >
                          {w.workId ? <span>{w.workId}</span> : null}
                          {w.path ? <span>{w.path}</span> : null}
                        </div>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          flex: '0 0 auto',
                        }}
                      >
                        {w.published.length > 0 ? (
                          <Badge tone="success">{t('community.badge.inNetwork')}</Badge>
                        ) : null}
                        {w.detached ? null : (() => {
                          const plan = publishActionPlan(
                            canMentor,
                            w.published.map((r) => r.direction),
                          )
                          const busyHere = activeUploadWaits.current.has(`publish:${w.id}`) || dialogLoading?.id === w.id
                          const busyLabel =
                            publishing?.id === w.id
                              ?
                                `${t('community.action.publishing')}${
                                  publishProgress && publishProgress.totalBytes > 0
                                    ? ` ${Math.min(100, Math.round((publishProgress.sentBytes / publishProgress.totalBytes) * 100))}%`
                                    : ''
                                }`
                              : t('community.action.loading')
                          const disabled = !account || (!session?.uploadTasks && publishing !== null) || dialogLoading !== null
                          return (
                            <div style={{ opacity: account && !busyHere && disabled ? 0.55 : 1 }}>
                              <PublishButton
                                t={t}
                                item={plan.primary}
                                more={plan.more}
                                busyHere={busyHere}
                                busyLabel={busyLabel}
                                disabled={disabled}
                                onPick={(direction) => void openPublish(w, direction)}
                              />
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : workTab === 'joinable' ? (
            !account ? (
              <>
                <div className="cf-list" style={S.list}>
                  {SAMPLE_WORKS.map((w, i) => (
                    <div
                      key={w.titleKey}
                      style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
                    >
                      <WorkRow
                        t={t}
                        title={t(w.titleKey)}
                        fields={[t(w.fieldsKey)]}
                        stage={w.stage}
                        progress={w.progress}
                        disabled
                        busy={null}
                        expanded={false}
                        onSummary={() => undefined}
                        onBrief={() => undefined}
                      />
                    </div>
                  ))}
                </div>
                <div style={S.hint}>{t('community.hint.sampleFootnote')}</div>
              </>
            ) : joinable === null ? (
              <div style={S.hint}>{joinableLoading ? t('community.hint.loadingWork') : t('community.hint.noData')}</div>
            ) : joinable.length === 0 ? (
              <div style={S.hint}>{t('community.hint.noJoinable')}</div>
            ) : (
              <div className="cf-list" style={S.list}>
                {joinable.map((w, i) => {
                  const expanded = open?.projectId === w.projectId
                  const busyKind = detailBusy?.projectId === w.projectId ? detailBusy.kind : null
                  const bidded = myResearcherProposalByProject.get(w.projectId)
                  const canBid = detailRead.has(w.projectId) || briefFree(w)
                  return (
                    <div
                      key={w.projectId}
                      style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
                    >
                      <WorkRow
                        t={t}
                        title={workLabelOf(w)}
                        author={w.owner?.displayName ?? null}
                        price={askingFeeText(t, w.direction, w.askingFee)}
                        fields={w.researchFields}
                        stage={w.stage}
                        progress={w.progress}
                        updatedAt={w.updatedAt}
                        disabled={false}
                        busy={busyKind}
                        expanded={expanded}
                        briefFree={briefFree(w)}
                        onSummary={() => void toggleSummary(w)}
                        onBrief={() => requestBrief(w)}
                        below={
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {bidded ? (
                              <Badge tone={proposalTone(bidded.status)}>
                                {translateOr(t, progressLabelKey(bidded, proposalView(bidded, myAccountId)), bidded.status)}
                              </Badge>
                            ) : null}
                            {canBid ? (
                              <button
                                type="button"
                                className="cf-btn-accent"
                                style={{ ...S.accentBtn, opacity: bidded ? 0.55 : 1 }}
                                disabled={Boolean(bidded) || proposeBusy}
                                title={bidded ? t('community.tip.bidded') : t('community.tip.bid')}
                                onClick={() => void openPropose(w)}
                              >
                                {t('community.action.bid')}
                              </button>
                            ) : null}
                          </div>
                        }
                      />
                      {expanded && detail?.projectId === w.projectId ? (
                        <WorkDetail t={t} work={detail.work} brief={detail.brief} />
                      ) : null}
                    </div>
                  )
                })}
              </div>
            )
          ) : works === null ? (
            <div style={S.hint}>{worksLoading ? t('community.hint.loadingWork') : t('community.hint.noData')}</div>
          ) : works.length === 0 ? (
            <div style={S.hint}>{t('community.hint.noDiscoverable')}</div>
          ) : (
            <div className="cf-list" style={S.list}>
              {works.map((w, i) => {
                const expanded = open?.projectId === w.projectId
                const busyKind = detailBusy?.projectId === w.projectId ? detailBusy.kind : null
                const proposed = myMentorProposalByProject.get(w.projectId)
                const canPropose = detailRead.has(w.projectId) || briefFree(w)
                return (
                  <div
                    key={w.projectId}
                    style={i === 0 ? undefined : { borderTop: '1px solid var(--dsw-alias-border-l1)' }}
                  >
                    <WorkRow
                      t={t}
                      title={workLabelOf(w)}
                      author={w.owner?.displayName ?? null}
                      price={askingFeeText(t, w.direction, w.askingFee)}
                      fields={w.researchFields}
                      stage={w.stage}
                      progress={w.progress}
                      updatedAt={w.updatedAt}
                      disabled={false}
                      busy={busyKind}
                      expanded={expanded}
                      briefFree={briefFree(w)}
                      onSummary={() => void toggleSummary(w)}
                      onBrief={() => requestBrief(w)}
                      below={
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          {proposed ? (
                            <Badge tone={proposalTone(proposed.status)}>
                              {translateOr(
                                t,
                                progressLabelKey(proposed, proposalView(proposed, myAccountId)),
                                proposed.status,
                              )}
                            </Badge>
                          ) : null}
                          {canPropose ? (
                            <button
                              type="button"
                              className="cf-btn-accent"
                              style={{ ...S.accentBtn, opacity: proposed ? 0.55 : 1 }}
                              disabled={Boolean(proposed) || proposeBusy}
                              title={proposed ? t('community.tip.proposed') : t('community.tip.propose')}
                              onClick={() => void openPropose(w)}
                            >
                              {t('community.action.propose')}
                            </button>
                          ) : null}
                        </div>
                      }
                    />
                    {expanded && detail?.projectId === w.projectId ? (
                      <WorkDetail t={t} work={detail.work} brief={detail.brief} />
                    ) : null}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </>
  )
}


function SystemTab({
  retrieval,
  tectonic,
  onRecheck,
  onSaveKey,
  onClearKey,
  t,
}: {
  retrieval: HostState['retrieval']
  tectonic: HostDependency | null
  onRecheck: () => Promise<HostDependency | null>
  onSaveKey: (key: string) => Promise<string | null>
  onClearKey: () => Promise<string | null>
  t: Translate
}): JSX.Element {
  const { configured, source, envVar } = retrieval
  const keyInputId = React.useId()
  const [draft, setDraft] = React.useState('')
  const [busy, setBusy] = React.useState<'save' | 'clear' | null>(null)
  const [notice, setNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [dependencyNotice, setDependencyNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [checking, setChecking] = React.useState(false)
  const [dep, setDep] = React.useState<HostDependency | null>(tectonic)
  React.useEffect(() => {
    setDep(tectonic)
  }, [tectonic])

  const save = async (): Promise<void> => {
    if (busy || !draft.trim()) return
    setBusy('save')
    setNotice(null)
    try {
      const failure = await onSaveKey(draft.trim())
      if (failure !== null) {
        setNotice({ tone: 'error', text: t('system.retrieval.saveFailed', { detail: failure }) })
        return
      }
      setDraft('')
      setNotice({ tone: 'success', text: t('system.retrieval.saved') })
    } finally {
      setBusy(null)
    }
  }

  const clear = async (): Promise<void> => {
    if (busy) return
    setBusy('clear')
    setNotice(null)
    try {
      const failure = await onClearKey()
      if (failure !== null) {
        setNotice({ tone: 'error', text: t('system.retrieval.clearFailed', { detail: failure }) })
        return
      }
      setDraft('')
      setNotice({ tone: 'success', text: t('system.retrieval.cleared') })
    } finally {
      setBusy(null)
    }
  }

  const recheck = async (): Promise<void> => {
    setChecking(true)
    setDependencyNotice(null)
    try {
      const next = await onRecheck()
      setDep(next)
      if (next?.available) {
        setDependencyNotice({
          tone: 'success',
          text: t('system.dependency.available', { version: next.version ? `: ${next.version}` : '' }),
        })
      } else {
        setDependencyNotice({ tone: 'error', text: t('system.dependency.missing') })
      }
    } finally {
      setChecking(false)
    }
  }

  return (
    <>
      <div className="cf-card" style={S.card}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('system.dependency.title')}
          <span style={{ flex: '1 1 auto' }} />
          {dep === null ? (
            <Badge tone="neutral">{t('system.status.unknown')}</Badge>
          ) : dep.available ? (
            <Badge tone="success">{t('system.status.installed')}</Badge>
          ) : (
            <Badge tone="warn">{t('system.status.notInstalled')}</Badge>
          )}
        </div>
        <div style={S.cardBody}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ ...S.mono, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' }}>tectonic</span>
            {dep?.version ? <span style={S.hint}>{dep.version}</span> : null}
            {dep?.path ? <span style={{ ...S.hint, ...S.mono, opacity: 0.85 }}>{dep.path}</span> : null}
            {dep?.viaEnv ? (
              <span style={S.hint}>{t('system.dependency.viaEnv', { envVar: dep.envVar })}</span>
            ) : null}
            <span style={{ flex: '1 1 auto' }} />
            <button
              type="button"
              className="cf-btn-ghost"
              style={{ ...S.ghostBtn, opacity: checking ? 0.55 : 1 }}
              disabled={checking}
              onClick={() => void recheck()}
            >
              {checking ? t('system.dependency.checking') : t('system.dependency.recheck')}
            </button>
          </div>

          {dependencyNotice ? (
            <div
              role={dependencyNotice.tone === 'error' ? 'alert' : 'status'}
              style={{ ...S.hint, color: `var(--dsw-alias-state-${dependencyNotice.tone}-primary)` }}
            >
              {dependencyNotice.text}
            </div>
          ) : null}

          {dep && !dep.available ? (
            <div style={{ ...S.hint, lineHeight: 2, marginTop: 8 }}>
              {t('system.dependency.installIntro')}
              <br />
              <span style={S.mono}>brew install tectonic</span>
              <br />
              <span style={S.mono}>mamba install -c conda-forge tectonic</span>
              <br />
              <span style={S.mono}>cargo install tectonic</span>
              <br />
              {t('system.dependency.installOutro', { envVar: dep.envVar || 'CONVFUSION_TECTONIC' })}
            </div>
          ) : null}
        </div>
      </div>

      <div className="cf-card" style={S.card}>
        <div className="workbench-card-heading" style={S.cardHead}>
          {t('system.retrieval.title')}
          <span style={{ flex: '1 1 auto' }} />
          {configured ? (
            <Badge tone="success">{t('system.status.configured')}</Badge>
          ) : (
            <Badge tone="warn">{t('system.status.notConfigured')}</Badge>
          )}
        </div>
        <div style={S.cardBody}>
          <div style={{ ...S.field, flex: 'initial' }}>
            <label htmlFor={keyInputId} style={S.label}>OpenAlex API Key</label>
            <input
              id={keyInputId}
              className="cf-input"
              style={S.input}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draft}
              disabled={busy !== null}
              placeholder={configured ? '••••••••' : t('system.retrieval.placeholderPaste')}
              title={t('system.retrieval.secretHint')}
              onChange={(e) => { setDraft(e.target.value); setNotice(null) }}
            />
            {!configured ? (
              <div style={S.hint}>

                {t('system.retrieval.notConfigured')}<span style={S.mono}>openalex.org</span>  {t('system.retrieval.notConfiguredAction')}</div>
            ) : source === 'env' ? (
              <div style={S.hint}>

                {t('system.retrieval.envFrom')}<span style={S.mono}>{envVar}</span>  {t('system.retrieval.envFromAction')}</div>
            ) : null}
          </div>

          <div className="cf-footer" style={S.footer}>
            {notice ? (
              <span
                role={notice.tone === 'error' ? 'alert' : 'status'}
                style={{ marginRight: 'auto', fontSize: 'var(--cf-type-label, 12px)', color: `var(--dsw-alias-state-${notice.tone}-primary)` }}
              >
                {notice.text}
              </span>
            ) : null}
            {source === 'settings' ? (
              <button
                type="button"
                className="cf-btn-ghost"
                style={{ ...S.ghostBtn, opacity: busy ? 0.55 : 1 }}
                disabled={busy !== null}
                onClick={() => void clear()}
              >
                {t(busy === 'clear' ? 'system.retrieval.clearing' : 'system.retrieval.clear')}
              </button>
            ) : null}
            <button
              type="button"
              className="cf-btn-primary"
              style={{ ...S.primaryBtn, opacity: draft.trim() && !busy ? 1 : 0.55 }}
              disabled={!draft.trim() || busy !== null}
              onClick={() => void save()}
            >
              {busy === 'save' ? t('settings.editor.saving') : t('settings.editor.save')}
            </button>
          </div>
        </div>
      </div>
    </>
  )
}

export default ConvFusionProjectSettings
