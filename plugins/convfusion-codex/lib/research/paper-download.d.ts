export declare const FULLTEXT_DIR = "research/literature/fulltext";
export declare const FULLTEXT_MANIFEST = "research/literature/fulltext/manifest.json";
export declare const DOWNLOAD_TIMEOUT_MS = 120000;
export declare const DOWNLOAD_MAX_BYTES: number;
export interface PaperLinks {
    id?: string;
    doi?: string;
    openAccessUrl?: string;
    landingPageUrl?: string;
    pdfUrl?: string;
}
export interface DownloadCandidate {
    url: string;
    source: string;
}
export declare function extractArxivId(url: string | undefined): string | undefined;
export declare function extractDoi(doi: string | undefined): string | undefined;
export declare function resolveDownloadCandidates(links: PaperLinks): DownloadCandidate[];
export declare function slugifyTitle(title: string | undefined): string;
export declare function buildFilename(seq: number, slug: string, ext: 'pdf' | 'html' | 'txt'): string;
export declare function buildPlaceholderContent(meta: {
    title: string | undefined;
    seq: number;
    candidates: DownloadCandidate[];
    reason: string;
}): string;
export interface FulltextManifestEntry {
    seq: number;
    title?: string;
    openalexId?: string;
    doi?: string;
    filename: string;
    path: string;
    kind: 'pdf' | 'html' | 'txt';
    placeholder: boolean;
    downloadedFrom?: string;
    source?: string;
    candidates?: DownloadCandidate[];
    createdAt: string;
    bytes?: number;
    reason?: string;
}
export interface FulltextManifest {
    version: number;
    nextSeq: number;
    entries: FulltextManifestEntry[];
}
export declare function readManifest(workspace: string): FulltextManifest;
export declare function writeManifest(workspace: string, manifest: FulltextManifest): void;
export declare function appendManifestEntry(workspace: string, entry: Omit<FulltextManifestEntry, 'seq'>): {
    entry: FulltextManifestEntry;
    manifest: FulltextManifest;
};
export declare function writeManifestEntry(workspace: string, manifest: FulltextManifest, entry: FulltextManifestEntry): FulltextManifest;
export type DownloadFetchLike = (url: string, init?: {
    headers?: Record<string, string>;
    signal?: AbortSignal;
    redirect?: string;
}) => Promise<{
    ok: boolean;
    status: number;
    arrayBuffer: () => Promise<ArrayBuffer>;
    text?: () => Promise<string>;
}>;
export interface PaperDownloadDeps {
    fetchImpl?: DownloadFetchLike;
    timeoutMs?: number;
}
export interface DownloadOutcome {
    ok: boolean;
    kind: 'pdf' | 'html' | 'txt';
    bytes?: Uint8Array;
    downloadedFrom?: string;
    source?: string;
    reason?: string;
}
export declare function isPdf(bytes: Uint8Array): boolean;
export declare function looksLikeHtml(bytes: Uint8Array): boolean;
export declare function downloadFromCandidates(candidates: DownloadCandidate[], deps: PaperDownloadDeps): Promise<DownloadOutcome>;
export interface DownloadPaperInput {
    title?: string;
    links: PaperLinks;
}
export interface DownloadPaperResult {
    seq: number;
    filename: string;
    path: string;
    kind: 'pdf' | 'html' | 'txt';
    placeholder: boolean;
    downloadedFrom?: string;
    reason?: string;
}
export declare function downloadPaper(workspace: string, input: DownloadPaperInput, deps: PaperDownloadDeps): Promise<DownloadPaperResult>;
//# sourceMappingURL=paper-download.d.ts.map