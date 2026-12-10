import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
export const WORK_META_DIR = '.convfusion';
export const WORK_MARKER_REL = `${WORK_META_DIR}/work.json`;
export function isWorkspaceId(value) {
    return typeof value === 'string' && /^ws_[0-9a-f]{16,}$/i.test(value.trim());
}
export function researchRootFingerprint(researchRoot) {
    try {
        const text = readFileSync(join(researchRoot, 'project.md'), 'utf8');
        const m = /^created_at:[ \t]*(.+)$/m.exec(text);
        const value = m?.[1]?.trim();
        return value ? value : null;
    }
    catch {
        return null;
    }
}
export function researchDirectoryIdentity(researchRoot) {
    try {
        const stat = statSync(researchRoot, { bigint: true });
        return stat.isDirectory() ? `${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : null;
    }
    catch {
        return null;
    }
}
export function normalizeWorkspaceId(value) {
    if (!isWorkspaceId(value))
        return null;
    return value.trim().toLowerCase();
}
function isRecord(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function asRole(v) {
    return v === 'owner' ? 'owner' : 'mentor';
}
export function workMarkerPath(researchRoot) {
    return join(researchRoot, WORK_META_DIR, 'work.json');
}
export function readWorkMarker(researchRoot) {
    let raw;
    try {
        const path = workMarkerPath(researchRoot);
        if (!existsSync(path))
            return undefined;
        raw = JSON.parse(readFileSync(path, 'utf8'));
    }
    catch {
        return undefined;
    }
    if (!isRecord(raw))
        return undefined;
    const id = normalizeWorkspaceId(raw.workspace_id ?? raw.workspaceId);
    if (!id)
        return undefined;
    const pick = (a, b) => {
        const v = typeof a === 'string' && a.trim() ? a.trim() : typeof b === 'string' && b.trim() ? b.trim() : '';
        return v || undefined;
    };
    return {
        workspaceId: id,
        ...(pick(raw.root_fingerprint, raw.rootFingerprint) ? { rootFingerprint: pick(raw.root_fingerprint, raw.rootFingerprint) } : {}),
        ...(pick(raw.project_id, raw.projectId) ? { projectId: pick(raw.project_id, raw.projectId) } : {}),
        ...(pick(raw.server_url, raw.serverUrl) ? { serverUrl: pick(raw.server_url, raw.serverUrl) } : {}),
        ...(typeof raw.role === 'string' && raw.role.trim() ? { role: asRole(raw.role) } : {}),
        ...(pick(raw.synced_at, raw.updatedAt) ? { syncedAt: pick(raw.synced_at, raw.updatedAt) } : {}),
    };
}
export function writeWorkMarker(researchRoot, identity) {
    try {
        const path = workMarkerPath(researchRoot);
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.tmp-${process.pid.toString(36)}`;
        writeFileSync(tmp, markerJson(identity), 'utf8');
        renameSync(tmp, path);
        return true;
    }
    catch {
        return false;
    }
}
export function markerJson(identity) {
    const payload = { workspace_id: identity.workspaceId };
    if (identity.projectId)
        payload.project_id = identity.projectId;
    if (identity.serverUrl)
        payload.server_url = identity.serverUrl;
    if (identity.role)
        payload.role = identity.role;
    if (identity.rootFingerprint)
        payload.root_fingerprint = identity.rootFingerprint;
    payload.synced_at = identity.updatedAt || new Date().toISOString();
    return `${JSON.stringify(payload, null, 2)}\n`;
}
function parseIdentity(raw) {
    if (!isRecord(raw))
        return undefined;
    const workspaceId = normalizeWorkspaceId(raw.workspaceId ?? raw.workspace_id);
    if (!workspaceId)
        return undefined;
    return {
        workspaceId,
        projectId: typeof raw.projectId === 'string' ? raw.projectId.trim() : '',
        serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl.trim() : '',
        accountId: typeof raw.accountId === 'string' ? raw.accountId.trim() : '',
        role: asRole(raw.role),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        ...(typeof raw.rootFingerprint === 'string' && raw.rootFingerprint ? { rootFingerprint: raw.rootFingerprint } : {}),
        ...(typeof raw.directoryIdentity === 'string' && raw.directoryIdentity ? { directoryIdentity: raw.directoryIdentity } : {}),
    };
}
function parseTable(text) {
    let data;
    try {
        data = JSON.parse(text);
    }
    catch {
        return {};
    }
    if (!isRecord(data))
        return {};
    const out = {};
    for (const [root, value] of Object.entries(data)) {
        const record = parseIdentity(value);
        if (record)
            out[root] = record;
    }
    return out;
}
export function createFileWorkIdentityStore(resolvePath) {
    const load = () => {
        try {
            const path = resolvePath();
            if (!existsSync(path))
                return {};
            return parseTable(readFileSync(path, 'utf8'));
        }
        catch {
            return {};
        }
    };
    const save = (table) => {
        const path = resolvePath();
        mkdirSync(dirname(path), { recursive: true });
        const tmp = `${path}.tmp-${process.pid.toString(36)}`;
        writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8');
        renameSync(tmp, path);
    };
    return {
        get: (researchRoot) => load()[researchRoot],
        set: (researchRoot, record) => {
            const table = load();
            const directoryIdentity = researchDirectoryIdentity(researchRoot);
            table[researchRoot] = { ...record, directoryIdentity: directoryIdentity ?? undefined };
            save(table);
        },
        remove: (researchRoot) => {
            const table = load();
            if (!(researchRoot in table))
                return;
            delete table[researchRoot];
            save(table);
        },
        all: () => load(),
        get path() {
            return resolvePath();
        },
    };
}
export function createMemoryWorkIdentityStore(seed = {}) {
    let table = { ...seed };
    return {
        get: (root) => table[root],
        set: (root, record) => {
            table[root] = { ...record, directoryIdentity: researchDirectoryIdentity(root) ?? undefined };
        },
        remove: (root) => {
            delete table[root];
        },
        all: () => ({ ...table }),
        path: '(memory)',
    };
}
export function readLocalIdentity(researchRoot, store, { requireVerifiedMarker = false } = {}) {
    const marker = readWorkMarker(researchRoot);
    const fingerprint = researchRootFingerprint(researchRoot);
    const entry = store?.get(researchRoot);
    if (marker?.rootFingerprint && fingerprint && marker.rootFingerprint !== fingerprint) {
        return { workspaceId: null, source: 'marker', conflict: true };
    }
    const registryFingerprintMatches = entry?.rootFingerprint
        ? entry.rootFingerprint === fingerprint
        : requireVerifiedMarker && fingerprint === null;
    const registryTrusted = Boolean(registryFingerprintMatches && entry?.directoryIdentity &&
        entry.directoryIdentity === researchDirectoryIdentity(researchRoot));
    const registry = registryTrusted ? normalizeWorkspaceId(entry?.workspaceId) : null;
    if (marker && registry) {
        if (marker.workspaceId === registry) {
            return { workspaceId: marker.workspaceId, source: 'both', conflict: false };
        }
        return { workspaceId: null, source: 'both', conflict: true };
    }
    if (marker) {
        if (requireVerifiedMarker && (!fingerprint || marker.rootFingerprint !== fingerprint)) {
            return { workspaceId: null, source: 'marker', conflict: true };
        }
        return { workspaceId: marker.workspaceId, source: 'marker', conflict: false };
    }
    if (registry)
        return { workspaceId: registry, source: 'registry', conflict: false };
    return { workspaceId: null, source: null, conflict: false };
}
export function judgeWorkspace(input) {
    if (!input.exists)
        return 'missing';
    if (!input.hasResearch)
        return 'new';
    const remote = normalizeWorkspaceId(input.remoteWorkspaceId);
    const local = normalizeWorkspaceId(input.localWorkspaceId);
    if (!remote)
        return 'unverifiable';
    if (!local)
        return 'unknown';
    return local === remote ? 'same' : 'other';
}
export function isDirectlySelectable(status) {
    return status === 'new' || status === 'same' || status === 'unverifiable' || status === 'missing';
}
export function makeWorkIdentity(input) {
    return {
        workspaceId: normalizeWorkspaceId(input.workspaceId) ?? input.workspaceId,
        projectId: input.projectId,
        serverUrl: input.serverUrl,
        accountId: input.accountId,
        role: input.role,
        updatedAt: input.updatedAt || new Date().toISOString(),
        ...(input.rootFingerprint ? { rootFingerprint: input.rootFingerprint } : {}),
    };
}
//# sourceMappingURL=work-identity.js.map