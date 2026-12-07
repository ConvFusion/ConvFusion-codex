export const GPU_PROBE_TTL_MS = 60_000;
const CPU_BUSY_PERCENT = 70;
const GPU_UTILIZATION_BUSY_PERCENT = 10;
const GPU_MEMORY_BUSY_PERCENT = 80;
export function classifyGpuLoad(usage) {
    if (!usage?.gpus.length)
        return 'unknown';
    if (usage.gpus.some(({ utilizationPercent, memory }) => (utilizationPercent !== null && utilizationPercent >= GPU_UTILIZATION_BUSY_PERCENT) ||
        (memory !== null && memory.usedMiB * 100 >= memory.totalMiB * GPU_MEMORY_BUSY_PERCENT)))
        return 'busy';
    return usage.gpus.some(({ utilizationPercent, memory }) => utilizationPercent === null || memory === null)
        ? 'unknown' : 'idle';
}
export function classifyGpuHostLoad(usage) {
    if (usage?.cpuPercent == null)
        return null;
    const gpuLoad = classifyGpuLoad(usage);
    if (gpuLoad === 'unknown')
        return null;
    if (usage.cpuPercent >= CPU_BUSY_PERCENT)
        return gpuLoad === 'busy' ? 'busy' : 'cpuBusy';
    return gpuLoad === 'busy' ? 'gpuBusy' : 'idle';
}
//# sourceMappingURL=gpu-host-types.js.map