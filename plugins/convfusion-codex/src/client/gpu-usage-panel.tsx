import React from 'react'
import type { GpuUsageMemory, TimedGpuActivity } from './gpu-host-types.js'
import type { Translate } from './i18n/index.js'

export type GpuProbe = { status: 'checking' } | { status: 'error'; checkedAt: number } | ({ status: 'complete' } & TimedGpuActivity)

const gibibytes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

export function GpuUsagePanel({ probe, t }: { probe: GpuProbe; t: Translate }): JSX.Element {
  const usage = probe.status === 'complete' ? probe.activity.usage : null
  const unavailable = t('gpu.usage.unavailable')
  const percent = (value: number | null) => value === null ? unavailable : `${value}%`
  const memory = (value: GpuUsageMemory | null) => value
    ? `${gibibytes.format(value.usedMiB / 1024)} / ${gibibytes.format(value.totalMiB / 1024)} GiB` : unavailable

  return <details className="gpu-host-usage">
    <summary>{t('gpu.usage.details')}</summary>
    <div className="gpu-host-usage-content">
      {probe.status === 'checking' && <p>{t('gpu.usage.probing')}</p>}
      {probe.status !== 'checking' && !usage && <p>{t('gpu.usage.error')}</p>}
      {usage && <>
        <p>{t('gpu.usage.scope')}</p>
        <dl className="gpu-host-meta-details">
          <div className="gpu-host-meta-item"><dt>{t('gpu.usage.cpu')}</dt><dd>{percent(usage.cpuPercent)}</dd></div>
          <div className="gpu-host-meta-item"><dt>{t('gpu.usage.memory')}</dt><dd>{memory(usage.memory)}</dd></div>
          {usage.gpus.map((gpu) => <div className="gpu-host-meta-item" key={gpu.index}>
            <dt>GPU {gpu.index}</dt>
            <dd>{t('gpu.usage.gpuUtilization', { value: percent(gpu.utilizationPercent) })}</dd>
            <dd>{t('gpu.usage.vram', { value: memory(gpu.memory) })}</dd>
          </div>)}
        </dl>
        {!usage.gpus.length && <p>{t('gpu.usage.noGpuMetrics')}</p>}
      </>}
    </div>
  </details>
}
