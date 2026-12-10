export type PlanStatus = 'draft' | 'reviewed' | 'ready' | 'executing' | 'completed' | 'refined' | 'archived';
export declare const PLAN_STATUSES: readonly PlanStatus[];
export type PlanReviewPolicy = 'review-required' | 'auto-execute';
export interface PlanDocument {
    id: string;
    name: string;
    type: string;
    status: PlanStatus;
    version: string;
    sourceSkill?: string;
    sourceSkillVersion?: string;
    paper?: string;
    researchContext?: string;
    createdAt?: string;
    updatedAt?: string;
    reviewPolicy?: PlanReviewPolicy;
    sections: Array<{
        title: string;
        body: string;
    }>;
    body: string;
    path: string;
    relPath: string;
}
export declare const PLANS_DIR = "plans";
export declare const PLAN_HISTORY_DIR = "plans/history";
export declare function parsePlanFrontmatter(source: string): Record<string, string>;
export declare function stripPlanFrontmatter(source: string): string;
export declare function parsePlanSections(body: string): {
    title: string | null;
    sections: Array<{
        title: string;
        body: string;
    }>;
};
export declare function parseBodyStatusLine(body: string): string | undefined;
export declare function parsePlanDocument(absPath: string, relPath: string): PlanDocument | null;
export declare function serializePlanDocument(input: {
    name: string;
    type: string;
    status: PlanStatus;
    version: string;
    sourceSkill?: string;
    sourceSkillVersion?: string;
    paper?: string;
    researchContext?: string;
    createdAt?: string;
    updatedAt?: string;
    reviewPolicy?: PlanReviewPolicy;
    sections: Array<{
        title: string;
        body: string;
    }>;
}): string;
export declare function planSection(doc: PlanDocument, ...names: string[]): string;
export declare function planObjective(doc: PlanDocument): string;
export declare function planExpectedEvidence(doc: PlanDocument): string;
export declare function planCompletionCriteria(doc: PlanDocument): string;
export declare function planExecutionStrategy(doc: PlanDocument): string;
export declare function withSection(doc: PlanDocument, title: string, body: string): Array<{
    title: string;
    body: string;
}>;
export declare function listPlanDocuments(workspace: string): PlanDocument[];
export declare function readPlan(workspace: string, id: string): PlanDocument | undefined;
export interface PlanQuery {
    search?: string;
    status?: readonly PlanStatus[];
    skill?: string;
    paper?: string;
    type?: string;
    recent?: number;
}
export declare function filterPlans(docs: readonly PlanDocument[], query: PlanQuery): PlanDocument[];
export interface PlanWriteError {
    error: string;
}
export declare function isPlanWriteError(v: unknown): v is PlanWriteError;
export declare function canTransition(from: PlanStatus, to: PlanStatus): boolean;
export declare function transitionError(from: PlanStatus, to: PlanStatus): string;
export declare function toPlanId(input: string): string;
export declare function isLegacyStylePlanId(id: string): boolean;
//# sourceMappingURL=plans.d.ts.map