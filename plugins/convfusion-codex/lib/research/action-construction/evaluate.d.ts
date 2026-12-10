import type { Design, Evaluation, ResearchState } from './types.js';
export declare function evaluateDesign(state: ResearchState, design: Design | null): Evaluation;
export declare function evaluateAnswer(state: ResearchState, text: string, level?: string): Evaluation & {
    parse_status: string;
};
export declare function evaluate(state: ResearchState, input: Design | string | null, level?: string): Evaluation & {
    parse_status?: string;
};
//# sourceMappingURL=evaluate.d.ts.map