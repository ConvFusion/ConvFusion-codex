import React from 'react'
import { GPU_PROBE_TTL_MS, type GpuActivitySnapshot, type GpuWorkspaceSummary, type TimedGpuActivity } from './gpu-host-types.js'
import { GpuUsagePanel, type GpuProbe } from './gpu-usage-panel.js'
import type { Translate } from './i18n/index.js'
import { copyText, type SettingsSend } from './settings.js'

type HostsState =
  | { status: 'loading' | 'signed-out' | 'unsupported' | 'error' }
  | { status: 'ready'; hosts: GpuWorkspaceSummary[]; refreshFailed: boolean }

type ConnectionPanel =
  | { hostId: string; mode: 'codex' }
  | { hostId: string; mode: 'ssh'; outcome?: { command: string } | { error: string } }

const GPU_PROBE_CONCURRENCY = 4
const canProbe = (host: GpuWorkspaceSummary) => host.workspaceStatus === 'ready' &&
  host.localIdentity === true && (host.networkAccess === 'existing' || host.networkAccess === 'accepted')

export function GpuHostsPanel({ send, t }: { send: SettingsSend; t: Translate }): JSX.Element {
  const [state, setState] = React.useState<HostsState>({ status: 'loading' })
  const [query, setQuery] = React.useState({ refresh: false })
  const [refreshing, setRefreshing] = React.useState(false)
  const [checkingIdentity, setCheckingIdentity] = React.useState(false)
  const [actionHost, setActionHost] = React.useState<string | null>(null)
  const [actionError, setActionError] = React.useState('')
  const [probes, setProbes] = React.useState<Record<string, GpuProbe>>({})
  const [probing, setProbing] = React.useState<'batch' | 'single' | null>(null)
  const probeController = React.useRef<AbortController | null>(null)
  const [connection, setConnection] = React.useState<ConnectionPanel | null>(null)
  const [copyFeedback, setCopyFeedback] = React.useState<{ hostId: string; target: 'prompt' | 'ssh'; ok: boolean } | null>(null)
  const toastRef = React.useRef<HTMLDivElement>(null)
  const panelId = React.useId()
  const toast = copyFeedback?.target === 'ssh'
    ? t(copyFeedback.ok ? 'gpu.workspace.commandCopied' : 'gpu.workspace.commandCopyFailed') : ''

  React.useEffect(() => {
    if (!copyFeedback) return
    const timer = setTimeout(() => setCopyFeedback(null), copyFeedback.target === 'ssh' ? 2800 : 1800)
    return () => clearTimeout(timer)
  }, [copyFeedback])

  React.useEffect(() => {
    const popup = toastRef.current
    if (typeof popup?.showPopover !== 'function') return
    if (toast && !popup.matches(':popover-open')) popup.showPopover()
    else if (!toast && popup.matches(':popover-open')) popup.hidePopover()
  }, [toast])

  React.useEffect(() => {
    return () => probeController.current?.abort()
  }, [])

  React.useEffect(() => {
    const expiresAt = Object.values(probes).reduce((earliest, probe) =>
      probe.status === 'checking' ? earliest : Math.min(earliest, probe.checkedAt + GPU_PROBE_TTL_MS), Infinity)
    if (!Number.isFinite(expiresAt)) return
    const timer = setTimeout(() => {
      const now = Date.now()
      setProbes((current) => Object.fromEntries(Object.entries(current).filter(([, probe]) =>
        probe.status === 'checking' || now - probe.checkedAt < GPU_PROBE_TTL_MS)))
    }, Math.max(0, expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [probes])

  React.useEffect(() => {
    const controller = new AbortController()
    setCheckingIdentity(false)
    const applyList = (result: Awaited<ReturnType<SettingsSend>>) => {
      if (!result.ok) {
        const code = result.error?.code
        setState({ status: code === 'not-configured' || code === 'invalid-key' ? 'signed-out'
          : code === 'gpu-hosts-unavailable' ? 'unsupported' : 'error' })
        return null
      }
      const hosts = result.value as GpuWorkspaceSummary[]
      const refreshFailed = 'refreshFailed' in result && result.refreshFailed === true
      setState({ status: 'ready', hosts, refreshFailed })
      return refreshFailed ? null : hosts
    }
    void send('gpu/workspaces', { refresh: query.refresh, deferIdentity: true, includeActivity: true }, controller.signal).then(async (result) => {
      if (controller.signal.aborted) return
      const hosts = applyList(result)
      const recent = result.ok && 'recentActivity' in result ? result.recentActivity as Record<string, TimedGpuActivity> : {}
      const now = Date.now()
      setProbes(Object.fromEntries(Object.entries(recent)
        .filter(([, sample]) => now - sample.checkedAt < GPU_PROBE_TTL_MS)
        .map(([id, sample]) => [id, { ...sample, status: 'complete' }])))
      setRefreshing(false)
      if (!hosts?.some((host) => host.workspaceStatus === 'ready' && host.localIdentity === null)) return
      setCheckingIdentity(true)
      try {
        const confirmed = await send('gpu/workspaces', {}, controller.signal)
        if (!controller.signal.aborted) applyList(confirmed)
      } catch {
        // The visible cards still describe the last authenticated inventory.
      } finally {
        if (!controller.signal.aborted) setCheckingIdentity(false)
      }
    }).catch(() => {
      if (!controller.signal.aborted) setState({ status: 'error' })
    }).finally(() => {
      if (!controller.signal.aborted) setRefreshing(false)
    })
    return () => controller.abort()
  }, [send, query])

  const loading = state.status === 'loading' || refreshing
  const eligibleHosts = state.status === 'ready' ? state.hosts.filter(canProbe) : []
  const probeHosts = async (hosts: GpuWorkspaceSummary[], mode: 'batch' | 'single') => {
    if (loading || actionHost || probeController.current || !hosts.length) return
    const controller = new AbortController()
    probeController.current = controller
    setProbing(mode)
    setProbes((current) => ({ ...current, ...Object.fromEntries(hosts.map(({ id }) => [id, { status: 'checking' }])) }))
    let next = 0
    const worker = async () => {
      while (!controller.signal.aborted && next < hosts.length) {
        const { id } = hosts[next++]
        let probe: GpuProbe
        try {
          const result = await send('gpu/workspace-activity', { hostId: id, remember: true }, controller.signal)
          probe = result.ok
            ? { status: 'complete', activity: result.value as GpuActivitySnapshot,
              checkedAt: 'checkedAt' in result && typeof result.checkedAt === 'number' ? result.checkedAt : Date.now() }
            : { status: 'error', checkedAt: Date.now() }
        } catch {
          probe = { status: 'error', checkedAt: Date.now() }
        }
        if (!controller.signal.aborted) setProbes((current) => ({ ...current, [id]: probe }))
      }
    }
    try {
      await Promise.all(Array.from({ length: Math.min(hosts.length, GPU_PROBE_CONCURRENCY) }, worker))
    } finally {
      probeController.current = null
      if (!controller.signal.aborted) setProbing(null)
    }
  }
  const refresh = () => {
    if (loading || actionHost || probeController.current) return
    setConnection(null)
    setCopyFeedback(null)
    setActionError('')
    setRefreshing(true)
    setQuery({ refresh: true })
  }
  const requestWorkspace = async (host: GpuWorkspaceSummary) => {
    if (loading || actionHost || probeController.current) return
    setActionHost(host.id)
    setActionError('')
    setConnection(null)
    try {
      const result = await send('gpu/workspace-request', { hostId: host.id })
      if (!result.ok) {
        setActionError(result.error?.message || t('gpu.workspace.actionError'))
      } else {
        setRefreshing(true)
        setQuery({ refresh: false })
      }
    } catch {
      setActionError(t('gpu.workspace.actionError'))
    } finally {
      setActionHost(null)
    }
  }
  const toggleConnection = async (hostId: string, mode: ConnectionPanel['mode']) => {
    if (connection?.hostId === hostId && connection.mode === mode) {
      setConnection(null)
      return
    }
    const selected: ConnectionPanel = { hostId, mode }
    setConnection(selected)
    if (selected.mode !== 'ssh') return
    let outcome: NonNullable<typeof selected.outcome>
    try {
      const result = await send('gpu/workspace-connection', { hostId })
      outcome = result.ok
        ? { command: (result.value as { command: string }).command }
        : { error: result.error?.message || t('gpu.workspace.actionError') }
    } catch {
      outcome = { error: t('gpu.workspace.actionError') }
    }
    setConnection((current) => current === selected ? { ...selected, outcome } : current)
  }
  const copy = async (hostId: string, target: 'prompt' | 'ssh', text: string) => {
    const ok = await copyText(text)
    setCopyFeedback({ hostId, target, ok })
  }
  const status = loading ? t('gpu.loading') : state.status === 'ready'
    ? state.hosts.length ? t('gpu.assigned', { count: state.hosts.length }) : t('gpu.empty')
    : t(`gpu.${state.status}`)

  return <section className="gpu-panel" aria-labelledby="gpu-hosts-title">
    <div className="gpu-panel-header">
      <h2 id="gpu-hosts-title">{t('gpu.title')}</h2>
      <div className="gpu-panel-actions">
        <button type="button" aria-disabled={loading || Boolean(actionHost || probing) || undefined} onClick={refresh}>{t('gpu.refresh')}</button>
        <button type="button" aria-disabled={loading || Boolean(actionHost || probing) || !eligibleHosts.length || undefined}
          onClick={() => { void probeHosts(eligibleHosts, 'batch') }}>{t(probing === 'batch' ? 'gpu.probeAllRunning' : 'gpu.probeAll')}</button>
      </div>
    </div>
    <p role="status">{status}</p>
    {!loading && state.status === 'ready' && state.refreshFailed && <p role="alert">{t('gpu.refreshFailed')}</p>}
    {actionError && <p role="alert">{actionError}</p>}
    <div role="status" className="gpu-host-toast-announcement">{toast}</div>
    <div ref={toastRef} {...{ popover: 'manual' }} className="gpu-host-copy-toast" aria-hidden="true"
      data-failed={copyFeedback?.ok === false || undefined}>{toast}</div>
    {state.status === 'ready' && state.hosts.length > 0 && <ul className="gpu-host-list" role="list">
      {state.hosts.map((host) => {
        const networkReady = host.networkAccess === 'existing' || host.networkAccess === 'accepted'
        const networkTone = networkReady ? 'success' : host.networkAccess === 'account-mismatch' ? 'error' : 'warn'
        const missingKey = host.workspaceStatus === 'ready' && host.localIdentity === false
        const identityUnknown = host.workspaceStatus === 'ready' && host.localIdentity === null
        const workspaceTone = missingKey ? 'warn'
          : host.workspaceStatus === 'ready' ? 'success'
            : host.workspaceStatus === 'requested' ? 'warn' : 'neutral'
        const workspaceBadgeKey = missingKey ? 'gpu.workspaceBadge.keyMissing' : `gpu.workspaceBadge.${host.workspaceStatus}`
        const canUseWorkspace = canProbe(host)
        const probe = canUseWorkspace ? probes[host.id] : undefined
        const activity = probe?.status === 'complete' ? probe.activity.status : probe?.status === 'checking' ? 'checking' : 'unknown'
        const activityTone = activity === 'idle' ? 'success' : activity === 'busy' ? 'warn' : 'neutral'
        const statusAction = t(probe?.status === 'checking' ? 'gpu.usage.probing' : probe ? 'gpu.usage.refresh' : 'gpu.usage.probe')
        const selected = connection?.hostId === host.id ? connection : null
        const guideOpen = selected?.mode === 'codex'
        const sshOpen = selected?.mode === 'ssh'
        const sshOutcome = sshOpen ? selected.outcome : undefined
        const guideId = `${panelId}-guide-${host.id}`
        const sshId = `${panelId}-ssh-${host.id}`
        const copied = copyFeedback?.ok === true && copyFeedback.hostId === host.id ? copyFeedback.target : null
        const examplePrompt = t('gpu.workspace.codexExample', { host: host.name })
        const gpuSpec = (host.gpuModel || host.gpuCount !== null)
          ? `${host.gpuModel ?? ''}${host.gpuCount !== null ? (host.gpuModel ? ` × ${host.gpuCount}` : String(host.gpuCount)) : ''}`
          : null

        return <li className="preferences-card gpu-host-card" key={host.id}>
          <header className="gpu-host-header">
            <div className="gpu-host-identity">
              <h3>{host.name}</h3>
              {gpuSpec && <p className="gpu-host-gpu">
                <svg className="gpu-host-gpu-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="3.5" y="3.5" width="9" height="9" rx="1.75" stroke="currentColor" strokeWidth="1.35" />
                  <rect x="6" y="6" width="4" height="4" rx="0.75" fill="currentColor" opacity="0.22" stroke="currentColor" strokeWidth="1.1" />
                  <path d="M6 1.75V3.5M10 1.75V3.5M6 12.5v1.75M10 12.5v1.75M1.75 6H3.5M1.75 10H3.5M12.5 6h1.75M12.5 10h1.75" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                </svg>
                <span>{gpuSpec}</span>
              </p>}
            </div>
            {probe && <span className="gpu-host-pill gpu-host-activity" data-tone={activityTone} role="status"
              title={t(`gpu.activity.${activity}Hint`)}>{t(`gpu.activity.${activity}`)}</span>}
            <div className="gpu-host-badges">
              <span className="gpu-host-pill" data-tone={networkTone} title={t(`gpu.network.${host.networkAccess}`)}>
                {t(`gpu.networkBadge.${host.networkAccess}`)}
              </span>
              <span className="gpu-host-pill" data-tone={workspaceTone} title={t(missingKey ? 'gpu.workspace.keyMissing' : `gpu.workspace.${host.workspaceStatus}`)}>
                {t(workspaceBadgeKey)}
              </span>
            </div>
          </header>

          <div className="gpu-host-meta">
            <dl className="gpu-host-meta-details">
              <div className="gpu-host-meta-item">
                <dt>Tailscale IP</dt>
                <dd><code>{host.tailscaleIp}</code></dd>
              </div>
              {host.workspaceStatus === 'unsupported' && <>
                <div className="gpu-host-meta-item">
                  <dt>{t('gpu.sshUser')}</dt>
                  <dd><code>{host.sshUsername}</code></dd>
                </div>
                <div className="gpu-host-meta-item">
                  <dt>{t('gpu.sshPort')}</dt>
                  <dd><code>{host.sshPort}</code></dd>
                </div>
              </>}
            </dl>
            {canUseWorkspace && <button type="button" className="gpu-host-probe gpu-host-copy"
              aria-disabled={loading || Boolean(probing || actionHost) || undefined}
              aria-label={t('gpu.usage.hostAction', { action: statusAction, host: host.name })}
              onClick={() => { void probeHosts([host], 'single') }}>
              {statusAction}
            </button>}
            {probe && <GpuUsagePanel probe={probe} t={t} />}
          </div>

          {!networkReady && <p className="gpu-host-notice" data-tone={networkTone}>{t(`gpu.network.${host.networkAccess}`)}</p>}
          {missingKey && <p className="gpu-host-warning">{t('gpu.workspace.keyMissing')}</p>}
        {identityUnknown && <p className="gpu-host-status" role="status">
          {t(checkingIdentity ? 'gpu.workspace.checkingKey' : 'gpu.workspace.keyUnconfirmed')}
        </p>}
          {(host.workspaceStatus === 'requested' || host.workspaceStatus === 'unsupported') && (
            <p className="gpu-host-status">{t(`gpu.workspace.${host.workspaceStatus}`)}</p>
          )}

          {host.workspaceStatus === 'unrequested' && <div className="gpu-host-footer">
            <div className="gpu-host-action-bar">
              <div className="plugin-update-actions">
                <button type="button" aria-disabled={loading || Boolean(actionHost || probing) || undefined}
                  onClick={() => { void requestWorkspace(host) }}>{t('gpu.workspace.request')}</button>
              </div>
              <p className="gpu-host-status">{t('gpu.workspace.unrequested')}</p>
            </div>
          </div>}

          {canUseWorkspace && <div className="gpu-host-footer">
            <div className="gpu-host-action-bar">
              <button type="button" className="gpu-host-codex-toggle"
                aria-expanded={guideOpen} aria-controls={guideId}
                onClick={() => { void toggleConnection(host.id, 'codex') }}>
                <span>{t('gpu.workspace.codexTitle')}</span>
                <span className="gpu-host-tag gpu-host-tag-recommended">{t('gpu.workspace.recommended')}</span>
                <svg className="gpu-host-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M4.25 6.25 8 10l3.75-3.75" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
              <button type="button" className="gpu-host-ssh-toggle"
                aria-expanded={sshOpen} aria-controls={sshId}
                onClick={() => { void toggleConnection(host.id, 'ssh') }}>
                <span className="gpu-host-ssh-label">
                  {t(sshOpen ? 'gpu.workspace.hideConnection' : 'gpu.workspace.connect')}
                </span>
                <span className="gpu-host-tag gpu-host-tag-discouraged">{t('gpu.workspace.notRecommended')}</span>
              </button>
            </div>
            <div id={guideId} hidden={!guideOpen}>
              {guideOpen && <div className="gpu-host-codex-panel">
                <p>{t('gpu.workspace.codexHint')}</p>
                <div className="gpu-host-prompt-box">
                  <div className="gpu-host-prompt-head">
                    <span className="gpu-host-prompt-label">
                      <svg className="gpu-host-prompt-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M2.75 4.25A2 2 0 0 1 4.75 2.25h6.5a2 2 0 0 1 2 2v4.75a2 2 0 0 1-2 2H6.6l-2.45 2.05a.45.45 0 0 1-.74-.35v-1.7h-.66a2 2 0 0 1-2-2V4.25Z" stroke="currentColor" strokeWidth="1.35" strokeLinejoin="round" />
                      </svg>
                      {t('gpu.workspace.codexExampleLabel')}
                    </span>
                    <button type="button" className="gpu-host-copy" data-copied={copied === 'prompt' || undefined}
                      onClick={() => { void copy(host.id, 'prompt', examplePrompt) }}>
                      {t(copied === 'prompt' ? 'gpu.workspace.copied' : 'gpu.workspace.copyExample')}
                    </button>
                  </div>
                  <blockquote className="gpu-host-codex-example">{examplePrompt}</blockquote>
                </div>
              </div>}
            </div>
            <div id={sshId} hidden={!sshOpen}>
              {sshOpen && (!sshOutcome ? <p role="status">{t('gpu.workspace.preparingConnection')}</p>
                : 'error' in sshOutcome ? <p role="alert">{sshOutcome.error}</p>
                  : <div className="gpu-host-ssh-row">
                    <pre className="gpu-host-ssh-command"><code>{sshOutcome.command}</code></pre>
                    <button type="button" className="gpu-host-copy" data-copied={copied === 'ssh' || undefined}
                      onClick={() => { void copy(host.id, 'ssh', sshOutcome.command) }}>
                      {t(copied === 'ssh' ? 'gpu.workspace.copied' : 'gpu.workspace.copyCommand')}
                    </button>
                  </div>)}
            </div>
          </div>}
        </li>
      })}
    </ul>}
  </section>
}
