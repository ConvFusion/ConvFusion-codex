import { randomBytes } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync, linkSync, statSync, unlinkSync, writeSync, } from 'node:fs';
import { isAbsolute, join, normalize, relative, resolve, sep } from 'node:path';
export function safeJoin(root, relativePath) {
    const rel = (relativePath ?? '').trim();
    if (!rel || isAbsolute(rel))
        return null;
    const normalizedRoot = resolve(root);
    const target = normalize(resolve(normalizedRoot, rel));
    if (target !== normalizedRoot && !target.startsWith(normalizedRoot + sep))
        return null;
    return target;
}
export function readResearchFile(researchRoot, relPath) {
    const abs = safeJoin(researchRoot, relPath);
    if (!abs)
        throw new Error(`不安全的相对路径：${relPath}`);
    return new Uint8Array(readFileSync(abs));
}
export function safeDirName(raw, fallback = 'download') {
    const cleaned = (raw ?? '')
        .replace(/[/\\:*?"<>|\u0000-\u001f]/g, '-')
        .replace(/\.{2,}/g, '-')
        .replace(/^[.\s-]+|[.\s-]+$/g, '')
        .trim();
    return cleaned || fallback;
}
const EOCD_SIGNATURE = 0x06054b50;
const EOCD_SIZE = 22;
const EOCD_WINDOW = EOCD_SIZE + 0xffff;
function zipTailCheck(tail) {
    if (tail.byteLength < EOCD_SIZE)
        return { ok: false, reason: '数据太短，不像一个完整的 ZIP' };
    const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    for (let i = tail.byteLength - EOCD_SIZE; i >= 0; i -= 1) {
        if (view.getUint32(i, true) !== EOCD_SIGNATURE)
            continue;
        const commentLength = view.getUint16(i + 20, true);
        if (i + EOCD_SIZE + commentLength !== tail.byteLength)
            continue;
        const entries = view.getUint16(i + 10, true);
        const size = view.getUint32(i + 16, true);
        const offset = view.getUint32(i + 12, true);
        const zip64 = entries === 0xffff || size === 0xffffffff || offset === 0xffffffff;
        return { ok: true, entries: zip64 ? null : entries };
    }
    return { ok: false, reason: '结尾没有 ZIP 的中央目录记录（传输被截断了）' };
}
function sweepStaleParts(dir) {
    let names;
    try {
        names = readdirSync(dir);
    }
    catch {
        return;
    }
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const name of names) {
        if (!/^\.convfusion-.*\.zip\.part$/.test(name))
            continue;
        const abs = join(dir, name);
        try {
            if (statSync(abs).mtimeMs < cutoff)
                unlinkSync(abs);
        }
        catch {
        }
    }
}
export function openDownloadPart(dir, nameHint = 'download') {
    mkdirSync(dir, { recursive: true });
    sweepStaleParts(dir);
    const hint = safeDirName(nameHint, 'download.zip').replace(/\.zip$/i, '');
    const partPath = join(dir, `.convfusion-${hint.slice(0, 40)}-${randomBytes(6).toString('hex')}.zip.part`);
    const fd = openSync(partPath, 'w');
    let received = 0;
    let tail = new Uint8Array(0);
    let head = new Uint8Array(0);
    let closed = false;
    const closeFd = () => {
        if (closed)
            return;
        closed = true;
        try {
            closeSync(fd);
        }
        catch {
        }
    };
    const discard = (message) => {
        closeFd();
        try {
            unlinkSync(partPath);
        }
        catch {
        }
        return new Error(message);
    };
    return {
        path: partPath,
        get received() {
            return received;
        },
        write(chunk) {
            if (closed)
                throw new Error('下载已结束，不能再写入。');
            writeSync(fd, chunk);
            received += chunk.byteLength;
            if (head.byteLength < 4) {
                head = Buffer.concat([head, Buffer.from(chunk)]).subarray(0, 4);
            }
            tail = Buffer.concat([tail, Buffer.from(chunk)]);
            if (tail.byteLength > EOCD_WINDOW)
                tail = tail.subarray(tail.byteLength - EOCD_WINDOW);
        },
        commit(rawName, expect) {
            if (received === 0)
                throw discard('服务器没有返回任何数据，请重试。');
            if (head.byteLength < 2 || head[0] !== 0x50 || head[1] !== 0x4b) {
                throw discard('下载到的不是一个 ZIP（服务器返回了意外内容），请重试。');
            }
            const check = zipTailCheck(tail);
            if (!check.ok)
                throw discard(`下载不完整：${check.reason}。请重试。`);
            const want = expect?.fileCount;
            if (typeof want === 'number' && check.entries !== null && check.entries !== want) {
                throw discard(`下载不完整：ZIP 里只有 ${check.entries} 个条目，服务器说有 ${want} 个。请重试。`);
            }
            closeFd();
            const name = safeDirName(rawName, 'download.zip');
            const stem = name.replace(/\.zip$/i, '');
            let target = join(dir, name);
            let n = 2;
            for (;;) {
                try {
                    linkSync(partPath, target);
                    break;
                }
                catch (error) {
                    if (error.code !== 'EEXIST')
                        throw error;
                    target = join(dir, `${stem}-${n++}.zip`);
                }
            }
            try {
                unlinkSync(partPath);
            }
            catch { }
            return { path: target, name: relative(dir, target), bytes: received };
        },
        abort() {
            closeFd();
            try {
                unlinkSync(partPath);
            }
            catch {
            }
        },
    };
}
//# sourceMappingURL=workspace-sync.js.map