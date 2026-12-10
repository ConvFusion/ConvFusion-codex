export declare const OPENALEX_WORKS_ENDPOINT = "https://api.openalex.org/works";
export declare const OPENALEX_MAX_PER_PAGE = 50;
export declare const OPENALEX_DEFAULT_PER_PAGE = 20;
export declare const ABSTRACT_MAX_CHARS = 600;
export declare const OPENALEX_MIN_INTERVAL_MS = 200;
export declare const OPENALEX_MAX_RETRIES = 3;
export declare const OPENALEX_BACKOFF_BASE_MS = 800;
export declare const OPENALEX_BACKOFF_MAX_MS = 8000;
export declare const LITERATURE_FIELDS: readonly ["any", "title_abstract", "title"];
export type LiteratureField = (typeof LITERATURE_FIELDS)[number];
export declare function normalizeField(field?: string): LiteratureField;
export interface LiteratureQuery {
    query: string;
    perPage?: number;
    yearFrom?: number;
    yearTo?: number;
    sort?: 'relevance' | 'cited' | 'recent';
    openAccessOnly?: boolean;
    field?: LiteratureField;
}
export declare function normalizePerPage(perPage?: number): number;
export declare function buildOpenAlexUrl(query: LiteratureQuery, apiKey?: string, mailto?: string): string;
export declare function redactOpenAlexUrl(url: string): string;
export interface LiteratureRecord {
    id: string;
    title: string;
    year?: number;
    doi?: string;
    venue?: string;
    authors: string[];
    authorCount?: number;
    citedByCount?: number;
    openAccessUrl?: string;
    openAccessStatus?: string;
    landingPageUrl?: string;
    pdfUrl?: string;
    type?: string;
    abstract?: string;
}
export declare function reconstructAbstract(inverted: unknown, maxChars?: number): string | undefined;
export declare function mapWork(raw: unknown): LiteratureRecord | undefined;
export interface LiteratureSearchResult {
    query: string;
    source: 'openalex';
    retrievedAt: string;
    total: number;
    returned: number;
    requestUrl: string;
    usedApiKey: boolean;
    field: LiteratureField;
    results: LiteratureRecord[];
}
export declare function mapOpenAlexResponse(body: unknown, ctx: {
    query: string;
    requestUrl: string;
    usedApiKey: boolean;
    retrievedAt?: string;
    field?: LiteratureField;
}): LiteratureSearchResult;
export type LiteratureErrorKind = 'no-query' | 'http' | 'network' | 'bad-response';
export interface LiteratureError {
    error: true;
    kind: LiteratureErrorKind;
    message: string;
    status?: number;
}
export declare function isLiteratureError(v: unknown): v is LiteratureError;
export type FetchLike = (url: string, init?: {
    headers?: Record<string, string>;
    signal?: AbortSignal;
}) => Promise<{
    ok: boolean;
    status: number;
    json: () => Promise<unknown>;
    text?: () => Promise<string>;
    headers?: {
        get(name: string): string | null;
    };
}>;
export interface LiteratureDeps {
    apiKey: () => string;
    mailto?: () => string | undefined;
    userAgent?: string;
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    maxRetries?: number;
    wait?: WaitFn;
}
export declare const OPENALEX_TIMEOUT_MS = 20000;
export type WaitFn = (ms: number) => Promise<void>;
export declare function runOpenAlexSlot<T>(task: () => Promise<T>, opts?: {
    minIntervalMs?: number;
    wait?: WaitFn;
}): Promise<T>;
export declare function parseRetryAfter(header: string | null | undefined, now?: number): number | undefined;
export declare function openAlexBackoffMs(attempt: number): number;
export declare function searchOpenAlex(query: LiteratureQuery, deps: LiteratureDeps): Promise<LiteratureSearchResult | LiteratureError>;
//# sourceMappingURL=literature.d.ts.map