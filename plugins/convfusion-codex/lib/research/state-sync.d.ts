import { type StateDimension } from './research-data.js';
/** 该小标题是已落盘自动段的定位标记，修改时须兼容旧状态。 */
export declare const STATE_AUTO_HEADING = "### Auto-synced artifacts";
export declare const STATE_AUTO_MAX_ITEMS = 40;
export interface StateSyncResult {
    synced: StateDimension[];
    version?: {
        from: string;
        to: string;
    };
    archived?: string;
    sources: string[];
}
export declare function deriveAutoBlock(workspace: string, dimension: StateDimension): string;
export declare function syncStateFromArtifacts(workspace: string, options?: {
    dimensions?: readonly StateDimension[];
    reason?: string;
}): StateSyncResult | {
    error: string;
};
export interface StateReconciliationRow {
    dimension: StateDimension;
    hasArtifacts: boolean;
    hasAutoBlock: boolean;
    stateEmpty: boolean;
    stale: boolean;
}
export declare function reconcileStateWithArtifacts(workspace: string): StateReconciliationRow[];
export declare function isAutoSyncedDimension(dimension: StateDimension): boolean;
export declare const AUTO_SYNCED_DIMENSIONS: readonly StateDimension[];
export interface TopicSyncResult {
    changed: boolean;
    source: string | null;
    previous?: string;
    current?: string;
    reason?: string;
    error?: string;
}
export declare function syncProjectTopic(workspace: string): TopicSyncResult;
export declare function selfEvolve(workspace: string, options?: {
    dimensions?: readonly StateDimension[];
    reason?: string;
}): {
    state: StateSyncResult | {
        error: string;
    };
    topic: TopicSyncResult;
    definition: DefinitionSyncResult;
};
export interface DefinitionSyncResult {
    filled: Array<{
        field: string;
        reason: string;
    }>;
    skipped: Array<{
        field: string;
        reason: string;
    }>;
}
export declare function syncProjectDefinition(workspace: string): DefinitionSyncResult;
export declare function selfEvolveFull(workspace: string, options?: {
    dimensions?: readonly StateDimension[];
    reason?: string;
}): {
    state: StateSyncResult | {
        error: string;
    };
    topic: TopicSyncResult;
    definition: DefinitionSyncResult;
};
//# sourceMappingURL=state-sync.d.ts.map