import React from 'react'
import type { GpuUsageMemory, GpuUsageSnapshot } from './gpu-host-types.js'
import type { Translate } from './i18n/index.js'
import type { SettingsSend } from './settings.js'

type UsageState = { status: 'loading' | 'error' } | { status: 'ready'; usage: GpuUsageSnapshot } | null
const gibibytes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

export function GpuUsagePanel({ hostId, hostName, send, t }: {
  hostId: string; hostName: string; send: SettingsSend; t: Translate
}): JSX.Element {
  const [state, setState] = React.useState<UsageState>(null)
  const pending = React.useRef<AbortController | null>(null)
  const resultId = React.useId()

  React.useEffect(() => () => pending.current?.abort(), [])

  const probe = async () => {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setState({ status: 'loading' })
    try {
      const result = await send('gpu/workspace-usage', { hostId }, controller.signal)
      if (!controller.signal.aborted) setState(result.ok
        ? { status: 'ready', usage: result.value as GpuUsageSnapshot } : { status: 'error' })
    } catch {
      if (!controller.signal.aborted) setState({ status: 'error' })
    } finally {
      pending.current = null
    }
  }

  const label = t(state?.status === 'loading' ? 'gpu.usage.probing' : state ? 'gpu.usage.refresh' : 'gpu.usage.probe')
  const unavailable = t('gpu.usage.unavailable')
  const percent = (value: number | null) => value === null ? unavailable : `${value}%`
  const memory = (value: GpuUsageMemory | null) => value
    ? `${gibibytes.format(value.usedMiB / 1024)} / ${gibibytes.format(value.totalMiB / 1024)} GiB` : unavailable

  return <>
    <button type="button" className="gpu-host-probe gpu-host-copy"
      aria-label={t('gpu.usage.hostAction', { action: label, host: hostName })}
      aria-disabled={state?.status === 'loading' || undefined} aria-controls={resultId}
      onClick={() => { void probe() }}>{label}</button>
    <div id={resultId} className="gpu-host-usage" aria-live="polite" hidden={state === null}>
      {state?.status === 'error' && <p>{t('gpu.usage.error')}</p>}
      {state?.status === 'ready' && <>
        <p>{t('gpu.usage.scope')}</p>
        <dl className="gpu-host-meta-details">
          <div className="gpu-host-meta-item"><dt>{t('gpu.usage.cpu')}</dt><dd>{percent(state.usage.cpuPercent)}</dd></div>
          <div className="gpu-host-meta-item"><dt>{t('gpu.usage.memory')}</dt><dd>{memory(state.usage.memory)}</dd></div>
          {state.usage.gpus.map((gpu) => <div className="gpu-host-meta-item" key={gpu.index}>
            <dt>GPU {gpu.index}</dt>
            <dd>{t('gpu.usage.gpuUtilization', { value: percent(gpu.utilizationPercent) })}</dd>
            <dd>{t('gpu.usage.vram', { value: memory(gpu.memory) })}</dd>
          </div>)}
        </dl>
        {!state.usage.gpus.length && <p>{t('gpu.usage.noGpuMetrics')}</p>}
      </>}
    </div>
  </>
}
