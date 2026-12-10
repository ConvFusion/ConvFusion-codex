import type { PlanDocument, PlanStatus } from './plans.js';
export interface PlanHandoff {
    planId: string;
    path: string;
    status: PlanStatus;
    text: string;
}
export interface PlanHandoffError {
    error: string;
    available?: Array<{
        id: string;
        name: string;
        status: PlanStatus;
        relPath: string;
    }>;
}
export declare function loadPlanHandoff(workspace: string, planId?: string, options?: {
    force?: boolean;
}): PlanHandoff | PlanHandoffError;
export declare function buildHandoffText(doc: PlanDocument): string;
export interface FollowupCapableAgent {
    followup(message: unknown): void;
}
export declare function createPlanMessage(text: string): unknown;
export declare function handoffPlanToAgent(agent: FollowupCapableAgent, text: string): void;
export declare function handoffPlan(workspace: string, agent: FollowupCapableAgent, planId?: string): {
    ok: true;
    planId: string;
} | PlanHandoffError;
//# sourceMappingURL=plan.d.ts.map