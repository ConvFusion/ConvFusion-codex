export declare const IR_SCHEMA_VERSION = "1";
export interface ResearchIdentity {
    key: string;
    title: string;
    summary?: string;
}
export interface ResearchQuestion {
    statement: string;
    context?: string;
}
export type HypothesisStatus = 'open' | 'supported' | 'refuted' | 'revised';
export declare const HYPOTHESIS_STATUSES: readonly HypothesisStatus[];
export interface Hypothesis {
    id: string;
    statement: string;
    observableOutcome?: string;
    status?: HypothesisStatus;
}
export interface DecisionIR {
    type: string;
    objective?: string;
    alternatives?: string[];
    selected?: string[];
    rationale?: string[];
    baseline?: string[];
    control?: string[];
    metric?: string[];
    risk?: string;
    hypotheses?: string[];
}
export type PlanStepStatus = 'pending' | 'in-progress' | 'completed';
export declare const PLAN_STEP_STATUSES: readonly PlanStepStatus[];
export interface PlanStep {
    id: string;
    action: string;
    artifact?: string;
    status?: PlanStepStatus;
    artifactPath?: string;
}
export interface PlanIR {
    summary?: string;
    steps: PlanStep[];
}
export type EvidenceRequirementType = 'experimental-comparison' | 'ablation' | 'statistical-significance' | 'literature-support' | 'dataset-validation' | 'human-evaluation' | 'error-analysis' | 'reproduction' | 'cost-measurement' | 'qualitative-example';
export declare const EVIDENCE_REQUIREMENT_TYPES: readonly EvidenceRequirementType[];
export interface EvidenceRequirement {
    id: string;
    type: string;
    description: string;
    step?: string;
    satisfiedBy?: string[];
}
export interface IRProvenance {
    createdAt: string;
    skill?: string;
    decisionId?: string;
    stateId?: string;
    source?: 'proposal' | 'delta' | 'transition' | 'import';
    note?: string;
}
export interface ResearchIR {
    irVersion: string;
    id: string;
    revision: number;
    research: ResearchIdentity;
    question: ResearchQuestion;
    hypotheses: Hypothesis[];
    decision: DecisionIR;
    plan: PlanIR;
    evidenceRequirements: EvidenceRequirement[];
    provenance: IRProvenance;
}
export type ValidationLayer = 'structural' | 'scientific' | 'transition';
export interface IRValidationIssue {
    code: string;
    layer: ValidationLayer;
    field: string;
    message: string;
    repair: string;
}
export interface IRValidationReport {
    status: 'valid' | 'failed';
    errors: IRValidationIssue[];
    warnings: IRValidationIssue[];
}
export interface IRDeltaOperation {
    add?: Record<string, unknown>;
    update?: Record<string, unknown>;
    remove?: string[];
    items?: unknown[];
}
export interface IRDelta {
    change: string;
    target: string;
    operations: IRDeltaOperation[];
    reason?: string;
}
export interface IRStateObject {
    stateId: string;
    parentStateId?: string;
    createdAt: string;
    irId: string;
    irRevision: number;
    decisionId?: string;
    completedActions: string[];
    pendingActions: string[];
    evidence: string[];
    requirementsSatisfied: Array<{
        requirement: string;
        evidence: string;
    }>;
    claimsUpdated: Array<{
        claim: string;
        status: string;
    }>;
    provenance: {
        agent?: string;
        note?: string;
    };
}
export interface IRTraceEntry {
    at: string;
    stateId: string;
    parentStateId?: string;
    irId: string;
    irRevision: number;
    decisionId?: string;
    evidence: string[];
    summary: string;
}
//# sourceMappingURL=types.d.ts.map