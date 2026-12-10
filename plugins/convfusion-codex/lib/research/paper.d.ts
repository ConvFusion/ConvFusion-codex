import { type EvolutionEvent, type PaperClaimEntry, type PaperDocument, type PaperEvidenceEntry, type PaperMetadata, type PaperVersionEntry } from './paper-data.js';
export declare function paperDir(workspace: string, paperId?: string): string;
export declare function paperRelDir(paperId?: string): string;
export declare function serializeMetadata(meta: PaperMetadata): string;
export declare function hasManuscript(workspace: string): boolean;
export declare function listPaperIds(workspace: string): string[];
export declare function listPapers(workspace: string): PaperDocument[];
export declare function generatePaperId(workspace: string, track?: string, type?: string): string;
export declare function resolvePaperId(workspace: string, input: string): string | undefined;
export declare function getActivePaperId(workspace: string): string;
export declare function setActivePaperId(workspace: string, paperId: string): boolean;
export declare function resolvePaperParameter(workspace: string, paperParam?: string): string;
export declare function readPaper(workspace: string, paperId?: string): PaperDocument | null;
export interface PaperWriteError {
    error: string;
}
export declare function isPaperWriteError(v: unknown): v is PaperWriteError;
export declare function manuscriptTemplate(title?: string): string;
export declare function createPaper(workspace: string, input?: {
    id?: string;
    title?: string;
    researchDomain?: string;
    researchTrack?: string;
    paperType?: string;
    targetVenue?: string;
    authors?: string;
    researchProject?: string;
    researchStateVersion?: string;
    manuscript?: string;
    setActive?: boolean;
}): PaperDocument | PaperWriteError;
export declare function updatePaperMetadata(workspace: string, paperId: string, patch: Partial<Omit<PaperMetadata, 'id'>>): PaperDocument | PaperWriteError;
export declare function saveManuscript(workspace: string, paperId: string, manuscript: string): PaperDocument | PaperWriteError;
export declare function updatePaperSection(workspace: string, paperId: string, section: string, body: string): PaperDocument | PaperWriteError;
export declare function bumpPaperVersion(version: string, kind?: 'minor' | 'major'): string;
export declare function archivePaperVersion(workspace: string, paperId: string, options?: {
    reason?: string;
    version?: string;
}): PaperVersionEntry | undefined;
export declare function listPaperVersions(workspace: string, paperId: string): PaperVersionEntry[];
export declare function readPaperVersion(workspace: string, paperId: string, version: string): string | undefined;
export declare function restorePaperVersion(workspace: string, paperId: string, version: string, reason?: string): PaperDocument | PaperWriteError;
export declare function diffManuscript(workspace: string, paperId: string, other: {
    version?: string;
    text?: string;
}): {
    added: string[];
    removed: string[];
    changedLines: number;
} | PaperWriteError;
export declare function readClaimMap(workspace: string, paperId?: string): PaperClaimEntry[];
export declare function manuscriptClaimIdMatcher(knownIds: readonly string[]): (id: string) => boolean;
export declare function deriveClaimMapFromManuscript(paper: PaperDocument, isClaimId?: (id: string) => boolean): PaperClaimEntry[];
export declare function writeClaimMap(workspace: string, paperId: string, entries: readonly PaperClaimEntry[]): string;
export declare function buildEvidenceMap(workspace: string, paperId?: string): PaperEvidenceEntry[];
export declare function writeEvidenceMap(workspace: string, paperId: string, entries: readonly PaperEvidenceEntry[]): string;
export declare function listEvolutionEvents(workspace: string, paperId?: string): EvolutionEvent[];
export declare function recordEvolutionEvent(workspace: string, paperId: string, event: Omit<EvolutionEvent, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
}): EvolutionEvent;
export declare function archivePaper(workspace: string, paperId: string): PaperDocument | PaperWriteError;
export declare function restoreArchivedPaper(workspace: string, paperId: string): PaperDocument | PaperWriteError;
export declare function freezePaper(workspace: string, paperId: string): PaperDocument | PaperWriteError;
export declare function deletePaper(workspace: string, paperId: string, options?: {
    confirm?: boolean;
}): {
    ok: true;
    id: string;
} | PaperWriteError;
//# sourceMappingURL=paper.d.ts.map