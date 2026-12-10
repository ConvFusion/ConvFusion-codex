import { type MaturityDimension, type MaturityLevel, type ResearchStateDocument, type StateDimension, type StateUpdateProposal, type StateUpdateRecord } from './research-data.js';
export declare function parseResearchState(absPath: string, relPath: string): ResearchStateDocument | null;
export declare function serializeResearchState(input: {
    version: string;
    dimensions: Partial<Record<StateDimension, string>>;
    maturity: Record<MaturityDimension, MaturityLevel>;
    createdAt?: string;
    updatedAt?: string;
    extraSections?: Array<{
        title: string;
        body: string;
    }>;
}): string;
export interface StateWriteError {
    error: string;
}
export declare function isStateWriteError(v: unknown): v is StateWriteError;
export declare function statePath(workspace: string): string;
export declare function loadResearchState(workspace: string): ResearchStateDocument | null;
export declare function emptyMaturity(): Record<MaturityDimension, MaturityLevel>;
export declare function createResearchState(workspace: string, input?: {
    dimensions?: Partial<Record<StateDimension, string>>;
    maturity?: Partial<Record<MaturityDimension, MaturityLevel>>;
}): ResearchStateDocument | StateWriteError;
export declare function ensureResearchState(workspace: string): ResearchStateDocument | StateWriteError;
export declare function archiveStateVersion(workspace: string, doc: ResearchStateDocument, note?: string): string | undefined;
export declare function listStateVersions(workspace: string): Array<{
    version: string;
    path: string;
}>;
export declare function readStateVersion(workspace: string, version: string): string | undefined;
export declare function proposeStateUpdate(workspace: string, input: {
    changes: Partial<Record<StateDimension, string | null>>;
    maturityChanges?: Partial<Record<MaturityDimension, MaturityLevel>>;
    rationale: string;
    evidence?: readonly string[];
    plan?: string;
    harnessSession?: string;
    actor?: 'agent' | 'user';
    confidence?: MaturityLevel;
    id?: string;
}): StateUpdateProposal;
export declare function listStateProposals(workspace: string): StateUpdateProposal[];
export declare function readStateProposal(workspace: string, id: string): StateUpdateProposal | undefined;
export declare function listStateUpdateLog(workspace: string): StateUpdateRecord[];
export declare function appendStateUpdateRecord(workspace: string, record: StateUpdateRecord): void;
export declare function bumpStateVersion(version: string): string;
export declare function applyStateUpdate(workspace: string, proposal: StateUpdateProposal, options: {
    action: 'accepted' | 'edited' | 'rejected';
    editedChanges?: Partial<Record<StateDimension, string | null>>;
    by?: 'user' | 'agent';
}): ResearchStateDocument | StateWriteError;
export interface MaturitySuggestion {
    dimension: MaturityDimension;
    suggested: MaturityLevel;
    basis: string;
}
export declare function suggestMaturity(workspace: string): MaturitySuggestion[];
export declare function applyMaturitySuggestions(workspace: string, suggestions: readonly MaturitySuggestion[]): ResearchStateDocument | StateWriteError;
export declare function openQuestions(workspace: string): string[];
export declare function risks(workspace: string): string[];
export interface ResearchIndex {
    generatedAt: string;
    stateVersion: string;
    dimensions: Record<string, boolean>;
    maturity: Record<MaturityDimension, MaturityLevel>;
    claims: Array<{
        id: string;
        status: string;
        evidence: string[];
        contradictions: string[];
    }>;
    evidence: Array<{
        id: string;
        status: string;
        sourceKind: string;
        supports: string[];
        contradicts: string[];
    }>;
    openQuestions: string[];
    unsupportedClaims: string[];
    contestedClaims: string[];
    evidenceWithoutRawArtifact: string[];
}
export declare function buildResearchIndex(workspace: string): ResearchIndex;
export declare function writeResearchIndex(workspace: string): ResearchIndex;
//# sourceMappingURL=research-state.d.ts.map