import type { Context } from '@deepseek-ai/cordis';
export type ResearchActivityKind = 'turn-started' | 'turn-stopping' | 'step-started' | 'model-request' | 'model-stream' | 'model-error' | 'agent-status' | 'agent-error';
export interface ResearchActivity {
    kind: ResearchActivityKind;
    at: string;
    sessionId?: string;
    turn?: number;
    step?: number;
    detail?: string;
}
export interface EventBridgeOptions {
    capacity?: number;
    recordStreamFrames?: boolean;
}
export interface ResearchEventBridge {
    recent(limit?: number): ResearchActivity[];
    forSession(sessionId: string, limit?: number): ResearchActivity[];
    counts(): Record<string, number>;
    clear(): void;
}
export declare function mountEventBridge(ctx: Context, options?: EventBridgeOptions): {
    bridge: ResearchEventBridge;
    dispose: () => void;
};
//# sourceMappingURL=runtime-events.d.ts.map