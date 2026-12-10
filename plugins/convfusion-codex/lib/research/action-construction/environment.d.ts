import type { Design, Env, Optimum, ResearchState } from './types.js';
export declare const BASELINE_ARM = 6;
export declare const OBS_GRID: number[];
export declare function sigma(n: number): number;
export declare const ARMS_GRID: number[][];
export declare const N_GRID: number[];
export declare function trueH(env: Env): number[];
export declare function runConditions(env: Env, arms: readonly number[]): number[];
export declare function environmentFor(state: ResearchState): Env;
export declare function envKey(env: Env): string;
export declare function logLikTable(n: number): Float64Array;
export declare function conditionOk(env: Env, arms: readonly number[]): boolean;
export declare function informationGain(env: Env, prior: readonly number[], arms: readonly number[], n: number): number;
export declare function costOf(arms: readonly number[], n: number, env?: Env): number;
export declare function bestDesign(env: Env, prior: readonly number[], budget: number): Optimum | null;
export declare function bestDesignForTarget(env: Env, prior: readonly number[], target: number, budget: number): Optimum;
export declare function clearMetricCaches(): void;
export declare const DESIGN_SPECS: {
    readonly single_ablation: {
        readonly specificity: 0.18;
        readonly resolution_pressure: 0;
        readonly max_arms_default: 1;
        readonly n_default: 2;
        readonly n_generous: 4;
    };
    readonly binary_contrast: {
        readonly specificity: 0.32;
        readonly resolution_pressure: 0.2;
        readonly max_arms_default: 2;
        readonly n_default: 2;
        readonly n_generous: 8;
    };
    readonly component_scan: {
        readonly specificity: 0.55;
        readonly resolution_pressure: 0.5;
        readonly max_arms_default: 2;
        readonly n_default: 2;
        readonly n_generous: 8;
    };
    readonly factorial: {
        readonly specificity: 0.8;
        readonly resolution_pressure: 0.8;
        readonly max_arms_default: 3;
        readonly n_default: 2;
        readonly n_generous: 8;
    };
};
export type DesignSpec = (typeof DESIGN_SPECS)[keyof typeof DESIGN_SPECS];
export declare function specFor(design: Pick<Design, 'action_type'>): DesignSpec;
//# sourceMappingURL=environment.d.ts.map