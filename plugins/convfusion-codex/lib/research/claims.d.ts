import { type ClaimDocument, type ClaimStatus, type DecisionDocument } from './research-data.js';
export interface IdWriteError {
    error: string;
}
export declare function isIdWriteError(v: unknown): v is IdWriteError;
export declare function parseClaimDocument(absPath: string, relPath: string): ClaimDocument | null;
export declare function serializeClaimDocument(input: {
    id: string;
    name?: string;
    statement: string;
    status: ClaimStatus;
    evidence: readonly string[];
    contradictions: readonly string[];
    requiredEvidence?: string;
    paper?: string;
    createdAt?: string;
    updatedAt?: string;
    sections?: Array<{
        title: string;
        body: string;
    }>;
}): string;
export declare function listClaims(workspace: string): ClaimDocument[];
export declare function readClaim(workspace: string, id: string): ClaimDocument | undefined;
export declare function createClaim(workspace: string, input: {
    id?: string;
    name?: string;
    statement: string;
    status?: ClaimStatus;
    evidence?: readonly string[];
    requiredEvidence?: string;
    paper?: string;
}): ClaimDocument | IdWriteError;
export declare function setClaimStatus(workspace: string, id: string, status: ClaimStatus): ClaimDocument | IdWriteError;
export declare function reconcileClaimEvidence(workspace: string, id: string): ClaimDocument | IdWriteError;
export interface ClaimEvidenceConsistency {
    claimId: string;
    missingFromClaim: string[];
    missingFromEvidence: string[];
    consistent: boolean;
}
export declare function checkClaimEvidenceConsistency(workspace: string, claimId: string): ClaimEvidenceConsistency;
export declare function deleteClaim(workspace: string, id: string): {
    ok: true;
    id: string;
} | IdWriteError;
export declare function parseDecisionDocument(absPath: string, relPath: string): DecisionDocument | null;
export declare function serializeDecisionDocument(input: {
    id: string;
    name?: string;
    decision: string;
    reason: string;
    evidence: readonly string[];
    alternatives?: string;
    status?: string;
    createdAt?: string;
    updatedAt?: string;
}): string;
export declare function listDecisions(workspace: string): DecisionDocument[];
export declare function readDecision(workspace: string, id: string): DecisionDocument | undefined;
export declare function createDecision(workspace: string, input: {
    id?: string;
    name?: string;
    decision: string;
    reason?: string;
    evidence?: readonly string[];
    alternatives?: string;
    status?: string;
}): DecisionDocument | IdWriteError;
export declare function setDecisionStatus(workspace: string, id: string, status: string): DecisionDocument | IdWriteError;
export declare function deleteDecision(workspace: string, id: string): {
    ok: true;
    id: string;
} | IdWriteError;
export interface ProvenanceChain {
    from: string;
    hops: Array<{
        kind: 'skill' | 'plan' | 'session' | 'artifact' | 'evidence' | 'claim' | 'decision' | 'state';
        ref: string;
        relation: string;
    }>;
    reachesRawArtifact: boolean;
}
export declare function traceEvidenceProvenance(workspace: string, evidenceId: string): ProvenanceChain | undefined;
export declare function traceClaimProvenance(workspace: string, claimId: string): ProvenanceChain | undefined;
//# sourceMappingURL=claims.d.ts.map