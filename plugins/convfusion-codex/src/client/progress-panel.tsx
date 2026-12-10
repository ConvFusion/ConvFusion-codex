
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { fetchSettingsSend, type SettingsSend } from './settings.js'
import {
  maturityDimensionText,
  maturityLevelText,
  progressCountText,
  skillText,
  translateOr,
  type Translate,
} from './i18n/index.js'


interface ProgressDimension {
  dimension: string
  level: string
  scale: number
}

interface ProgressCountRow {
  key: string
  value: number
  detail?: { code: 'settled' | 'supported' | 'ready'; count: number }
}

interface ProgressStage {
  id: string
  label: string
}

type ProgressGap =
  | { code: 'stagePending'; stage: ProgressStage }
  | { code: 'processComplete' }
  | { code: 'unsupportedClaims'; count: number }
  | { code: 'missingArtifacts'; count: number }
  | { code: 'openQuestions'; count: number }

interface WorkCounts {
  sections: number
  sectionsWithContent: number
  claims: number
  claimsWithoutEvidence: number
  evidence: number
  evidenceUsedInManuscript: number
  gaps: number
  gapsHigh: number
  openProposals: number
}

interface WorkProgress {
  id: string
  title: string
  short: string
  active: boolean
  status: string
  version: string
  overall: number
  maturitySource: 'recorded' | 'derived'
  maturity: Array<{ dimension: string; level: string; scale: number }>
  counts: WorkCounts
  next?: { code: string; priority: string; target?: string; skill?: string }
}

interface WorkAggregateRow {
  id: string
  title: string
  short: string
  active: boolean
  overall: number
  maturitySource: 'recorded' | 'derived'
  counts: WorkCounts
}

interface WorksAggregate {
  works: number
  totals: WorkCounts
  rows: WorkAggregateRow[]
}

interface WorkspaceReport {
  at: string
  stateVersion: string
  overall: number
  progress: { dimensions: ProgressDimension[]; stage: ProgressStage | null }
  counts: ProgressCountRow[]
  paper: boolean
  works?: WorkProgress[]
  aggregate?: WorksAggregate
  need: {
    gaps: ProgressGap[]
    clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
    basis: string
    basisCode?: string
    basisParams?: Record<string, string | number>
    nextStep?: string
    needsUserDecision?: string
    decisionCode?: string
  }
}

interface TurnReport {
  turn: number
  at: string
  summary: string
  overall: { before: number; after: number }
  changes: {
    changed: boolean
    maturity: Array<{ dimension: string; from: string; to: string }>
    counts: Array<{ key: string; from: number; to: number }>
  }
}

export interface WorkspaceProgressValue {
  protocol: number
  sessionId: string
  workspace: string | null
  research: boolean
  report: WorkspaceReport | null
  lastTurn: TurnReport | null
}

export type ProgressProbe =
  | { kind: 'loading' }
  | { kind: 'hidden' }
  | { kind: 'shown'; workspace: string | null; report: WorkspaceReport | null; lastTurn: TurnReport | null }

export function readProgressValue(res: unknown): ProgressProbe {
  const envelope = res as { ok?: unknown; value?: unknown } | null | undefined
  if (envelope?.ok !== true) return { kind: 'hidden' }
  const value = (envelope.value ?? {}) as Partial<WorkspaceProgressValue>
  if (value.protocol !== __HOST_PROTOCOL__) return { kind: 'hidden' }
  if (value.research !== true) return { kind: 'hidden' }
  return {
    kind: 'shown',
    workspace: value.workspace ?? null,
    report: value.report ?? null,
    lastTurn: value.lastTurn ?? null,
  }
}

export function shortenPath(path: string | null): string {
  if (!path) return ''
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.slice(-2).join('/')
}


const pct = (v: number): string => `${Math.round(v * 100)}%`

export const PROGRESS_REFRESH_MS = 60000

interface PanelProps {
  showTurnReport?: boolean | undefined
  send?: SettingsSend | undefined
  sessionId?: string | undefined
  t: Translate
}

function Bar({ scale }: { scale: number }): JSX.Element {
  const width = `${Math.max(0, Math.min(1, scale)) * 100}%`
  return (
    <span
      style={{
        display: 'inline-block',
        width: 'var(--cf-progress-bar-width, 88px)',
        height: '7px',
        borderRadius: '4px',
        background: 'var(--cf-progress-track, var(--dsw-alias-interactive-bg-hover, rgba(15,17,21,0.08)))',
        overflow: 'hidden',
        verticalAlign: 'middle',
      }}
    >
      <span
        style={{
          display: 'block',
          width,
          height: '100%',
          background: 'var(--dsw-alias-state-business-primary, #4176e6)',
        }}
      />
    </span>
  )
}

function clarityText(t: Translate, clarity: WorkspaceReport['need']['clarity']): string {
  return t(`progress.clarity.${clarity}`)
}

function stageText(t: Translate, stage: ProgressStage): string {
  return translateOr(t, `progress.stage.${stage.id}`, stage.label)
}

function gapText(t: Translate, gap: ProgressGap): string {
  switch (gap.code) {
    case 'stagePending':
      return t('progress.gap.stagePending', { stage: stageText(t, gap.stage) })
    case 'processComplete':
      return t('progress.gap.processComplete')
    case 'unsupportedClaims':
      return t('progress.gap.unsupportedClaims', { count: gap.count })
    case 'missingArtifacts':
      return t('progress.gap.missingArtifacts', { count: gap.count })
    case 'openQuestions':
      return t('progress.gap.openQuestions', { count: gap.count })
  }
}

function basisText(t: Translate, need: WorkspaceReport['need'], stage: ProgressStage | null): string {
  if (!need.basisCode) return need.basis
  const params = { ...(need.basisParams ?? {}) }
  if (need.basisCode === 'stagePending' && stage) {
    params.stage = stageText(t, stage)
    params.evidence = translateOr(
      t,
      `progress.stageEvidence.${stage.id}`,
      String(need.basisParams?.evidence ?? ''),
    )
  }
  return translateOr(t, `progress.basis.${need.basisCode}`, need.basis).replace(
    /\{(\w+)\}/g,
    (match, name: string) => (name in params ? String(params[name]) : match),
  )
}

function nextStepText(t: Translate, text: string, stage: ProgressStage | null): string {
  return stage ? translateOr(t, `progress.stageOutput.${stage.id}`, text) : text
}

function decisionText(t: Translate, need: WorkspaceReport['need']): string | undefined {
  if (need.decisionCode) {
    return translateOr(t, `progress.decision.${need.decisionCode}`, need.needsUserDecision ?? '')
  }
  return need.needsUserDecision
}

function workGapText(t: Translate, next: NonNullable<WorkProgress['next']>): string {
  const key = `progress.work.gap.${next.code}`
  const text = t(key, next.target ? { target: next.target } : {})
  return text === key ? next.code : text
}

export function ResearchProgressPanel({ sessionId, t, send = fetchSettingsSend, showTurnReport = true }: PanelProps): JSX.Element {
  const [probe, setProbe] = useState<ProgressProbe>({ kind: 'loading' })
  const [busy, setBusy] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const activeRequest = useRef<AbortController | null>(null)
  const [workId, setWorkId] = useState('')

  const shownWorkIds = (probe.kind === 'shown' ? probe.report?.works ?? [] : []).map((w) => w.id).join('\u0000')
  useEffect(() => {
    if (workId && !shownWorkIds.split('\u0000').includes(workId)) setWorkId('')
  }, [workId, shownWorkIds])

  const load = useCallback(async (): Promise<void> => {
    if (!sessionId) {
      setProbe({ kind: 'hidden' })
      setBusy(false)
      setRefreshFailed(false)
      return
    }
    if (activeRequest.current) return
    const controller = new AbortController()
    activeRequest.current = controller
    setBusy(true)
    setRefreshFailed(false)
    try {
      const res = await send('progress/workspace', { sessionId }, controller.signal)
      if (controller.signal.aborted) return
      if (!res.ok) {
        setRefreshFailed(true)
        return
      }
      setProbe(readProgressValue(res))
    } catch {
      if (!controller.signal.aborted) setRefreshFailed(true)
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setBusy(false)
      }
    }
  }, [sessionId, send])

  useEffect(() => {
    setProbe({ kind: 'loading' })
    void load()
    return () => {
      activeRequest.current?.abort()
      activeRequest.current = null
    }
  }, [load])

  useEffect(() => {
    const timer = window.setInterval(() => void load(), PROGRESS_REFRESH_MS)
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') void load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const muted = 'var(--dsw-alias-label-tertiary, #81858c)'
  const mono: React.CSSProperties = {
    fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
  }
  const refreshButton = sessionId && (
    <button
      type="button"
      className="progress-refresh-btn"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
        marginInlineStart: 'auto', minBlockSize: '40px', minInlineSize: '40px', padding: '8px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.45))',
        borderRadius: '8px', background: 'var(--dsw-alias-interactive-bg-hover, transparent)',
        color: 'var(--dsw-alias-state-business-primary, currentColor)',
        cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.65 : 1,
      }}
      aria-label={t('progress.refresh')}
      aria-busy={busy}
      title={t(busy ? 'progress.reading' : 'progress.refresh')}
      disabled={busy}
      onClick={() => void load()}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 11a8 8 0 1 0-2.35 6.65M20 4v7h-7" />
      </svg>
    </button>
  )
  const refreshError = refreshFailed && (
    <p role="status" style={{ color: muted, margin: '6px 0' }}>{t('progress.refreshFailed')}</p>
  )
  if (probe.kind !== 'shown') {
    return (
      <div data-convfusion-progress-view="1">
        <div className="progress-heading" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <strong>{t('progress.name')}</strong>
          {refreshButton}
        </div>
        {refreshError || (!busy && <div style={{ color: muted }}>{t('progress.noReport')}</div>)}
      </div>
    )
  }

  const report = probe.report
  const lastTurn = probe.lastTurn
  const works = report?.works ?? []
  const multi = works.length > 1
  const work = multi ? works.find((w) => w.id === workId) ?? null : null
  const section: React.CSSProperties = {
    marginTop: 'var(--cf-section-gap, 10px)',
    padding: 'var(--cf-card-padding, 9px 11px 10px)',
    borderRadius: 'var(--cf-card-radius, 9px)',
    border: 'var(--cf-progress-border, 1px solid var(--dsw-alias-border-l2, rgba(15,17,21,0.10)))',
    background: 'var(--cf-progress-surface, var(--dsw-alias-interactive-bg-hover, rgba(15,17,21,0.035)))',
  }
  const sectionTitle: React.CSSProperties = {
    color: 'var(--cf-progress-heading, var(--dsw-alias-label-tertiary, #81858c))',
    letterSpacing: 'var(--cf-progress-heading-tracking, 0.04em)',
    fontWeight: 'var(--cf-progress-heading-weight, 600)',
    marginBottom: 'var(--cf-progress-heading-gap, 7px)',
  }
  const tabStrip: React.CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '2px',
    marginTop: 'var(--cf-section-gap, 8px)',
    borderBottom: '1px solid var(--dsw-alias-border-l2, rgba(15,17,21,0.10))',
  }
  const tab = (active: boolean): React.CSSProperties => ({
    border: 'none',
    background: 'transparent',
    color: active ? 'var(--dsw-alias-label-primary, #0f1115)' : muted,
    cursor: 'pointer',
    padding: '4px 9px 6px',
    marginBottom: '-1px',
    fontWeight: active ? 600 : 400,
    lineHeight: 1.4,
    fontFamily: 'inherit',
    maxWidth: '180px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    borderBottom: active
      ? '2px solid var(--dsw-alias-state-business-primary, #4176e6)'
      : '2px solid transparent',
  })
  const workRow = (label: string, value: string, note?: string): JSX.Element => (
    <div key={label} className="progress-asset-item" style={{ display: 'flex', gap: '8px' }}>
      <span className="progress-asset-label" style={{ minWidth: '92px', whiteSpace: 'nowrap', ...mono }}>{label}</span>
      <span className="progress-asset-value" style={mono}>{value}</span>
      {note ? <span className="progress-asset-detail" style={{ color: muted }}>{note}</span> : null}
    </div>
  )
  const aggCell = (
    key: string,
    value: number,
    extra: number,
    extraLabel: string,
    alwaysTitle = false,
  ): JSX.Element => (
    <span key={key} title={extra > 0 || alwaysTitle ? extraLabel : undefined}>
      {extra > 0 ? `${value} (${extra})` : String(value)}
    </span>
  )
  const aggRow = (row: WorkAggregateRow | null, totals?: WorkCounts): JSX.Element => {
    const c = totals ?? row?.counts
    if (!c) return <React.Fragment key="empty" />
    return (
      <React.Fragment key={row ? row.id : 'totals'}>
        {row ? (
          <span
            title={row.active ? `${row.title} · ${t('progress.works.active')}` : row.title}
            style={{
              color: row.active ? undefined : muted,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {row.active ? `● ${row.short}` : row.short}
          </span>
        ) : (
          <span style={{ color: muted }}>{t('progress.works.totals', { count: report?.aggregate?.works ?? 0 })}</span>
        )}
        {row ? (
          <span title={row.maturitySource === 'derived' ? t('progress.works.derived') : undefined}>
            {pct(row.overall)}
          </span>
        ) : (
          <span />
        )}
        <span>{`${c.sectionsWithContent}/${c.sections}`}</span>
        {aggCell(
          'claims',
          c.claims,
          c.claimsWithoutEvidence,
          t('progress.work.count.claimsWithoutEvidence', { count: c.claimsWithoutEvidence }),
        )}
        {aggCell(
          'evidence',
          c.evidence,
          c.evidenceUsedInManuscript,
          `${t('progress.works.evidenceShared')} · ${t('progress.work.count.evidenceUsed', {
            count: c.evidenceUsedInManuscript,
          })}`,
          true,
        )}
        {aggCell('gaps', c.gaps, c.gapsHigh, t('progress.work.count.gapsHigh', { count: c.gapsHigh }))}
        {aggCell('proposals', c.openProposals, 0, '')}
      </React.Fragment>
    )
  }

  return (
    <div data-convfusion-progress-view="1">
      <div className="progress-heading" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px 8px', flexWrap: 'wrap', minWidth: 0 }}>
          <strong>{t('progress.name')}</strong>
          {report ? (
            <span className="progress-summary" style={{ color: muted, ...mono }}>
              {t('progress.summary', { percent: pct(work ? work.overall : report.overall) })}
              {work
                ? ` · ${t('progress.work.meta', { version: work.version, status: work.status })}`
                : report.progress.stage
                  ? t('progress.currentStage', { stage: stageText(t, report.progress.stage) })
                  : ''}
            </span>
          ) : (
            <span style={{ color: muted }}>{t('progress.noData')}</span>
          )}
        </div>
        {refreshButton}
      </div>
      {refreshError}
      <div className="progress-path" style={{ color: muted, ...mono }}>
        {shortenPath(probe.workspace)}
        {work ? ` · ${work.id}` : ''}
      </div>

      {multi ? (
        <div role="tablist" aria-label={t('progress.name')} style={tabStrip} data-convfusion-progress-tabs="1">
          <button
            type="button"
            role="tab"
            aria-selected={work === null}
            title={t('progress.works.overview')}
            style={tab(work === null)}
            onClick={() => setWorkId('')}
          >
            {t('progress.works.overview')}
          </button>
          {works.map((w) => (
            <button
              key={w.id}
              type="button"
              role="tab"
              aria-selected={work?.id === w.id}
              title={w.active ? `${w.title} · ${t('progress.works.active')}` : w.title}
              style={tab(work?.id === w.id)}
              onClick={() => setWorkId(w.id)}
            >
              {w.active ? `● ${w.short}` : w.short}
            </button>
          ))}
        </div>
      ) : null}

      {report && work ? (
        <>
          <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>
              {t('progress.work.section.maturity')}
              {work.maturitySource === 'derived' ? t('progress.work.maturityDerived') : ''}
            </div>
            <div className="progress-metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(var(--cf-progress-column-min, 200px), 1fr))', gap: '2px 16px' }}>
              {work.maturity.map((d) => (
                <div key={d.dimension} className="progress-maturity-item" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ minWidth: '92px', whiteSpace: 'nowrap', ...mono }}>
                    {translateOr(t, `maturity.paper.${d.dimension}`, d.dimension)}
                  </span>
                  <Bar scale={d.scale} />
                  <span style={{ color: muted, whiteSpace: 'nowrap', ...mono }}>{maturityLevelText(t, d.level)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>{t('progress.work.section.assets')}</div>
            <div className="progress-metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(var(--cf-progress-column-min, 200px), 1fr))', gap: '2px 16px' }}>
              {workRow(
                t('progress.work.count.sections'),
                `${work.counts.sectionsWithContent}/${work.counts.sections}`,
              )}
              {workRow(
                t('progress.work.count.claims'),
                String(work.counts.claims),
                work.counts.claimsWithoutEvidence > 0
                  ? t('progress.work.count.claimsWithoutEvidence', { count: work.counts.claimsWithoutEvidence })
                  : undefined,
              )}
              {workRow(
                t('progress.work.count.evidence'),
                String(work.counts.evidence),
                t('progress.work.count.evidenceUsed', { count: work.counts.evidenceUsedInManuscript }),
              )}
              {workRow(
                t('progress.work.count.gaps'),
                String(work.counts.gaps),
                work.counts.gapsHigh > 0
                  ? t('progress.work.count.gapsHigh', { count: work.counts.gapsHigh })
                  : undefined,
              )}
              {work.counts.openProposals > 0
                ? workRow(t('progress.work.count.proposals'), String(work.counts.openProposals))
                : null}
            </div>
          </div>

          {work.next ? (
            <div className="progress-section" style={section}>
              <div className="progress-section-title" style={sectionTitle}>{t('progress.work.section.next')}</div>
              <div className="progress-need-stack">
                <div className="progress-callout-next">{t('progress.work.nextStep', { text: workGapText(t, work.next) })}</div>
                {work.next.skill ? (
                  <div style={{ color: muted }}>
                    {t('progress.work.nextSkill', { skill: skillText(t, work.next.skill, work.next.skill) })}
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      ) : report ? (
        <>
          {multi && report.aggregate ? (
            <div className="progress-section" style={section} data-convfusion-progress-aggregate="1">
              <div className="progress-section-title" style={sectionTitle}>{t('progress.works.section.aggregate')}</div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(84px, 1.5fr) repeat(6, minmax(42px, 0.7fr))',
                  gap: '3px 6px',
                  alignItems: 'baseline',
                  ...mono,
                }}
              >
                <span style={{ color: muted }}>{t('progress.works.col.work')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.maturity')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.sections')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.claims')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.evidence')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.gaps')}</span>
                <span style={{ color: muted }}>{t('progress.works.col.proposals')}</span>
                {report.aggregate.rows.map((row) => aggRow(row))}
                {aggRow(null, report.aggregate.totals)}
              </div>
            </div>
          ) : null}

          <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>{t('progress.section.maturity')}</div>
            <div className="progress-metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(var(--cf-progress-column-min, 200px), 1fr))', gap: '2px 16px' }}>
              {report.progress.dimensions.map((d) => (
                <div key={d.dimension} className="progress-maturity-item" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ minWidth: '92px', whiteSpace: 'nowrap', ...mono }}>{maturityDimensionText(t, d.dimension)}</span>
                  <Bar scale={d.scale} />
                  <span style={{ color: muted, whiteSpace: 'nowrap', ...mono }}>{maturityLevelText(t, d.level)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>{t('progress.section.assets')}</div>
            <div className="progress-metric-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(var(--cf-progress-column-min, 200px), 1fr))', gap: '2px 16px' }}>
              {report.counts.map((row) => (
                <div key={row.key} className="progress-asset-item" style={{ display: 'flex', gap: '8px' }}>
                  <span className="progress-asset-label" style={{ minWidth: '92px', whiteSpace: 'nowrap', ...mono }}>{progressCountText(t, row.key)}</span>
                  <span className="progress-asset-value" style={mono}>{row.value}</span>
                  {row.detail ? (
                    <span className="progress-asset-detail" style={{ color: muted }}>
                      {t(`progress.count.${row.detail.code}`, { count: row.detail.count })}
                    </span>
                  ) : null}
                </div>
              ))}
              <div className="progress-asset-item" style={{ display: 'flex', gap: '8px' }}>
                <span className="progress-asset-label" style={{ minWidth: '92px', ...mono }}>{t('progress.paper')}</span>
                <span
                  className="progress-asset-status"
                  data-present={report.paper ? 'true' : 'false'}
                  style={{ color: muted }}
                >
                  {report.paper ? t('progress.paper.present') : t('progress.paper.absent')}
                </span>
              </div>
            </div>
            <div className="progress-state-meta" style={{ color: muted }}>{t('progress.stateVersion', { version: report.stateVersion })}</div>
          </div>

          {showTurnReport ? <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>{t('progress.section.turn')}</div>
            {lastTurn ? (
              <div>
                <div style={{ color: muted, ...mono }}>
                  {t('progress.turn.summary', {
                    turn: lastTurn.turn,
                    before: pct(lastTurn.overall.before),
                    after: pct(lastTurn.overall.after),
                    assetChange:
                      lastTurn.changes.counts.length > 0
                        ? t('progress.turn.assetChange', { count: lastTurn.changes.counts.length })
                        : t('progress.turn.noAssetChange'),
                  })}
                </div>
                {lastTurn.changes.changed ? (
                  <ul className="progress-list" style={{ margin: '2px 0 0', paddingLeft: '18px' }}>
                    {lastTurn.changes.maturity.map((m) => (
                      <li key={`m-${m.dimension}`}>
                        {t('progress.turn.maturityChange', {
                          dimension: maturityDimensionText(t, m.dimension),
                          from: maturityLevelText(t, m.from),
                          to: maturityLevelText(t, m.to),
                        })}
                      </li>
                    ))}
                    {lastTurn.changes.counts.map((c) => (
                      <li key={`c-${c.key}`}>
                        {t('progress.turn.countChange', {
                          label: progressCountText(t, c.key),
                          from: c.from,
                          to: c.to,
                          delta: `${c.to - c.from > 0 ? '+' : ''}${c.to - c.from}`,
                        })}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div style={{ color: muted }}>{t('progress.turn.noChange')}</div>
                )}
              </div>
            ) : (
              <div style={{ color: muted }}>{t('progress.turn.unavailable')}</div>
            )}
          </div> : null}

          <div className="progress-section" style={section}>
            <div className="progress-section-title" style={sectionTitle}>{t('progress.section.need')}</div>
            <div className="progress-need-stack">
              <ul className="progress-list" style={{ margin: '2px 0 0', paddingLeft: '18px' }}>
                {report.need.gaps.map((g, index) => (
                  <li key={`${g.code}-${index}`}>{gapText(t, g)}</li>
                ))}
              </ul>
              <div style={{ marginTop: '2px' }}>
                <span style={{ color: muted }}>{t('progress.need.assessment')}</span>
                <strong className="progress-need-clarity" style={{ fontWeight: 600 }}>{clarityText(t, report.need.clarity)}</strong>
                {report.need.basis ? (
                  <span style={{ color: muted }}>
                    {t('progress.need.basis', { basis: basisText(t, report.need, report.progress.stage) })}
                  </span>
                ) : null}
              </div>
              {report.need.nextStep ? (
                <div className="progress-callout-next">
                  {t('progress.need.nextStep', {
                    text: nextStepText(t, report.need.nextStep, report.progress.stage),
                  })}
                </div>
              ) : null}
              {decisionText(t, report.need) ? (
                <div className="progress-callout-decision">{t('progress.need.decision', { text: decisionText(t, report.need) })}</div>
              ) : null}
            </div>
          </div>
        </>
      ) : (
        <div style={{ marginTop: '8px', color: muted }}>{t('progress.noReport')}</div>
      )}

      <div className="progress-footnote" style={{ marginTop: '10px', color: muted }}>{t('progress.footnote')}</div>
    </div>
  )
}

export function ResearchProgressView({ sessionId, t }: PanelProps): JSX.Element {
  return (
    <div
      data-convfusion-progress-page="1"
      style={{
        flex: '1 1 auto',
        minHeight: 0,
        overflowY: 'auto',
        background: 'var(--dsw-alias-bg-base, #ffffff)',
        color: 'var(--dsw-alias-label-primary, #0f1115)',
      }}
    >
      <div
        style={{
          boxSizing: 'border-box',
          width: '100%',
          maxWidth: '880px',
          margin: '0 auto',
          padding: '16px 24px 28px',
        }}
      >
        <ResearchProgressPanel sessionId={sessionId} t={t} />
      </div>
    </div>
  )
}
