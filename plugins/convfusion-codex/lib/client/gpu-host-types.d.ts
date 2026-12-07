export interface AssignedGpuHost {
    id: string;
    name: string;
    tailscaleIp: string;
    tailscaleDnsName: string | null;
    sshPort: number;
    sshUsername: string;
    gpuModel: string | null;
    gpuCount: number | null;
    networkAccess: 'existing' | 'pending' | 'accepted' | 'account-mismatch' | 'unavailable' | 'preparing';
    workspace?: {
        id: string;
        status: 'requested' | 'ready';
        keyFingerprint: string;
        sshPort: number | null;
        hostPublicKey: string | null;
    } | null;
}
export interface GpuWorkspaceSummary {
    id: string;
    name: string;
    gpuModel: string | null;
    gpuCount: number | null;
    tailscaleIp: string;
    tailscaleDnsName: string | null;
    sshUsername: string;
    sshPort: number;
    networkAccess: AssignedGpuHost['networkAccess'];
    workspaceStatus: 'unsupported' | 'unrequested' | 'requested' | 'ready';
    localIdentity: boolean | null;
}
export interface GpuUsageMemory {
    usedMiB: number;
    totalMiB: number;
}
export interface GpuUsageSnapshot {
    cpuPercent: number | null;
    memory: GpuUsageMemory | null;
    gpus: Array<{
        index: number;
        utilizationPercent: number | null;
        memory: GpuUsageMemory | null;
    }>;
}
export interface GpuActivitySnapshot {
    status: 'idle' | 'busy' | 'unknown';
    usage: GpuUsageSnapshot | null;
}
export declare const GPU_PROBE_TTL_MS = 60000;
export interface TimedGpuActivity {
    checkedAt: number;
    activity: GpuActivitySnapshot;
}
export type GpuHostLoad = 'idle' | 'gpuBusy' | 'cpuBusy' | 'busy';
export declare function classifyGpuLoad(usage: GpuUsageSnapshot | null): GpuActivitySnapshot['status'];
export declare function classifyGpuHostLoad(usage: GpuUsageSnapshot | null): GpuHostLoad | null;
