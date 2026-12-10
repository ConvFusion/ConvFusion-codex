export declare function paidBriefKey(serverUrl: string, accountId: string, projectId: string): string;
export interface PaidBriefStore {
    has(serverUrl: string, accountId: string, projectId: string): boolean;
    mark(serverUrl: string, accountId: string, projectId: string): boolean;
}
export declare function createFilePaidBriefStore(resolvePath: () => string): PaidBriefStore;
export declare function createMemoryPaidBriefStore(seed?: Record<string, string>): PaidBriefStore;
//# sourceMappingURL=paid-briefs.d.ts.map