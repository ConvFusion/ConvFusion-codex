export declare const ID_PREFIX: {
    readonly evidence: "E";
    readonly claim: "C";
    readonly decision: "D";
    readonly plan: "P";
};
export type ResearchAssetKind = keyof typeof ID_PREFIX;
export declare function makeResearchId(kind: ResearchAssetKind, n: number): string;
export declare function parseResearchId(id: string): {
    kind: ResearchAssetKind;
    n: number;
} | undefined;
export type EvidenceSource = 'literature' | 'experiment' | 'computation' | 'observation' | 'dataset' | 'implementation' | 'analysis' | 'user-judgment' | 'external';
export declare const EVIDENCE_SOURCES: readonly EvidenceSource[];
export type EvidenceStatus = 'unverified' | 'supported' | 'verified' | 'rejected' | 'superseded';
export declare const EVIDENCE_STATUSES: readonly EvidenceStatus[];
export type EvidenceLinkKind = 'supports' | 'contradicts';
export interface EvidenceProvenance {
    plan?: string;
    harnessSession?: string;
    rawArtifacts: string[];
    sourceSkill?: string;
    citation?: string;
    source?: string;
    paper?: string;
}
export interface EvidenceDocument {
    id: string;
    name: string;
    type: string;
    sourceKind: EvidenceSource;
    status: EvidenceStatus;
    supports: string[];
    contradicts: string[];
    supersedes?: string;
    supersededBy?: string;
    provenance: EvidenceProvenance;
    createdAt?: string;
    updatedAt?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    body: string;
    path: string;
    relPath: string;
}
export type ClaimStatus = 'unverified' | 'supported' | 'verified' | 'rejected' | 'superseded';
export declare const CLAIM_STATUSES: readonly ClaimStatus[];
export interface ClaimDocument {
    id: string;
    statement: string;
    status: ClaimStatus;
    evidence: string[];
    contradictions: string[];
    requiredEvidence?: string;
    paper?: string;
    createdAt?: string;
    updatedAt?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    body: string;
    path: string;
    relPath: string;
}
export interface DecisionDocument {
    id: string;
    decision: string;
    reason: string;
    evidence: string[];
    alternatives: string;
    status: string;
    createdAt?: string;
    updatedAt?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    body: string;
    path: string;
    relPath: string;
}
export type StateDimension = 'Problem' | 'Research Questions' | 'Current Knowledge' | 'Literature' | 'Innovation' | 'Hypotheses' | 'Method' | 'Experiments' | 'Claims' | 'Evidence' | 'Decisions' | 'Risks' | 'Open Questions';
export declare const STATE_DIMENSIONS: readonly StateDimension[];
export type MaturityLevel = 'Unknown' | 'Weak' | 'Emerging' | 'Strong' | 'Established';
export declare const MATURITY_LEVELS: readonly MaturityLevel[];
export type MaturityDimension = 'Problem' | 'Knowledge' | 'Innovation' | 'Method' | 'Experiment' | 'Evidence';
export declare const MATURITY_DIMENSIONS: readonly MaturityDimension[];
export interface ResearchStateDocument {
    version: string;
    dimensions: Partial<Record<StateDimension, string>>;
    maturity: Record<MaturityDimension, MaturityLevel>;
    createdAt?: string;
    updatedAt?: string;
    body: string;
    path: string;
    relPath: string;
}
export interface StateUpdateProposal {
    id: string;
    origin: {
        actor: 'agent' | 'user';
        evidence: string[];
        plan?: string;
        harnessSession?: string;
    };
    changes: Partial<Record<StateDimension, string | null>>;
    maturityChanges: Partial<Record<MaturityDimension, MaturityLevel>>;
    rationale: string;
    confidence: MaturityLevel;
    at: string;
}
export interface StateUpdateRecord {
    proposalId: string;
    action: 'accepted' | 'edited' | 'rejected' | 'auto-synced';
    at: string;
    fromVersion: string;
    toVersion: string;
    by: 'user' | 'agent';
    appliedChanges?: Partial<Record<StateDimension, string | null>>;
}
export declare const RESEARCH_DIR = "research";
export declare const RESEARCH_STATE_FILE = "research-state.md";
export declare const PROJECT_FILE = "project.md";
export declare const EVIDENCE_DIR = "research/evidence";
export declare const CLAIMS_DIR = "research/claims";
export declare const DECISIONS_DIR = "research/decisions";
export declare const STATE_HISTORY_DIR = "research/state-history";
export declare const PROPOSALS_DIR = "research/state-proposals";
export declare const RESEARCH_INDEX_FILE = "research/index.json";
//# sourceMappingURL=research-data.d.ts.map