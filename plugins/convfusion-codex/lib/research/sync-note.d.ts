export interface SyncNote {
    zipPath: string;
    remoteWorkspaceId: string | null;
    projectId: string | null;
    projectTitle: string | null;
    serverUrl: string | null;
    source: 'owner' | 'mentor' | null;
    savedAt: string;
}
export interface SyncNoteStore {
    get(zipPath: string): SyncNote | undefined;
    put(note: SyncNote): void;
    all(): SyncNote[];
}
export declare const SYNC_NOTE_LIMIT = 50;
export declare function canonicalZipPath(zipPath: string): string;
export declare function createFileSyncNoteStore(resolvePath: () => string): SyncNoteStore;
export declare function createMemorySyncNoteStore(): SyncNoteStore;
//# sourceMappingURL=sync-note.d.ts.map