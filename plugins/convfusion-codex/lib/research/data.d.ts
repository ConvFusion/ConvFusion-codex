import type { SkillSummary } from './library.js';
import type { ProcessAssessment } from './research-process.js';
import type { ResearchStateDocument } from './research-data.js';
import type { ResearchIndex } from './research-state.js';
import type { PaperGap } from './paper-data.js';
import type { PaperStatusSummary } from './paper-evolution.js';
export interface ResearchProject {
    topic: string;
    initialTopic?: string;
    domain?: string;
    questions?: string[];
    goal?: string;
    scope?: string;
    createdAt?: string;
    updatedAt?: string;
}
export interface ResearchContext {
    /** 原生工具以会话工作区解析路径。研究根位于其子目录时，展示路径须带上相对前缀。 */
    rootPrefix?: string;
    researchRoot?: string;
    project: ResearchProject | null;
    activePaperId: string;
    allPapers: Array<{
        id: string;
        title?: string;
        status: string;
        version: string;
        track?: string;
        type?: string;
        active: boolean;
    }>;
    paperTitle: string | null;
    paperExcerpt: string | null;
    plans: PlanSummary[];
    skills: SkillSummary[];
    state: ResearchStateDocument | null;
    index: ResearchIndex | null;
    openQuestions: string[];
    suggestedSkills: SkillSummary[];
    process: ProcessAssessment;
    processGuidance?: string;
    prereqWarnings: Map<string, string>;
    paper: PaperStatusSummary | null;
    paperGaps: PaperGap[];
    outputs: Array<{
        id: string;
        type: string;
        status: string;
        version: string;
        title: string;
        relPath: string;
    }>;
}
export interface PlanSummary {
    id: string;
    title: string;
    status?: string;
    path: string;
}
//# sourceMappingURL=data.d.ts.map