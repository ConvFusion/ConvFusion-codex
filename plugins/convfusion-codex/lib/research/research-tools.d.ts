import { type ToolDefinition } from '../codex/tool-shim.js';
import { type LiteratureDeps } from './literature.js';
import { type PaperDownloadDeps } from './paper-download.js';
import { type BibEntry, type ComposeInput } from './latex.js';
import { openQuestions } from './research-state.js';
export declare const PROJECT_TOOL = "research_project";
export declare const EVIDENCE_TOOL = "research_evidence";
export declare const CLAIM_TOOL = "research_claim";
export declare const DECISION_TOOL = "research_decision";
export declare const STATE_READ_TOOL = "research_state_read";
export declare const STATE_PROPOSE_TOOL = "research_state_propose";
export declare const PAPER_TOOL = "research_paper";
export declare const OUTPUT_TOOL = "research_output";
export declare const LITERATURE_TOOL = "research_literature_search";
export declare const PAPER_DOWNLOAD_TOOL = "research_paper_download";
export declare const PAPER_LATEX_TOOL = "research_paper_latex";
export declare const ACTION_CONSTRUCTION_TOOL = "research_action_construction";
export declare const DIAGRAM_TOOL = "research_diagram";
export declare const SCHEMATIC_TOOL = "research_schematic";
export declare const IR_TOOL = "research_ir";
export declare function defineResearchTools(resolveWorkspace: (agent?: {
    id?: unknown;
} | null) => string, literatureDeps?: LiteratureDeps, downloadDeps?: PaperDownloadDeps): ToolDefinition[];
export declare function parseBibEntries(text: string): {
    entries: BibEntry[];
    numberToKey: Record<string, string>;
};
export declare function readPaperMeta(paperDir: string): {
    authors?: string;
    affiliation?: string;
    keywords?: string[];
};
export declare function buildComposeInput(source: string, template: string, meta?: {
    authors?: string;
    affiliation?: string;
    keywords?: string[];
}): ComposeInput;
export { openQuestions };
//# sourceMappingURL=research-tools.d.ts.map