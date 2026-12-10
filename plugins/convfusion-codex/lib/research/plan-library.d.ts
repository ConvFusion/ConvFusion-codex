import type { PlanDocument, PlanQuery, PlanReviewPolicy, PlanStatus } from './plans.js';
export interface PlanEntry {
    document: PlanDocument;
    versionCount: number;
}
export interface PlanLibraryView {
    workspace: string;
    entries: PlanEntry[];
    counts: Record<PlanStatus, number> & {
        total: number;
    };
}
export declare function loadPlanLibrary(workspace: string): PlanLibraryView;
export interface PlanSummary {
    id: string;
    title: string;
    status?: string;
    path: string;
}
export declare function listPlans(workspace: string): PlanSummary[];
export declare function discoverPlans(workspace: string, query?: PlanQuery): PlanEntry[];
export interface PlanWriteError {
    error: string;
}
export declare function isPlanWriteError(v: unknown): v is PlanWriteError;
export declare function planSectionsTemplate(input: {
    objective?: string;
    context?: string;
    questions?: string;
    strategy?: string;
    expectedEvidence?: string;
    expectedOutputs?: string;
    constraints?: string;
    completionCriteria?: string;
}): Array<{
    title: string;
    body: string;
}>;
export interface CreatePlanInput {
    name: string;
    id?: string;
    type?: string;
    status?: PlanStatus;
    version?: string;
    sourceSkill?: string;
    sourceSkillVersion?: string;
    paper?: string;
    researchContext?: string;
    reviewPolicy?: PlanReviewPolicy;
    sections?: Array<{
        title: string;
        body: string;
    }>;
    objective?: string;
    strategy?: string;
    expectedEvidence?: string;
    completionCriteria?: string;
}
export declare function createPlan(workspace: string, input: CreatePlanInput): PlanDocument | PlanWriteError;
export declare function savePlanBody(workspace: string, id: string, body: string): PlanDocument | PlanWriteError;
export declare function updatePlanMeta(workspace: string, id: string, patch: {
    name?: string;
    type?: string;
    version?: string;
    paper?: string;
    sourceSkill?: string;
    sourceSkillVersion?: string;
    reviewPolicy?: PlanReviewPolicy;
}): PlanDocument | PlanWriteError;
export declare function updatePlanSection(workspace: string, id: string, title: string, body: string): PlanDocument | PlanWriteError;
export declare function deletePlan(workspace: string, id: string): {
    ok: true;
    id: string;
} | PlanWriteError;
export declare function setPlanStatus(workspace: string, id: string, status: PlanStatus): PlanDocument | PlanWriteError;
export declare function reviewPlan(workspace: string, id: string): PlanDocument | PlanWriteError;
export declare function approvePlan(workspace: string, id: string): PlanDocument | PlanWriteError;
export declare function markPlanExecuting(workspace: string, id: string): PlanDocument | PlanWriteError;
export declare function completePlan(workspace: string, id: string): PlanDocument | PlanWriteError;
export declare function archivePlan(workspace: string, id: string): PlanDocument | PlanWriteError;
export declare function bumpPlanVersion(version: string, kind?: 'minor' | 'major'): string;
export declare function stripPlanArchiveHeader(source: string): string;
export declare function archivePlanVersion(workspace: string, doc: PlanDocument, note?: string): string | undefined;
export declare function syncPlanHistory(workspace: string): string[];
export declare function syncPlanHistoryDetailed(workspace: string): Array<{
    id: string;
    snapshot: string;
}>;
export declare function readPlanVersion(workspace: string, id: string, version: string): string | undefined;
export interface PlanVersionEntry {
    version: string;
    planVersion?: string;
    id: string;
    path: string;
}
export declare function listPlanVersions(workspace: string, id: string): PlanVersionEntry[];
export declare function revisePlan(workspace: string, id: string, input: {
    body?: string;
    note?: string;
    bump?: 'minor' | 'major';
}): PlanDocument | PlanWriteError;
export declare function setPlanExpectedEvidence(workspace: string, id: string, evidence: string): PlanDocument | PlanWriteError;
export declare function linkPlanToPaper(workspace: string, id: string, paper: string): PlanDocument | PlanWriteError;
export interface PlanProvenance {
    planId: string;
    sourceSkill?: string;
    sourceSkillVersion?: string;
    paper?: string;
    researchContext?: string;
    version: string;
    status: PlanStatus;
    versions: PlanVersionEntry[];
    hasExpectedEvidence: boolean;
    hasCompletionCriteria: boolean;
}
export declare function planProvenance(workspace: string, id: string): PlanProvenance | undefined;
export interface PlanGenerationRequest {
    skillId: string;
    planId?: string;
    intent: string;
    paper?: string;
    researchContext?: string;
}
export declare function buildPlanGenerationText(workspace: string, request: PlanGenerationRequest, skill: {
    id: string;
    name: string;
    version?: string;
    method?: string;
    expectedOutput?: string;
}): {
    text: string;
    suggestedId: string;
    suggestedPath: string;
};
//# sourceMappingURL=plan-library.d.ts.map