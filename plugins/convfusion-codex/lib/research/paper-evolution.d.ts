import { type EvolutionTrigger, type PaperMaturity, type PaperMaturityDimension, type RevisionProposal } from './paper-data.js';
export declare function serializeProposal(p: RevisionProposal): string;
export declare function parseProposal(source: string, fallbackId: string): RevisionProposal | null;
export declare function listProposals(workspace: string, paperId: string): RevisionProposal[];
export declare function readProposal(workspace: string, paperId: string, proposalId: string): RevisionProposal | undefined;
export declare function nextProposalId(existing: readonly RevisionProposal[]): string;
export declare function proposeRevision(workspace: string, paperId: string, input: {
    reason: string;
    proposedChanges: string;
    affectedClaims?: readonly string[];
    affectedSections?: readonly string[];
    supportingEvidence?: readonly string[];
    relatedResearchState?: string;
    risk?: string;
    trigger?: EvolutionTrigger;
    proposedBy?: 'agent' | 'user';
}): RevisionProposal | {
    error: string;
};
export interface ImpactAnalysis {
    trigger: EvolutionTrigger;
    cause: string;
    claims: Array<{
        id: string;
        statement: string;
        status: string;
        viaEvidence?: string;
    }>;
    sections: string[];
    recommendation: string;
}
export declare function analyzeEvidenceImpact(workspace: string, paperId: string, evidenceId: string): ImpactAnalysis | {
    error: string;
};
export declare function analyzeClaimImpact(workspace: string, paperId: string, claimId: string): ImpactAnalysis | {
    error: string;
};
export interface ApplyRevisionResult {
    proposal: RevisionProposal;
    fromVersion: string;
    toVersion: string;
    changed: boolean;
}
export declare function applyRevision(workspace: string, paperId: string, proposalId: string, options?: {
    action: 'accepted' | 'edited';
    finalText?: string;
    by?: 'user' | 'agent';
    note?: string;
    trigger?: EvolutionTrigger;
}): ApplyRevisionResult | {
    error: string;
};
export declare function rejectRevision(workspace: string, paperId: string, proposalId: string, note?: string): RevisionProposal | {
    error: string;
};
export declare function readPaperMaturity(workspace: string, paperId: string): Record<PaperMaturityDimension, PaperMaturity>;
export declare function writePaperMaturity(workspace: string, paperId: string, maturity: Record<PaperMaturityDimension, PaperMaturity>): string;
export declare function suggestPaperMaturity(workspace: string, paperId: string): Record<PaperMaturityDimension, PaperMaturity>;
export declare function maturityOverview(maturity: Record<PaperMaturityDimension, PaperMaturity>): {
    established: PaperMaturityDimension[];
    emerging: PaperMaturityDimension[];
    missing: PaperMaturityDimension[];
};
export interface PaperStatusSummary {
    paperId: string;
    title: string;
    status: string;
    version: string;
    sections: {
        total: number;
        substantive: number;
    };
    claims: {
        total: number;
        withEvidence: number;
        withoutEvidence: number;
    };
    evidence: {
        usedInManuscript: number;
        total: number;
    };
    gaps: {
        open: number;
        high: number;
    };
    openProposals: number;
    evolutionEvents: number;
    maturity: {
        established: PaperMaturityDimension[];
        emerging: PaperMaturityDimension[];
        missing: PaperMaturityDimension[];
    };
}
export declare function paperStatusSummary(workspace: string, paperId: string): PaperStatusSummary | undefined;
export declare function deleteProposal(workspace: string, paperId: string, proposalId: string): boolean;
//# sourceMappingURL=paper-evolution.d.ts.map