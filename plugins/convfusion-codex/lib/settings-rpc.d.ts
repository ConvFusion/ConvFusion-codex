import type { DownloadControl } from './codex/downloads.js';
import type { SkillCustomizationStore } from './research/skill-customization.js';
import type { PaidBriefStore } from './research/paid-briefs.js';
import { type WorkIdentityStore, type WorkspaceStatus } from './research/work-identity.js';
import type { SyncWatermarkStore } from './research/sync-watermarks.js';
import type { SyncNoteStore } from './research/sync-note.js';
import type { Config } from './config.js';
import { type SecretField } from './config.js';
import { type FetchLike, type ProjectDirection, type TokenBalance } from './server-client.js';
import type { ProgressCountRow } from './research/progress.js';
import { type PublishedStore } from './research/published-store.js';
export declare const SETTINGS_ROUTE_PREFIX = "/dsh-convfusion";
export declare const SETTINGS_MAX_BODY_BYTES: number;
export type SettingsRpcResult = {
    ok: true;
    value: unknown;
} | {
    ok: false;
    error: {
        code: string;
        message: string;
        details: Record<string, never>;
    };
};
export interface SettingsSection {
    section: string;
    base: string;
    overridden: boolean;
    userText?: string;
}
export interface SettingsSkill {
    skillId: string;
    skillName: string;
    code?: string;
    label?: string;
    sections: SettingsSection[];
    overriddenCount: number;
}
export interface SettingsCategory {
    categoryId: string;
    categoryName: string;
    code?: string;
    label?: string;
    skills: SettingsSkill[];
    overriddenCount: number;
    pointCount: number;
}
export interface RetrievalKeyStatus {
    configured: boolean;
    source: 'settings' | 'env' | 'none';
    envVar: string;
}
export declare function normalizeWorkspaceEntities(entities: ReadonlyArray<{
    id?: unknown;
    title?: unknown;
    path?: unknown;
    updatedAt?: unknown;
}>): Array<{
    id: string;
    title: string;
    path: string;
    updatedAt: string;
}>;
export interface DownloadTargetInfo {
    exists: boolean;
    canonical: string;
    researchRoot: string | null;
    layout: 'nested' | 'legacy' | null;
}
export declare function inspectDownloadTarget(path: string): DownloadTargetInfo;
export interface DownloadTargetItem {
    id: string;
    title: string;
    path: string;
    exists: boolean;
    researchRoot: string | null;
    layout: 'nested' | 'legacy' | null;
    status: WorkspaceStatus;
    localWorkspaceId: string | null;
    identityConflict: boolean;
}
export interface BuiltDownloadTarget extends DownloadTargetItem {
    canonical: string;
}
export declare function buildDownloadTarget(item: {
    id: string;
    title: string;
    path: string;
}, remoteWorkspaceId: string | null, store?: Pick<WorkIdentityStore, 'get'> | undefined): BuiltDownloadTarget;
export declare function toWireTarget(built: BuiltDownloadTarget): DownloadTargetItem;
export interface LocalWorkItem {
    id: string;
    title: string;
    workName: string;
    workId: string | null;
    path: string;
    researchRoot: string;
    missingDir: boolean;
    stage: {
        id: string;
        label: string;
    } | null;
    overall: number;
    counts: ProgressCountRow[];
    paper: boolean;
    clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown';
    updatedAt: string;
    published: Array<{
        direction: ProjectDirection;
        projectId: string;
        version: number;
        updatedAt: string;
        serverUrl: string;
        accountId: string;
    }>;
    detached?: boolean;
}
export interface AccountWire {
    id: string;
    email: string;
    displayName: string;
    status: string;
    roles: string[];
}
export interface AccountState {
    decisionAssistEnabled: boolean;
    serverUrl: string;
    defaultServerUrl: string;
    serverUrlSource: 'settings' | 'env' | 'config' | 'default';
    serverPresets: Record<'development' | 'production', string>;
    environment: 'development' | 'production';
    serverUrlMismatch: boolean;
    keyConfigured: boolean;
    keySource: 'settings' | 'env' | 'none';
    apiKeyEnvVar: string;
    account: AccountWire | null;
    tokens: TokenBalance | null;
}
export declare function buildAccountState(config: Config, env?: NodeJS.ProcessEnv, account?: AccountWire | null, options?: {
    fresh?: boolean;
    tokens?: TokenBalance | null;
}): AccountState;
export interface LocalDependencyStatus {
    name: string;
    available: boolean;
    path?: string;
    version?: string;
    viaEnv: boolean;
    envVar: string;
    purposeCode: string;
}
export interface LocalDependencyReport {
    tectonic: LocalDependencyStatus;
}
export declare function describeLocalDependencies(env?: NodeJS.ProcessEnv): LocalDependencyReport;
export interface SettingsState {
    protocol: number;
    version: string;
    config: Omit<Config, SecretField>;
    file: {
        path: string;
        exists: boolean;
        skillCount: number;
        entryCount: number;
    };
    library: {
        root: string;
        skillCount: number;
    };
    customizableSections: readonly string[];
    categories: SettingsCategory[];
    retrieval: RetrievalKeyStatus;
    account: AccountState;
    dependencies: LocalDependencyReport;
}
export declare function buildSettingsState(config: Config, store: SkillCustomizationStore, resolvePath?: (c: Config) => string, probeDependencies?: () => LocalDependencyReport, env?: NodeJS.ProcessEnv, version?: string): SettingsState;
export declare const MIN_UPLOAD_BYTES_PER_SEC: number;
export declare const UPLOAD_TIMEOUT_MAX_MS: number;
export declare function uploadTimeoutForBytes(bytes: number, minBytesPerSec?: number): number;
export interface SettingsRpcDeps {
    getConfig: () => Config;
    store: SkillCustomizationStore;
    resolvePath?: (config: Config) => string;
    resolveSessionWorkspace?: (sessionId: string) => string | undefined;
    resolveProgressWorkspace?: (taskRoot: string) => string | undefined;
    setConfig?: (patch: Partial<Config>) => Promise<void>;
    onAccountVerified?: (base: string, apiKey: string, accountId: string) => void;
    fetchImpl?: FetchLike;
    version?: string;
    env?: NodeJS.ProcessEnv;
    paidBriefStore?: PaidBriefStore;
    syncStore?: SyncWatermarkStore;
    workspaceUploads?: boolean;
    serverTimeoutMs?: number;
    publishedStore?: PublishedStore;
    listLocalWorkspaces?: () => Promise<{
        available: boolean;
        reason?: string;
        items: Array<{
            id: string;
            title: string;
            path: string;
            updatedAt: string;
        }>;
    }>;
    workIdentity?: WorkIdentityStore;
    syncNotes?: SyncNoteStore;
}
export declare function compareVersions(a: string, b: string): number;
type SettingsDownloadControl = DownloadControl & {
    config?: Config;
    destination?: {
        id: string;
        title: string;
        path: string;
    };
};
export declare function createSettingsRpcHandler(deps: SettingsRpcDeps): (endpoint: string, payload: unknown, downloadControl?: SettingsDownloadControl) => Promise<SettingsRpcResult>;
interface RouteRequest {
    method?: string | undefined;
    url?: string | undefined;
    headers: Record<string, string | string[] | undefined>;
    [Symbol.asyncIterator](): AsyncIterator<Uint8Array>;
}
interface RouteResponse {
    statusCode: number;
    setHeader(name: string, value: string): void;
    writeHead(status: number, headers?: Record<string, string>): void;
    write(chunk: Uint8Array): void;
    end(payload?: string | Uint8Array): void;
}
export interface SettingsRouteDeps extends SettingsRpcDeps {
    reject?: (req: RouteRequest) => number | undefined;
}
export type SettingsRouteHandler = (req: RouteRequest, res: RouteResponse) => Promise<void>;
export declare function endpointFromPath(pathname: string): string | undefined;
export declare function createSettingsRouteHandler(deps: SettingsRouteDeps): SettingsRouteHandler;
export {};
//# sourceMappingURL=settings-rpc.d.ts.map