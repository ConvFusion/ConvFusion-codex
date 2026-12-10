export interface SyncWatermark {
    updatedAt: string;
    fileCount: number | null;
    downloadedAt: string;
}
export type SideSyncCheck = {
    neverDownloaded: true;
} | {
    changed: true;
    reason: 'uploaded' | 'deleted';
} | {
    changed: false;
    reason: null;
};
export interface SyncWatermarkStore {
    get(serverUrl: string, projectId: string, side?: SyncSide): SyncWatermark | undefined;
    set(serverUrl: string, projectId: string, side: SyncSide, watermark: SyncWatermark): void;
    all(): Record<string, SyncWatermark>;
    readonly path: string;
}
export type SyncSide = 'owner' | 'mentor';
export declare function syncWatermarkKey(serverUrl: string, projectId: string, side?: SyncSide): string;
/** 无侧别的旧水位归入 owner，当时只有 owner 侧可下载。 */
export declare function parseSyncWatermarkKey(key: string): {
    serverUrl: string;
    projectId: string;
    side: SyncSide;
};
export declare function createFileSyncWatermarkStore(resolvePath: () => string): SyncWatermarkStore;
export declare function createMemorySyncWatermarkStore(seed?: Record<string, SyncWatermark>): SyncWatermarkStore;
/** 本地水位和服务端字段必须取同一侧，避免将两份交付的变化混在一起。 */
export declare function checkSideChange(watermark: SyncWatermark | undefined, serverUpdatedAt: string | null | undefined, serverFiles: number | null | undefined): SideSyncCheck | null;
//# sourceMappingURL=sync-watermarks.d.ts.map