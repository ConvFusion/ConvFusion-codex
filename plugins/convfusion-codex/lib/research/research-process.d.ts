import { type StageSignal } from './stage-signals.js';
import { type StateDimension } from './research-data.js';
export { STAGE_SIGNALS, buildSignalContext, judgeSignal, type StageSignal } from './stage-signals.js';
export interface ResearchStage {
    id: string;
    label: string;
    category: string;
    signal?: StageSignal;
    produces: string;
    state?: readonly StateDimension[];
}
export declare const DEFAULT_STAGES: readonly ResearchStage[];
export declare const PROCESS_SKILL_ID = "research-process";
export declare function parseStages(content: string | undefined): ResearchStage[] | undefined;
export interface StageStatus {
    stage: ResearchStage;
    satisfied: boolean;
    evidence: string;
}
export interface ProcessAssessment {
    stages: StageStatus[];
    current?: StageStatus;
    missing: StageStatus[];
}
export declare function assessResearchProcess(workspace: string, options?: {
    skillContent?: (id: string) => string | undefined;
}): ProcessAssessment;
export declare function assessWithStages(workspace: string, stages: readonly ResearchStage[]): ProcessAssessment;
//# sourceMappingURL=research-process.d.ts.map