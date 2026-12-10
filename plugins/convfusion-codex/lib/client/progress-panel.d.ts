import { type SettingsSend } from './settings.js';
import { type Translate } from './i18n/index.js';
interface ProgressDimension {
    dimension: string;
    level: string;
    scale: number;
}
interface ProgressCountRow {
    key: string;
    value: number;
    detail?: {
        code: 'settled' | 'supported' | 'ready';
        count: number;
    };
}
interface ProgressStage {
    id: string;
    label: string;
}
type ProgressGap = {
    code: 'stagePending';
    stage: ProgressStage;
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
interface WorkCounts {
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
interface WorkProgress {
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
        level: string;
        scale: number;
    }>;
    counts: WorkCounts;
    next?: {
        code: string;
        priority: string;
        target?: string;
        skill?: string;
    };
}
interface WorkAggregateRow {
    id: string;
    title: string;
    short: string;
    active: boolean;
    overall: number;
    maturitySource: 'recorded' | 'derived';
    counts: WorkCounts;
}
interface WorksAggregate {
    works: number;
    totals: WorkCounts;
    rows: WorkAggregateRow[];
}
interface WorkspaceReport {
    at: string;
    stateVersion: string;
    overall: number;
    progress: {
        dimensions: ProgressDimension[];
        stage: ProgressStage | null;
    };
    counts: ProgressCountRow[];
    paper: boolean;
    works?: WorkProgress[];
    aggregate?: WorksAggregate;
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
interface TurnReport {
    turn: number;
    at: string;
    summary: string;
    overall: {
        before: number;
        after: number;
    };
    changes: {
        changed: boolean;
        maturity: Array<{
            dimension: string;
            from: string;
            to: string;
        }>;
        counts: Array<{
            key: string;
            from: number;
            to: number;
        }>;
    };
}
export interface WorkspaceProgressValue {
    protocol: number;
    sessionId: string;
    workspace: string | null;
    research: boolean;
    report: WorkspaceReport | null;
    lastTurn: TurnReport | null;
}
export type ProgressProbe = {
    kind: 'loading';
} | {
    kind: 'hidden';
} | {
    kind: 'shown';
    workspace: string | null;
    report: WorkspaceReport | null;
    lastTurn: TurnReport | null;
};
export declare function readProgressValue(res: unknown): ProgressProbe;
export declare function shortenPath(path: string | null): string;
export declare const PROGRESS_REFRESH_MS = 60000;
interface PanelProps {
    showTurnReport?: boolean | undefined;
    send?: SettingsSend | undefined;
    sessionId?: string | undefined;
    t: Translate;
}
export declare function ResearchProgressPanel({ sessionId, t, send, showTurnReport }: PanelProps): JSX.Element;
export declare function ResearchProgressView({ sessionId, t }: PanelProps): JSX.Element;
export {};
