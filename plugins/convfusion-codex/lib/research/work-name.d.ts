export declare const WORK_NAME_LIMIT = 200;
export type WorkNameSource = 'paper' | 'topic' | 'fallback';
export interface WorkName {
    name: string;
    source: WorkNameSource;
    paperId?: string;
    paperTitle?: string;
}
export declare function researchWorkName(researchRoot: string, fallback: string): WorkName;
export declare function hasPaperDir(researchRoot: string): boolean;
//# sourceMappingURL=work-name.d.ts.map