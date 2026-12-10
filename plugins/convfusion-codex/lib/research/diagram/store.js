import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export const FIGURES_SUBDIR = 'figures';
export const LAST_GOOD_SUBDIR = '.last-good';
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export function sanitizeDiagramName(raw) {
    if (typeof raw !== 'string' || !raw.trim()) {
        return { ok: false, error: 'Diagram `name` is required (e.g. "fig1_method").' };
    }
    const trimmed = raw.trim().replace(/\.(json|svg)$/i, '');
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('..')) {
        return { ok: false, error: `Diagram name "${raw}" must not contain a path.` };
    }
    if (!NAME_PATTERN.test(trimmed)) {
        return {
            ok: false,
            error: `Diagram name "${raw}" is not usable as a file name. Use letters, digits, dot, dash or underscore (max 64 chars).`,
        };
    }
    return { ok: true, name: trimmed };
}
export function figuresDir(paperDir) {
    return join(paperDir, FIGURES_SUBDIR);
}
export function diagramPaths(ws, paperId, name) {
    const paperDir = join(ws, 'papers', paperId);
    const dir = figuresDir(paperDir);
    return {
        dir,
        irPath: join(dir, `${name}.json`),
        svgPath: join(dir, `${name}.svg`),
        lastGoodIrPath: join(dir, LAST_GOOD_SUBDIR, `${name}.json`),
        lastGoodSvgPath: join(dir, LAST_GOOD_SUBDIR, `${name}.svg`),
        relIr: `papers/${paperId}/${FIGURES_SUBDIR}/${name}.json`,
        relSvg: `papers/${paperId}/${FIGURES_SUBDIR}/${name}.svg`,
    };
}
export function readDiagramIr(paths) {
    if (!existsSync(paths.irPath))
        return { ok: false, error: `No diagram at ${paths.relIr}.` };
    try {
        const text = readFileSync(paths.irPath, 'utf8');
        return { ok: true, raw: JSON.parse(text), text };
    }
    catch (e) {
        return { ok: false, error: `Cannot read ${paths.relIr}: ${e instanceof Error ? e.message : String(e)}` };
    }
}
export function writeDiagramIr(paths, raw) {
    if (!existsSync(paths.dir))
        mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.irPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
}
export function writeDiagramSvg(paths, svg) {
    if (!existsSync(paths.dir))
        mkdirSync(paths.dir, { recursive: true });
    writeFileSync(paths.svgPath, svg, 'utf8');
}
export function saveLastGood(paths, raw, svg) {
    const dir = join(paths.dir, LAST_GOOD_SUBDIR);
    if (!existsSync(dir))
        mkdirSync(dir, { recursive: true });
    writeFileSync(paths.lastGoodIrPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
    writeFileSync(paths.lastGoodSvgPath, svg, 'utf8');
}
export function listDiagramArtifacts(ws, paperId) {
    const dir = figuresDir(join(ws, 'papers', paperId));
    if (!existsSync(dir))
        return [];
    const names = new Set();
    for (const f of readdirSync(dir)) {
        if (f.startsWith('.'))
            continue;
        const m = f.match(/^(.*)\.(json|svg)$/);
        if (m)
            names.add(m[1]);
    }
    const out = [];
    for (const name of [...names].sort()) {
        const stat = (p) => {
            if (!existsSync(p))
                return null;
            const s = statSync(p);
            return { path: p.slice(p.indexOf(FIGURES_SUBDIR)), bytes: s.size, mtimeMs: s.mtimeMs };
        };
        const ir = stat(join(dir, `${name}.json`));
        const svg = stat(join(dir, `${name}.svg`));
        let type = null;
        if (ir !== null) {
            try {
                const parsed = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
                if (typeof parsed.type === 'string')
                    type = parsed.type;
            }
            catch {
                type = null;
            }
        }
        out.push({ name, ir, svg, complete: ir !== null && svg !== null, type });
    }
    return out;
}
//# sourceMappingURL=store.js.map