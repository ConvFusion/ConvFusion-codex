/** 服务端请求只在宿主发起，浏览器不持有用于请求的 API Key。 */
import type { SideSyncCheck } from './research/sync-watermarks.js';
export declare const SERVER_API_PREFIX = "/api/v1";
export declare const SERVER_TIMEOUT_MS = 8000;
export type FetchLike = (input: string, init?: {
    method?: string;
    headers?: Record<string, string>;
    /** FormData 的 Content-Type 由运行时补上 multipart boundary。 */
    body?: string | FormData | Uint8Array;
    signal?: AbortSignal;
}) => Promise<{
    ok: boolean;
    status: number;
    json(): Promise<unknown>;
    arrayBuffer(): Promise<ArrayBuffer>;
    headers?: {
        get(name: string): string | null;
    };
    body?: {
        getReader(): {
            read(): Promise<{
                done: boolean;
                value?: Uint8Array;
            }>;
        };
    } | null;
}>;
export interface ServerAccount {
    id: string;
    email: string;
    displayName: string;
    status: string;
    roles: string[];
}
export interface TokenBalance {
    available: number;
    frozen: number;
    total: number;
    grant: number | null;
    funded: number | null;
}
export type ProjectDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT';
export declare const PROJECT_DIRECTIONS: readonly ProjectDirection[];
export declare function parseDirection(raw: unknown): ProjectDirection;
export interface WorkOwner {
    id: string;
    displayName: string;
}
export interface WorkItem {
    projectId: string;
    title: string;
    researchFields: string[];
    stage: string | null;
    progress: number;
    researchQuestion: string | null;
    summary: string | null;
    updatedAt: string;
    workName?: string | null;
    direction: ProjectDirection;
    owner?: WorkOwner | null;
    briefPaid?: boolean | null;
    briefOpened?: boolean;
    askingFee?: number | null;
}
export interface WorkBrief {
    projectId: string;
    title: string;
    researchFields: string[];
    stage: string | null;
    progress: number;
    researchQuestion: string | null;
    motivation: string | null;
    coreIdea: string | null;
    hypothesis: string | null;
    methodOverview: string | null;
    keyEvidence: string[];
    openProblems: string[];
    updatedAt: string;
    chargedTokens: number | null;
}
export type ServerErrorCode = 'invalid-key' | 'account-inactive' | 'invalid-invitation' | 'invitation-used' | 'email-taken' | 'rate-limited' | 'bad-request' | 'bad-url' | 'unreachable' | 'server-error' | 'bad-response' | 'insufficient-tokens' | 'no-relationship' | 'not-found' | 'idempotency-reused' | 'version-conflict' | 'proposal-state' | 'path-reserved';
export declare class ServerError extends Error {
    readonly code: ServerErrorCode;
    readonly httpStatus?: number;
    readonly serverCode?: string;
    readonly retryAfterSeconds?: number;
    readonly requiredTokens?: number;
    readonly availableTokens?: number;
    readonly fundedTokens?: number;
    readonly grantTokens?: number;
    readonly currentVersion?: number;
    constructor(code: ServerErrorCode, message: string, extra?: {
        httpStatus?: number;
        serverCode?: string;
        retryAfterSeconds?: number;
        requiredTokens?: number;
        availableTokens?: number;
        fundedTokens?: number;
        grantTokens?: number;
        currentVersion?: number;
    });
}
export declare function normalizeBaseUrl(raw: string): string;
export declare function apiUrl(base: string, path: string): string;
export declare function normalizeApiKey(raw: string): string;
export interface ServerRequestOptions {
    signal?: AbortSignal;
    fetchImpl?: FetchLike;
    timeoutMs?: number;
    workspaceId?: string | null;
}
export type FileSource = 'owner' | 'mentor' | 'counterpart';
export declare const STALL_TIMEOUT_MS = 30000;
export interface BinaryStreamOptions extends ServerRequestOptions {
    signal?: AbortSignal;
    /** Worker ownership/cancellation must be checked before writing or publishing. */
    check?: () => void;
    onHeaders?: (totalBytes: number | null) => void;
    onChunk?: (chunk: Uint8Array) => void;
    onProgress?: (received: number) => void;
    stallTimeoutMs?: number;
}
/** 连通性探针必须匿名，切换地址时现有凭据可能属于另一台服务器。 */
export declare function probeServerHealth(base: string, options?: ServerRequestOptions): Promise<void>;
export interface EmailNotificationPreferences {
    email_research_updates: boolean;
    email_new_work: boolean;
}
export interface EmailNotificationPreferenceUpdate {
    account_id: string;
    preference: keyof EmailNotificationPreferences;
    enabled: boolean;
}
export declare function fetchEmailNotificationPreferences(base: string, apiKey: string, options?: ServerRequestOptions, update?: EmailNotificationPreferenceUpdate): Promise<EmailNotificationPreferences>;
export declare function fetchDecisionAssist(base: string, apiKey: string, body: unknown, options?: ServerRequestOptions): Promise<unknown>;
export declare function fetchAccount(base: string, apiKey: string, options?: ServerRequestOptions): Promise<ServerAccount>;
export declare function acceptInvitation(base: string, input: {
    invitationCode: string;
    email: string;
    displayName: string;
}, options?: ServerRequestOptions): Promise<{
    account: ServerAccount;
    apiKey: string;
}>;
export declare function fetchTokenBalance(base: string, apiKey: string, options?: ServerRequestOptions): Promise<TokenBalance>;
export declare function fetchAssignedGpuHosts(base: string, apiKey: string, options?: ServerRequestOptions): Promise<import('./client/gpu-host-types.js').AssignedGpuHost[]>;
export declare function requestGpuWorkspace(base: string, apiKey: string, hostId: string, publicKey: string, options?: ServerRequestOptions): Promise<NonNullable<import('./client/gpu-host-types.js').AssignedGpuHost['workspace']> | null>;
export type RechargeStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export interface RechargeRequest {
    id: string;
    amount: number;
    reason: string | null;
    status: RechargeStatus;
    note: string | null;
    reviewedBy: string | null;
    reviewedAt: string | null;
    grantTxId: string | null;
    createdAt: string;
    updatedAt: string;
}
/** 提交申请不改余额。每次请求都会新增待处理记录，调用方应拦截重复提交。 */
export declare function submitRechargeRequest(base: string, apiKey: string, input: {
    amount: number;
    reason?: string;
}, options?: ServerRequestOptions): Promise<RechargeRequest>;
export declare function fetchRechargeRequests(base: string, apiKey: string, options?: ServerRequestOptions): Promise<RechargeRequest[]>;
export interface ServerUsage {
    nextPublishCost: number;
    paidProjects: number;
    tier: number;
    storage: {
        usedBytes: number;
        capacityBytes: number;
        availableBytes: number;
        bytesPerToken: number;
    };
}
export declare function fetchUsage(base: string, apiKey: string, options?: ServerRequestOptions): Promise<ServerUsage | null>;
export declare function purchaseStorage(base: string, apiKey: string, gb: number, intentKey: string, options?: ServerRequestOptions): Promise<{
    purchasedGb: number;
    capacityBytes: number;
    cost: number;
}>;
export declare function fetchPriceGuide(base: string, apiKey: string, options?: ServerRequestOptions): Promise<PriceGuide | null>;
export interface UploadManifestFile {
    path: string;
    size: number;
    sha256: string;
}
export interface WorkspaceUploadStatus {
    id: string;
    status: 'pending' | 'completed' | 'cancelled';
    received: number[];
    received_bytes: number;
    total_bytes: number;
    needed: number[];
    receipt: {
        uploaded: number;
        uploaded_bytes: number;
        skipped_existing: number;
        version: number | null;
        content_hash: string | null;
    } | null;
}
export declare function workspaceUploadRequest(base: string, apiKey: string, projectId: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE', suffix: string, body: unknown, options?: ServerRequestOptions): Promise<WorkspaceUploadStatus>;
export declare function stageWorkspaceFiles(base: string, apiKey: string, projectId: string, taskId: string, files: ReadonlyArray<{
    index: number;
    path: string;
    bytes: Uint8Array;
}>, options: ServerRequestOptions): Promise<void>;
export interface UploadedFile {
    id: string;
    relativePath: string;
    size: number;
    sha256: string;
}
export declare function uploadProjectFiles(base: string, apiKey: string, projectId: string, files: ReadonlyArray<{
    relPath: string;
    bytes: Uint8Array;
}>, options?: {
    stateVersion?: number;
} & ServerRequestOptions): Promise<UploadedFile[]>;
export declare const MENTOR_REVIEW_PREFIX = "review";
export declare function uploadWorkspaceFiles(base: string, apiKey: string, projectId: string, files: ReadonlyArray<{
    relPath: string;
    bytes: Uint8Array;
}>, options?: ServerRequestOptions): Promise<UploadedFile[]>;
export interface RemoteProjectFile {
    id: string;
    relativePath: string;
    size: number;
    sha256: string;
}
/** 同一路径可有多个历史版本，清单取最新版本。 */
export declare function fetchProjectFiles(base: string, apiKey: string, projectId: string, options?: ServerRequestOptions & {
    source?: FileSource;
}): Promise<RemoteProjectFile[]>;
export declare function fetchProjectFilesWithIdentity(base: string, apiKey: string, projectId: string, options?: ServerRequestOptions & {
    source?: FileSource;
}): Promise<{
    files: RemoteProjectFile[];
    workspaceId: string | null;
}>;
export declare function fetchProjectArchive(base: string, apiKey: string, projectId: string, sink: {
    write(chunk: Uint8Array): void;
}, options?: BinaryStreamOptions & {
    source?: FileSource;
}): Promise<{
    received: number;
    filename: string | null;
    fileCount: number | null;
    sourceUpdatedAt: string | null;
    workspaceId: string | null;
    sourceSide: 'owner' | 'mentor' | null;
}>;
export declare function fetchProjectFileBytes(base: string, apiKey: string, projectId: string, fileId: string, options?: ServerRequestOptions): Promise<Uint8Array>;
export interface ServerProject {
    id: string;
    title: string;
    description: string | null;
    status: string;
    visibility: string;
    direction: ProjectDirection;
    workName?: string | null;
    workspaceId?: string | null;
    askingFee?: number | null;
    updatedAt: string;
}
export interface PriceGuide {
    minAllowed: number;
    recommendedMin: number;
    recommendedMax: number;
    tokenValueFen: number;
    tiers: Array<{
        jcrLevel: number;
        ccfLevel: string | null;
        label: string;
        tokens: number;
    }>;
}
export interface UploadStateInput {
    baseVersion: number | null;
    content: Record<string, unknown>;
    intentKey: string;
}
export declare function createProject(base: string, apiKey: string, input: {
    title: string;
    description?: string;
    direction?: ProjectDirection;
    workspaceId?: string;
    creationId?: string;
    askingFee?: number | null;
}, options?: ServerRequestOptions): Promise<ServerProject>;
export declare function updateProject(base: string, apiKey: string, projectId: string, input: {
    title?: string;
    askingFee?: number | null;
}, options?: ServerRequestOptions): Promise<ServerProject>;
export declare function fetchProjects(base: string, apiKey: string, options?: ServerRequestOptions): Promise<ServerProject[]>;
export declare function fetchProject(base: string, apiKey: string, projectId: string, options?: ServerRequestOptions): Promise<ServerProject>;
export declare function readStateVersion(base: string, apiKey: string, projectId: string, options?: ServerRequestOptions): Promise<number | null>;
export declare function uploadResearchState(base: string, apiKey: string, projectId: string, input: UploadStateInput, options?: ServerRequestOptions): Promise<{
    version: number;
    contentHash: string;
}>;
export declare function publishProject(base: string, apiKey: string, projectId: string, options?: {
    intentKey?: string;
} & ServerRequestOptions): Promise<{
    visibility: string;
    chargedTokens: number;
}>;
export declare function fetchWorkList(base: string, apiKey: string, options?: ServerRequestOptions, direction?: ProjectDirection): Promise<WorkItem[]>;
export declare function fetchWorkSummary(base: string, apiKey: string, projectId: string, options?: ServerRequestOptions): Promise<WorkItem>;
export declare function fetchWorkBrief(base: string, apiKey: string, projectId: string, intentKey: string, options?: ServerRequestOptions): Promise<WorkBrief>;
export interface MentorProfile {
    institution: string | null;
    department: string | null;
    bio: string | null;
    researchFields: string[];
    researchInterests: string[];
    researchExpertise: string[];
}
export interface ProposalParty {
    id: string;
    displayName: string;
    profile?: MentorProfile | null;
}
export type ProposalStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
export interface MentorshipProposal {
    id: string;
    projectId: string;
    direction: ProjectDirection;
    proposedById: string | null;
    projectTitle: string | null;
    workName?: string | null;
    askingFee?: number | null;
    mentor: ProposalParty | null;
    researcher: ProposalParty | null;
    guidanceScope: string;
    totalFee: number;
    depositAmount: number;
    successPaymentAmount: number;
    successCondition: MentorshipSuccessCondition;
    status: ProposalStatus;
    reviewFiles?: number | null;
    workspaceFiles?: number | null;
    workspaceUpdatedAt?: string | null;
    counterpartUpdatedAt?: string | null;
    syncBySide?: {
        owner: SideSyncCheck | null;
        mentor: SideSyncCheck | null;
    } | null;
    sync?: SideSyncCheck | null;
    expiresAt: string;
    createdAt: string;
}
export interface FeeSuggestion {
    suggestedFee: number;
    suggestedDeposit: number;
    suggestedSuccessPayment: number;
}
export declare const PAPER_CONDITION_TYPES: readonly ["PAPER_ACCEPTED", "PAPER_PUBLISHED"];
export declare function isPaperCondition(type: string | null | undefined): boolean;
export type PaperLevelSystem = 'JCR' | 'CCF';
export interface PaperLevel {
    system: PaperLevelSystem;
    level: number | string;
}
export declare const JCR_LEVELS: readonly number[];
export declare const CCF_LEVELS: readonly string[];
export declare function asJcrLevel(v: unknown): number | null;
export declare function asCcfLevel(v: unknown): string | null;
export declare function successConditionLevel(condition: {
    jcrLevel?: number | null;
    ccfLevel?: string | null;
} | null | undefined): PaperLevel | null;
export interface MentorshipSuccessCondition {
    type: string;
    description: string | null;
    jcrLevel: number | null;
    ccfLevel: string | null;
}
export declare const SUCCESS_CONDITION_TYPES: readonly ["PAPER_ACCEPTED", "PAPER_PUBLISHED", "RESEARCH_COMPLETED", "PATENT_GRANTED", "TECHNICAL_OUTCOME", "MUTUAL_COMPLETION"];
export interface MentorshipContract {
    id: string;
    researcherId: string;
    mentorId: string;
    projectId: string;
    direction: ProjectDirection;
    totalFee: number;
    depositAmount: number;
    successPaymentAmount: number;
    guidanceScope: string;
    successCondition: MentorshipSuccessCondition;
    status: string;
    createdAt: string;
    acceptedAt: string | null;
    startedAt: string | null;
    completedAt: string | null;
    settledAt: string | null;
}
export interface ResearchRelationship {
    id: string;
    projectId: string;
    researcherId: string;
    mentorId: string;
    contractId: string;
    status: string;
    createdAt: string;
    startedAt: string | null;
    endedAt: string | null;
}
export declare function fetchFeeSuggestion(base: string, apiKey: string, options?: ServerRequestOptions, level?: PaperLevel | null): Promise<FeeSuggestion>;
export interface ProposeInput {
    guidanceScope: string;
    totalFee: number;
    depositAmount: number;
    successPaymentAmount: number;
    successCondition: {
        type: string;
        description: string | null;
        jcrLevel?: number | null;
        ccfLevel?: string | null;
    };
}
export declare function fetchPropose(base: string, apiKey: string, projectId: string, input: ProposeInput, options?: ServerRequestOptions): Promise<MentorshipProposal>;
export declare function fetchProposals(base: string, apiKey: string, options?: ServerRequestOptions): Promise<MentorshipProposal[]>;
export declare function fetchAcceptProposal(base: string, apiKey: string, proposalId: string, intentKey: string, options?: ServerRequestOptions): Promise<MentorshipContract>;
export declare function fetchRejectProposal(base: string, apiKey: string, proposalId: string, options?: ServerRequestOptions): Promise<MentorshipProposal>;
export interface TrajectoryCapability {
    capture_enabled: boolean;
    capture_epoch: number;
    consent_version: string | null;
    required_consent_version: string;
    protocol_version: string;
    max_batch_events: number;
    max_blob_bytes: number;
    max_event_payload_bytes: number;
    consented_at: string | null;
    revoked_at: string | null;
}
export interface TrajectoryBlobCheckResult {
    existing: string[];
    missing: string[];
}
export interface TrajectoryBlobUploadResult {
    sha256: string;
    status: 'stored' | 'duplicate';
    raw_size_bytes: number;
    stored_size_bytes: number;
    content_encoding: string;
}
export interface TrajectoryEventBatchResultItem {
    event_id: string;
    status: 'accepted' | 'duplicate' | 'conflict' | 'rejected_epoch' | 'rejected_disabled' | 'rejected_invalid';
    detail?: string | null;
}
export interface TrajectoryEventBatchResult {
    capture_enabled: boolean;
    capture_epoch: number;
    accepted: number;
    duplicate: number;
    conflict: number;
    rejected: number;
    results: TrajectoryEventBatchResultItem[];
}
export interface TrajectorySessionSummary {
    id: string;
    user_id: string;
    is_mentor_at_capture: boolean;
    user_roles_snapshot: string[];
    client_session_id: string;
    local_workspace_id: string;
    server_workspace_id: string | null;
    project_id: string | null;
    client_host: string;
    plugin_version: string;
    host_version: string | null;
    capture_mode: string;
    observed_hooks: string[];
    model: string | null;
    capture_epoch: number;
    event_count: number;
    turn_count: number;
    status: string;
    started_at: string;
    last_event_at: string;
}
export declare function fetchTrajectoryCapability(base: string, apiKey: string, options?: ServerRequestOptions): Promise<TrajectoryCapability>;
export declare function updateTrajectoryConsent(base: string, apiKey: string, enabled: boolean, consentVersion?: string, options?: ServerRequestOptions): Promise<TrajectoryCapability>;
export declare function checkTrajectoryBlobs(base: string, apiKey: string, hashes: string[], options?: ServerRequestOptions): Promise<TrajectoryBlobCheckResult>;
export declare function uploadTrajectoryBlob(base: string, apiKey: string, sha256: string, data: Uint8Array, meta?: {
    contentEncoding?: 'gzip' | 'identity';
    mimeType?: string;
    captureEpoch?: number;
}, options?: ServerRequestOptions): Promise<TrajectoryBlobUploadResult>;
export declare function uploadTrajectoryEventsBatch(base: string, apiKey: string, events: unknown[], options?: ServerRequestOptions): Promise<TrajectoryEventBatchResult>;
export declare function fetchTrajectorySessions(base: string, apiKey: string, options?: ServerRequestOptions): Promise<TrajectorySessionSummary[]>;
export declare function withdrawTrajectorySession(base: string, apiKey: string, sessionId: string, options?: ServerRequestOptions): Promise<{
    id: string;
    status: string;
}>;
//# sourceMappingURL=server-client.d.ts.map