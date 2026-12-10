import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
export function syncWatermarkKey(serverUrl, projectId, side = 'owner') {
    return `${serverUrl.trim()}|${projectId.trim()}|${side}`;
}
/** 无侧别的旧水位归入 owner，当时只有 owner 侧可下载。 */
export function parseSyncWatermarkKey(key) {
    const parts = key.split('|');
    const side = parts.length >= 3 && parts[parts.length - 1] === 'mentor' ? 'mentor' : 'owner';
    return {
        serverUrl: parts[0] ?? '',
        projectId: parts.length >= 3 ? parts.slice(1, -1).join('|') : (parts[1] ?? ''),
        side,
    };
}
function isRecord(v) {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function parseRecord(raw) {
    if (!isRecord(raw))
        return undefined;
    const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.trim() : '';
    if (!updatedAt)
        return undefined;
    const fileCount = typeof raw.fileCount === 'number' && Number.isFinite(raw.fileCount) && raw.fileCount >= 0
        ? Math.trunc(raw.fileCount)
        : raw.fileCount === null
            ? null
            : undefined;
    if (fileCount === undefined)
        return undefined;
    return {
        updatedAt,
        fileCount,
        downloadedAt: typeof raw.downloadedAt === 'string' ? raw.downloadedAt : '',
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
        if (record) {
            const { serverUrl, projectId, side } = parseSyncWatermarkKey(key);
            out[syncWatermarkKey(serverUrl, projectId, side)] = record;
        }
    }
    return out;
}
export function createFileSyncWatermarkStore(resolvePath) {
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
        const tmp = `${path}.tmp`;
        writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8');
        renameSync(tmp, path);
    };
    return {
        get: (serverUrl, projectId, side = 'owner') => load()[syncWatermarkKey(serverUrl, projectId, side)],
        set: (serverUrl, projectId, side, watermark) => {
            const table = load();
            table[syncWatermarkKey(serverUrl, projectId, side)] = watermark;
            save(table);
        },
        all: () => load(),
        get path() {
            return resolvePath();
        },
    };
}
export function createMemorySyncWatermarkStore(seed = {}) {
    const table = {};
    for (const [key, watermark] of Object.entries(seed)) {
        const { serverUrl, projectId, side } = parseSyncWatermarkKey(key);
        table[syncWatermarkKey(serverUrl, projectId, side)] = watermark;
    }
    return {
        get: (serverUrl, projectId, side = 'owner') => table[syncWatermarkKey(serverUrl, projectId, side)],
        set: (serverUrl, projectId, side, watermark) => {
            table[syncWatermarkKey(serverUrl, projectId, side)] = watermark;
        },
        all: () => ({ ...table }),
        path: '(memory)',
    };
}
/** 本地水位和服务端字段必须取同一侧，避免将两份交付的变化混在一起。 */
export function checkSideChange(watermark, serverUpdatedAt, serverFiles) {
    if (!watermark)
        return { neverDownloaded: true };
    let uploaded = false;
    let uploadedKnown = false;
    if (typeof serverUpdatedAt === 'string' && serverUpdatedAt.trim()) {
        const now = Date.parse(serverUpdatedAt);
        const then = Date.parse(watermark.updatedAt);
        if (Number.isFinite(now) && Number.isFinite(then)) {
            uploadedKnown = true;
            uploaded = now > then;
        }
    }
    let deleted = false;
    let deletedKnown = false;
    if (typeof serverFiles === 'number' && Number.isFinite(serverFiles)) {
        if (watermark.fileCount !== null) {
            deletedKnown = true;
            deleted = Math.trunc(serverFiles) !== watermark.fileCount;
        }
    }
    if (uploadedKnown && uploaded)
        return { changed: true, reason: 'uploaded' };
    if (deletedKnown && deleted)
        return { changed: true, reason: 'deleted' };
    // 两个判据都可用且都表明未变时，才能断言没有变化。
    if (uploadedKnown && deletedKnown)
        return { changed: false, reason: null };
    return null;
}
//# sourceMappingURL=sync-watermarks.js.map