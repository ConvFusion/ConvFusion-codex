export declare const WORK_META_DIR = ".convfusion";
export declare const WORK_MARKER_REL = ".convfusion/work.json";
export interface WorkIdentity {
    workspaceId: string;
    projectId: string;
    serverUrl: string;
    accountId: string;
    role: 'owner' | 'mentor';
    updatedAt: string;
    /** 项目创建时间用于区分先后占用同一路径的不同研究。 */
    rootFingerprint?: string;
    directoryIdentity?: string;
}
export interface WorkIdentityStore {
    get(researchRoot: string): WorkIdentity | undefined;
    set(researchRoot: string, record: WorkIdentity): void;
    remove(researchRoot: string): void;
    all(): Record<string, WorkIdentity>;
    readonly path: string;
}
export declare function isWorkspaceId(value: unknown): value is string;
export declare function researchRootFingerprint(researchRoot: string): string | null;
export declare function researchDirectoryIdentity(researchRoot: string): string | null;
export declare function normalizeWorkspaceId(value: unknown): string | null;
export interface WorkMarker {
    workspaceId: string;
    rootFingerprint?: string;
    projectId?: string;
    serverUrl?: string;
    role?: 'owner' | 'mentor';
    syncedAt?: string;
}
export declare function workMarkerPath(researchRoot: string): string;
export declare function readWorkMarker(researchRoot: string): WorkMarker | undefined;
export declare function writeWorkMarker(researchRoot: string, identity: Pick<WorkIdentity, 'workspaceId'> & Partial<WorkIdentity>): boolean;
export declare function markerJson(identity: Pick<WorkIdentity, 'workspaceId'> & Partial<Omit<WorkIdentity, 'workspaceId'>>): string;
export declare function createFileWorkIdentityStore(resolvePath: () => string): WorkIdentityStore;
export declare function createMemoryWorkIdentityStore(seed?: Record<string, WorkIdentity>): WorkIdentityStore;
export interface LocalIdentity {
    workspaceId: string | null;
    source: 'marker' | 'registry' | 'both' | null;
    conflict: boolean;
}
export declare function readLocalIdentity(researchRoot: string, store?: Pick<WorkIdentityStore, 'get'> | undefined, { requireVerifiedMarker }?: {
    requireVerifiedMarker?: boolean | undefined;
}): LocalIdentity;
export type WorkspaceStatus = 'new' | 'same' | 'other' | 'unknown' | 'unverifiable' | 'missing';
export declare function judgeWorkspace(input: {
    exists: boolean;
    hasResearch: boolean;
    localWorkspaceId: string | null;
    remoteWorkspaceId: string | null;
}): WorkspaceStatus;
export declare function isDirectlySelectable(status: WorkspaceStatus): boolean;
export declare function makeWorkIdentity(input: {
    workspaceId: string;
    projectId: string;
    serverUrl: string;
    accountId: string;
    role: 'owner' | 'mentor';
    updatedAt?: string;
    rootFingerprint?: string;
}): WorkIdentity;
//# sourceMappingURL=work-identity.d.ts.map