import { execFile } from 'node:child_process'
import type { GpuUsageMemory, GpuUsageSnapshot } from '../client/gpu-host-types.js'

// The workspace image already includes Python and the NVIDIA utility. Read the
// resources visible from the workspace without elevating privileges or writing files.
const usageScript = String.raw`
import json
import subprocess
import time

def cpu_times():
    with open("/proc/stat") as stats:
        fields = stats.readline().split()
    if fields[0] != "cpu" or len(fields) < 9:
        raise ValueError("CPU counters are unavailable")
    counters = [int(value) for value in fields[1:9]]
    return sum(counters), counters[3] + counters[4]

def cpu_usage():
    try:
        total_before, idle_before = cpu_times()
        time.sleep(0.5)
        total_after, idle_after = cpu_times()
        elapsed = total_after - total_before
        idle = idle_after - idle_before
        if elapsed > 0 and 0 <= idle <= elapsed:
            return round(100 * (elapsed - idle) / elapsed, 1)
    except (OSError, ValueError, IndexError):
        pass
    return None

def memory_usage():
    try:
        with open("/proc/meminfo") as stats:
            fields = dict(line.split(":", 1) for line in stats)
        total = int(fields["MemTotal"].split()[0])
        available = int(fields["MemAvailable"].split()[0])
        return {"usedMiB": (total - available) / 1024, "totalMiB": total / 1024}
    except (OSError, ValueError, KeyError, IndexError):
        return None

def number(value):
    return int(value) if value.isdecimal() else None

def gpu_usage():
    try:
        result = subprocess.run(
            ["nvidia-smi", "--query-gpu=index,utilization.gpu,memory.used,memory.total",
             "--format=csv,noheader,nounits"],
            stdin=subprocess.DEVNULL, capture_output=True, text=True, check=True, timeout=4,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    rows = []
    for line in result.stdout.splitlines():
        fields = [value.strip() for value in line.split(",")]
        if len(fields) == 4 and fields[0].isdecimal():
            index, utilization, used, total = map(number, fields)
            rows.append({"index": index, "utilizationPercent": utilization,
                         "memory": {"usedMiB": used, "totalMiB": total}})
    return rows

print(json.dumps({"cpuPercent": cpu_usage(), "memory": memory_usage(), "gpus": gpu_usage()}))
`

export async function probeGpuUsage(configPath: string, alias: string): Promise<GpuUsageSnapshot | null> {
  return new Promise((resolve) => {
    const child = execFile('ssh', ['-T', '-o', 'ClearAllForwardings=yes', '-F', configPath, alias, '/usr/bin/python3', '-I', '-'], {
      encoding: 'utf8', timeout: 16_000, maxBuffer: 64 * 1024, windowsHide: true,
    }, (error, stdout) => resolve(error ? null : parseUsage(stdout)))
    child.stdin?.on('error', () => {}) // SSH may close before consuming stdin.
    child.stdin?.end(usageScript)
  })
}

function parseUsage(stdout: string): GpuUsageSnapshot | null {
  let raw: unknown
  try {
    raw = JSON.parse(stdout)
  } catch {
    return null
  }
  const snapshot = record(raw)
  if (!snapshot) return null
  const cpuPercent = percent(snapshot.cpuPercent)
  const memory = memoryUsage(snapshot.memory)
  const gpus = new Map<number, GpuUsageSnapshot['gpus'][number]>()
  for (const item of Array.isArray(snapshot.gpus) ? snapshot.gpus : []) {
    const gpu = record(item)
    const index = gpu?.index
    if (!gpu || typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) continue
    gpus.set(index, { index, utilizationPercent: percent(gpu.utilizationPercent), memory: memoryUsage(gpu.memory) })
  }
  if (cpuPercent === null && !memory && ![...gpus.values()].some((gpu) => gpu.utilizationPercent !== null || gpu.memory)) {
    return null
  }
  return { cpuPercent, memory, gpus: [...gpus.values()] }
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function percent(value: unknown): number | null {
  return typeof value === 'number' && value >= 0 && value <= 100 ? value : null
}

function memoryUsage(value: unknown): GpuUsageMemory | null {
  const memory = record(value)
  const usedMiB = memory?.usedMiB
  const totalMiB = memory?.totalMiB
  if (typeof usedMiB !== 'number' || typeof totalMiB !== 'number' || !Number.isFinite(totalMiB)
      || totalMiB <= 0 || usedMiB < 0 || !(usedMiB <= totalMiB)) return null
  return { usedMiB, totalMiB }
}
