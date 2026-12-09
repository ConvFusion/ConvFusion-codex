import React from 'react'
import { CommunityTab, ConvFusionProjectSettings, DecisionAssistControl, type SettingsSend } from './settings.js'
import type { Translate } from './i18n/index.js'

const categories = ['user', 'server', 'research', 'system'] as const
type Category = (typeof categories)[number]
export type WorkbenchLanguage = 'zh' | 'en'
export type UpdateCheckResult = { status: 'checking' | 'current' | 'unavailable' } | { status: 'available'; version: string } | null

type UpdateSettings = {
  version: string
  automatic: boolean
  result: UpdateCheckResult
  onChange: (enabled: boolean) => Promise<void>
  onCheck: () => void
}

export function WorkbenchSettings({ send, t, language, onLanguageChange, updates }: {
  send: SettingsSend
  t: Translate
  language: WorkbenchLanguage
  onLanguageChange: (language: WorkbenchLanguage) => void
  updates: UpdateSettings
}): JSX.Element {
  const [category, setCategory] = React.useState<Category>('user')

  const panels: Record<Category, () => JSX.Element> = {
    user: () => <>
      <div className="preferences-card">
        <label className="preferences-row">
          <span className="preferences-row-title">{t('workbench.settings.language')}</span>
          <select value={language} onChange={(e) => onLanguageChange(e.target.value as WorkbenchLanguage)}>
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <PluginUpdateSettings updates={updates} t={t} />
      <CommunityTab send={send} initial={null} t={t} view="user-settings" />
    </>,
    server: () => <CommunityTab send={send} initial={null} t={t} view="server-settings" />,
    research: () => <ResearchSettings send={send} t={t} />,
    system: () => <ConvFusionProjectSettings send={send} t={t} view="system" />,
  }

  return <section className="preferences" aria-labelledby="preferences-title">
    <h2 id="preferences-title">{t('workbench.settings.title')}</h2>
    <div className="preferences-layout">
      <nav className="preferences-nav" aria-label={t('workbench.settings.categories')}>
        {categories.map((item) => (
          <button key={item} type="button" aria-current={category === item ? 'true' : undefined}
            onClick={() => setCategory(item)}>{t(`workbench.settings.category.${item}`)}</button>
        ))}
      </nav>
      <section key={category} className="preferences-content" aria-labelledby="preferences-category">
        <h3 id="preferences-category">{t(`workbench.settings.category.${category}`)}</h3>
        {panels[category]()}
      </section>
    </div>
  </section>
}

function PluginUpdateSettings({ updates, t }: { updates: UpdateSettings; t: Translate }): JSX.Element {
  const [saving, setSaving] = React.useState(false)
  const [saveFailed, setSaveFailed] = React.useState(false)
  const checkboxId = React.useId()
  const checking = updates.result?.status === 'checking'
  const setAutomatic = async (enabled: boolean) => {
    setSaveFailed(false)
    setSaving(true)
    try {
      await updates.onChange(enabled)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const result = updates.result
  return <div className="preferences-card">
    <h4>{t('workbench.updates.title')}</h4>
    <p style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 'var(--cf-type-label)' }}>{t('workbench.updates.installed', { version: updates.version })}</p>
    <label className="preferences-check" htmlFor={checkboxId}>
      <input id={checkboxId} type="checkbox" checked={updates.automatic} disabled={saving}
        onChange={(event) => { void setAutomatic(event.target.checked) }} />
      {t('workbench.updates.automatic')}
    </label>
    {saveFailed && <p role="alert">{t('workbench.updates.saveFailed')}</p>}
    <div className="plugin-update-actions">
      <button type="button" aria-disabled={checking || undefined} onClick={() => { if (!checking) updates.onCheck() }}>
        {t(checking ? 'workbench.updates.checking' : 'workbench.updates.check')}
      </button>
      <p role="status">{result && result.status !== 'checking' && (
        result.status === 'available' ? t('workbench.updates.available', { version: result.version }) : t(`workbench.updates.${result.status}`)
      )}</p>
    </div>
  </div>
}

type ContinuationPolicy = { enabled: boolean; maxRounds: number }
type TrajectoryState = {
  loggedIn: boolean
  captureEnabled: boolean
  captureEpoch: number
  workspaceRecognized: boolean
  workspacePolicy: 'inherit_account' | 'disabled'
  effectiveActive: boolean
  captureMode: string | null
  pendingEvents: number
  pendingBlobs: number
  uploadedEvents: number
  uploadedBlobs: number
  lastUploadedAt: string | null
  lastError: string | null
}
type ResearchPreference = 'decision' | 'autoContinue' | 'autoContinueMaxRounds' | 'trajectoryConsent' | 'trajectoryWorkspacePolicy' | 'trajectoryFlush'

function ResearchSettings({ send, t }: { send: SettingsSend; t: Translate }): JSX.Element {
  const [decision, setDecision] = React.useState<boolean | null>(null)
  const [policy, setPolicy] = React.useState<ContinuationPolicy | null>(null)
  const [trajectory, setTrajectory] = React.useState<TrajectoryState | null>(null)
  const [rounds, setRounds] = React.useState('')
  const [saving, setSaving] = React.useState<ResearchPreference | null>(null)
  const [decisionError, setDecisionError] = React.useState('')
  const [trajectoryError, setTrajectoryError] = React.useState('')
  const [continuationError, setContinuationError] = React.useState('')

  React.useEffect(() => {
    const controller = new AbortController()
    const load = async (endpoint: string, apply: (value: unknown) => void, fail: (message: string) => void, payload: Record<string, unknown> = {}) => {
      try {
        const res = await send(endpoint, payload, controller.signal)
        if (!res.ok) throw new Error(res.error?.message ?? t('settings.error.unknown'))
        if (!controller.signal.aborted) apply(res.value)
      } catch (error) {
        if (!controller.signal.aborted) fail(error instanceof Error ? error.message : String(error))
      }
    }
    void load('account/state', (value) => setDecision((value as { decisionAssistEnabled?: boolean }).decisionAssistEnabled !== false), setDecisionError)
    void load('codex/trajectory/state', (value) => setTrajectory(value as TrajectoryState), setTrajectoryError, { refresh: true })
    void load('codex/continuation', (value) => {
      const next = value as ContinuationPolicy
      setPolicy(next)
      setRounds(String(next.maxRounds))
    }, setContinuationError)
    return () => controller.abort()
  }, [send, t])

  const save = async (field: ResearchPreference, value?: boolean | number | string) => {
    if (saving) return
    const setError = field === 'decision'
      ? setDecisionError
      : (field === 'trajectoryConsent' || field === 'trajectoryWorkspacePolicy' || field === 'trajectoryFlush')
      ? setTrajectoryError
      : setContinuationError
    setSaving(field)
    setError('')
    try {
      const result = field === 'decision'
        ? await send('account/decision-assist', { enabled: value })
        : field === 'trajectoryConsent'
        ? await send('codex/trajectory/consent', { enabled: Boolean(value) })
        : field === 'trajectoryWorkspacePolicy'
        ? await send('codex/trajectory/workspace-policy', { policy: value })
        : field === 'trajectoryFlush'
        ? await send('codex/trajectory/flush', {})
        : await send('codex/settings', { field, value })
      if (!result.ok) throw new Error(result.error?.message ?? t('settings.error.unknown'))
      if (field === 'decision') setDecision((result.value as { decisionAssistEnabled?: boolean }).decisionAssistEnabled !== false)
      else if (field === 'trajectoryConsent' || field === 'trajectoryWorkspacePolicy' || field === 'trajectoryFlush') {
        setTrajectory(result.value as TrajectoryState)
      } else setPolicy((old) => old && (field === 'autoContinue'
        ? { ...old, enabled: value as boolean }
        : { ...old, maxRounds: value as number }))
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(null)
    }
  }

  const roundLimit = Number(rounds)
  const validLimit = rounds.trim() !== '' && Number.isInteger(roundLimit) && roundLimit >= 0 && roundLimit <= 100
  const trajectoryStatusLabel = !trajectory || !trajectory.captureEnabled
    ? t('workbench.settings.trajectoryPaused')
    : trajectory.workspaceRecognized && trajectory.workspacePolicy === 'disabled'
    ? t('workbench.settings.trajectoryExcluded')
    : t('workbench.settings.trajectoryActive')
  return <>
    <div className="preferences-card">
      <h4>{t('workbench.settings.decision')}</h4>
      <DecisionAssistControl checked={decision === true} disabled={decision === null || saving !== null} t={t}
        onChange={(enabled) => { void save('decision', enabled) }} />
      {decisionError && <p role="alert">{decisionError}</p>}
    </div>
    <div className="preferences-card">
      <h4>{t('workbench.settings.trajectory')}</h4>
      <p style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 'var(--cf-type-label)' }}>{t('workbench.settings.trajectoryDescription')}</p>
      {trajectory && !trajectory.loggedIn ? (
        <p style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 'var(--cf-type-label)' }}>{t('workbench.settings.trajectorySignIn')}</p>
      ) : (
        <>
          <label className="preferences-check">
            <input type="checkbox" disabled={!trajectory || saving !== null} checked={trajectory?.captureEnabled ?? false}
              onChange={(e) => { void save('trajectoryConsent', e.target.checked) }} />
            <span>{t('workbench.settings.trajectoryEnable')}</span>
          </label>
          {trajectory?.workspaceRecognized && (
            <label className="preferences-check">
              <input type="checkbox" disabled={saving !== null} checked={trajectory.workspacePolicy === 'disabled'}
                onChange={(e) => { void save('trajectoryWorkspacePolicy', e.target.checked ? 'disabled' : 'inherit_account') }} />
              <span>{t('workbench.settings.trajectoryWorkspaceOptOut')}</span>
            </label>
          )}
          {trajectory && (
            <div className="plugin-update-actions">
              <button type="button" disabled={saving !== null || !trajectory.captureEnabled}
                onClick={() => { void save('trajectoryFlush') }}>
                {t(saving === 'trajectoryFlush' ? 'workbench.settings.trajectoryFlushing' : 'workbench.settings.trajectoryFlush')}
              </button>
              <p role="status" style={{ color: 'var(--dsw-alias-label-secondary)', fontSize: 'var(--cf-type-label)' }}>
                {t('workbench.settings.trajectoryStatus', {
                  status: trajectoryStatusLabel,
                  mode: trajectory.captureMode ?? t('workbench.settings.trajectoryModePending'),
                  pending: String(trajectory.pendingEvents),
                  uploaded: String(trajectory.uploadedEvents),
                })}
              </p>
            </div>
          )}
        </>
      )}
      {(trajectoryError || trajectory?.lastError) && <p role="alert">{trajectoryError || trajectory?.lastError}</p>}
    </div>
    <div className="preferences-card">
      <h4>{t('workbench.settings.continuation')}</h4>
      <label className="preferences-check">
        <input type="checkbox" disabled={!policy || saving !== null} checked={policy?.enabled ?? false}
          onChange={(e) => { void save('autoContinue', e.target.checked) }} />
        <span>{t('workbench.settings.autoContinue')}</span>
      </label>
      <form className="preferences-form" onSubmit={(e) => {
        e.preventDefault()
        if (policy && validLimit && roundLimit !== policy.maxRounds) void save('autoContinueMaxRounds', roundLimit)
      }}>
        <label className="preferences-row">
          <span>{t('workbench.settings.continuationLimit')}</span>
          <input type="number" min={0} max={100} step={1} required value={rounds}
            disabled={!policy || saving !== null} onChange={(e) => setRounds(e.target.value)} />
        </label>
        <button type="submit" disabled={!policy || !validLimit || roundLimit === policy.maxRounds || saving !== null}>
          {t(saving === 'autoContinueMaxRounds' ? 'settings.editor.saving' : 'settings.editor.save')}
        </button>
      </form>
      {continuationError && <p role="alert">{continuationError}</p>}
    </div>
  </>
}
