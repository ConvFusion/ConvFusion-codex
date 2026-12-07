import { type ServerRequestOptions } from '../server-client.js';
import { type AssignedGpuHost, type GpuWorkspaceSummary } from '../client/gpu-host-types.js';
import { probeGpuUsage } from './gpu-usage.js';
type Action = 'request' | 'connection' | 'activity' | 'usage';
type AccessOptions = ServerRequestOptions & {
    probeUsage?: typeof probeGpuUsage;
    loadHosts: () => Promise<AssignedGpuHost[]>;
    resolveAccountId: () => Promise<string>;
};
export declare function summarizeGpuWorkspaces(hosts: AssignedGpuHost[], base: string, env: NodeJS.ProcessEnv, accountId?: string): GpuWorkspaceSummary[];
export declare function gpuWorkspaceAccess(base: string, apiKey: string, env: NodeJS.ProcessEnv, options: AccessOptions, action: Action, hostId?: string): Promise<{
    ok: false;
    error: {
        code: string;
        message: string;
    };
} | {
    ok: true;
    value: {
        requested: boolean;
        status?: undefined;
        usage?: undefined;
        hostId?: undefined;
        hostName?: undefined;
        alias?: undefined;
        configPath?: undefined;
        remoteWorkspace?: undefined;
        sshArgv?: undefined;
        command?: undefined;
    };
    inventory: AssignedGpuHost[] | undefined;
} | {
    ok: true;
    value: {
        status: "unknown" | "idle" | "busy";
        usage: import("../client/gpu-host-types.js").GpuUsageSnapshot | null;
        requested?: undefined;
        hostId?: undefined;
        hostName?: undefined;
        alias?: undefined;
        configPath?: undefined;
        remoteWorkspace?: undefined;
        sshArgv?: undefined;
        command?: undefined;
    };
    inventory?: undefined;
} | {
    ok: true;
    value: import("../client/gpu-host-types.js").GpuUsageSnapshot;
    inventory?: undefined;
} | {
    ok: true;
    value: {
        hostId: string;
        hostName: string;
        alias: string;
        configPath: string;
        remoteWorkspace: string;
        sshArgv: readonly ["ssh", "-F", string, string];
        command: string;
        requested?: undefined;
        status?: undefined;
        usage?: undefined;
    };
    inventory?: undefined;
}>;
export {};
//# sourceMappingURL=gpu-workspaces.d.ts.map