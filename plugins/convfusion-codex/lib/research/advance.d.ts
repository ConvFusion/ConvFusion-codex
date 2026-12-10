import { type ProcessAssessment } from './research-process.js';
export type AdvanceClarity = 'clear' | 'ambiguous' | 'blocked';
export interface AdvanceAssessment {
    clarity: AdvanceClarity;
    basisCode: 'blockingQuestion' | 'stalled' | 'draftPlans' | 'processComplete' | 'stagePending';
    basisParams?: Record<string, string | number>;
    basis: string;
    nextStep?: string;
    needsUserDecision?: string;
    decisionCode?: 'stalled' | 'draftPlans' | 'processComplete';
}
export declare function findBlockingQuestion(questions: readonly string[] | undefined): string | undefined;
export interface AdvanceInput {
    workspace: string;
    staleRounds?: number;
    staleThreshold?: number;
    process?: ProcessAssessment;
}
export declare const DEFAULT_STALE_THRESHOLD = 2;
export declare function assessAdvance(input: AdvanceInput): AdvanceAssessment;
export interface AutoContinuePolicy {
    enabled: boolean;
    maxRounds: number;
}
export declare const DEFAULT_AUTO_CONTINUE: AutoContinuePolicy;
export declare function shouldAutoContinue(assessment: AdvanceAssessment, policy: AutoContinuePolicy, roundsUsed: number): {
    go: boolean;
    reason: string;
};
//# sourceMappingURL=advance.d.ts.map