import { Service, type Context } from '@deepseek-ai/cordis';
import type { ResearchContext } from './data.js';
export declare const RESEARCH_CONTEXT_ORDER = 205;
export declare const RESEARCH_GUIDE_ORDER = 400;
export declare const RESEARCH_CONTEXT_NAME = "convfusion:research-context";
export declare const RESEARCH_STATE_REF = "research-state.md";
export declare const RESEARCH_GUIDE_NAME = "convfusion:research-guide";
export declare const RESEARCH_GUIDE_TEXT: string;
export declare function extractProcessGuidance(composed: string | undefined): string | undefined;
export interface ResearchContextSource {
    workspace: string;
    sessionWorkspace?: string;
    userInput?: string;
    skillContent?: (id: string) => string | undefined;
}
export declare function collectResearchContext(source: ResearchContextSource): ResearchContext;
export declare function renderResearchContext(ctx: ResearchContext, userInput?: string): string;
export type WorkspaceResolver = () => string;
export declare class ResearchContextService extends Service {
    private readonly resolveWorkspace;
    private readonly resolveSessionWorkspace?;
    private readonly skillContent;
    private lastRendered;
    private lastWorkspace;
    constructor(ctx: Context, resolveWorkspace: WorkspaceResolver, skillContent?: (id: string) => string | undefined, resolveSessionWorkspace?: WorkspaceResolver);
    get current(): string;
    get workspace(): string;
    private targetsFor;
    mount(): Array<() => void>;
}
//# sourceMappingURL=context.d.ts.map