export declare function safeJoin(root: string, relativePath: string): string | null;
export declare function readResearchFile(researchRoot: string, relPath: string): Uint8Array;
export interface WrittenFile {
    path: string;
    name: string;
    bytes: number;
}
export declare function safeDirName(raw: string, fallback?: string): string;
export interface DownloadPart {
    readonly path: string;
    readonly received: number;
    write(chunk: Uint8Array): void;
    commit(rawName: string, expect?: {
        fileCount?: number | null;
    }): WrittenFile;
    abort(): void;
}
export declare function openDownloadPart(dir: string, nameHint?: string): DownloadPart;
//# sourceMappingURL=workspace-sync.d.ts.map