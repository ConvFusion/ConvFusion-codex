export declare const UPLOAD_LIMITS: {
    readonly maxFileBytes: number;
    readonly maxFilesPerRequest: 20;
    readonly maxRequestBytes: number;
};
export declare const LARGE_FILE_BYTES: number;
export type UploadDecision = 'recommended' | 'optional' | 'excluded';
export type UploadPurpose = 'publish' | 'mentor';
export interface UploadCategory {
    id: string;
    decision: UploadDecision;
    files: Array<{
        relPath: string;
        size: number;
    }>;
    bytes: number;
}
export interface OversizeFile {
    relPath: string;
    size: number;
}
export interface UploadPlan {
    root: string;
    categories: UploadCategory[];
    totals: {
        allBytes: number;
        allFiles: number;
        recommendedBytes: number;
        recommendedFiles: number;
        optionalBytes: number;
        optionalFiles: number;
        excludedBytes: number;
        excludedFiles: number;
    };
    limits: typeof UPLOAD_LIMITS;
    defaultSelection: string[];
    oversize: OversizeFile[];
    requestCount: number;
}
export declare function classify(relPath: string, size: number, purpose?: UploadPurpose): {
    categoryId: string;
    decision: UploadDecision;
};
export declare const CATEGORY_ORDER: readonly ["state", "plans", "papers", "experiments", "research-assets", "review", "outputs", "literature-raw", "literature-fulltext", "large-files", "others", "runtime-artifacts", "build-artifacts", "models-data"];
export declare function isSelectable(decision: UploadDecision): boolean;
export declare const SCAN_MAX_FILES = 20000;
export declare function buildUploadPlan(root: string, purpose?: UploadPurpose): UploadPlan;
export declare function planUploadBatches(root: string, selection: readonly string[]): {
    batches: string[][];
    skipped: OversizeFile[];
    bytes: number;
};
//# sourceMappingURL=upload-selection.d.ts.map