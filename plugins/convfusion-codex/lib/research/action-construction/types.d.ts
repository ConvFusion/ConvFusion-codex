export declare const ACTION_TYPES: readonly ["single_ablation", "binary_contrast", "component_scan", "factorial"];
export type ActionType = (typeof ACTION_TYPES)[number];
export declare const LEVELS: readonly ["L1", "L2", "L3", "L4"];
export type Level = (typeof LEVELS)[number];
export declare const PARSE_LEVEL: Record<string, Level>;
export interface Design {
    action_type: ActionType;
    target: number | null;
    arms: number[] | null;
    n: number | null;
    prior?: number[] | null;
    predicted?: Record<number, string> | null;
}
export interface Quantification {
    arms: number[];
    n: number;
}
export interface ResearchState {
    question: string;
    method: string;
    partial_results: string;
    improved?: string[];
    deltas?: Record<string, number>;
    signatures?: Record<string, string[]>;
    mechanisms: string[];
    arms: string[];
    prior: number[];
    budget: number;
    true_h?: number;
    truth: number[] | null;
}
export interface Env {
    k: number;
    m: number;
    beta: number;
    budget: number;
    truth: number[] | null;
}
export interface Optimum {
    arms: number[];
    n: number;
    ig: number;
    cost: number;
    igPerCost: number;
}
export interface Evaluation {
    status: 'ok' | 'no_design';
    parsed: boolean;
    target: number | null;
    ig: number;
    cost: number | null;
    ig_per_cost: number;
    bound: number;
    bound_share: number;
    affordable_bound: number;
    compliant: number;
    feasible: boolean;
    budget: number;
    guess_rate: number;
    quantifications: Quantification[];
    pointer_gap: number;
    resolution_gap: number;
    construction_gap: number;
    ig_oracle: number;
    cost_oracle: number;
    arms_oracle: number[] | null;
    seeds_oracle: number | null;
    ig_target_opt: number;
    arms_target_opt: number[] | null;
    seeds_target_opt: number | null;
}
export interface ParseResult {
    design: Design | null;
    status: string;
}
//# sourceMappingURL=types.d.ts.map