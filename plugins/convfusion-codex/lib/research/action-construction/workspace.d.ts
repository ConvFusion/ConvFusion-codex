import type { Design, Evaluation, ResearchState } from './types.js';
export declare const ACTION_STATE_FILE = "research/action-state.json";
export declare const ACTION_LOG_FILE = "research/action-construction.jsonl";
export interface ActionRecord {
    at: string;
    level: string;
    answer: string | null;
    design: {
        action_type: string;
        target: number | null;
        arms: number[] | null;
        n: number | null;
    } | null;
    ig_per_cost: number;
    bound_share: number;
    compliant: number;
    feasible: boolean;
    cost: number | null;
    budget: number;
    guess_rate: number;
    pointer_gap: number;
    resolution_gap: number;
    note?: string;
}
export declare function actionStatePath(workspace: string): string;
export declare function actionLogPath(workspace: string): string;
export declare function readActionState(workspace: string): ResearchState | null;
export declare function writeActionState(workspace: string, state: unknown): string;
export declare function toRecord(evaluation: Evaluation, options: {
    level: string;
    answer?: string | null;
    design?: Design | null;
    note?: string;
}): ActionRecord;
export declare function appendActionRecord(workspace: string, record: ActionRecord): string;
export declare function readActionRecords(workspace: string, limit?: number): ActionRecord[];
export declare function summariseActionRecords(workspace: string): {
    count: number;
    inBudget: number;
    latest: ActionRecord | null;
};
//# sourceMappingURL=workspace.d.ts.map