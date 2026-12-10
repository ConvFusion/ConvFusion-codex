export declare const DECISION_TYPES: readonly ["research_direction", "hypothesis_revision", "hypothesis_discrimination", "experiment_design", "experiment_revision", "baseline_selection", "method_selection", "compare_methods", "evidence_sufficiency", "claim_update", "risk_management", "stop_path"];
export type DecisionType = (typeof DECISION_TYPES)[number];
export type DecisionConstraint = 'alternatives_required' | 'at_least_one_baseline' | 'measurable_outcome_required' | 'evidence_requirement_required' | 'observable_outcome_required' | 'evidence_required_before_claim_update';
export interface DecisionPolicy {
    type: DecisionType;
    label: string;
    question: string;
    required: ReadonlyArray<keyof import('./types.js').DecisionIR | 'alternatives' | 'rationale'>;
    constraints: readonly DecisionConstraint[];
}
export declare const DECISION_POLICIES: Readonly<Record<DecisionType, DecisionPolicy>>;
export declare function decisionPolicy(type: string): DecisionPolicy | undefined;
//# sourceMappingURL=policy.d.ts.map