import { type EvidenceDocument, type EvidenceLinkKind, type EvidenceProvenance, type EvidenceSource, type EvidenceStatus } from './research-data.js';
export declare function parseEvidenceDocument(absPath: string, relPath: string): EvidenceDocument | null;
export declare function serializeEvidenceDocument(input: {
    id: string;
    name: string;
    type: string;
    sourceKind: EvidenceSource;
    status: EvidenceStatus;
    supports: readonly string[];
    contradicts: readonly string[];
    supersedes?: string;
    supersededBy?: string;
    provenance: EvidenceProvenance;
    createdAt?: string;
    updatedAt?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
}): string;
export declare function listEvidence(workspace: string): EvidenceDocument[];
export declare function readEvidence(workspace: string, id: string): EvidenceDocument | undefined;
export declare function nextEvidenceId(workspace: string): string;
export interface EvidenceWriteError {
    error: string;
}
export declare function isEvidenceWriteError(v: unknown): v is EvidenceWriteError;
export interface CreateEvidenceInput {
    id?: string;
    name: string;
    type?: string;
    sourceKind?: EvidenceSource;
    status?: EvidenceStatus;
    supports?: readonly string[];
    contradicts?: readonly string[];
    plan?: string;
    paper?: string;
    sourceSkill?: string;
    citation?: string;
    source?: string;
    harnessSession?: string;
    rawArtifacts?: readonly string[];
    sections?: Array<{
        title: string;
        body: string;
    }>;
    claim?: string;
    result?: string;
    observation?: string;
}
export declare function evidenceSectionsTemplate(input: CreateEvidenceInput): Array<{
    title: string;
    body: string;
}>;
export declare function createEvidence(workspace: string, input: CreateEvidenceInput): EvidenceDocument | EvidenceWriteError;
export declare function listEvidenceHistory(workspace: string, id: string): string[];
export declare function readEvidenceSnapshot(workspace: string, relPath: string): string | undefined;
export declare function saveEvidenceBody(workspace: string, id: string, body: string): EvidenceDocument | EvidenceWriteError;
export declare function updateEvidenceSection(workspace: string, id: string, title: string, body: string): EvidenceDocument | EvidenceWriteError;
export declare function setEvidenceStatus(workspace: string, id: string, status: EvidenceStatus): EvidenceDocument | EvidenceWriteError;
export declare function supersedeEvidence(workspace: string, oldId: string, newId: string, note?: string): {
    ok: true;
    old: string;
    next: string;
} | EvidenceWriteError;
export declare function linkEvidenceToClaim(workspace: string, evidenceId: string, claimId: string, kind?: EvidenceLinkKind): EvidenceDocument | EvidenceWriteError;
/** 只可删除从未被 Claim 引用的证据。被引用的证据应标为替代或拒绝以保留历史。 */
export declare function deleteEvidence(workspace: string, id: string, opts?: {
    claimIds?: readonly string[];
}): {
    ok: true;
    id: string;
} | EvidenceWriteError;
export declare function evidenceClaim(doc: EvidenceDocument): string;
export declare function evidenceResult(doc: EvidenceDocument): string;
export declare function evidenceObservation(doc: EvidenceDocument): string;
export declare function evidenceSupportingData(doc: EvidenceDocument): string;
export declare function evidenceForClaim(workspace: string, claimId: string): EvidenceDocument[];
export declare function contradictionsForClaim(workspace: string, claimId: string): EvidenceDocument[];
//# sourceMappingURL=evidence.d.ts.map