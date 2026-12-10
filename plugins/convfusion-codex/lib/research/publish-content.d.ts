import { type WorkNameSource } from './work-name.js';
import type { ResearchProject } from './data.js';
import type { ResearchStateDocument } from './research-data.js';
import type { WorkspaceProgress } from './progress.js';
export type ServerStage = 'IDEA' | 'LITERATURE' | 'HYPOTHESIS' | 'PLANNING' | 'IMPLEMENTATION' | 'EXPERIMENT' | 'ANALYSIS' | 'WRITING' | 'COMPLETED';
export declare const PROCESS_STAGE_TO_SERVER_STAGE: Record<string, ServerStage>;
export declare const PUBLISH_FIELD_LIMIT = 2000;
export declare const PUBLISH_SUMMARY_LIMIT = 200;
export declare const PUBLISH_EVIDENCE_LIMIT = 50;
export interface PublishContent {
    schema_version: 1;
    work_name?: string;
    topic?: string;
    initial_topic?: string;
    research_question?: string;
    summary?: string;
    motivation?: string;
    hypothesis?: string;
    core_idea?: string;
    method_overview?: string;
    open_problems?: string[];
    evidence?: Array<{
        id: string;
        name: string;
        status: string;
    }>;
    paper?: {
        present: boolean;
        title?: string;
    };
    research_fields?: string[];
    stage?: ServerStage;
    progress?: number;
    extensions: {
        convfusion: {
            workspaceTitle: string;
            stateVersion: string;
            processStage: string | null;
            maturity: Record<string, string>;
            counts: Array<{
                key: string;
                value: number;
                detail?: {
                    code: string;
                    count: number;
                };
            }>;
            paper: boolean;
            generatedAt: string;
        };
    };
}
export interface PublishContentInput {
    researchRoot: string;
    workspaceTitle: string;
    progress: WorkspaceProgress;
    generatedAt: string;
    workName?: string;
    project?: ResearchProject | null;
    state?: ResearchStateDocument | null;
    evidence?: Array<{
        id: string;
        name: string;
        status: string;
    }>;
}
export declare function buildPublishContent(input: PublishContentInput): {
    content: PublishContent;
    missing: string[];
    workName: string;
    workNameSource: WorkNameSource;
};
//# sourceMappingURL=publish-content.d.ts.map