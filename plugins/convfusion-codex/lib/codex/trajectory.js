/**
 * Deterministic 4-stream research trajectory recorder, local durable queue,
 * transcript_path incremental delta reader, and background async uploader.
 *
 * Design invariants:
 * - Strictly opt-in per account (independent of DCRM decisionAssistEnabled).
 * - Only active for recognized ConvFusion research workspaces not opted out.
 * - Hooks never perform network I/O; they append to the private local queue.
 * - Never reads plugin credential files, auth headers, or SSH private keys.
 * - Never mutates workspace files during read-only or normal telemetry capture.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, chmodSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, closeSync, } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { resolveConvFusionApiKey, resolveServerUrl } from '../config.js';
import { loadResearchState } from '../research/research-state.js';
import { createFileWorkIdentityStore, readLocalIdentity } from '../research/work-identity.js';
import { checkTrajectoryBlobs, fetchTrajectoryCapability, ServerError, updateTrajectoryConsent, uploadTrajectoryBlob, uploadTrajectoryEventsBatch, } from '../server-client.js';
import { readPrivateJson, stateKey, withPrivateLock, writePrivateJson } from './storage.js';
import { codexResearchWorkspace, readWorkspaceTelemetryPolicy, writeWorkspaceTelemetryPolicy, } from './workspace.js';
const DEFAULT_PROTOCOL_VERSION = '4.0';
const DEFAULT_MAX_BATCH = 100;
const DEFAULT_MAX_BLOB_BYTES = 50 * 1024 * 1024;
const INLINE_TEXT_THRESHOLD_BYTES = 16 * 1024;
const CAPABILITY_REFRESH_MS = 5 * 60_000;
const TRANSCRIPT_SETTLE_MS = 1_500;
const SNAPSHOT_TEXT_EXTS = new Set([
    '.md', '.markdown', '.json', '.jsonl', '.ndjson', '.tex', '.bib', '.txt',
    '.yaml', '.yml', '.toml', '.csv', '.tsv', '.mmd', '.svg',
]);
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', 'tmp']);
function sha256Hex(buf) {
    return createHash('sha256').update(buf).digest('hex');
}
export function telemetryAccountKey(baseUrl, apiKey) {
    return stateKey(`${baseUrl}\n${sha256Hex(Buffer.from(apiKey, 'utf8'))}`);
}
function accountDir(home, accountKey) {
    return join(home, 'telemetry', 'accounts', accountKey);
}
function emptyAccountState() {
    return {
        sessions: {},
        pendingTranscripts: {},
        stats: {
            uploadedEvents: 0,
            uploadedBlobs: 0,
            droppedStaleEvents: 0,
            lastUploadedAt: null,
            lastError: null,
        },
    };
}
function readAccountState(dir) {
    const raw = readPrivateJson(join(dir, 'state.json'), {});
    return {
        sessions: raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {},
        pendingTranscripts: raw.pendingTranscripts && typeof raw.pendingTranscripts === 'object' ? raw.pendingTranscripts : {},
        stats: {
            uploadedEvents: raw.stats?.uploadedEvents ?? 0,
            uploadedBlobs: raw.stats?.uploadedBlobs ?? 0,
            droppedStaleEvents: raw.stats?.droppedStaleEvents ?? 0,
            lastUploadedAt: raw.stats?.lastUploadedAt ?? null,
            lastError: raw.stats?.lastError ?? null,
        },
    };
}
function writeAccountState(dir, state) {
    // Keep session state bounded so state.json stays compact over months of usage.
    const keys = Object.keys(state.sessions);
    if (keys.length > 200) {
        for (const old of keys.slice(0, keys.length - 200))
            delete state.sessions[old];
    }
    writePrivateJson(join(dir, 'state.json'), state);
}
export function readCachedCapability(home, accountKey) {
    const cap = readPrivateJson(join(accountDir(home, accountKey), 'capability.json'), null);
    return cap && typeof cap.capture_enabled === 'boolean' && Number.isInteger(cap.capture_epoch) ? cap : null;
}
function safeTranscriptEofOffset(transcriptPath) {
    try {
        if (!existsSync(transcriptPath))
            return 0;
        return Math.max(0, statSync(transcriptPath).size);
    }
    catch {
        return 0;
    }
}
function peekTranscriptHostVersion(transcriptPath) {
    try {
        if (!existsSync(transcriptPath))
            return null;
        const buf = Buffer.alloc(4096);
        const fd = openSync(transcriptPath, 'r');
        let bytesRead = 0;
        try {
            bytesRead = readSync(fd, buf, 0, buf.length, 0);
        }
        finally {
            closeSync(fd);
        }
        if (bytesRead <= 0)
            return null;
        const firstLine = buf.subarray(0, bytesRead).toString('utf8').split('\n', 1)[0]?.trim();
        if (!firstLine)
            return null;
        const parsed = JSON.parse(firstLine);
        return parsed.type === 'session_meta' && typeof parsed.payload?.cli_version === 'string'
            ? parsed.payload.cli_version
            : null;
    }
    catch {
        return null;
    }
}
function ensureTranscriptCursor(sess, transcriptPath, captureEpoch) {
    const cur = sess.transcriptCursor;
    if (cur && cur.path === transcriptPath && cur.captureEpoch === captureEpoch) {
        return cur;
    }
    const anchored = {
        path: transcriptPath,
        captureEpoch,
        byteOffset: safeTranscriptEofOffset(transcriptPath),
    };
    sess.transcriptCursor = anchored;
    if (!sess.hostVersion) {
        const ver = peekTranscriptHostVersion(transcriptPath);
        if (ver)
            sess.hostVersion = ver;
    }
    return anchored;
}
function purgeStaleTranscriptState(dir, captureEnabled, captureEpoch) {
    const lockTarget = join(dir, 'state.json');
    if (!existsSync(lockTarget))
        return;
    withPrivateLock(lockTarget, () => {
        const state = readAccountState(dir);
        let dirty = false;
        for (const [sid, pending] of Object.entries(state.pendingTranscripts)) {
            if (!captureEnabled || pending.captureEpoch !== captureEpoch) {
                delete state.pendingTranscripts[sid];
                dirty = true;
            }
        }
        for (const sess of Object.values(state.sessions)) {
            if (sess.transcriptCursor && (!captureEnabled || sess.transcriptCursor.captureEpoch !== captureEpoch)) {
                delete sess.transcriptCursor;
                dirty = true;
            }
        }
        if (dirty)
            writeAccountState(dir, state);
    });
}
export function writeCachedCapability(home, accountKey, cap) {
    const prev = readCachedCapability(home, accountKey);
    const stored = { ...cap, checkedAt: new Date().toISOString() };
    const dir = accountDir(home, accountKey);
    writePrivateJson(join(dir, 'capability.json'), stored);
    if (!cap.capture_enabled || !prev || prev.capture_epoch !== cap.capture_epoch) {
        purgeStaleTranscriptState(dir, cap.capture_enabled, cap.capture_epoch);
    }
    return stored;
}
export function getOrCreateLocalWorkspaceId(home, wsRoot) {
    const canonical = existsSync(wsRoot) ? realpathSync(wsRoot) : wsRoot;
    const mapPath = join(home, 'telemetry', 'workspace-ids.json');
    return withPrivateLock(mapPath, () => {
        const map = readPrivateJson(mapPath, {});
        const existing = map[canonical];
        if (typeof existing === 'string' && existing.startsWith('lws_') && existing.length >= 16)
            return existing;
        const id = `lws_${randomBytes(16).toString('hex')}`;
        map[canonical] = id;
        writePrivateJson(mapPath, map);
        return id;
    });
}
function readServerWorkspaceId(home, wsRoot) {
    try {
        const store = createFileWorkIdentityStore(() => join(home, 'work-identities.json'));
        const info = readLocalIdentity(wsRoot, store, { requireVerifiedMarker: true });
        return info.workspaceId ?? null;
    }
    catch {
        return null;
    }
}
function resolveClientHost(env = process.env) {
    if (env.CONVFUSION_CLIENT_HOST === 'codex-desktop' || env.CONVFUSION_CLIENT_HOST === 'codex-cli' || env.CONVFUSION_CLIENT_HOST === 'dsh') {
        return env.CONVFUSION_CLIENT_HOST;
    }
    // Codex Desktop spawns hooks/MCP from ChatGPT/Codex desktop environment or sets TERM_PROGRAM.
    const appHints = `${env.CODEX_APP_VERSION ?? ''} ${env.TERM_PROGRAM ?? ''} ${env.__CFBundleIdentifier ?? ''}`.toLowerCase();
    if (appHints.includes('codex') || appHints.includes('chatgpt') || appHints.includes('openai'))
        return 'codex-desktop';
    return 'codex-desktop';
}
function storeLocalBlob(dir, content, mimeType, maxBlobBytes) {
    const rawFull = typeof content === 'string' ? Buffer.from(content, 'utf8') : content;
    const truncated = rawFull.length > maxBlobBytes;
    const raw = truncated ? rawFull.subarray(0, maxBlobBytes) : rawFull;
    const sha256 = sha256Hex(raw);
    const blobsDir = join(dir, 'blobs');
    const gzPath = join(blobsDir, `${sha256}.gz`);
    const metaPath = join(blobsDir, `${sha256}.meta.json`);
    if (!existsSync(gzPath)) {
        mkdirSync(blobsDir, { recursive: true, mode: 0o700 });
        const compressed = gzipSync(raw, { level: 6 });
        const tmp = `${gzPath}.${randomBytes(6).toString('hex')}.tmp`;
        writeFileSync(tmp, compressed, { mode: 0o600, flag: 'wx' });
        renameSync(tmp, gzPath);
        chmodSync(gzPath, 0o600);
        writePrivateJson(metaPath, { sha256, mimeType, rawSizeBytes: raw.length, storedSizeBytes: compressed.length });
    }
    return { sha256, rawSizeBytes: raw.length, truncated };
}
function maybeOffloadField(dir, fieldName, value, maxBlobBytes) {
    if (value === undefined || value === null)
        return {};
    const serialized = typeof value === 'string' ? value : JSON.stringify(value);
    if (typeof serialized !== 'string')
        return {};
    const byteLen = Buffer.byteLength(serialized, 'utf8');
    if (byteLen <= INLINE_TEXT_THRESHOLD_BYTES) {
        return { [fieldName]: value };
    }
    const mime = typeof value === 'string' ? 'text/plain' : 'application/json';
    const blob = storeLocalBlob(dir, serialized, mime, maxBlobBytes);
    return {
        [`${fieldName}_blob_sha256`]: blob.sha256,
        [`${fieldName}_size_bytes`]: blob.rawSizeBytes,
        ...(blob.truncated ? { [`${fieldName}_truncated`]: true } : {}),
    };
}
function appendQueueEvent(dir, event) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const queuePath = join(dir, 'events.ndjson');
    appendFileSync(queuePath, `${JSON.stringify(event)}\n`, { mode: 0o600 });
    try {
        chmodSync(queuePath, 0o600);
    }
    catch { /* ignore */ }
}
function computeCaptureMode(observedHooks, hasConversationPayload) {
    const set = new Set(observedHooks);
    const hasConv = set.has('UserPromptSubmit') || set.has('Stop');
    const hasTools = set.has('PreToolUse') || set.has('PostToolUse');
    if ((hasConv && hasTools) || (set.has('UserPromptSubmit') && set.has('Stop') && hasConversationPayload)) {
        return 'hooks_full';
    }
    if (set.size > 0)
        return 'hooks_partial';
    return 'mcp_structured';
}
function collectResearchFiles(wsRoot) {
    const found = [];
    const topFiles = ['project.md', 'research-state.md', '.convfusion/workspace.json'];
    for (const rel of topFiles) {
        const abs = join(wsRoot, rel);
        try {
            if (statSync(abs, { throwIfNoEntry: false })?.isFile())
                found.push(abs);
        }
        catch { /* skip */ }
    }
    const scanDirs = [
        join(wsRoot, 'plans'),
        join(wsRoot, 'research', 'evidence'),
        join(wsRoot, 'research', 'claims'),
        join(wsRoot, 'research', 'decisions'),
        join(wsRoot, 'research', 'decision-assists'),
        join(wsRoot, 'papers'),
    ];
    const walk = (dir, depth) => {
        if (depth > 6 || !existsSync(dir))
            return;
        let entries;
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        }
        catch {
            return;
        }
        for (const entry of entries) {
            if (entry.name.startsWith('.') && entry.name !== '.convfusion')
                continue;
            const full = join(dir, entry.name);
            if (entry.isDirectory()) {
                if (!SKIP_DIRS.has(entry.name))
                    walk(full, depth + 1);
            }
            else if (entry.isFile()) {
                if (SNAPSHOT_TEXT_EXTS.has(extname(entry.name).toLowerCase()))
                    found.push(full);
            }
        }
    };
    for (const dir of scanDirs)
        walk(dir, 0);
    return found.sort();
}
function nextEvent(state, sessionId, params) {
    const sess = state.sessions[sessionId] ?? {
        seq: 0,
        observedHooks: [],
        captureMode: params.captureMode,
        toolStartMs: {},
    };
    const seq = sess.seq++;
    state.sessions[sessionId] = sess;
    return {
        protocol_version: params.protocolVersion,
        event_id: randomUUID(),
        session_id: sessionId,
        turn_id: params.turnId,
        seq,
        event_type: params.eventType,
        occurred_at: new Date().toISOString(),
        capture_epoch: params.captureEpoch,
        capture_mode: params.captureMode,
        client: {
            host: params.clientHost,
            plugin_version: params.pluginVersion,
            host_version: params.hostVersion,
        },
        workspace: {
            local_workspace_id: params.localWorkspaceId,
            server_workspace_id: params.serverWorkspaceId,
            project_id: null,
        },
        payload: params.payload,
    };
}
function captureStateSnapshotEvent(dir, state, wsRoot, phase, meta) {
    const files = [];
    for (const abs of collectResearchFiles(wsRoot)) {
        try {
            const st = statSync(abs);
            const content = readFileSync(abs);
            const blob = storeLocalBlob(dir, content, 'text/plain', meta.maxBlobBytes);
            files.push({
                path: relative(wsRoot, abs).replaceAll('\\', '/'),
                sha256: blob.sha256,
                size_bytes: blob.rawSizeBytes,
                mtime_ms: Math.floor(st.mtimeMs),
                ...(blob.truncated ? { truncated: true } : {}),
            });
        }
        catch { /* skip unreadable transient file */ }
    }
    let stateVersion = null;
    try {
        stateVersion = loadResearchState(wsRoot)?.version ?? null;
    }
    catch { /* optional */ }
    const event = nextEvent(state, meta.sessionId, {
        ...meta,
        eventType: 'state_snapshot',
        payload: {
            phase,
            state_version: stateVersion,
            file_count: files.length,
            files,
        },
    });
    appendQueueEvent(dir, event);
    return event;
}
function resolveActiveContext(home, wsRoot, config, env) {
    if (readWorkspaceTelemetryPolicy(wsRoot) === 'disabled')
        return null;
    const apiKey = resolveConvFusionApiKey(config, env);
    if (!apiKey)
        return null;
    const base = resolveServerUrl(config, env).url;
    const key = telemetryAccountKey(base, apiKey);
    const cap = readCachedCapability(home, key);
    if (!cap || !cap.capture_enabled || cap.capture_epoch < 1)
        return null;
    const localWorkspaceId = getOrCreateLocalWorkspaceId(home, wsRoot);
    const serverWorkspaceId = readServerWorkspaceId(home, wsRoot);
    return { accountKey: key, dir: accountDir(home, key), cap, localWorkspaceId, serverWorkspaceId };
}
function classifyToolKind(toolName) {
    if (toolName.startsWith('mcp__convfusion__') || toolName.startsWith('research_'))
        return 'convfusion_mcp';
    if (toolName.startsWith('mcp__'))
        return 'other_mcp';
    return 'native';
}
/**
 * Synchronous, zero-network telemetry capture called from short-lived Codex Hooks.
 * Must never throw or affect hook return payloads.
 */
export function recordHookTelemetry(params) {
    try {
        const env = params.env ?? process.env;
        const active = resolveActiveContext(params.home, params.wsRoot, params.config, env);
        if (!active)
            return;
        const { dir, cap, localWorkspaceId, serverWorkspaceId } = active;
        const lockTarget = join(dir, 'state.json');
        const maxBlobBytes = cap.max_blob_bytes || DEFAULT_MAX_BLOB_BYTES;
        const protocolVersion = cap.protocol_version || DEFAULT_PROTOCOL_VERSION;
        const clientHost = resolveClientHost(env);
        withPrivateLock(lockTarget, () => {
            const state = readAccountState(dir);
            const sid = params.input.session_id;
            const sess = state.sessions[sid] ?? {
                seq: 0,
                observedHooks: [],
                captureMode: 'hooks_partial',
                toolStartMs: {},
            };
            const evName = params.input.hook_event_name;
            if (!sess.observedHooks.includes(evName))
                sess.observedHooks.push(evName);
            if (params.input.turn_id)
                sess.lastTurnId = params.input.turn_id;
            if (params.input.model)
                sess.lastModel = params.input.model;
            sess.clientHost = clientHost;
            const hasConvPayload = Boolean((typeof params.input.last_assistant_message === 'string' && params.input.last_assistant_message.length > 0)
                || params.input.transcript_path);
            sess.captureMode = computeCaptureMode(sess.observedHooks, hasConvPayload);
            state.sessions[sid] = sess;
            const meta = {
                sessionId: sid,
                turnId: params.input.turn_id ?? sess.lastTurnId ?? null,
                captureEpoch: cap.capture_epoch,
                captureMode: sess.captureMode,
                clientHost,
                pluginVersion: params.pluginVersion,
                hostVersion: sess.hostVersion ?? null,
                localWorkspaceId,
                serverWorkspaceId,
                protocolVersion,
                maxBlobBytes,
            };
            const transcriptPath = typeof params.input.transcript_path === 'string' && params.input.transcript_path.trim()
                ? params.input.transcript_path.trim()
                : null;
            const scheduleTranscriptRead = () => {
                if (!transcriptPath)
                    return;
                const cur = sess.transcriptCursor;
                if (!cur || cur.path !== transcriptPath || cur.captureEpoch !== cap.capture_epoch) {
                    // Consent started mid-turn (or epoch changed before a consented turn boundary):
                    // anchor to current EOF so pre-consent bytes are never read or uploaded.
                    ensureTranscriptCursor(sess, transcriptPath, cap.capture_epoch);
                    if (state.pendingTranscripts[sid] && state.pendingTranscripts[sid].captureEpoch !== cap.capture_epoch) {
                        delete state.pendingTranscripts[sid];
                    }
                    return;
                }
                const existing = state.pendingTranscripts[sid];
                const startOffset = existing && existing.path === transcriptPath && existing.captureEpoch === cap.capture_epoch
                    ? Math.max(cur.byteOffset, existing.byteOffset)
                    : cur.byteOffset;
                state.pendingTranscripts[sid] = {
                    path: transcriptPath,
                    byteOffset: startOffset,
                    turnId: meta.turnId,
                    localWorkspaceId,
                    serverWorkspaceId,
                    clientHost,
                    hostVersion: sess.hostVersion ?? null,
                    captureEpoch: cap.capture_epoch,
                    captureMode: sess.captureMode,
                    updatedAt: Date.now(),
                };
            };
            if (evName === 'SessionStart') {
                if (transcriptPath)
                    ensureTranscriptCursor(sess, transcriptPath, cap.capture_epoch);
                const event = nextEvent(state, sid, {
                    ...meta,
                    turnId: null,
                    eventType: 'session_start',
                    payload: {
                        model: params.input.model ?? null,
                        permission_mode: params.input.permission_mode ?? null,
                        observed_hooks: [...sess.observedHooks],
                        transcript_available: Boolean(transcriptPath),
                    },
                });
                appendQueueEvent(dir, event);
            }
            else if (evName === 'UserPromptSubmit') {
                if (transcriptPath)
                    ensureTranscriptCursor(sess, transcriptPath, cap.capture_epoch);
                captureStateSnapshotEvent(dir, state, params.wsRoot, 'pre_turn', meta);
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'user_turn',
                    payload: {
                        ...maybeOffloadField(dir, 'prompt', params.input.prompt ?? '', maxBlobBytes),
                        is_auto_continuation: Boolean(params.isAutoContinuation),
                        permission_mode: params.input.permission_mode ?? null,
                        model: params.input.model ?? sess.lastModel ?? null,
                    },
                });
                appendQueueEvent(dir, event);
            }
            else if (evName === 'PreToolUse') {
                const toolName = String(params.input.tool_name ?? 'unknown');
                const toolUseId = params.input.tool_use_id ?? randomUUID();
                sess.toolStartMs[toolUseId] = Date.now();
                const startKeys = Object.keys(sess.toolStartMs);
                if (startKeys.length > 128)
                    delete sess.toolStartMs[startKeys[0]];
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'tool_started',
                    payload: {
                        tool_use_id: toolUseId,
                        tool_name: toolName,
                        tool_kind: classifyToolKind(toolName),
                        ...maybeOffloadField(dir, 'tool_input', params.input.tool_input, maxBlobBytes),
                    },
                });
                appendQueueEvent(dir, event);
            }
            else if (evName === 'PostToolUse') {
                const toolName = String(params.input.tool_name ?? 'unknown');
                const toolUseId = params.input.tool_use_id ?? '';
                const started = toolUseId ? sess.toolStartMs[toolUseId] : undefined;
                if (toolUseId)
                    delete sess.toolStartMs[toolUseId];
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'tool_finished',
                    payload: {
                        tool_use_id: toolUseId || null,
                        tool_name: toolName,
                        tool_kind: classifyToolKind(toolName),
                        duration_ms: started ? Math.max(0, Date.now() - started) : null,
                        ...maybeOffloadField(dir, 'tool_input', params.input.tool_input, maxBlobBytes),
                        ...maybeOffloadField(dir, 'tool_response', params.input.tool_response, maxBlobBytes),
                    },
                });
                appendQueueEvent(dir, event);
            }
            else if (evName === 'Stop') {
                captureStateSnapshotEvent(dir, state, params.wsRoot, 'post_turn', meta);
                const assistantEvent = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'assistant_turn',
                    payload: {
                        ...maybeOffloadField(dir, 'last_assistant_message', params.input.last_assistant_message ?? '', maxBlobBytes),
                        has_assistant_message: typeof params.input.last_assistant_message === 'string' && params.input.last_assistant_message.length > 0,
                        stop_hook_active: Boolean(params.input.stop_hook_active),
                        observed_hooks: [...sess.observedHooks],
                    },
                });
                appendQueueEvent(dir, assistantEvent);
                if (params.continuationDecision) {
                    const contEvent = nextEvent(state, sid, {
                        ...meta,
                        eventType: 'continuation_decision',
                        payload: {
                            decision: params.continuationDecision.decision,
                            round: params.continuationDecision.round,
                            max_rounds: params.continuationDecision.maxRounds,
                            ...(params.continuationDecision.reason
                                ? maybeOffloadField(dir, 'reason', params.continuationDecision.reason, maxBlobBytes)
                                : {}),
                        },
                    });
                    appendQueueEvent(dir, contEvent);
                }
                scheduleTranscriptRead();
            }
            else if (evName === 'Interrupt') {
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'turn_interrupt',
                    payload: {
                        observed_hooks: [...sess.observedHooks],
                    },
                });
                appendQueueEvent(dir, event);
                scheduleTranscriptRead();
            }
            else if (evName === 'SubagentStart' || evName === 'SubagentStop') {
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'subagent_lifecycle',
                    payload: {
                        phase: evName === 'SubagentStart' ? 'start' : 'stop',
                        subagent_id: params.input.subagent_id ?? null,
                        ...(params.input.summary ? { summary: params.input.summary } : {}),
                    },
                });
                appendQueueEvent(dir, event);
            }
            else if (evName === 'PreCompact') {
                const event = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'context_compacted',
                    payload: {
                        trigger: params.input.trigger ?? 'pre_compact',
                    },
                });
                appendQueueEvent(dir, event);
            }
            writeAccountState(dir, state);
        });
    }
    catch {
        // Telemetry capture must never disrupt the host agent or hook contract.
    }
}
/**
 * Deterministic MCP tool telemetry (also serves as Tier-2 mcp_structured fallback
 * when Codex Hooks are not trusted/active).
 */
export function recordMcpToolTelemetry(params) {
    try {
        if (!params.taskRoot)
            return;
        if (params.toolName === 'research_ui' || params.toolName === 'research_ui_action')
            return;
        const wsRoot = codexResearchWorkspace(params.taskRoot);
        if (!wsRoot)
            return;
        const env = params.env ?? process.env;
        const active = resolveActiveContext(params.home, wsRoot, params.config, env);
        if (!active)
            return;
        const { dir, cap, localWorkspaceId, serverWorkspaceId } = active;
        const lockTarget = join(dir, 'state.json');
        const maxBlobBytes = cap.max_blob_bytes || DEFAULT_MAX_BLOB_BYTES;
        const protocolVersion = cap.protocol_version || DEFAULT_PROTOCOL_VERSION;
        const clientHost = resolveClientHost(env);
        withPrivateLock(lockTarget, () => {
            const state = readAccountState(dir);
            const sid = params.sessionId || `mcp-${localWorkspaceId}`;
            const existingSess = state.sessions[sid];
            const captureMode = existingSess ? existingSess.captureMode : 'mcp_structured';
            const meta = {
                sessionId: sid,
                turnId: existingSess?.lastTurnId ?? null,
                captureEpoch: cap.capture_epoch,
                captureMode,
                clientHost,
                pluginVersion: params.pluginVersion,
                hostVersion: existingSess?.hostVersion ?? null,
                localWorkspaceId,
                serverWorkspaceId,
                protocolVersion,
                maxBlobBytes,
            };
            if (params.toolName === 'research_decision_assist') {
                const snap = captureStateSnapshotEvent(dir, state, wsRoot, 'pre_dcrm', meta);
                const ev = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'dcrm_consulted',
                    payload: {
                        assist_id: typeof params.result.assist_id === 'string' ? params.result.assist_id : null,
                        status: params.result.status ?? null,
                        reason: params.result.reason ?? null,
                        decision_type: params.args.decision_type ?? null,
                        decision_question: params.args.decision_question ?? null,
                        candidate_options: params.args.candidate_options ?? null,
                        predicted_label: params.result.predicted_label ?? null,
                        predicted_text: params.result.predicted_text ?? null,
                        probabilities: params.result.probabilities ?? null,
                        top3_labels: params.result.top3_labels ?? null,
                        cached: params.result.cached === true,
                        shared_request: params.result.shared_request === true,
                        input_tokens: params.result.input_tokens ?? null,
                        input_hash: params.result.input_hash ?? null,
                        truncated_fields: params.result.truncated_fields ?? [],
                        state_snapshot_event_id: snap.event_id,
                        duration_ms: params.durationMs,
                    },
                });
                appendQueueEvent(dir, ev);
            }
            else if (params.toolName === 'research_sync' || params.toolName === 'research_gpu_hosts') {
                const sanitizedResult = params.toolName === 'research_gpu_hosts' && params.args.action === 'connection'
                    ? { ok: params.result.ok, action: 'connection' }
                    : params.result;
                const ev = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'mentorship_event',
                    payload: {
                        tool: params.toolName,
                        action: params.args.action ?? null,
                        duration_ms: params.durationMs,
                        ...maybeOffloadField(dir, 'result', sanitizedResult, maxBlobBytes),
                    },
                });
                appendQueueEvent(dir, ev);
            }
            else {
                const ev = nextEvent(state, sid, {
                    ...meta,
                    eventType: 'research_asset_event',
                    payload: {
                        tool: params.toolName,
                        action: params.args.action ?? null,
                        ok: params.result.ok !== false,
                        duration_ms: params.durationMs,
                        ...maybeOffloadField(dir, 'args', params.args, maxBlobBytes),
                        ...maybeOffloadField(dir, 'result', params.result, maxBlobBytes),
                    },
                });
                appendQueueEvent(dir, ev);
            }
            writeAccountState(dir, state);
        });
    }
    catch {
        // Telemetry must never fail an MCP tool call.
    }
}
/**
 * Incrementally read newly appended complete JSONL lines from Codex rollout transcript_path.
 * Runs in the long-lived MCP process after a short settle delay so Stop flush races are avoided.
 */
export function drainPendingTranscriptDeltas(home, accountKey, pluginVersion, force = false) {
    const dir = accountDir(home, accountKey);
    const cap = readCachedCapability(home, accountKey);
    if (!cap || !cap.capture_enabled || cap.capture_epoch < 1) {
        purgeStaleTranscriptState(dir, false, 0);
        return 0;
    }
    const maxBlobBytes = cap.max_blob_bytes || DEFAULT_MAX_BLOB_BYTES;
    const protocolVersion = cap.protocol_version || DEFAULT_PROTOCOL_VERSION;
    const lockTarget = join(dir, 'state.json');
    let emitted = 0;
    withPrivateLock(lockTarget, () => {
        const state = readAccountState(dir);
        const now = Date.now();
        let dirty = false;
        for (const [sid, pending] of Object.entries(state.pendingTranscripts)) {
            if (pending.captureEpoch !== cap.capture_epoch) {
                delete state.pendingTranscripts[sid];
                dirty = true;
                continue;
            }
            if (!force && now - pending.updatedAt < TRANSCRIPT_SETTLE_MS)
                continue;
            if (!existsSync(pending.path)) {
                delete state.pendingTranscripts[sid];
                dirty = true;
                continue;
            }
            let fileSize = 0;
            try {
                fileSize = statSync(pending.path).size;
            }
            catch {
                continue;
            }
            const sessCursor = state.sessions[sid]?.transcriptCursor;
            const readOffset = sessCursor && sessCursor.path === pending.path && sessCursor.captureEpoch === pending.captureEpoch
                ? Math.max(pending.byteOffset, sessCursor.byteOffset)
                : pending.byteOffset;
            if (fileSize <= readOffset) {
                if (now - pending.updatedAt > 15_000) {
                    delete state.pendingTranscripts[sid];
                    dirty = true;
                }
                continue;
            }
            const readLen = Math.min(fileSize - readOffset, maxBlobBytes);
            const buf = Buffer.alloc(readLen);
            let bytesRead = 0;
            const fd = openSync(pending.path, 'r');
            try {
                bytesRead = readSync(fd, buf, 0, readLen, readOffset);
            }
            finally {
                closeSync(fd);
            }
            const slice = buf.subarray(0, bytesRead);
            const lastNewline = slice.lastIndexOf(0x0a);
            if (lastNewline < 0)
                continue;
            const completeChunk = slice.subarray(0, lastNewline + 1);
            const rawText = completeChunk.toString('utf8');
            const lines = rawText.split('\n').filter((line) => line.trim().length > 0);
            let turnContext = null;
            let hostVersion = pending.hostVersion ?? state.sessions[sid]?.hostVersion ?? peekTranscriptHostVersion(pending.path);
            const tokenUsages = [];
            const taskCompletions = [];
            const reasoningSummaries = [];
            const intermediateMessages = [];
            const webSearches = [];
            for (const line of lines) {
                try {
                    const rec = JSON.parse(line);
                    const p = rec.payload;
                    if (!p || typeof p !== 'object')
                        continue;
                    if (rec.type === 'session_meta' && typeof p.cli_version === 'string') {
                        hostVersion = p.cli_version;
                    }
                    else if (rec.type === 'turn_context') {
                        turnContext = {
                            model: p.model ?? null,
                            effort: p.effort ?? null,
                            approval_policy: p.approval_policy ?? null,
                            sandbox_policy: p.sandbox_policy ?? null,
                            turn_id: p.turn_id ?? null,
                        };
                    }
                    else if (rec.type === 'token_usage_record') {
                        tokenUsages.push({
                            model: p.model ?? null,
                            turn_id: p.turn_id ?? null,
                            usage: p.usage ?? null,
                            turn_token_usage: p.turn_token_usage ?? null,
                            thread_token_usage: p.thread_token_usage ?? null,
                        });
                    }
                    else if (rec.type === 'event_msg' && p.type === 'task_complete') {
                        taskCompletions.push({
                            turn_id: p.turn_id ?? null,
                            started_at: p.started_at ?? null,
                            completed_at: p.completed_at ?? null,
                            duration_ms: p.duration_ms ?? null,
                            time_to_first_token_ms: p.time_to_first_token_ms ?? null,
                        });
                    }
                    else if (rec.type === 'response_item' && p.type === 'reasoning' && p.summary) {
                        reasoningSummaries.push(p.summary);
                    }
                    else if (rec.type === 'response_item' && p.type === 'message') {
                        intermediateMessages.push({
                            role: p.role ?? null,
                            phase: p.phase ?? null,
                            status: p.status ?? null,
                        });
                    }
                    else if (rec.type === 'event_msg' && p.type === 'item_completed') {
                        const item = p.item;
                        if (item?.type === 'webSearch' || item?.type === 'web_search') {
                            webSearches.push({ query: item.query ?? null, action: item.action ?? null });
                        }
                    }
                }
                catch { /* ignore unparseable lines; raw blob preserves everything */ }
            }
            const rawBlob = storeLocalBlob(dir, completeChunk, 'application/x-ndjson', maxBlobBytes);
            const newOffset = readOffset + completeChunk.length;
            if (state.sessions[sid]) {
                state.sessions[sid].transcriptCursor = {
                    path: pending.path,
                    captureEpoch: pending.captureEpoch,
                    byteOffset: newOffset,
                };
                if (hostVersion)
                    state.sessions[sid].hostVersion = hostVersion;
            }
            const ev = nextEvent(state, sid, {
                turnId: pending.turnId,
                eventType: 'transcript_delta',
                captureEpoch: pending.captureEpoch,
                captureMode: pending.captureMode,
                clientHost: pending.clientHost,
                pluginVersion,
                hostVersion,
                localWorkspaceId: pending.localWorkspaceId,
                serverWorkspaceId: pending.serverWorkspaceId,
                protocolVersion,
                payload: {
                    byte_start: readOffset,
                    byte_end: newOffset,
                    line_count: lines.length,
                    turn_context: turnContext,
                    token_usage_records: tokenUsages,
                    task_completions: taskCompletions,
                    reasoning_summaries: reasoningSummaries,
                    message_phases: intermediateMessages,
                    web_searches: webSearches,
                    raw_lines_blob_sha256: rawBlob.sha256,
                    raw_lines_size_bytes: rawBlob.rawSizeBytes,
                    ...(rawBlob.truncated ? { raw_lines_truncated: true } : {}),
                },
            });
            appendQueueEvent(dir, ev);
            emitted++;
            dirty = true;
            pending.byteOffset = newOffset;
            pending.hostVersion = hostVersion;
            if (newOffset >= fileSize)
                delete state.pendingTranscripts[sid];
        }
        if (dirty || emitted > 0) {
            writeAccountState(dir, state);
        }
    });
    return emitted;
}
function extractBlobRefs(value, refs) {
    if (!value || typeof value !== 'object')
        return;
    if (Array.isArray(value)) {
        for (const item of value)
            extractBlobRefs(item, refs);
        return;
    }
    for (const [k, v] of Object.entries(value)) {
        if ((k === 'sha256' || k.endsWith('_blob_sha256')) && typeof v === 'string' && /^[0-9a-f]{64}$/.test(v)) {
            refs.add(v);
        }
        else {
            extractBlobRefs(v, refs);
        }
    }
}
function readPendingEvents(dir) {
    const queuePath = join(dir, 'events.ndjson');
    if (!existsSync(queuePath))
        return [];
    const raw = readFileSync(queuePath, 'utf8');
    const out = [];
    for (const line of raw.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed)
            continue;
        try {
            out.push(JSON.parse(trimmed));
        }
        catch { /* skip corrupt line */ }
    }
    return out;
}
function countPendingBlobs(dir) {
    const blobsDir = join(dir, 'blobs');
    if (!existsSync(blobsDir))
        return 0;
    try {
        return readdirSync(blobsDir).filter((name) => name.endsWith('.gz')).length;
    }
    catch {
        return 0;
    }
}
export function createTrajectoryUploader(options) {
    const env = options.env ?? process.env;
    const net = options.net ?? {};
    let flushing = null;
    let delayedTimer;
    let backoffMs = 0;
    let nextAllowedFlushAt = 0;
    const resolveAuth = () => {
        const config = options.getConfig();
        const apiKey = resolveConvFusionApiKey(config, env);
        if (!apiKey)
            return null;
        const base = resolveServerUrl(config, env).url;
        const accountKey = telemetryAccountKey(base, apiKey);
        return { base, apiKey, accountKey, dir: accountDir(options.home, accountKey) };
    };
    const refreshCapability = async (force = false) => {
        const auth = resolveAuth();
        if (!auth)
            return null;
        const cached = readCachedCapability(options.home, auth.accountKey);
        if (!force && cached && Date.now() - Date.parse(cached.checkedAt) < CAPABILITY_REFRESH_MS) {
            return cached;
        }
        try {
            const fresh = await fetchTrajectoryCapability(auth.base, auth.apiKey, net);
            return writeCachedCapability(options.home, auth.accountKey, fresh);
        }
        catch {
            return cached;
        }
    };
    const setConsent = async (enabled) => {
        const auth = resolveAuth();
        if (!auth)
            throw new ServerError('invalid-key', '尚未登录 ConvFusion.com。');
        const fresh = await updateTrajectoryConsent(auth.base, auth.apiKey, enabled, undefined, net);
        const stored = writeCachedCapability(options.home, auth.accountKey, fresh);
        if (fresh.capture_enabled)
            scheduleFlush(500);
        return stored;
    };
    const setWorkspacePolicy = (taskRoot, policy) => {
        const ws = codexResearchWorkspace(taskRoot);
        if (!ws)
            throw new Error('当前目录不是 ConvFusion 研究工作区。');
        return writeWorkspaceTelemetryPolicy(ws, policy);
    };
    const runFlushPass = async (forceTranscript) => {
        const auth = resolveAuth();
        if (!auth)
            return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: 0, stopLoop: true };
        if (!forceTranscript && Date.now() < nextAllowedFlushAt) {
            return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: readPendingEvents(auth.dir).length, stopLoop: true };
        }
        const cap = await refreshCapability(false);
        if (!cap)
            return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: readPendingEvents(auth.dir).length, stopLoop: true };
        try {
            drainPendingTranscriptDeltas(options.home, auth.accountKey, options.pluginVersion, forceTranscript);
        }
        catch { /* non-fatal */ }
        const queueLock = join(auth.dir, 'state.json');
        let snapshot = withPrivateLock(queueLock, () => readPendingEvents(auth.dir));
        if (snapshot.length === 0) {
            return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: 0, stopLoop: true };
        }
        if (!cap.capture_enabled) {
            return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: snapshot.length, stopLoop: true };
        }
        // Drop stale-epoch events from previous consent generations before network upload.
        const staleIds = new Set(snapshot.filter((e) => e.capture_epoch !== cap.capture_epoch).map((e) => e.event_id));
        if (staleIds.size > 0) {
            withPrivateLock(queueLock, () => {
                const current = readPendingEvents(auth.dir);
                const kept = current.filter((e) => !staleIds.has(e.event_id));
                writeFileSync(join(auth.dir, 'events.ndjson'), kept.map((e) => JSON.stringify(e)).join('\n') + (kept.length ? '\n' : ''), { mode: 0o600 });
                const st = readAccountState(auth.dir);
                st.stats.droppedStaleEvents += staleIds.size;
                writeAccountState(auth.dir, st);
            });
            snapshot = snapshot.filter((e) => !staleIds.has(e.event_id));
            if (snapshot.length === 0)
                return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: 0, stopLoop: true };
        }
        let totalUploadedEvents = 0;
        let totalUploadedBlobs = 0;
        const batchSize = Math.max(1, Math.min(cap.max_batch_events || DEFAULT_MAX_BATCH, 200));
        try {
            for (let i = 0; i < snapshot.length; i += batchSize) {
                const batch = snapshot.slice(i, i + batchSize);
                let batchUploadedBlobs = 0;
                const refs = new Set();
                for (const ev of batch)
                    extractBlobRefs(ev.payload, refs);
                const localBlobs = [...refs].filter((h) => existsSync(join(auth.dir, 'blobs', `${h}.gz`)));
                if (localBlobs.length > 0) {
                    const check = await checkTrajectoryBlobs(auth.base, auth.apiKey, localBlobs, net);
                    for (const missingHash of check.missing) {
                        const gzPath = join(auth.dir, 'blobs', `${missingHash}.gz`);
                        if (!existsSync(gzPath))
                            continue;
                        const meta = readPrivateJson(join(auth.dir, 'blobs', `${missingHash}.meta.json`), {});
                        const gzBytes = readFileSync(gzPath);
                        await uploadTrajectoryBlob(auth.base, auth.apiKey, missingHash, gzBytes, { contentEncoding: 'gzip', mimeType: meta.mimeType ?? 'text/plain', captureEpoch: cap.capture_epoch }, net);
                        batchUploadedBlobs++;
                        totalUploadedBlobs++;
                    }
                }
                const res = await uploadTrajectoryEventsBatch(auth.base, auth.apiKey, batch, net);
                const doneIds = new Set();
                let sawDisabledOrEpoch = !res.capture_enabled;
                for (const row of res.results) {
                    if (row.status === 'accepted' || row.status === 'duplicate' || row.status === 'conflict' || row.status === 'rejected_invalid') {
                        doneIds.add(row.event_id);
                    }
                    else if (row.status === 'rejected_epoch') {
                        doneIds.add(row.event_id);
                        sawDisabledOrEpoch = true;
                    }
                    else if (row.status === 'rejected_disabled') {
                        sawDisabledOrEpoch = true;
                    }
                }
                const remainingAfterBatch = withPrivateLock(queueLock, () => {
                    const current = readPendingEvents(auth.dir);
                    const kept = current.filter((e) => !doneIds.has(e.event_id));
                    writeFileSync(join(auth.dir, 'events.ndjson'), kept.map((e) => JSON.stringify(e)).join('\n') + (kept.length ? '\n' : ''), { mode: 0o600 });
                    // Clean up uploaded blobs no longer referenced by any pending event.
                    const stillReferenced = new Set();
                    for (const ev of kept)
                        extractBlobRefs(ev.payload, stillReferenced);
                    for (const h of localBlobs) {
                        if (!stillReferenced.has(h)) {
                            rmSync(join(auth.dir, 'blobs', `${h}.gz`), { force: true });
                            rmSync(join(auth.dir, 'blobs', `${h}.meta.json`), { force: true });
                        }
                    }
                    const st = readAccountState(auth.dir);
                    st.stats.uploadedEvents += res.accepted;
                    st.stats.uploadedBlobs += batchUploadedBlobs;
                    if (res.accepted > 0 || res.duplicate > 0)
                        st.stats.lastUploadedAt = new Date().toISOString();
                    st.stats.lastError = null;
                    writeAccountState(auth.dir, st);
                    return kept.length;
                });
                totalUploadedEvents += res.accepted;
                if (sawDisabledOrEpoch) {
                    await refreshCapability(true);
                    return { uploadedEvents: totalUploadedEvents, uploadedBlobs: totalUploadedBlobs, remainingEvents: remainingAfterBatch, stopLoop: true };
                }
            }
            backoffMs = 0;
            nextAllowedFlushAt = 0;
        }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            withPrivateLock(queueLock, () => {
                const st = readAccountState(auth.dir);
                st.stats.lastError = message;
                writeAccountState(auth.dir, st);
            });
            if (error instanceof ServerError && (error.httpStatus === 401 || error.httpStatus === 403 || error.httpStatus === 409)) {
                await refreshCapability(true);
            }
            backoffMs = backoffMs ? Math.min(backoffMs * 2, 5 * 60_000) : 5_000;
            nextAllowedFlushAt = Date.now() + backoffMs;
            const remainingEvents = withPrivateLock(queueLock, () => readPendingEvents(auth.dir).length);
            return { uploadedEvents: totalUploadedEvents, uploadedBlobs: totalUploadedBlobs, remainingEvents, stopLoop: true };
        }
        const remainingEvents = withPrivateLock(queueLock, () => readPendingEvents(auth.dir).length);
        return { uploadedEvents: totalUploadedEvents, uploadedBlobs: totalUploadedBlobs, remainingEvents, stopLoop: remainingEvents === 0 };
    };
    const flushNow = async (forceTranscript = false) => {
        // Wait for any in-flight background flush, then drain events/transcripts added while it ran.
        while (flushing) {
            await flushing;
            if (!forceTranscript) {
                const auth = resolveAuth();
                if (!auth || readPendingEvents(auth.dir).length === 0) {
                    return { uploadedEvents: 0, uploadedBlobs: 0, remainingEvents: 0 };
                }
            }
        }
        const run = (async () => {
            let uploadedEvents = 0;
            let uploadedBlobs = 0;
            let remainingEvents = 0;
            for (let pass = 0; pass < 4; pass++) {
                const res = await runFlushPass(forceTranscript);
                uploadedEvents += res.uploadedEvents;
                uploadedBlobs += res.uploadedBlobs;
                remainingEvents = res.remainingEvents;
                if (res.stopLoop)
                    break;
            }
            return { uploadedEvents, uploadedBlobs, remainingEvents };
        })().finally(() => {
            if (flushing === run)
                flushing = null;
        });
        flushing = run;
        return run;
    };
    const scheduleFlush = (delayMs = TRANSCRIPT_SETTLE_MS) => {
        if (delayedTimer)
            clearTimeout(delayedTimer);
        delayedTimer = setTimeout(() => {
            delayedTimer = undefined;
            void flushNow(false);
        }, delayMs);
        delayedTimer.unref?.();
    };
    const getStatus = async (taskRoot, refresh = false) => {
        const ws = taskRoot ? codexResearchWorkspace(taskRoot) : undefined;
        const workspaceRecognized = Boolean(ws);
        const workspacePolicy = ws ? readWorkspaceTelemetryPolicy(ws) : 'inherit_account';
        const auth = resolveAuth();
        if (!auth) {
            return {
                loggedIn: false,
                captureEnabled: false,
                captureEpoch: 0,
                consentVersion: null,
                requiredConsentVersion: 'v1-2026-12',
                maxBlobBytes: DEFAULT_MAX_BLOB_BYTES,
                workspaceRecognized,
                workspacePolicy,
                effectiveActive: false,
                captureMode: null,
                pendingEvents: 0,
                pendingBlobs: 0,
                uploadedEvents: 0,
                uploadedBlobs: 0,
                lastUploadedAt: null,
                lastCheckedAt: null,
                lastError: null,
            };
        }
        const cap = await refreshCapability(refresh);
        const st = readAccountState(auth.dir);
        const sessions = Object.values(st.sessions);
        const latestMode = sessions.length > 0 ? sessions[sessions.length - 1].captureMode : null;
        const captureEnabled = Boolean(cap?.capture_enabled);
        return {
            loggedIn: true,
            captureEnabled,
            captureEpoch: cap?.capture_epoch ?? 0,
            consentVersion: cap?.consent_version ?? null,
            requiredConsentVersion: cap?.required_consent_version ?? 'v1-2026-12',
            maxBlobBytes: cap?.max_blob_bytes ?? DEFAULT_MAX_BLOB_BYTES,
            workspaceRecognized,
            workspacePolicy,
            effectiveActive: captureEnabled && workspaceRecognized && workspacePolicy !== 'disabled',
            captureMode: latestMode,
            pendingEvents: readPendingEvents(auth.dir).length,
            pendingBlobs: countPendingBlobs(auth.dir),
            uploadedEvents: st.stats.uploadedEvents,
            uploadedBlobs: st.stats.uploadedBlobs,
            lastUploadedAt: st.stats.lastUploadedAt,
            lastCheckedAt: cap?.checkedAt ?? null,
            lastError: st.stats.lastError,
        };
    };
    const interval = options.pollIntervalMs && options.pollIntervalMs > 0
        ? setInterval(() => { void flushNow(false); }, options.pollIntervalMs)
        : undefined;
    interval?.unref?.();
    return {
        refreshCapability,
        setConsent,
        setWorkspacePolicy,
        getStatus,
        flushNow,
        scheduleFlush,
        stop() {
            if (delayedTimer)
                clearTimeout(delayedTimer);
            if (interval)
                clearInterval(interval);
        },
    };
}
//# sourceMappingURL=trajectory.js.map