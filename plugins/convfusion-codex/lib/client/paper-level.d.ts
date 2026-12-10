export type PaperLevelSystem = 'JCR' | 'CCF';
export interface PaperLevel {
    system: PaperLevelSystem;
    level: number | string;
}
export declare const PAPER_CONDITION_TYPES: readonly ["PAPER_ACCEPTED", "PAPER_PUBLISHED"];
export declare function isPaperCondition(type: string | null | undefined): boolean;
export declare const JCR_LEVELS: readonly number[];
export declare const CCF_LEVELS: readonly string[];
export declare function levelOptions(system: PaperLevelSystem): readonly (number | string)[];
export declare function asJcrLevel(v: unknown): number | null;
export declare function asCcfLevel(v: unknown): string | null;
export declare function levelQuery(level: PaperLevel | null | undefined): {
    jcrLevel?: number;
    ccfLevel?: string;
};
export declare function encodeLevel(level: PaperLevel | null | undefined): string;
export declare function decodeLevel(value: string | null | undefined): PaperLevel | null;
export declare function paperLevelText(level: PaperLevel | null | undefined): {
    key: string;
    params: {
        level: string;
    };
} | null;
export declare function paperLevelOf(condition: {
    jcrLevel?: number | null;
    ccfLevel?: string | null;
} | null | undefined): PaperLevel | null;
