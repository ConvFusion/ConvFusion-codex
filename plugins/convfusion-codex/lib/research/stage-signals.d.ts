import { listClaims, listDecisions } from './claims.js';
import { listEvidence } from './evidence.js';
import { listPlanDocuments } from './plans.js';
import { loadProjectFile } from './project.js';
import { summariseActionRecords } from './action-construction/index.js';
export declare const STAGE_SIGNALS: readonly ["topic-proposed", "problem-defined", "literature-evidence", "claims", "method-plan", "experiments", "settled-evidence", "decisions", "manuscript", "resource-estimate", "simulation-result", "fulltext-analyzed", "experiment-budget", "paper-outline", "action-construction"];
export type StageSignal = (typeof STAGE_SIGNALS)[number];
export interface SignalContext {
    project: ReturnType<typeof loadProjectFile>;
    evidence: ReturnType<typeof listEvidence>;
    claims: ReturnType<typeof listClaims>;
    decisions: ReturnType<typeof listDecisions>;
    plans: ReturnType<typeof listPlanDocuments>;
    literatureEvidence: ReturnType<typeof listEvidence>;
    settledEvidence: ReturnType<typeof listEvidence>;
    hasExperiments: boolean;
    hasManuscript: boolean;
    topicCount: number;
    fulltextCount: number;
    budgetPlan: {
        path: string;
        mtimeMs: number;
    } | null;
    paperOutline: {
        path: string;
        mtimeMs: number;
    } | null;
    latestManuscriptMs: number;
    latestRunArtifactMs: number;
    hasActionState: boolean;
    actionConstruction: ReturnType<typeof summariseActionRecords>;
}
export declare function buildSignalContext(workspace: string): SignalContext;
export declare function judgeSignal(ctx: SignalContext, signal: string | undefined): {
    satisfied: boolean;
    evidence: string;
};
//# sourceMappingURL=stage-signals.d.ts.map