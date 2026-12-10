import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeWorkspaceId } from './work-identity.js';
const KEY_SEP = '\u0000';
export function occupantMatches(record, workId, fingerprint) {
    if (record.workId && record.workId !== workId)
        return false;
    if (record.rootFingerprint && fingerprint && record.rootFingerprint !== fingerprint)
        return false;
    return true;
}
export function publishedStoreKey(scopeKey, direction) {
    return `${scopeKey}${KEY_SEP}${direction}`;
}
export function parsePublishedStoreKey(key) {
    const at = key.indexOf(KEY_SEP);
    if (at < 0)
        return { researchRoot: key, direction: 'SEEK_MENTOR' };
    return {
        researchRoot: key.slice(0, at),
        direction: key.slice(at + KEY_SEP.length) === 'SEEK_STUDENT' ? 'SEEK_STUDENT' : 'SEEK_MENTOR',
    };
}
function isRecord(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function parseRecord(raw) {
    if (!isRecord(raw))
        return undefined;
    const projectId = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
    const serverUrl = typeof raw.serverUrl === 'string' ? raw.serverUrl.trim() : '';
    const accountId = typeof raw.accountId === 'string' ? raw.accountId.trim() : '';
    const version = typeof raw.version === 'number' && Number.isFinite(raw.version) ? raw.version : 0;
    const workId = normalizeWorkspaceId(raw.workId);
    if (!projectId || !serverUrl)
        return undefined;
    return {
        direction: raw.direction === 'SEEK_STUDENT' ? 'SEEK_STUDENT' : 'SEEK_MENTOR',
        ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim() } : {}),
        ...(typeof raw.askingFee === 'number' && Number.isInteger(raw.askingFee) && raw.askingFee >= 1
            ? { askingFee: raw.askingFee }
            : {}),
        projectId,
        ...(workId ? { workId } : {}),
        ...(typeof raw.rootFingerprint === 'string' && raw.rootFingerprint ? { rootFingerprint: raw.rootFingerprint } : {}),
        serverUrl,
        accountId,
        version,
        ...(typeof raw.contentHash === 'string' && raw.contentHash ? { contentHash: raw.contentHash } : {}),
        ...(isRecord(raw.files)
            ? {
                files: Object.fromEntries(Object.entries(raw.files).filter((e) => typeof e[1] === 'string')),
            }
            : {}),
        ...(Array.isArray(raw.selection)
            ? { selection: raw.selection.filter((x) => typeof x === 'string') }
            : {}),
        publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : '',
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        ...(typeof raw.serverVisibility === 'string' && raw.serverVisibility
            ? { serverVisibility: raw.serverVisibility }
            : {}),
        ...(typeof raw.checkedAt === 'string' && raw.checkedAt ? { checkedAt: raw.checkedAt } : {}),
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
    for (const [key, value] of Object.entries(data)) {
        const record = parseRecord(value);
        if (record)
            out[publishedStoreKey(parsePublishedStoreKey(key).researchRoot, record.direction)] = record;
    }
    return out;
}
export function createFilePublishedStore(resolvePath, scope = {}) {
    const load = () => {
        const path = resolvePath();
        try {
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
        const tmp = `${path}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8');
        renameSync(tmp, path);
    };
    return {
        ...scopedOps(load, save, scope),
        all: () => load(),
        get path() {
            return resolvePath();
        },
    };
}
function scopedOps(load, save, scope = {}) {
    const idOf = (root) => scope.workIdOf?.(root) ?? null;
    const keyOf = (root, direction) => publishedStoreKey(idOf(root) ?? root, direction);
    return {
        get: (root, direction = 'SEEK_MENTOR') => {
            const table = load();
            const id = idOf(root);
            const fingerprint = scope.fingerprintOf?.(root) ?? null;
            if (id) {
                const hit = table[publishedStoreKey(id, direction)];
                if (hit && occupantMatches(hit, id, fingerprint))
                    return hit;
            }
            const legacy = table[publishedStoreKey(root, direction)];
            return legacy && occupantMatches(legacy, id, fingerprint) ? legacy : undefined;
        },
        set: (root, record) => {
            const table = load();
            const id = idOf(root);
            const fingerprint = scope.fingerprintOf?.(root) ?? null;
            const key = keyOf(root, record.direction);
            table[key] = {
                ...record,
                ...(id ? { workId: id } : {}),
                ...(fingerprint ? { rootFingerprint: fingerprint } : {}),
            };
            const legacyKey = publishedStoreKey(root, record.direction);
            if (legacyKey !== key)
                delete table[legacyKey];
            save(table);
        },
        remove: (root, direction = 'SEEK_MENTOR') => {
            const table = load();
            const id = idOf(root);
            const keys = [publishedStoreKey(root, direction)];
            if (id)
                keys.push(publishedStoreKey(id, direction));
            let hit = false;
            for (const k of keys) {
                if (k in table) {
                    delete table[k];
                    hit = true;
                }
            }
            if (hit)
                save(table);
        },
        updateByProject: (projectId, patch) => {
            const table = load();
            let hit = false;
            for (const [key, record] of Object.entries(table)) {
                if (record.projectId !== projectId)
                    continue;
                table[key] = { ...record, ...patch };
                hit = true;
            }
            if (hit)
                save(table);
            return hit;
        },
    };
}
export function createMemoryPublishedStore(seed = {}, scope = {}) {
    const table = {};
    for (const [key, record] of Object.entries(seed)) {
        const parsed = parsePublishedStoreKey(key);
        const direction = record.direction ?? parsed.direction;
        table[publishedStoreKey(parsed.researchRoot, direction)] = { ...record, direction };
    }
    return {
        ...scopedOps(() => table, () => undefined, scope),
        all: () => ({ ...table }),
        path: '(memory)',
    };
}
//# sourceMappingURL=published-store.js.map