import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
export const SYNC_NOTE_LIMIT = 50;
export function canonicalZipPath(zipPath) {
    const abs = resolve(zipPath);
    try {
        return realpathSync(abs);
    }
    catch {
        return abs;
    }
}
function parseNotes(text) {
    try {
        const raw = JSON.parse(text);
        const list = Array.isArray(raw) ? raw : [];
        return list.filter((n) => {
            if (!n || typeof n !== 'object')
                return false;
            const o = n;
            return typeof o.zipPath === 'string' && o.zipPath.length > 0;
        });
    }
    catch {
        return [];
    }
}
export function createFileSyncNoteStore(resolvePath) {
    const read = () => {
        const file = resolvePath();
        if (!existsSync(file))
            return [];
        try {
            return parseNotes(readFileSync(file, 'utf8'));
        }
        catch {
            return [];
        }
    };
    const write = (notes) => {
        const file = resolvePath();
        try {
            mkdirSync(dirname(file), { recursive: true });
            const tmp = `${file}.tmp`;
            writeFileSync(tmp, `${JSON.stringify(notes, null, 2)}\n`, 'utf8');
            renameSync(tmp, file);
        }
        catch {
        }
    };
    return {
        get(zipPath) {
            const key = canonicalZipPath(zipPath);
            return read().find((n) => canonicalZipPath(n.zipPath) === key);
        },
        put(note) {
            const key = canonicalZipPath(note.zipPath);
            const kept = read().filter((n) => canonicalZipPath(n.zipPath) !== key);
            const next = [{ ...note, zipPath: key }, ...kept]
                .sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1))
                .slice(0, SYNC_NOTE_LIMIT);
            write(next);
        },
        all() {
            return read().sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1));
        },
    };
}
export function createMemorySyncNoteStore() {
    let notes = [];
    return {
        get: (zipPath) => {
            const key = canonicalZipPath(zipPath);
            return notes.find((n) => canonicalZipPath(n.zipPath) === key);
        },
        put: (note) => {
            const key = canonicalZipPath(note.zipPath);
            notes = [{ ...note, zipPath: key }, ...notes.filter((n) => canonicalZipPath(n.zipPath) !== key)].slice(0, SYNC_NOTE_LIMIT);
        },
        all: () => [...notes],
    };
}
//# sourceMappingURL=sync-note.js.map