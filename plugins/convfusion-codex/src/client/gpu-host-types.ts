export interface AssignedGpuHost {
  id: string
  name: string
  tailscaleIp: string
  tailscaleDnsName: string | null
  sshPort: number
  sshUsername: string
  gpuModel: string | null
  gpuCount: number | null
  networkAccess: 'existing' | 'pending' | 'accepted' | 'account-mismatch' | 'unavailable' | 'preparing'
  workspace?: {
    id: string
    status: 'requested' | 'ready'
    keyFingerprint: string
    sshPort: number | null
    hostPublicKey: string | null
  } | null
}

export interface GpuWorkspaceSummary {
  id: string
  name: string
  gpuModel: string | null
  gpuCount: number | null
  tailscaleIp: string
  tailscaleDnsName: string | null
  sshUsername: string
  sshPort: number
  networkAccess: AssignedGpuHost['networkAccess']
  workspaceStatus: 'unsupported' | 'unrequested' | 'requested' | 'ready'
  localIdentity: boolean | null
}

export interface GpuUsageMemory {
  usedMiB: number
  totalMiB: number
}

export interface GpuUsageSnapshot {
  cpuPercent: number | null
  memory: GpuUsageMemory | null
  gpus: Array<{ index: number; utilizationPercent: number | null; memory: GpuUsageMemory | null }>
}

export interface GpuActivitySnapshot {
  status: 'idle' | 'busy' | 'unknown'
  usage: GpuUsageSnapshot | null
}

export const GPU_PROBE_TTL_MS = 60_000

export interface TimedGpuActivity {
  checkedAt: number
  activity: GpuActivitySnapshot
}

export type GpuHostLoad = 'idle' | 'gpuBusy' | 'cpuBusy' | 'busy'

const CPU_BUSY_PERCENT = 70
const GPU_UTILIZATION_BUSY_PERCENT = 10
const GPU_MEMORY_BUSY_PERCENT = 80

export function classifyGpuLoad(usage: GpuUsageSnapshot | null): GpuActivitySnapshot['status'] {
  if (!usage?.gpus.length) return 'unknown'
  if (usage.gpus.some(({ utilizationPercent, memory }) =>
    (utilizationPercent !== null && utilizationPercent >= GPU_UTILIZATION_BUSY_PERCENT) ||
    (memory !== null && memory.usedMiB * 100 >= memory.totalMiB * GPU_MEMORY_BUSY_PERCENT))) return 'busy'
  return usage.gpus.some(({ utilizationPercent, memory }) => utilizationPercent === null || memory === null)
    ? 'unknown' : 'idle'
}

export function classifyGpuHostLoad(usage: GpuUsageSnapshot | null): GpuHostLoad | null {
  if (usage?.cpuPercent == null) return null
  const gpuLoad = classifyGpuLoad(usage)
  if (gpuLoad === 'unknown') return null
  if (usage.cpuPercent >= CPU_BUSY_PERCENT) return gpuLoad === 'busy' ? 'busy' : 'cpuBusy'
  return gpuLoad === 'busy' ? 'gpuBusy' : 'idle'
}
