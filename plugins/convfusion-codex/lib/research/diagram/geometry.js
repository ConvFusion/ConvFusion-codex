export function r3(n) {
    const v = Math.round(n * 1000) / 1000;
    return Object.is(v, -0) ? 0 : v;
}
export function rectRight(r) {
    return r.x + r.w;
}
export function rectBottom(r) {
    return r.y + r.h;
}
export function rectCenter(r) {
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}
export function rectsOverlap(a, b, slack = 0.5) {
    return (a.x + slack < rectRight(b) &&
        b.x + slack < rectRight(a) &&
        a.y + slack < rectBottom(b) &&
        b.y + slack < rectBottom(a));
}
export function rectContainsPoint(r, p, slack = 0.5) {
    return p.x > r.x + slack && p.x < rectRight(r) - slack && p.y > r.y + slack && p.y < rectBottom(r) - slack;
}
export function unionRects(rects) {
    if (rects.length === 0)
        return null;
    let x1 = Infinity;
    let y1 = Infinity;
    let x2 = -Infinity;
    let y2 = -Infinity;
    for (const r of rects) {
        x1 = Math.min(x1, r.x);
        y1 = Math.min(y1, r.y);
        x2 = Math.max(x2, rectRight(r));
        y2 = Math.max(y2, rectBottom(r));
    }
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export function segmentIntersectsRect(a, b, r, slack = 0) {
    const x1 = r.x + slack;
    const y1 = r.y + slack;
    const x2 = rectRight(r) - slack;
    const y2 = rectBottom(r) - slack;
    if (x2 <= x1 || y2 <= y1)
        return false;
    let t0 = 0;
    let t1 = 1;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const p = [-dx, dx, -dy, dy];
    const q = [a.x - x1, x2 - a.x, a.y - y1, y2 - a.y];
    for (let i = 0; i < 4; i++) {
        const pi = p[i];
        const qi = q[i];
        if (pi === 0) {
            if (qi < 0)
                return false;
            continue;
        }
        const t = qi / pi;
        if (pi < 0) {
            if (t > t1)
                return false;
            if (t > t0)
                t0 = t;
        }
        else {
            if (t < t0)
                return false;
            if (t < t1)
                t1 = t;
        }
    }
    return true;
}
export function polylineIntersectsRect(points, r, slack = 0) {
    for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (segmentIntersectsRect(a, b, r, slack))
            return true;
    }
    return false;
}
export function polylineLength(points) {
    let total = 0;
    for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i];
        const b = points[i + 1];
        total += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    }
    return total;
}
export function longestSegment(points) {
    let best = { mid: points[0] ?? { x: 0, y: 0 }, horizontal: true, length: -1 };
    for (let i = 0; i + 1 < points.length; i++) {
        const a = points[i];
        const b = points[i + 1];
        const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
        if (len > best.length) {
            best = {
                mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
                horizontal: Math.abs(b.x - a.x) >= Math.abs(b.y - a.y),
                length: len,
            };
        }
    }
    return best;
}
const NARROW = new Set("iljtfr.,;:!|'`()[]{}<>/\\\"-".split(''));
const WIDE = new Set('mwMW@%&'.split(''));
export function charWidthEm(ch) {
    const code = ch.codePointAt(0) ?? 0;
    if ((code >= 0x1100 && code <= 0x115f) ||
        (code >= 0x2e80 && code <= 0xa4cf) ||
        (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) ||
        (code >= 0xfe30 && code <= 0xfe4f) ||
        (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6) ||
        (code >= 0x20000 && code <= 0x3fffd)) {
        return 1;
    }
    if (ch === ' ')
        return 0.28;
    if (NARROW.has(ch))
        return 0.3;
    if (WIDE.has(ch))
        return 0.9;
    if (ch >= 'A' && ch <= 'Z')
        return 0.68;
    if (ch >= '0' && ch <= '9')
        return 0.58;
    if (ch >= 'a' && ch <= 'z')
        return 0.55;
    return 0.6;
}
export const SUB_SUP_SCALE = 0.72;
export function parseLabelRuns(line) {
    const runs = [];
    const push = (kind, text) => {
        if (text === '')
            return;
        const last = runs[runs.length - 1];
        if (last !== undefined && last.kind === kind)
            last.text += text;
        else
            runs.push({ kind, text });
    };
    let i = 0;
    let math = false;
    while (i < line.length) {
        const ch = line[i];
        if (ch === '$') {
            math = !math;
            i += 1;
            continue;
        }
        if (math && (ch === '_' || ch === '^')) {
            const kind = ch === '_' ? 'sub' : 'sup';
            if (line[i + 1] === '{') {
                const end = line.indexOf('}', i + 2);
                if (end > 0) {
                    push(kind, line.slice(i + 2, end));
                    i = end + 1;
                    continue;
                }
            }
            else if (i + 1 < line.length) {
                push(kind, line[i + 1]);
                i += 2;
                continue;
            }
        }
        push(math ? 'math' : 'text', ch);
        i += 1;
    }
    return runs;
}
export function measureRuns(runs, fontSize) {
    let w = 0;
    for (const r of runs) {
        const size = r.kind === 'sub' || r.kind === 'sup' ? fontSize * SUB_SUP_SCALE : fontSize;
        w += measureTextPlain(r.text, size);
    }
    return w;
}
export function measureTextPlain(text, fontSize) {
    let em = 0;
    for (const ch of text)
        em += charWidthEm(ch);
    return em * fontSize;
}
export function measureText(text, fontSize) {
    return measureRuns(parseLabelRuns(text), fontSize);
}
export function wrapText(text, maxWidth, fontSize) {
    const lines = [];
    for (const rawLine of text.split('\n')) {
        const words = rawLine.split(/\s+/).filter((w) => w.length > 0);
        if (words.length === 0) {
            lines.push('');
            continue;
        }
        let current = '';
        const flush = () => {
            if (current)
                lines.push(current);
            current = '';
        };
        for (const word of words) {
            const candidate = current ? `${current} ${word}` : word;
            if (measureText(candidate, fontSize) <= maxWidth || !current) {
                if (!current && measureText(word, fontSize) > maxWidth) {
                    let chunk = '';
                    for (const ch of word) {
                        if (measureText(chunk + ch, fontSize) > maxWidth && chunk) {
                            lines.push(chunk);
                            chunk = ch;
                        }
                        else {
                            chunk += ch;
                        }
                    }
                    current = chunk;
                    continue;
                }
                current = candidate;
                continue;
            }
            flush();
            current = word;
        }
        flush();
    }
    return lines.length > 0 ? lines : [''];
}
export function textBlockHeight(lineCount, fontSize, lineHeightRatio) {
    return lineCount > 0 ? fontSize * lineHeightRatio * lineCount : 0;
}
export function visualLength(text) {
    let n = 0;
    for (const ch of text)
        n += charWidthEm(ch) >= 0.95 ? 2 : 1;
    return n;
}
export function escapeXml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}
export function polylineToPath(points) {
    if (points.length === 0)
        return '';
    const [head, ...rest] = points;
    const parts = [`M ${r3(head.x)} ${r3(head.y)}`];
    for (const p of rest)
        parts.push(`L ${r3(p.x)} ${r3(p.y)}`);
    return parts.join(' ');
}
export function simplifyPolyline(points) {
    const dedup = [];
    for (const p of points) {
        const last = dedup[dedup.length - 1];
        if (last && Math.abs(last.x - p.x) < 0.001 && Math.abs(last.y - p.y) < 0.001)
            continue;
        dedup.push({ x: r3(p.x), y: r3(p.y) });
    }
    const out = [];
    for (let i = 0; i < dedup.length; i++) {
        const prev = out[out.length - 1];
        const cur = dedup[i];
        const next = dedup[i + 1];
        if (prev && next) {
            const collinear = (Math.abs(prev.x - cur.x) < 0.001 && Math.abs(cur.x - next.x) < 0.001) ||
                (Math.abs(prev.y - cur.y) < 0.001 && Math.abs(cur.y - next.y) < 0.001);
            if (collinear)
                continue;
        }
        out.push(cur);
    }
    return out;
}
export function collinearOverlap(a1, a2, b1, b2) {
    const aHoriz = Math.abs(a1.y - a2.y) < 0.5;
    const aVert = Math.abs(a1.x - a2.x) < 0.5;
    const bHoriz = Math.abs(b1.y - b2.y) < 0.5;
    const bVert = Math.abs(b1.x - b2.x) < 0.5;
    if (aHoriz && bHoriz && Math.abs(a1.y - b1.y) < 0.5) {
        const lo = Math.max(Math.min(a1.x, a2.x), Math.min(b1.x, b2.x));
        const hi = Math.min(Math.max(a1.x, a2.x), Math.max(b1.x, b2.x));
        return Math.max(0, hi - lo);
    }
    if (aVert && bVert && Math.abs(a1.x - b1.x) < 0.5) {
        const lo = Math.max(Math.min(a1.y, a2.y), Math.min(b1.y, b2.y));
        const hi = Math.min(Math.max(a1.y, a2.y), Math.max(b1.y, b2.y));
        return Math.max(0, hi - lo);
    }
    return 0;
}
export function pointSegmentDistance(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    if (len2 === 0)
        return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
export function segmentDistance(a1, a2, b1, b2) {
    const d1 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
    const d2 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);
    const d3 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
    const d4 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);
    if (((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0)))
        return 0;
    return Math.min(pointSegmentDistance(a1, b1, b2), pointSegmentDistance(a2, b1, b2), pointSegmentDistance(b1, a1, a2), pointSegmentDistance(b2, a1, a2));
}
export function segmentsIntersect(a1, a2, b1, b2) {
    const d1 = (b2.x - b1.x) * (a1.y - b1.y) - (b2.y - b1.y) * (a1.x - b1.x);
    const d2 = (b2.x - b1.x) * (a2.y - b1.y) - (b2.y - b1.y) * (a2.x - b1.x);
    const d3 = (a2.x - a1.x) * (b1.y - a1.y) - (a2.y - a1.y) * (b1.x - a1.x);
    const d4 = (a2.x - a1.x) * (b2.y - a1.y) - (a2.y - a1.y) * (b2.x - a1.x);
    return (d1 > 0) !== (d2 > 0) && (d3 > 0) !== (d4 > 0);
}
//# sourceMappingURL=geometry.js.map