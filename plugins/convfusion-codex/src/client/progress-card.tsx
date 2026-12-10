
import { useEffect, useState } from 'react'
import { fetchSettingsSend } from './settings.js'


interface ProgressReport {
  at: string
  turn: number
  summary: string
  overall: { before: number; after: number }
  progress: {
    dimensions: Array<{ dimension: string; level: string; scale: number }>
    stage: string | null
  }
  changes: {
    changed: boolean
    maturity: Array<{ dimension: string; from: string; to: string }>
    counts: Array<{ key: string; label: string; from: number; to: number }>
  }
  need: {
    gaps: string[]
    clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown'
    basis: string
    nextStep?: string
    needsUserDecision?: string
  }
  moved: boolean
}

interface LatestValue {
  sessionId: string
  workspace: string | null
  research: boolean
  report: ProgressReport | null
}


const researchSessions = new Map<string, boolean>()
let activeSessionId: string | undefined

export function resetProgressCardState(active?: string): void {
  researchSessions.clear()
  activeSessionId = active
}

export function selectResearchTurn(): { sessionId: string } | null {
  const id = activeSessionId
  if (!id) return null
  return researchSessions.get(id) === true ? { sessionId: id } : null
}


interface WarmProps {
  sessionId?: string
}

export function ResearchProgressWarmer({ sessionId }: WarmProps): null {
  useEffect(() => {
    if (!sessionId) return
    activeSessionId = sessionId
    if (researchSessions.has(sessionId)) return
    let cancelled = false
    void (async () => {
      try {
        const res = (await fetchSettingsSend('progress/session', { sessionId })) as {
          ok?: boolean
          value?: { research?: boolean }
        }
        if (cancelled) return
        researchSessions.set(sessionId, res?.ok === true && res.value?.research === true)
      } catch {
        if (!cancelled) researchSessions.set(sessionId, false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionId])
  return null
}


interface CardProps {
  sessionId?: string
  turn?: { turn?: number }
  seq?: number
}

const pct = (v: number): string => `${Math.round(v * 100)}%`

function Bar({ scale }: { scale: number }): JSX.Element {
  const width = `${Math.max(0, Math.min(1, scale)) * 100}%`
  return (
    <span
      style={{
        display: 'inline-block',
        width: '88px',
        height: '7px',
        borderRadius: '4px',
        background: 'var(--dsw-alias-fill-tertiary, rgba(127,127,127,0.22))',
        overflow: 'hidden',
        verticalAlign: 'middle',
      }}
    >
      <span style={{ display: 'block', width, height: '100%', background: 'var(--dsw-alias-brand-primary, #4b7bec)' }} />
    </span>
  )
}

function delta(before: number, after: number): string {
  const d = Math.round((after - before) * 100)
  if (d > 0) return `↑${d}%`
  if (d < 0) return `↓${Math.abs(d)}%`
  return '—'
}

export function ResearchProgressCard({ sessionId, turn, seq }: CardProps): JSX.Element | null {
  const [report, setReport] = useState<ProgressReport | null>(null)
  const turnNo = turn?.turn

  useEffect(() => {
    if (!sessionId) return
    let cancelled = false
    void (async () => {
      try {
        const res = (await fetchSettingsSend('progress/latest', { sessionId })) as {
          ok?: boolean
          value?: LatestValue
        }
        if (cancelled) return
        setReport(res?.ok === true ? (res.value?.report ?? null) : null)
      } catch {
        if (!cancelled) setReport(null)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [sessionId, turnNo, seq])

  if (!report) return null

  const muted = 'var(--dsw-alias-label-tertiary, #8a8f98)'
  const box: React.CSSProperties = {
    margin: '8px 0 4px',
    padding: '10px 14px 12px',
    border: '1px solid var(--dsw-alias-border-secondary, rgba(127,127,127,0.22))',
    borderRadius: '10px',
    background: 'var(--dsw-alias-bg-elevated, rgba(127,127,127,0.06))',
    fontSize: '12.5px',
    lineHeight: 1.6,
  }
  const head: React.CSSProperties = {
    display: 'flex',
    alignItems: 'baseline',
    gap: '8px',
    flexWrap: 'wrap',
  }
  const section: React.CSSProperties = { marginTop: '8px' }
  const sectionTitle: React.CSSProperties = { color: muted, fontSize: '11.5px', letterSpacing: '0.04em' }
  const mono: React.CSSProperties = {
    fontFamily: 'var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)',
    fontSize: '11.5px',
  }

  return (
    <div style={box} data-convfusion-progress-card="1" data-turn={report.turn}>
      <div style={head}>
        <span style={{ fontSize: '14px' }}>📊</span>
        <strong>本轮研究进展</strong>
        <span style={{ color: muted, ...mono }}>成熟度折算 {pct(report.overall.before)} → {pct(report.overall.after)}</span>
        <span style={{ color: report.moved ? 'var(--dsw-alias-brand-primary, #4b7bec)' : muted, ...mono }}>
          {delta(report.overall.before, report.overall.after)}
        </span>
        {report.progress.stage ? <span style={{ color: muted }}>· 当前阶段 {report.progress.stage}</span> : null}
      </div>

      <div style={section}>
        <div style={sectionTitle}>A · 研究成熟度（等级折算，非测量值）</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '2px 18px' }}>
          {report.progress.dimensions.map((d) => (
            <div key={d.dimension} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ minWidth: '92px', ...mono }}>{d.dimension}</span>
              <Bar scale={d.scale} />
              <span style={{ color: muted, ...mono }}>{d.level}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={section}>
        <div style={sectionTitle}>B · 本轮变化</div>
        {report.changes.changed ? (
          <ul style={{ margin: '2px 0 0', paddingLeft: '18px' }}>
            {report.changes.maturity.map((m) => (
              <li key={`m-${m.dimension}`}>
                成熟度 {m.dimension}：{m.from} → {m.to}
              </li>
            ))}
            {report.changes.counts.map((c) => (
              <li key={`c-${c.key}`}>
                {c.label}：{c.from} → {c.to}（{c.to - c.from > 0 ? '+' : ''}{c.to - c.from}）
              </li>
            ))}
          </ul>
        ) : (
          <div style={{ color: muted }}>本轮没有形成新的可验证研究资产（讨论/澄清不产生资产，这是正常的）。</div>
        )}
      </div>

      <div style={section}>
        <div style={sectionTitle}>C · 当前缺口与推进判定</div>
        <ul style={{ margin: '2px 0 0', paddingLeft: '18px' }}>
          {report.need.gaps.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
        <div style={{ marginTop: '2px' }}>
          <span style={{ color: muted }}>推进判定：</span>
          {report.need.clarity === 'clear'
            ? '方向明确 → 可直接推进'
            : report.need.clarity === 'ambiguous'
              ? '需要你选一个方向'
              : report.need.clarity === 'blocked'
                ? '等你拍板（阻塞）'
                : '（未判定）'}
          {report.need.basis ? <span style={{ color: muted }}>（依据：{report.need.basis}）</span> : null}
        </div>
        {report.need.nextStep ? <div>下一步：{report.need.nextStep}</div> : null}
        {report.need.needsUserDecision ? <div>待你决定：{report.need.needsUserDecision}</div> : null}
        <div style={{ marginTop: '4px', color: muted }}>
          以上是 Research State 暴露出的研究需求，不是必须执行的下一步。你可以接受，也可以继续自由对话。
        </div>
      </div>
    </div>
  )
}
