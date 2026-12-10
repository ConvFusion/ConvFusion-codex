import { type Translate } from './i18n/index.js';
import { type PriceGuideLike, type PriceOption } from './price-guide.js';
import { type UploadTreeNode } from './upload-tree.js';
import { type MentorshipView } from './mentorship-view.js';
interface ScopeSnapshot {
    status: 'loading' | 'ready' | 'unavailable';
}
interface SettingsScopeLike {
    getSnapshot(): ScopeSnapshot;
    subscribe(listener: () => void): () => void;
    set(field: string, value: unknown): Promise<void>;
    unset(field: string): Promise<void>;
}
interface RpcResult {
    ok: boolean;
    value?: unknown;
    error?: {
        code?: string;
        message?: string;
    };
}
export declare const SETTINGS_ROUTE_PREFIX = "/dsh-convfusion";
export type SettingsSend = (endpoint: string, payload: unknown, signal?: AbortSignal) => Promise<RpcResult>;
export interface ConvFusionSettingsProps {
    session?: SessionBridge | undefined;
    scope?: SettingsScopeLike;
    t: Translate;
    send?: SettingsSend | undefined;
    showCommunityTab?: boolean | undefined;
    view?: 'methods' | 'system' | undefined;
}
interface HostSection {
    section: string;
    base: string;
    overridden: boolean;
    userText?: string;
}
interface HostSkill {
    skillId: string;
    skillName: string;
    code?: string;
    label?: string;
    sections: HostSection[];
    overriddenCount: number;
}
interface HostCategory {
    categoryId: string;
    categoryName: string;
    code?: string;
    label?: string;
    skills: HostSkill[];
    overriddenCount: number;
    pointCount: number;
}
interface HostState {
    protocol?: number;
    version?: string;
    library: {
        root: string;
        skillCount: number;
    };
    customizableSections: string[];
    categories: HostCategory[];
    retrieval: {
        configured: boolean;
        source: 'settings' | 'env' | 'none';
        envVar: string;
    };
    account?: HostAccountState;
    dependencies?: {
        tectonic: HostDependency;
    };
}
interface HostAccount {
    id: string;
    email: string;
    displayName: string;
    status: string;
    roles: string[];
}
export interface HostAccountState {
    decisionAssistEnabled?: boolean;
    serverUrl: string;
    defaultServerUrl: string;
    serverUrlSource: 'settings' | 'env' | 'config' | 'default';
    serverPresets?: {
        development: string;
        production: string;
    };
    environment?: 'development' | 'production';
    serverUrlMismatch?: boolean;
    keyConfigured: boolean;
    keySource: 'settings' | 'env' | 'none';
    apiKeyEnvVar: string;
    account: HostAccount | null;
    /** 赠送额度只能购买平台服务。导师费用和押金使用资金池。 */
    tokens?: {
        available: number;
        frozen: number;
        total: number;
        grant: number | null;
        funded: number | null;
    } | null;
}
interface HostRechargeRequest {
    id: string;
    amount: number;
    reason: string | null;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    note: string | null;
    reviewedAt: string | null;
    grantTxId: string | null;
    createdAt: string;
}
interface HostDependency {
    name: string;
    available: boolean;
    path?: string;
    version?: string;
    viaEnv: boolean;
    envVar: string;
    purposeCode: string;
}
export declare function preferredSection(sections: HostSection[] | undefined): string;
export declare function preferredSkill(skills: HostSkill[] | undefined): HostSkill | undefined;
export declare function preferredCategory(categories: HostCategory[] | undefined): HostCategory | undefined;
export type SettingsLoad = {
    kind: 'ok';
    state: HostState;
} | {
    kind: 'error';
    message: string;
};
export declare const SETTINGS_LOAD_TIMEOUT_MS = 15000;
export declare const fetchSettingsSend: SettingsSend;
export declare function loadSettingsState(send?: SettingsSend, options?: {
    timeoutMs?: number;
}, t?: Translate): Promise<SettingsLoad>;
export declare function ConvFusionProjectSettings({ session, t, send, showCommunityTab, view, }: ConvFusionSettingsProps): JSX.Element;
interface HostProposalView extends MentorshipView {
    mySide: HostFileSide;
    otherSide: HostFileSide;
    counterparty: HostProposalParty | null;
    counterpartyIsMentor: boolean;
}
export declare function downloadSideCount(p: HostProposal, view: HostProposalView): number | null | undefined;
export declare function canDownloadProposal(p: HostProposal, view: HostProposalView): boolean;
type HostProjectDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT';
export declare function askingFeeText(t: Translate, direction: HostProjectDirection, askingFee: number | null | undefined): string | null;
interface HostUploadPlan {
    publicationTarget?: string;
    identityConflict?: boolean;
    canPublishAsNew?: boolean;
    projectId: string;
    root: string;
    title: string;
    workspaceTitle: string;
    workNameSource: 'paper' | 'topic' | 'fallback';
    direction: HostProjectDirection;
    plan: {
        categories: Array<{
            id: string;
            decision: 'recommended' | 'optional' | 'excluded';
            files: Array<{
                relPath: string;
                size: number;
            }>;
            bytes: number;
        }>;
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
        limits: {
            maxFileBytes: number;
            maxFilesPerRequest: number;
            maxRequestBytes: number;
        };
        defaultSelection: string[];
        oversize: Array<{
            relPath: string;
            size: number;
        }>;
        requestCount: number;
    };
    selection: string[];
    remembered: boolean;
    changed: string[];
    unchangedCount: number;
    usage: {
        nextPublishCost: number;
        storage: {
            usedBytes: number;
            capacityBytes: number;
            availableBytes: number;
        };
    } | null;
    askingFee: number | null;
    priceGuide: PriceGuideLike | null;
}
interface HostDownloadTarget {
    id: string;
    title: string;
    path: string;
    exists: boolean;
    researchRoot: string | null;
    layout: 'nested' | 'legacy' | null;
    status: 'new' | 'same' | 'other' | 'unknown' | 'unverifiable' | 'missing';
    localWorkspaceId: string | null;
    identityConflict: boolean;
}
type HostFileSide = 'owner' | 'mentor';
interface HostUploadProgress {
    doneFiles: number;
    totalFiles: number;
    sentBytes: number;
    totalBytes: number;
    running: boolean;
}
interface HostMentorProfile {
    institution: string | null;
    department: string | null;
    bio: string | null;
    researchFields: string[];
    researchInterests: string[];
    researchExpertise: string[];
}
interface HostProposalParty {
    id: string;
    displayName: string;
    profile?: HostMentorProfile | null;
}
type HostProposalStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
interface HostProposal {
    id: string;
    projectId: string;
    direction: HostProjectDirection;
    proposedById: string | null;
    projectTitle: string | null;
    workName?: string | null;
    askingFee?: number | null;
    mentor: HostProposalParty | null;
    researcher: HostProposalParty | null;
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
    status: HostProposalStatus;
    reviewFiles?: number | null;
    workspaceFiles?: number | null;
    workspaceUpdatedAt?: string | null;
    counterpartUpdatedAt?: string | null;
    syncBySide?: {
        owner: HostSyncCheck;
        mentor: HostSyncCheck;
    } | null;
    sync?: HostSyncCheck;
    expiresAt: string;
    createdAt: string;
}
type HostSyncCheck = {
    neverDownloaded: true;
} | {
    changed: boolean;
    reason: 'uploaded' | 'deleted' | null;
} | null;
export declare function copyText(text: string): Promise<boolean>;
export declare function CategoryFileTreeView({ t, nodes, prefix, open, categoryId, selection, maxFileBytes, onToggleFiles, onToggleOpen, }: {
    t: Translate;
    nodes: readonly UploadTreeNode[];
    prefix?: string;
    open: ReadonlySet<string>;
    categoryId: string;
    selection: ReadonlySet<string>;
    maxFileBytes: number;
    onToggleFiles: (relPaths: string[], next: boolean) => void;
    onToggleOpen: (path: string) => void;
}): JSX.Element;
export declare function PriceGuideRow({ t, direction, guide, options, mode, tokens, text, onSelectPreset, onSelectCustom, onText, }: {
    t: Translate;
    direction: HostProjectDirection;
    guide: PriceGuideLike | null;
    options: PriceOption[];
    mode: 'preset' | 'custom';
    tokens: number | null;
    text: string;
    onSelectPreset: (tokens: number) => void;
    onSelectCustom: () => void;
    onText: (next: string) => void;
}): JSX.Element;
export declare function PublishDialog({ t, data, selection, remember, expanded, busy, progress, onToggleFiles, onToggleExpand, onRemember, priceMode, priceTokens, priceText, onSelectPricePreset, onSelectPriceCustom, onPriceText, publishAsNew, onPublishAsNew, onCancel, onConfirm, onCancelUpload, canCloseWhileUploading, notice, }: {
    t: Translate;
    data: HostUploadPlan;
    selection: ReadonlySet<string>;
    remember: boolean;
    expanded: ReadonlySet<string>;
    busy: boolean;
    progress: HostUploadProgress | null;
    onToggleFiles: (relPaths: string[], next: boolean) => void;
    onToggleExpand: (categoryId: string) => void;
    onRemember: (next: boolean) => void;
    priceMode: 'preset' | 'custom';
    priceTokens: number | null;
    priceText: string;
    onSelectPricePreset: (tokens: number) => void;
    onSelectPriceCustom: () => void;
    onPriceText: (next: string) => void;
    onCancel: () => void;
    publishAsNew?: boolean;
    onPublishAsNew?: (enabled: boolean) => void;
    onConfirm: () => void;
    onCancelUpload?: (() => void) | undefined;
    canCloseWhileUploading?: boolean;
    notice?: string | undefined;
}): JSX.Element;
/** 接受指导会冻结押金，只有用户在对话框中确认后才发请求。 */
export declare function AcceptConfirmDialog({ t, proposal, party, partyIsMentor, iPayer, balance, funded, grant, onCancel, onConfirm, }: {
    t: Translate;
    proposal: HostProposal;
    party: HostProposalParty;
    partyIsMentor: boolean;
    iPayer: boolean;
    balance: number | null;
    funded: number | null;
    grant: number | null;
    onCancel: () => void;
    onConfirm: () => void;
}): JSX.Element;
export declare function TokenDialog({ t, tokens, requests, loading, amount, reason, submitting, error, receipt, onAmount, onReason, onApply, onRefresh, onClose, }: {
    t: Translate;
    tokens: {
        available: number;
        frozen: number;
        total: number;
        grant: number | null;
        funded: number | null;
    } | null;
    requests: HostRechargeRequest[] | null;
    loading: boolean;
    amount: string;
    reason: string;
    submitting: boolean;
    error: string | null;
    receipt: string | null;
    onAmount: (v: string) => void;
    onReason: (v: string) => void;
    onApply: () => void;
    onRefresh: () => void;
    onClose: () => void;
}): JSX.Element;
export declare function DownloadDialog({ t, proposal, fileName, workspaces, workspacesAvailable, workspacesReason, selection, files, bytes, busy, received, totalBytes, phase, onCancel, notice, targets, currentWorkspaceId, pickingFolder, onBrowse, done, onSelect, onDownload, onClose, onFill, onCopy, onRequest, }: {
    t: Translate;
    proposal: HostProposal;
    fileName: string;
    workspaces: Array<{
        id: string;
        title: string;
        path: string;
    }> | null;
    workspacesAvailable: boolean;
    workspacesReason: string | null;
    selection: string;
    files: number | null;
    bytes: number | null;
    busy: boolean;
    received: number | null;
    totalBytes?: number | null;
    phase?: string;
    onCancel?: (() => void) | undefined;
    notice: {
        tone: 'success' | 'error';
        text: string;
    } | null;
    targets: HostDownloadTarget[] | null;
    currentWorkspaceId: string | null;
    pickingFolder?: boolean;
    onBrowse?: (() => void) | undefined;
    done: {
        phase: 'ready';
        dir: string;
        name: string;
        plan: string;
        prompt: string;
        canFill: boolean;
        filled: boolean;
        fillHint: string | null;
    } | null;
    onSelect: (id: string) => void;
    onDownload: () => void;
    onClose: () => void;
    onFill: () => void;
    onCopy: () => void;
    onRequest?: (() => void) | undefined;
}): JSX.Element;
export declare function DecisionAssistControl({ checked, disabled, onChange, t }: {
    checked: boolean;
    disabled: boolean;
    onChange: (enabled: boolean) => void;
    t: Translate;
}): JSX.Element;
export interface SessionBridge {
    downloadTasks?: boolean;
    pickDownloadFolder?: boolean;
    uploadTasks?: boolean;
    prepareSync?: ((text: string) => void) | undefined;
    syncCommand?: ((zipPath: string) => string) | undefined;
    sessionId: string;
    setDraft?: ((text: string) => void) | undefined;
    draftEmpty: boolean;
}
export declare function CommunityTab({ send, initial, t, session, view, }: {
    send: SettingsSend;
    initial: HostAccountState | null;
    t: Translate;
    view?: 'network' | 'user-settings' | 'server-settings';
    session?: SessionBridge | undefined;
}): JSX.Element;
export default ConvFusionProjectSettings;
