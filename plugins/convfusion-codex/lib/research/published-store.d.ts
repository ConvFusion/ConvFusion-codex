import type { ProjectDirection } from '../server-client.js';
export interface PublishedRecord {
    direction: ProjectDirection;
    title?: string;
    projectId: string;
    workId?: string;
    rootFingerprint?: string;
    askingFee?: number | null;
    serverUrl: string;
    accountId: string;
    version: number;
    contentHash?: string;
    publishedAt: string;
    updatedAt: string;
    serverVisibility?: string;
    checkedAt?: string;
    files?: Record<string, string>;
    selection?: string[];
}
export interface PublishedStoreScope {
    workIdOf?: (researchRoot: string) => string | null;
    fingerprintOf?: (researchRoot: string) => string | null;
}
export declare function occupantMatches(record: PublishedRecord, workId: string | null, fingerprint: string | null): boolean;
export declare function publishedStoreKey(scopeKey: string, direction: ProjectDirection): string;
export declare function parsePublishedStoreKey(key: string): {
    researchRoot: string;
    direction: ProjectDirection;
};
export interface PublishedStore {
    get(researchRoot: string, direction?: ProjectDirection): PublishedRecord | undefined;
    set(researchRoot: string, record: PublishedRecord): void;
    remove(researchRoot: string, direction?: ProjectDirection): void;
    updateByProject(projectId: string, patch: Partial<PublishedRecord>): boolean;
    all(): Record<string, PublishedRecord>;
    readonly path: string;
}
export declare function createFilePublishedStore(resolvePath: () => string, scope?: PublishedStoreScope): PublishedStore;
export declare function createMemoryPublishedStore(seed?: Record<string, PublishedRecord>, scope?: PublishedStoreScope): PublishedStore;
//# sourceMappingURL=published-store.d.ts.map