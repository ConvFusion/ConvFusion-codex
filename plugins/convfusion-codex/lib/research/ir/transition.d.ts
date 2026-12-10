import type { IRStateObject, IRTraceEntry, IRValidationIssue, IRValidationReport, ResearchIR } from './types.js';
export interface TransitionInput {
    irId: string;
    revision?: number;
    decisionId?: string;
    satisfies?: Array<{
        requirement: string;
        evidence: string;
    }>;
    completed?: Array<{
        step: string;
        artifact?: string;
    }>;
    claims?: Array<{
        claim: string;
        status: string;
    }>;
    agent?: string;
    note?: string;
}
/** 转移验证只检查引用、产物和证据能否支持执行，科学判断由研究者负责。 */
export declare function validateTransition(workspace: string, input: TransitionInput): IRValidationReport;
export type TransitionResult = {
    ok: true;
    state: IRStateObject;
    ir: ResearchIR;
    trace: IRTraceEntry;
} | {
    ok: false;
    errors: IRValidationIssue[];
};
export declare function applyTransition(workspace: string, input: TransitionInput): TransitionResult;
export interface CoverageItem {
    requirement: string;
    type: string;
    claimed: string[];
    inStore: string[];
    satisfied: boolean;
}
export interface CoverageReport {
    ok: true;
    irId: string;
    revision: number;
    required: number;
    satisfied: number;
    coverage: number;
    items: CoverageItem[];
}
export declare function evidenceCoverage(workspace: string, irId: string): CoverageReport | {
    ok: false;
    error: string;
};
//# sourceMappingURL=transition.d.ts.map