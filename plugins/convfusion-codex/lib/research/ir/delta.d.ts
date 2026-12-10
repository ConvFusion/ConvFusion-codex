import type { IRDelta, IRValidationIssue, IRValidationReport, ResearchIR } from './types.js';
export type DeltaResult = {
    ok: true;
    ir: ResearchIR;
    applied: string[];
    report: IRValidationReport;
} | {
    ok: false;
    errors: IRValidationIssue[];
    report?: IRValidationReport;
};
/** 对应用增量后的完整 IR 重新验证，只有验证通过才产生新修订。 */
export declare function applyDelta(ir: ResearchIR, delta: IRDelta): DeltaResult;
export declare function summarizeDelta(delta: IRDelta): string;
//# sourceMappingURL=delta.d.ts.map