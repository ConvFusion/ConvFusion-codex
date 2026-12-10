import { normalizeSectionName, type GapPriority, type PaperDocument, type PaperGap, type PaperGapType } from './paper-data.js';
export declare function listPaperGaps(workspace: string, paperId: string): PaperGap[];
export declare function serializePaperGaps(gaps: readonly PaperGap[]): string;
export declare function writePaperGaps(workspace: string, paperId: string, gaps: readonly PaperGap[]): string;
export declare function nextGapId(existing: readonly PaperGap[]): string;
export declare const GAP_SKILL_HINTS: Record<PaperGapType, string | undefined>;
export interface DetectedGap {
    type: PaperGapType;
    description: string;
    relatedClaim?: string;
    relatedSection?: string;
    priority: GapPriority;
}
export declare function detectPaperGaps(workspace: string, paperId: string): DetectedGap[];
export declare function mergeDetectedGaps(existing: readonly PaperGap[], detected: readonly DetectedGap[]): {
    gaps: PaperGap[];
    added: PaperGap[];
};
export declare function detectAndRecordGaps(workspace: string, paperId: string): {
    gaps: PaperGap[];
    added: PaperGap[];
    path: string;
};
export declare function recordPaperGap(workspace: string, paperId: string, input: Omit<PaperGap, 'id' | 'createdAt' | 'detectedBy'> & {
    detectedBy?: PaperGap['detectedBy'];
}): {
    gap: PaperGap;
    path: string;
};
export declare function resolvePaperGap(workspace: string, paperId: string, gapId: string, note?: string): PaperGap[] | undefined;
export declare function prioritizeGaps(gaps: readonly PaperGap[]): PaperGap[];
export interface CapabilityRecommendation {
    gapId: string;
    gapType: PaperGapType;
    gapDescription: string;
    priority: GapPriority;
    skillId?: string;
    skillName?: string;
    suggestedPlanPath?: string;
    executed: false;
}
export declare function recommendCapabilities(workspace: string, paperId: string, knownSkillIds: readonly string[]): CapabilityRecommendation[];
export declare function gapSummary(gaps: readonly PaperGap[]): {
    total: number;
    open: number;
    high: number;
    byType: Record<string, number>;
};
export declare function paperExists(workspace: string, paperId: string): boolean;
export declare function paperTitle(paper: PaperDocument): string;
export { normalizeSectionName };
//# sourceMappingURL=paper-gaps.d.ts.map