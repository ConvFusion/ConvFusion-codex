export declare const PAPERS_DIR = "papers";
export declare const DEFAULT_PAPER_ID = "paper-main";
export declare const PAPER_FILES: {
    readonly manuscript: "paper.md";
    readonly metadata: "metadata.md";
    readonly evolution: "evolution.md";
    readonly claims: "claims.md";
    readonly evidence: "evidence.md";
    readonly gaps: "gaps.md";
    readonly proposalsDir: "proposals";
    readonly historyDir: "history";
};
export type PaperStatus = 'draft' | 'evolving' | 'frozen' | 'archived' | 'submitted';
export declare const PAPER_STATUSES: readonly PaperStatus[];
export interface PaperMetadata {
    id: string;
    title?: string;
    status: PaperStatus;
    version: string;
    researchProject?: string;
    researchStateVersion?: string;
    authors?: string;
    affiliation?: string;
    targetVenue?: string;
    researchDomain?: string;
    researchTrack?: string;
    paperType?: string;
    createdAt?: string;
    updatedAt?: string;
}
export declare const PAPER_TYPES: readonly string[];
export declare const ACTIVE_PAPER_FILE = ".active-paper";
export interface PaperDocument {
    id: string;
    dir: string;
    relDir: string;
    metadata: PaperMetadata;
    manuscript: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    present: {
        manuscript: boolean;
        metadata: boolean;
        evolution: boolean;
        claims: boolean;
        evidence: boolean;
        gaps: boolean;
    };
}
export interface PaperClaimEntry {
    id: string;
    statement: string;
    status: string;
    evidence: string[];
    contradictions: string[];
    sections: string[];
}
export interface PaperEvidenceEntry {
    id: string;
    supports: string[];
    contradicts: string[];
    sections: string[];
}
export type PaperGapType = 'experimental-validation' | 'missing-ablation' | 'unsupported-claim' | 'contested-claim' | 'missing-evidence' | 'evidence-without-artifact' | 'missing-section' | 'thin-section' | 'unreferenced-evidence' | 'no-claim-map' | 'outdated-related-work' | 'reproducibility';
export type GapPriority = 'high' | 'medium' | 'low';
export interface PaperGap {
    id: string;
    type: PaperGapType;
    description: string;
    relatedClaim?: string;
    relatedSection?: string;
    suggestedSkill?: string;
    priority: GapPriority;
    detectedBy: 'rule' | 'agent' | 'user';
    createdAt: string;
    resolved?: {
        at: string;
        by: string;
        note?: string;
    };
}
export type ProposalStatus = 'proposed' | 'accepted' | 'edited' | 'rejected';
export interface RevisionProposal {
    id: string;
    reason: string;
    affectedClaims: string[];
    affectedSections: string[];
    proposedChanges: string;
    supportingEvidence: string[];
    relatedResearchState?: string;
    risk?: string;
    trigger?: string;
    status: ProposalStatus;
    proposedBy: 'agent' | 'user';
    createdAt: string;
    resolved?: {
        at: string;
        by: 'user' | 'agent';
        fromVersion: string;
        toVersion: string;
        note?: string;
    };
}
export type EvolutionTrigger = 'evidence-added' | 'new-claim' | 'claim-status-changed' | 'research-state-changed' | 'new-decision' | 'experiment-completed' | 'user-revision-request' | 'literature-update' | 'gap-detected' | 'plan-completed' | 'manual';
export interface EvolutionEvent {
    id: string;
    fromVersion: string;
    toVersion: string;
    trigger: EvolutionTrigger;
    researchStateVersion?: string;
    plan?: string;
    evidence: string[];
    claims: string[];
    sections: string[];
    action: 'accepted' | 'edited' | 'rejected' | 'recorded';
    author: 'user' | 'agent';
    timestamp: string;
    summary?: string;
}
export type PaperMaturityDimension = 'Problem' | 'Literature' | 'Innovation' | 'Method' | 'Experiment' | 'Evidence' | 'Claims' | 'Writing' | 'Reproducibility';
export declare const PAPER_MATURITY_DIMENSIONS: readonly PaperMaturityDimension[];
export type PaperMaturityLevel = 'Unknown' | 'Weak' | 'Emerging' | 'Strong' | 'Established';
export declare const PAPER_MATURITY_LEVELS: readonly PaperMaturityLevel[];
export interface PaperMaturity {
    status: PaperMaturityLevel;
    reason: string;
    evidence: string[];
}
export interface PaperVersionEntry {
    version: string;
    path: string;
    reason?: string;
    at?: string;
}
export declare const REQUIRED_PAPER_SECTIONS: readonly string[];
export declare const REQUIRED_SECTION_ALIASES: Readonly<Record<string, readonly string[]>>;
export declare function sectionPlaysRole(sectionTitle: string, want: string): boolean;
export declare function hasSectionFor(titles: readonly string[], want: string): boolean;
export declare function normalizeSectionName(title: string): string;
//# sourceMappingURL=paper-data.d.ts.map