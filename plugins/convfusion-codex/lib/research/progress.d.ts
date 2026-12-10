import { type AdvanceAssessment } from './advance.js';
import { type MaturityDimension, type MaturityLevel } from './research-data.js';
import { type GapPriority, type PaperGapType, type PaperMaturityLevel } from './paper-data.js';
export declare const MATURITY_SCALE: Record<MaturityLevel, number>;
export interface WorkCounts {
    sections: number;
    sectionsWithContent: number;
    claims: number;
    claimsWithoutEvidence: number;
    evidence: number;
    evidenceUsedInManuscript: number;
    gaps: number;
    gapsHigh: number;
    openProposals: number;
}
export interface WorkProgress {
    id: string;
    title: string;
    short: string;
    active: boolean;
    status: string;
    version: string;
    overall: number;
    maturitySource: 'recorded' | 'derived';
    maturity: Array<{
        dimension: string;
        level: PaperMaturityLevel;
        scale: number;
    }>;
    counts: WorkCounts;
    next?: {
        code: PaperGapType;
        priority: GapPriority;
        target?: string;
        skill?: string;
    };
}
export declare function shortWorkTitle(title: string, id: string): string;
export declare function captureWorkProgress(workspace: string): WorkProgress[];
export interface WorkAggregateRow {
    id: string;
    title: string;
    short: string;
    active: boolean;
    overall: number;
    maturitySource: 'recorded' | 'derived';
    counts: WorkCounts;
}
export interface WorksAggregate {
    works: number;
    totals: WorkCounts;
    rows: WorkAggregateRow[];
}
export declare function sumWorkCounts(counts: WorkCounts[]): WorkCounts;
export declare function sharedEvidenceCount(works: WorkProgress[]): number;
export declare function aggregateWorks(works: WorkProgress[]): WorksAggregate | null;
export interface ProgressSnapshot {
    works: WorkProgress[];
    advance: AdvanceAssessment;
    stateVersion: string;
    maturity: Record<MaturityDimension, MaturityLevel>;
    counts: {
        evidence: number;
        evidenceSettled: number;
        evidenceWithArtifact: number;
        claims: number;
        claimsSupported: number;
        decisions: number;
        plans: number;
        plansReady: number;
        openQuestions: number;
        outputs: number;
        paperPresent: boolean;
    };
    stage: {
        id: string;
        label: string;
    } | null;
}
export declare function captureProgress(workspace: string, skillContent?: (id: string) => string | undefined, advanceOptions?: {
    staleRounds?: number;
    staleThreshold?: number;
}): ProgressSnapshot;
export interface ProgressChange {
    kind: string;
    text: string;
}
export interface ProgressDiff {
    before: ProgressSnapshot;
    after: ProgressSnapshot;
    overallBefore: number;
    overallAfter: number;
    maturityChanges: Array<{
        dimension: MaturityDimension;
        from: MaturityLevel;
        to: MaturityLevel;
    }>;
    countChanges: Array<{
        key: keyof ProgressSnapshot['counts'];
        from: number;
        to: number;
    }>;
    changed: boolean;
}
export declare function diffProgress(before: ProgressSnapshot, after: ProgressSnapshot): ProgressDiff;
export declare function renderBar(scale: number, width?: number): string;
export declare function renderProgressNotice(diff: ProgressDiff, advance?: AdvanceAssessment): {
    summary: string;
    text: string;
};
export declare function countLabel(key: string): string;
export declare function researchGaps(snapshot: ProgressSnapshot): string[];
export type ProgressGap = {
    code: 'stagePending';
    stage: {
        id: string;
        label: string;
    };
} | {
    code: 'processComplete';
} | {
    code: 'unsupportedClaims';
    count: number;
} | {
    code: 'missingArtifacts';
    count: number;
} | {
    code: 'openQuestions';
    count: number;
};
export declare function progressGapData(snapshot: ProgressSnapshot): ProgressGap[];
export interface TurnProgressReport {
    at: string;
    turn: number;
    summary: string;
    overall: {
        before: number;
        after: number;
    };
    progress: {
        dimensions: Array<{
            dimension: string;
            level: MaturityLevel;
            scale: number;
        }>;
        stage: {
            id: string;
            label: string;
        } | null;
    };
    changes: {
        changed: boolean;
        maturity: Array<{
            dimension: string;
            from: MaturityLevel;
            to: MaturityLevel;
        }>;
        counts: Array<{
            key: string;
            from: number;
            to: number;
        }>;
    };
    need: {
        gaps: ProgressGap[];
        clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown';
        basis: string;
        basisCode?: string;
        basisParams?: Record<string, string | number>;
        nextStep?: string;
        needsUserDecision?: string;
        decisionCode?: string;
    };
    moved: boolean;
}
export declare function buildTurnReport(diff: ProgressDiff, turn: number, advance?: AdvanceAssessment, at?: Date): TurnProgressReport;
export interface ProgressCountRow {
    key: string;
    value: number;
    detail?: {
        code: 'settled' | 'supported' | 'ready';
        count: number;
    };
}
export interface WorkspaceProgress {
    at: string;
    stateVersion: string;
    overall: number;
    works: WorkProgress[];
    aggregate?: WorksAggregate;
    progress: {
        dimensions: Array<{
            dimension: string;
            level: MaturityLevel;
            scale: number;
        }>;
        stage: {
            id: string;
            label: string;
        } | null;
    };
    counts: ProgressCountRow[];
    paper: boolean;
    need: {
        gaps: ProgressGap[];
        clarity: 'clear' | 'ambiguous' | 'blocked' | 'unknown';
        basis: string;
        basisCode?: string;
        basisParams?: Record<string, string | number>;
        nextStep?: string;
        needsUserDecision?: string;
        decisionCode?: string;
    };
}
export declare function progressCountRows(snapshot: ProgressSnapshot): ProgressCountRow[];
export declare function buildWorkspaceProgress(snapshot: ProgressSnapshot, at?: Date): WorkspaceProgress;
export declare function renderProgressLine(snapshot: ProgressSnapshot): string;
//# sourceMappingURL=progress.d.ts.map