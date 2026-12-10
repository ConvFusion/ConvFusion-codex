import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getActivePaperId, listPapers, paperDir } from './paper.js';
import { paperTitle } from './paper-gaps.js';
import { loadProjectFile } from './project.js';
export const WORK_NAME_LIMIT = 200;
const PLACEHOLDER_TITLES = new Set(['title', 'untitled', 'paper', 'manuscript', '未命名', '无题']);
function unescapeLatex(input) {
    return input
        .replace(/\\([&%$#_{}])/g, '$1')
        .replace(/\\text[a-z]*\{([^{}]*)\}/g, '$1')
        .replace(/---/g, '—')
        .replace(/--/g, '–')
        .replace(/\\,/g, ' ')
        .replace(/[{}]/g, '');
}
function tidy(input) {
    return input
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^["'“”『「]+|["'“”『」]+$/g, '')
        .replace(/[。．.,;；:：]+$/, '')
        .trim();
}
function clip(input, limit) {
    const chars = [...input];
    return chars.length <= limit ? input : `${chars.slice(0, limit - 1).join('')}…`;
}
function titleFromLatex(root, paperId) {
    const main = join(paperDir(root, paperId), 'latex', 'main.tex');
    let text;
    try {
        if (!existsSync(main))
            return null;
        text = readFileSync(main, 'utf8');
    }
    catch {
        return null;
    }
    const at = /\\(?:icmltitle|title)\s*\{/.exec(text);
    if (!at)
        return null;
    let depth = 1;
    let out = '';
    for (let i = at.index + at[0].length; i < text.length; i += 1) {
        const ch = text[i];
        if (ch === '\\') {
            out += ch + (text[i + 1] ?? '');
            i += 1;
            continue;
        }
        if (ch === '{')
            depth += 1;
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0)
                break;
        }
        out += ch;
    }
    if (depth !== 0)
        return null;
    const title = tidy(unescapeLatex(out));
    return title && !PLACEHOLDER_TITLES.has(title.toLowerCase()) ? title : null;
}
function paperTitleOf(root) {
    const docs = listPapers(root);
    if (docs.length === 0)
        return null;
    const active = getActivePaperId(root);
    const ordered = [...docs].sort((a, b) => {
        if (a.id === active)
            return -1;
        if (b.id === active)
            return 1;
        return mtimeOf(join(paperDir(root, b.id))) - mtimeOf(join(paperDir(root, a.id)));
    });
    for (const doc of ordered) {
        const fromLatex = titleFromLatex(root, doc.id);
        if (fromLatex)
            return { title: fromLatex, paperId: doc.id };
        const fallback = tidy(unescapeLatex(paperTitle(doc)));
        if (fallback && fallback !== doc.id && !PLACEHOLDER_TITLES.has(fallback.toLowerCase())) {
            return { title: fallback, paperId: doc.id };
        }
    }
    return null;
}
function mtimeOf(path) {
    try {
        return statSync(path).mtimeMs;
    }
    catch {
        return 0;
    }
}
export function researchWorkName(researchRoot, fallback) {
    const paper = paperTitleOf(researchRoot);
    if (paper) {
        return {
            name: clip(paper.title, WORK_NAME_LIMIT),
            source: 'paper',
            paperId: paper.paperId,
            paperTitle: paper.title,
        };
    }
    let topic = '';
    try {
        topic = tidy(loadProjectFile(researchRoot)?.topic ?? '');
    }
    catch {
        topic = '';
    }
    if (topic)
        return { name: clip(topic, WORK_NAME_LIMIT), source: 'topic' };
    return { name: clip(tidy(fallback) || '未命名研究工作', WORK_NAME_LIMIT), source: 'fallback' };
}
export function hasPaperDir(researchRoot) {
    try {
        return readdirSync(join(researchRoot, 'papers'), { withFileTypes: true }).some((e) => e.isDirectory() && !e.name.startsWith('_') && !e.name.startsWith('.') && e.name !== '__pycache__');
    }
    catch {
        return false;
    }
}
//# sourceMappingURL=work-name.js.map