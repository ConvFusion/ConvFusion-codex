import { type WorkIdentityStore, type WorkspaceStatus } from './work-identity.js';
import type { SyncNoteStore } from './sync-note.js';
export declare function isSyncArg(arg: string): boolean;
export declare function zipRefOf(arg: string): string;
export declare function normalizeZipRef(ref: string, sessionWorkspace: string): string;
export interface ZipRefResolution {
    ok: boolean;
    path: string;
    error?: string;
    candidates: string[];
}
export declare function resolveZipReference(ref: string, sessionWorkspace: string): ZipRefResolution;
export declare function siblingCandidates(path: string): string[];
export interface ZipInspection {
    ok: boolean;
    bytes: number;
    error?: string;
    notice?: string;
}
export declare function inspectZip(path: string): ZipInspection;
export type SyncStatus = 'new' | 'same' | 'other' | 'unknown' | 'unverifiable';
export interface SyncFacts {
    zip: string;
    bytes: number;
    zipOk: boolean;
    zipError?: string;
    workspace: string;
    researchRoot: string;
    status: SyncStatus;
    localWorkspaceId: string | null;
    localConflict: boolean;
    localTopic: string | null;
    remoteWorkspaceId: string | null;
    projectId: string | null;
    projectTitle: string | null;
    serverUrl: string | null;
    notice?: string;
}
export declare function syncStatusOf(raw: WorkspaceStatus): SyncStatus;
export interface CollectSyncFactsInput {
    zip: string;
    sessionWorkspace: string;
    researchRoot: string;
    noteStore?: Pick<SyncNoteStore, 'get'> | undefined;
    identityStore?: Pick<WorkIdentityStore, 'get'> | undefined;
}
export declare function collectSyncFacts(input: CollectSyncFactsInput): SyncFacts;
export declare function syncStatusText(status: SyncStatus): string;
export declare function buildSyncText(facts: SyncFacts, rootPrefix: string): string;
export declare function syncReceipt(facts: SyncFacts): string;
//# sourceMappingURL=sync-request.d.ts.map