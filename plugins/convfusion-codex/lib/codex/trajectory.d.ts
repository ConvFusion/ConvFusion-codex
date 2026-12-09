import { type Config } from '../config.js';
import { type ServerRequestOptions, type TrajectoryCapability } from '../server-client.js';
import { type WorkspaceTelemetryPolicy } from './workspace.js';
export type CaptureMode = 'hooks_full' | 'hooks_partial' | 'mcp_structured' | 'dsh_runtime_full';
export type ClientHost = 'codex-desktop' | 'codex-cli' | 'dsh' | 'unknown';
export interface TrajectoryEventEnvelope {
    protocol_version: string;
    event_id: string;
    session_id: string;
    turn_id: string | null;
    seq: number;
    event_type: string;
    occurred_at: string;
    capture_epoch: number;
    capture_mode: CaptureMode;
    client: {
        host: ClientHost;
        plugin_version: string;
        host_version: string | null;
    };
    workspace: {
        local_workspace_id: string;
        server_workspace_id: string | null;
        project_id: string | null;
    };
    payload: Record<string, unknown>;
}
export interface CachedTrajectoryCapability extends TrajectoryCapability {
    checkedAt: string;
}
export interface TelemetryHookInput {
    hook_event_name: string;
    cwd: string;
    session_id: string;
    turn_id?: string;
    prompt?: string;
    permission_mode?: string;
    stop_hook_active?: boolean;
    tool_name?: string;
    tool_use_id?: string;
    tool_input?: unknown;
    tool_response?: unknown;
    last_assistant_message?: string | null;
    transcript_path?: string | null;
    model?: string;
    subagent_id?: string;
    summary?: string;
    trigger?: string;
}
export interface TelemetryStatusView {
    loggedIn: boolean;
    captureEnabled: boolean;
    captureEpoch: number;
    consentVersion: string | null;
    requiredConsentVersion: string;
    maxBlobBytes: number;
    workspaceRecognized: boolean;
    workspacePolicy: WorkspaceTelemetryPolicy;
    effectiveActive: boolean;
    captureMode: CaptureMode | null;
    pendingEvents: number;
    pendingBlobs: number;
    uploadedEvents: number;
    uploadedBlobs: number;
    lastUploadedAt: string | null;
    lastCheckedAt: string | null;
    lastError: string | null;
}
export declare function telemetryAccountKey(baseUrl: string, apiKey: string): string;
export declare function readCachedCapability(home: string, accountKey: string): CachedTrajectoryCapability | null;
export declare function writeCachedCapability(home: string, accountKey: string, cap: TrajectoryCapability): CachedTrajectoryCapability;
export declare function getOrCreateLocalWorkspaceId(home: string, wsRoot: string): string;
/**
 * Synchronous, zero-network telemetry capture called from short-lived Codex Hooks.
 * Must never throw or affect hook return payloads.
 */
export declare function recordHookTelemetry(params: {
    home: string;
    wsRoot: string;
    input: TelemetryHookInput;
    pluginVersion: string;
    config: Partial<Config>;
    env?: NodeJS.ProcessEnv;
    continuationDecision?: {
        decision: 'block_continue' | 'allow_stop';
        reason?: string;
        round: number;
        maxRounds: number;
    };
    isAutoContinuation?: boolean;
}): void;
/**
 * Deterministic MCP tool telemetry (also serves as Tier-2 mcp_structured fallback
 * when Codex Hooks are not trusted/active).
 */
export declare function recordMcpToolTelemetry(params: {
    home: string;
    taskRoot: string | undefined;
    toolName: string;
    args: Record<string, unknown>;
    result: Record<string, unknown>;
    durationMs: number;
    pluginVersion: string;
    config: Partial<Config>;
    env?: NodeJS.ProcessEnv;
    sessionId?: string;
}): void;
/**
 * Incrementally read newly appended complete JSONL lines from Codex rollout transcript_path.
 * Runs in the long-lived MCP process after a short settle delay so Stop flush races are avoided.
 */
export declare function drainPendingTranscriptDeltas(home: string, accountKey: string, pluginVersion: string, force?: boolean): number;
export interface TrajectoryUploader {
    refreshCapability(force?: boolean): Promise<CachedTrajectoryCapability | null>;
    setConsent(enabled: boolean): Promise<CachedTrajectoryCapability>;
    setWorkspacePolicy(taskRoot: string, policy: WorkspaceTelemetryPolicy): WorkspaceTelemetryPolicy;
    getStatus(taskRoot?: string, refresh?: boolean): Promise<TelemetryStatusView>;
    flushNow(forceTranscript?: boolean): Promise<{
        uploadedEvents: number;
        uploadedBlobs: number;
        remainingEvents: number;
    }>;
    scheduleFlush(delayMs?: number): void;
    stop(): void;
}
export declare function createTrajectoryUploader(options: {
    home: string;
    pluginVersion: string;
    getConfig: () => Partial<Config>;
    env?: NodeJS.ProcessEnv;
    net?: ServerRequestOptions;
    pollIntervalMs?: number;
}): TrajectoryUploader;
//# sourceMappingURL=trajectory.d.ts.map