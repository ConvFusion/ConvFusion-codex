export interface SessionStoreLike {
    get(id: string): {
        header?: {
            cwd?: string;
        };
    } | undefined;
}
export interface ServiceLookupLike {
    get(name: string): unknown;
}
export declare function sessionStoreOf(ctx: ServiceLookupLike): SessionStoreLike | undefined;
export declare function resolveSessionWorkspace(ctx: ServiceLookupLike, sessionId: string | undefined): string | undefined;
export declare function researchTargetsForSession(ctx: ServiceLookupLike, sessionId: string | undefined): {
    session: string;
    root: string;
} | undefined;
//# sourceMappingURL=session-workspace.d.ts.map