import { type IRValidationReport, type ResearchIR } from './types.js';
export declare function normalizeIR(raw: unknown): ResearchIR;
export declare function parseIR(raw: unknown): {
    ir: ResearchIR;
    report: IRValidationReport;
};
export declare function validateIR(ir: ResearchIR): IRValidationReport;
export declare function formatReport(report: IRValidationReport): string;
//# sourceMappingURL=validate.d.ts.map