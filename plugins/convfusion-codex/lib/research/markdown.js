export function parseFrontmatter(source) {
    const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m)
        return {};
    const out = {};
    for (const line of m[1].split(/\r?\n/)) {
        if (!line.trim() || line.trim().startsWith('#'))
            continue;
        const idx = line.indexOf(':');
        if (idx <= 0)
            continue;
        const key = line.slice(0, idx).trim();
        if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key))
            continue;
        out[key] = line
            .slice(idx + 1)
            .trim()
            .replace(/^["']|["']$/g, '');
    }
    return out;
}
export function stripFrontmatter(source) {
    return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}
export function renderFrontmatter(fields) {
    const lines = ['---'];
    for (const [k, v] of Object.entries(fields)) {
        if (v === undefined)
            continue;
        const s = String(v).trim();
        if (!s)
            continue;
        lines.push(`${k}: ${s}`);
    }
    lines.push('---');
    return lines.join('\n');
}
function fenceTracker() {
    let fence = null;
    return {
        inFence: () => fence !== null,
        feed(line) {
            const m = line.match(/^\s*(`{3,}|~{3,})/);
            if (!m)
                return;
            const char = m[1][0];
            const len = m[1].length;
            if (fence === null)
                fence = { char, len };
            else if (char === fence.char && len >= fence.len)
                fence = null;
        },
    };
}
export function parseSections(body) {
    const lines = body.split(/\r?\n/);
    let title = null;
    const sections = [];
    let current = null;
    const fence = fenceTracker();
    for (const line of lines) {
        const wasInFence = fence.inFence();
        fence.feed(line);
        if (!wasInFence) {
            if (title === null && /^#\s+/.test(line) && !line.startsWith('## ')) {
                title = line.replace(/^#\s+/, '').trim();
                continue;
            }
            const h2 = line.match(/^##\s+(.+?)\s*$/);
            if (h2) {
                if (current)
                    sections.push({ title: current.title, body: current.lines.join('\n').trim() });
                current = { title: h2[1].trim(), lines: [] };
                continue;
            }
        }
        if (current)
            current.lines.push(line);
    }
    if (current)
        sections.push({ title: current.title, body: current.lines.join('\n').trim() });
    return { title, sections };
}
export function renderSections(title, sections) {
    const parts = [`# ${title}`, ''];
    for (const s of sections)
        parts.push(`## ${s.title}`, '', s.body.trim(), '');
    return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
export function findSection(sections, ...names) {
    for (const want of names) {
        const w = want.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
        const hit = sections.find((s) => s.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '') === w);
        if (hit)
            return hit.body;
    }
    return '';
}
export function withSection(sections, title, body) {
    const idx = sections.findIndex((s) => s.title.toLowerCase() === title.toLowerCase());
    const next = [...sections];
    if (idx >= 0)
        next[idx] = { title: next[idx].title, body };
    else
        next.push({ title, body });
    return next;
}
export function parseIdList(raw) {
    if (!raw)
        return [];
    return (raw.match(/[ECDP]\d{1,4}/gi) ?? []).map((s) => s.toUpperCase());
}
export function renderIdList(ids) {
    return ids.length === 0 ? '(none)' : ids.join(', ');
}
const ARCHIVE_HEADER_RE = /^<!--\s*(?:archived|snapshot):[\s\S]*?-->\r?\n/;
export function stripArchiveHeader(source) {
    return source.replace(ARCHIVE_HEADER_RE, '');
}
export function writeSnapshotIfChanged(file, content, note, readFile, writeFile, exists) {
    if (exists(file)) {
        const existing = readFile(file);
        if (existing !== undefined && stripArchiveHeader(existing).trim() === content.trim())
            return false;
    }
    const header = note ? `<!-- snapshot: ${new Date().toISOString()} — ${note} -->\n` : '';
    writeFile(file, header + content);
    return true;
}
export function stripListMarker(line) {
    const withoutMarker = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
    return withoutMarker
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/^[*_]+|[*_]+$/g, '')
        .trim();
}
function isBoldHeading(line) {
    return /^\s*(?:\*\*|__)[^*_]+(?:\*\*|__)\s*$/.test(line);
}
export function parseListItems(section) {
    const items = [];
    for (const raw of section.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith('<!--'))
            continue;
        const startsItem = /^\s*(?:[-*+]|\d+[.)])\s+/.test(raw) || isBoldHeading(raw);
        const text = stripListMarker(raw);
        if (!text)
            continue;
        if (startsItem || items.length === 0)
            items.push(text);
        else
            items[items.length - 1] = `${items[items.length - 1]} ${text}`;
    }
    return items;
}
export function deriveShortName(text, max = 80) {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean)
        return '';
    if (clean.length <= max)
        return clean;
    const firstSentence = clean.split(/[。；;]|(?<=[.。!！?？])\s/)[0]?.trim() ?? clean;
    if (firstSentence.length > 0 && firstSentence.length <= max)
        return firstSentence;
    const cut = clean.slice(0, max);
    const boundary = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf('，'), cut.lastIndexOf('、'), cut.lastIndexOf(','));
    const head = boundary > max * 0.5 ? cut.slice(0, boundary) : cut;
    return `${head.replace(/[，,、\s]+$/, '')}…`;
}
//# sourceMappingURL=markdown.js.map