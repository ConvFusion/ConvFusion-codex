export const LATEX_SUBDIR = 'latex';
export const MAIN_TEX = 'main.tex';
export const INTERMEDIATE_TEX = 'main_intermediate.tex';
export function normalizeTemplate(raw) {
    const v = (raw ?? '').trim().toLowerCase();
    return v === 'journal' || v === 'ieee' ? 'journal' : 'conference';
}
const PREAMBLE_PACKAGES = [
    '\\usepackage{graphicx}',
    '\\usepackage{amsmath}',
    '\\usepackage{amssymb}',
    '\\usepackage[numbers]{natbib}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage{lmodern}',
    '\\usepackage{booktabs}',
    '\\usepackage{url}',
    '\\usepackage{float}',
].join('\n');
export function sanitizeUnicodeChars(text) {
    const mathRegions = [];
    let out = text
        .replace(/\$\$[\s\S]*?\$\$/g, (m) => {
        mathRegions.push(m);
        return `\u0000UMATH${mathRegions.length - 1}\u0000`;
    })
        .replace(/\$[^$\n]*\$/g, (m) => {
        mathRegions.push(m);
        return `\u0000UMATH${mathRegions.length - 1}\u0000`;
    });
    out = out
        .replace(/\u2014/g, '---')
        .replace(/\u2013/g, '--')
        .replace(/\u2019/g, "'")
        .replace(/\u2018/g, "'")
        .replace(/\u201c/g, '``')
        .replace(/\u201d/g, "''")
        .replace(/\u2022/g, '$\\bullet$')
        .replace(/\u00a0/g, ' ')
        .replace(/\u2026/g, '\\ldots{}')
        .replace(/\u2032/g, "$'$")
        .replace(/\u2033/g, "$''$")
        .replace(/\u2212/g, '-')
        .replace(/\u2265/g, '$\\geq$')
        .replace(/\u2264/g, '$\\leq$')
        .replace(/\u2260/g, '$\\neq$')
        .replace(/\u2248/g, '$\\approx$')
        .replace(/\u2192/g, '$\\rightarrow$')
        .replace(/\u2190/g, '$\\leftarrow$')
        .replace(/\u21d2/g, '$\\Rightarrow$')
        .replace(/\u00d7/g, '$\\times$')
        .replace(/\u00f7/g, '$\\div$')
        .replace(/\u00b1/g, '$\\pm$')
        .replace(/\u2208/g, '$\\in$')
        .replace(/\u2209/g, '$\\notin$')
        .replace(/\u221e/g, '$\\infty$')
        .replace(/\u221d/g, '$\\propto$')
        .replace(/\u2211/g, '$\\sum$')
        .replace(/\u220f/g, '$\\prod$')
        .replace(/\u221a/g, '$\\surd$')
        .replace(/\u222a/g, '$\\cup$')
        .replace(/\u2229/g, '$\\cap$')
        .replace(/\u2286/g, '$\\subseteq$')
        .replace(/\u2205/g, '$\\emptyset$')
        .replace(/\u00b0/g, '$^\\circ$')
        .replace(/\u03b1/g, '$\\alpha$')
        .replace(/\u03b2/g, '$\\beta$')
        .replace(/\u03b3/g, '$\\gamma$')
        .replace(/\u03b4/g, '$\\delta$')
        .replace(/\u03b5/g, '$\\epsilon$')
        .replace(/\u03b6/g, '$\\zeta$')
        .replace(/\u03b7/g, '$\\eta$')
        .replace(/\u03b8/g, '$\\theta$')
        .replace(/\u03b9/g, '$\\iota$')
        .replace(/\u03ba/g, '$\\kappa$')
        .replace(/\u03bb/g, '$\\lambda$')
        .replace(/\u03bc/g, '$\\mu$')
        .replace(/\u03bd/g, '$\\nu$')
        .replace(/\u03be/g, '$\\xi$')
        .replace(/\u03c0/g, '$\\pi$')
        .replace(/\u03c1/g, '$\\rho$')
        .replace(/\u03c2/g, '$\\varsigma$')
        .replace(/\u03c3/g, '$\\sigma$')
        .replace(/\u03c4/g, '$\\tau$')
        .replace(/\u03c5/g, '$\\upsilon$')
        .replace(/\u03c6/g, '$\\phi$')
        .replace(/\u03c7/g, '$\\chi$')
        .replace(/\u03c8/g, '$\\psi$')
        .replace(/\u03c9/g, '$\\omega$')
        .replace(/\u0393/g, '$\\Gamma$')
        .replace(/\u0394/g, '$\\Delta$')
        .replace(/\u0398/g, '$\\Theta$')
        .replace(/\u039b/g, '$\\Lambda$')
        .replace(/\u039e/g, '$\\Xi$')
        .replace(/\u03a0/g, '$\\Pi$')
        .replace(/\u03a3/g, '$\\Sigma$')
        .replace(/\u03a6/g, '$\\Phi$')
        .replace(/\u03a8/g, '$\\Psi$')
        .replace(/\u03a9/g, '$\\Omega$')
        .replace(/\u00a9/g, '(c)')
        .replace(/\u00ae/g, '(R)')
        .replace(/\u2122/g, '(TM)')
        .replace(/\u00a7/g, '\\S{}')
        .replace(/\u00b6/g, '\\P{}')
        .replace(/\u20ac/g, 'EUR')
        .replace(/\u00a3/g, 'GBP')
        .replace(/\u00a5/g, 'JPY')
        .replace(/\u26a0\ufe0f?/g, '[!]')
        .replace(/\u2705/g, '[yes]')
        .replace(/\u274c/g, '[no]')
        .replace(/\u2b50/g, '[*]')
        .replace(/\u2714\ufe0f?/g, '[yes]')
        .replace(/\u2717/g, '[no]')
        .replace(/\ud83d\udd11/g, '[key]')
        .replace(/\ud83d\udcca/g, '[chart]')
        .replace(/\ud83d\udcc4/g, '[file]')
        .replace(/\ud83c\udfaf/g, '[target]')
        .replace(/\ud83d\udd0d/g, '[search]')
        .replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '')
        .replace(/\ufe0f/g, '');
    for (let i = 0; i < mathRegions.length; i++) {
        out = out.split(`\u0000UMATH${i}\u0000`).join(mathRegions[i]);
    }
    return out;
}
export function safeText(text) {
    const src = sanitizeUnicodeChars(text ?? '');
    const mathRegions = [];
    const protect = (m) => {
        mathRegions.push(m);
        return `\u0000MATHREGION${mathRegions.length - 1}\u0000`;
    };
    let out = src
        .replace(/\$\$[\s\S]*?\$\$/g, protect)
        .replace(/\$[^$]*\$/g, protect);
    const table = [
        ['&', '\\&'],
        ['%', '\\%'],
        ['#', '\\#'],
        ['_', '\\_'],
        ['~', '\\textasciitilde{}'],
    ];
    const esc = (ch, to) => {
        const re = new RegExp(`(?<!\\\\)${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g');
        out = out.replace(re, to);
    };
    for (const [from, to] of table)
        esc(from, to);
    esc('{', '\\{');
    esc('}', '\\}');
    esc('^', '\\^{}');
    for (let i = 0; i < mathRegions.length; i++) {
        out = out.split(`\u0000MATHREGION${i}\u0000`).join(mathRegions[i]);
    }
    return out;
}
const MATH_ENVS = '(?:equation|equation\\*|align|align\\*|gather|gather\\*|multline|multline\\*|eqnarray|eqnarray\\*|displaymath)';
export function convertInlineEmphasis(text) {
    const regions = [];
    let out = text
        .replace(/\$\$[\s\S]*?\$\$/g, (m) => {
        regions.push(m);
        return `\u0000EMPH${regions.length - 1}\u0000`;
    })
        .replace(/\$[^$]*\$/g, (m) => {
        regions.push(m);
        return `\u0000EMPH${regions.length - 1}\u0000`;
    });
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '\\textbf{$1}');
    out = out.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '\\textit{$1}');
    for (let i = 0; i < regions.length; i++)
        out = out.split(`\u0000EMPH${i}\u0000`).join(regions[i]);
    return out;
}
export function detectComposeLoss(oldTex, newTex) {
    const bibKeys = (s) => new Set([...s.matchAll(/\\bibitem\{([^}]+)\}/g)].map((m) => m[1]));
    const macros = (s) => new Set([
        ...[...s.matchAll(/\\(?:newcommand|renewcommand|providecommand)\*?\s*\{?\s*\\([A-Za-z@]+)/g)]
            .map((m) => m[1]),
        ...[...s.matchAll(/\\def\s*\\([A-Za-z@]+)/g)].map((m) => m[1]),
    ]);
    const packages = (s) => new Set([...s.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g)]
        .flatMap((m) => m[1].split(',').map((p) => p.trim())));
    const lost = [];
    const report = (label, a, b) => {
        const gone = [...a].filter((x) => !b.has(x));
        if (gone.length) {
            lost.push(`${label}: ${gone.length} would disappear — ${gone.slice(0, 8).join(', ')}` +
                (gone.length > 8 ? ` … (+${gone.length - 8})` : ''));
        }
    };
    report('bibliography entries (\\bibitem)', bibKeys(oldTex), bibKeys(newTex));
    report('custom macros (\\newcommand/\\def)', macros(oldTex), macros(newTex));
    report('preamble packages (\\usepackage)', packages(oldTex), packages(newTex));
    return lost;
}
export function stripMarkdownHeaders(text) {
    if (text === undefined || text === null)
        return '';
    let out = text;
    out = out.replace(/<!--[\s\S]*?-->/g, '');
    out = out.replace(/^\*\*(.+?)\*\*/gm, '$1');
    out = out.replace(/^__(.+?)__/gm, '$1');
    out = out.replace(/^\\\*\\\*(.+?)\\\*\\\*/gm, '$1');
    out = out.replace(/^####\s+(.+?)\s*$/gm, '\\subsubsection*{$1}');
    out = out.replace(/^###\s+(.+?)\s*$/gm, '\\subsection*{$1}');
    out = out.replace(/^(?:\\#|#)+\s+.*$/gm, '');
    out = out.replace(/^.*?(Reference Count|Total Word Count|Number of Paragraphs).*$/gm, '');
    out = out.replace(/^\s*\[STATUS:[^\]]*\]\s*$/gm, '');
    out = convertInlineEmphasis(out);
    out = out.replace(/\n{3,}/g, '\n\n');
    return out.trim();
}
export function sanitizeLatexMath(text) {
    const regions = [];
    let idx = 0;
    const sentinel = (i) => `\u0000MATH${i}\u0000`;
    const protect = (m) => {
        const i = idx++;
        regions.push(m);
        return sentinel(i);
    };
    let out = text;
    out = out.replace(/(\\(?:includegraphics|label|ref|eqref|cite|citep|citet|input|include|bibliography)\s*(?:\[[^\]]*\])?\s*\{)([^}]*)(\})/g, (_m, pre, arg, post) => `${pre}${protect(arg)}${post}`);
    out = out.replace(new RegExp(`\\\\begin\\{${MATH_ENVS}\\}[\\s\\S]*?\\\\end\\{${MATH_ENVS}\\}`, 'g'), protect);
    out = out.replace(/\$\$[^$]*\$\$/g, protect);
    out = out.replace(/\$[^$]*\$/g, protect);
    out = out.replace(/\b[a-zA-Z]+(?:_[a-zA-Z0-9]+|\^[a-zA-Z0-9]+)+\b/g, (m) => protect(`$${m}$`));
    out = out.replace(/\\begin\{table\*?\}[\s\S]*?\\end\{table\*?\}/g, protect);
    const escapes = [
        ['&', '\\&'],
        ['%', '\\%'],
        ['#', '\\#'],
        ['_', '\\_'],
        ['^', '\\^'],
    ];
    for (const [ch, to] of escapes) {
        out = out.replace(new RegExp(`(?<!\\\\)${ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), to);
    }
    for (let i = regions.length - 1; i >= 0; i--) {
        out = out.split(sentinel(i)).join(regions[i]);
    }
    return out;
}
export function buildThebibliography(entries) {
    if (entries.length === 0)
        return '';
    const items = entries.map((e) => `\\bibitem{${e.key}} ${e.text}`);
    return `\\begin{thebibliography}{99}\n${items.join('\n')}\n\\end{thebibliography}`;
}
export function injectCitations(text, opts = {}) {
    const known = opts.knownKeys && opts.knownKeys.length > 0 ? new Set(opts.knownKeys) : null;
    const regions = [];
    const protect = (m) => {
        regions.push(m);
        return `\u0000CITEMATH${regions.length - 1}\u0000`;
    };
    let out = text.replace(/\$\$[^$]*\$\$/g, protect).replace(/\$[^$]*\$/g, protect);
    out = out.replace(/\[([a-zA-Z][a-zA-Z0-9]*(?:\s*[,;]\s*(?:[a-zA-Z][a-zA-Z0-9]*|(?:arXiv|doi):[^\s,;]+))+\s*)\]/g, (m, group) => {
        const keys = group
            .split(/\s*[,;]\s*/)
            .map((s) => s.replace(/^(?:arXiv|doi):.*$/i, '').trim())
            .filter(Boolean);
        return keys.length > 0 ? `[${keys.join(', ')}]` : m;
    });
    out = out.replace(/\[([a-zA-Z][a-zA-Z0-9]+(?:\s*,\s*[a-zA-Z][a-zA-Z0-9]+)+)\]/g, (m, group) => {
        const keys = group.split(/\s*,\s*/);
        const valid = known ? keys.filter((k) => known.has(k)) : keys;
        return valid.length > 0 ? `\\cite{${valid.join(',')}}` : m;
    });
    out = out.replace(/\[([a-zA-Z][a-zA-Z0-9]+)\]/g, (m, key) => {
        if (known && !known.has(key))
            return m;
        return `\\cite{${key}}`;
    });
    if (opts.numberToKey && Object.keys(opts.numberToKey).length > 0) {
        const map = opts.numberToKey;
        out = out.replace(/\[(\d+(?:[,-]\s*\d+)*)\]/g, (m, group) => {
            const keys = [];
            for (const part of group.split(',')) {
                const p = part.trim();
                if (p.includes('-')) {
                    const [a, b] = p.split('-');
                    const start = Number(a);
                    const end = Number(b);
                    if (Number.isFinite(start) && Number.isFinite(end)) {
                        for (let n = start; n <= end; n++) {
                            const k = map[String(n)];
                            if (k)
                                keys.push(k);
                        }
                    }
                }
                else {
                    const k = map[p];
                    if (k)
                        keys.push(k);
                }
            }
            const unique = [...new Set(keys)];
            return unique.length > 0 ? `\\cite{${unique.join(',')}}` : m;
        });
    }
    for (let i = 0; i < regions.length; i++)
        out = out.split(`\u0000CITEMATH${i}\u0000`).join(regions[i]);
    return out;
}
export function convertMarkdownTables(text, tables = []) {
    const lines = text.split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        const isTableLine = /^\s*\|.*\|\s*$/.test(line);
        const isSep = i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1]);
        if (isTableLine && isSep) {
            const block = [line];
            let j = i + 1;
            while (j < lines.length && /^\s*\|.*\|\s*$/.test(lines[j])) {
                block.push(lines[j]);
                j++;
            }
            let caption = '';
            let k = i - 1;
            while (k >= 0 && lines[k].trim() === '')
                k--;
            if (k >= 0) {
                const capLine = lines[k];
                const m = capLine.match(/^\s*(?:\*\*)?Table\s*\d*\.?:?\s*(.+?)\s*\*{0,2}$/i);
                if (m) {
                    caption = m[1].trim();
                    lines[k] = '';
                    for (let oi = out.length - 1; oi >= 0; oi--) {
                        if (out[oi].trim() === '')
                            continue;
                        if (out[oi] === capLine)
                            out.splice(oi, 1);
                        break;
                    }
                }
            }
            const idx = tables.length;
            tables.push(buildTableLatex(block, caption, idx));
            out.push(`\u0000MDTABLE${idx}\u0000`);
            i = j;
        }
        else {
            out.push(line);
            i++;
        }
    }
    return out.join('\n');
}
export function restoreMarkdownTables(text, tables) {
    let out = text;
    for (let i = 0; i < tables.length; i++) {
        out = out.split(`\u0000MDTABLE${i}\u0000`).join(tables[i]);
    }
    return out;
}
function escapeTableCell(raw) {
    const regions = [];
    let out = raw
        .replace(/\$\$[\s\S]*?\$\$/g, (m) => {
        regions.push(m);
        return `\u0000CELLMATH${regions.length - 1}\u0000`;
    })
        .replace(/\$[^$]*\$/g, (m) => {
        regions.push(m);
        return `\u0000CELLMATH${regions.length - 1}\u0000`;
    });
    out = out.replace(/\*\*([^*\n]+)\*\*/g, '\\textbf{$1}');
    out = out.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, '\\textit{$1}');
    out = out
        .replace(/(?<!\\)&/g, '\\&').replace(/(?<!\\)%/g, '\\%').replace(/(?<!\\)#/g, '\\#')
        .replace(/(?<!\\)_/g, '\\_').replace(/(?<!\\)\^/g, '\\^{}');
    out = out.replace(/\$/g, '\\$');
    for (let r = 0; r < regions.length; r++)
        out = out.split(`\u0000CELLMATH${r}\u0000`).join(regions[r]);
    return out;
}
function visualWidth(s) {
    let w = 0;
    for (const ch of s) {
        const code = ch.codePointAt(0) ?? 0;
        w += code > 0x2e7f || code === 0x2014 ? 2 : 1;
    }
    return w;
}
function parsePipeRow(line) {
    const trimmed = line.trim();
    const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
    return inner.split('|').map((c) => c.trim());
}
function alignFromSep(sep) {
    const s = sep.replace(/-/g, '').trim();
    const left = s.startsWith(':');
    const right = s.endsWith(':');
    if (left && right)
        return 'c';
    if (right)
        return 'r';
    return 'l';
}
function buildTableLatex(block, caption, idx) {
    const header = parsePipeRow(block[0]);
    const sepRow = parsePipeRow(block[1] ?? '');
    const dataRows = block.slice(2).map(parsePipeRow);
    const nCols = Math.max(header.length, ...dataRows.map((r) => r.length));
    const colWidths = Array(nCols).fill(0);
    for (const row of [header, ...dataRows]) {
        for (let c = 0; c < nCols; c++) {
            colWidths[c] = Math.max(colWidths[c], visualWidth(row[c] ?? ''));
        }
    }
    const totalWidth = colWidths.reduce((a, b) => a + b, 0);
    const wide = totalWidth > 62 || nCols >= 6;
    const aligns = Array.from({ length: nCols }, (_, c) => (sepRow[c] ? alignFromSep(sepRow[c]) : 'l'));
    const pBudget = Math.max(0.6, 0.92 - 0.012 * nCols);
    const colSpec = Array.from({ length: nCols }, (_, c) => {
        const w = colWidths[c];
        if (wide && w > 18) {
            const frac = Math.max(0.1, Math.min(0.8, (w / Math.max(totalWidth, 1)) * pBudget));
            return `p{${frac.toFixed(2)}\\textwidth}`;
        }
        return aligns[c];
    }).join(' ');
    const fmtRow = (row) => Array.from({ length: nCols }, (_, c) => escapeTableCell(row[c] ?? '')).join(' & ') + ' \\\\';
    const env = wide ? 'table*' : 'table';
    const lines = [
        `\\begin{${env}}[t]`,
        '\\centering',
        ...(wide ? ['\\setlength{\\tabcolsep}{4pt}'] : []),
    ];
    if (caption) {
        lines.push(`\\caption{${escapeTableCell(caption)}}`);
        lines.push(`\\label{tab:md-${idx}}`);
    }
    lines.push(`\\begin{tabular}{${colSpec}}`, '\\toprule', fmtRow(header), '\\midrule', ...dataRows.map(fmtRow), '\\bottomrule', '\\end{tabular}', `\\end{${env}}`);
    return lines.join('\n');
}
export function figureLabel(name) {
    return name.replace(/\.png$/i, '').replace(/_/g, '-');
}
export function embedFiguresInText(text, figures) {
    if (figures.length === 0 || !text)
        return text;
    const labels = new Set(figures.map((f) => figureLabel(f.name)));
    const inserted = new Set();
    const out = [];
    for (const line of text.split('\n')) {
        for (const label of labels) {
            if (inserted.has(label))
                continue;
            if (line.includes(`\\ref{fig:${label}}`)) {
                inserted.add(label);
                out.push(`<<FIG:${label}>>`, '');
                break;
            }
        }
        out.push(line);
    }
    return out.join('\n');
}
export function injectFigureCode(text, figures) {
    if (figures.length === 0)
        return text;
    let out = text;
    for (const fig of figures) {
        const label = figureLabel(fig.name);
        const block = [
            '\\begin{figure}[H]',
            '\\centering',
            `\\includegraphics[width=0.5\\textwidth]{${fig.name}}`,
            `\\caption{${fig.caption}}`,
            `\\label{fig:${label}}`,
            '\\end{figure}',
        ].join('\n');
        out = out.split(`<<FIG:${label}>>`).join(block);
    }
    return out;
}
export const EQUATION_TYPES = [
    'attention', 'softmax', 'message_passing', 'linear_projection', 'cross_entropy',
    'mse_loss', 'contrastive_loss', 'graph_aggregation', 'transformer_attention', 'gat_attention',
    'temporal_convolution', 'layer_norm', 'batch_norm', 'relu', 'gelu',
    'sigmoid', 'tanh', 'residual_connection', 'feed_forward', 'positional_encoding',
    'graph_convolution', 'weighted_sum', 'mean_pooling', 'max_pooling', 'concat',
    'dot_product', 'cosine_similarity', 'euclidean_distance', 'custom',
];
const EQUATION_TEMPLATES = {
    attention: '\\text{Attention}(Q, K, V) = \\text{softmax}\\!\\left(\\frac{QK^{\\top}}{\\sqrt{d_k}}\\right) V',
    transformer_attention: '\\text{MultiHead}(Q, K, V) = \\text{Concat}(\\text{head}_1, \\ldots, \\text{head}_h) W^O',
    gat_attention: '\\alpha_{vu} = \\frac{\\exp\\!\\left(\\text{LeakyReLU}\\!\\left(\\mathbf{a}^{\\top}[\\mathbf{W}\\mathbf{h}_v \\| \\mathbf{W}\\mathbf{h}_u]\\right)\\right)}{\\sum_{w \\in \\mathcal{N}(v)} \\exp\\!\\left(\\text{LeakyReLU}\\!\\left(\\mathbf{a}^{\\top}[\\mathbf{W}\\mathbf{h}_v \\| \\mathbf{W}\\mathbf{h}_w]\\right)\\right)}',
    cross_entropy: '\\mathcal{L}_{\\text{CE}} = -\\sum_{i=1}^{N} y_i \\log(\\hat{y}_i)',
    mse_loss: '\\mathcal{L}_{\\text{MSE}} = \\frac{1}{N} \\sum_{i=1}^{N} (y_i - \\hat{y}_i)^2',
    contrastive_loss: '\\mathcal{L}_{\\text{contrast}} = -\\log \\frac{\\exp(\\text{sim}(z_i, z_j) / \\tau)}{\\sum_{k \\neq i} \\exp(\\text{sim}(z_i, z_k) / \\tau)}',
    message_passing: '\\mathbf{h}_v^{(l+1)} = \\text{UPDATE}^{(l)}\\!\\left(\\mathbf{h}_v^{(l)}, \\text{AGGREGATE}^{(l)}\\!\\left(\\left\\{\\mathbf{h}_u^{(l)} : u \\in \\mathcal{N}(v)\\right\\}\\right)\\right)',
    graph_aggregation: '\\mathbf{a}_v^{(l)} = \\text{AGGREGATE}^{(l)}\\!\\left(\\left\\{\\mathbf{h}_u^{(l)} : u \\in \\mathcal{N}(v)\\right\\}\\right)',
    graph_convolution: '\\mathbf{H}^{(l+1)} = \\sigma\\!\\left(\\tilde{\\mathbf{D}}^{-\\frac{1}{2}} \\tilde{\\mathbf{A}} \\tilde{\\mathbf{D}}^{-\\frac{1}{2}} \\mathbf{H}^{(l)} \\mathbf{W}^{(l)}\\right)',
    softmax: '\\text{softmax}(x_i) = \\frac{\\exp(x_i)}{\\sum_{j} \\exp(x_j)}',
    linear_projection: '\\mathbf{y} = \\mathbf{W}\\mathbf{x} + \\mathbf{b}',
    layer_norm: '\\text{LayerNorm}(\\mathbf{x}) = \\gamma \\odot \\frac{\\mathbf{x} - \\mu}{\\sqrt{\\sigma^2 + \\epsilon}} + \\beta',
    batch_norm: '\\text{BatchNorm}(\\mathbf{x}) = \\gamma \\odot \\frac{\\mathbf{x} - \\mu_{\\mathcal{B}}}{\\sqrt{\\sigma_{\\mathcal{B}}^2 + \\epsilon}} + \\beta',
    relu: '\\text{ReLU}(x) = \\max(0, x)',
    gelu: '\\text{GELU}(x) = x \\cdot \\Phi(x) \\approx 0.5x \\left(1 + \\tanh\\!\\left(\\sqrt{\\frac{2}{\\pi}} (x + 0.044715x^3)\\right)\\right)',
    sigmoid: '\\sigma(x) = \\frac{1}{1 + e^{-x}}',
    tanh: '\\tanh(x) = \\frac{e^{x} - e^{-x}}{e^{x} + e^{-x}}',
    residual_connection: '\\mathbf{h}^{(l+1)} = \\mathbf{h}^{(l)} + \\mathcal{F}^{(l)}(\\mathbf{h}^{(l)})',
    feed_forward: '\\text{FFN}(\\mathbf{x}) = \\text{GELU}(\\mathbf{x}W_1 + b_1)W_2 + b_2',
    positional_encoding: '\\text{PE}_{(pos, 2i)} = \\sin\\!\\left(\\frac{pos}{10000^{2i/d_{\\text{model}}}}\\right),\\quad \\text{PE}_{(pos, 2i+1)} = \\cos\\!\\left(\\frac{pos}{10000^{2i/d_{\\text{model}}}}\\right)',
    temporal_convolution: '\\mathbf{h}_t = \\sum_{k=0}^{K-1} \\mathbf{W}_k \\mathbf{x}_{t-k} + \\mathbf{b}',
    weighted_sum: '\\mathbf{z} = \\sum_{i=1}^{n} w_i \\mathbf{x}_i',
    mean_pooling: '\\mathbf{z} = \\frac{1}{N} \\sum_{i=1}^{N} \\mathbf{x}_i',
    max_pooling: '\\mathbf{z} = \\max_{i=1}^{N} \\mathbf{x}_i',
    concat: '\\mathbf{z} = [\\mathbf{x}_1 \\| \\mathbf{x}_2 \\| \\cdots \\| \\mathbf{x}_n]',
    dot_product: 's(\\mathbf{x}, \\mathbf{y}) = \\mathbf{x}^{\\top}\\mathbf{y}',
    cosine_similarity: '\\text{cosine}(\\mathbf{x}, \\mathbf{y}) = \\frac{\\mathbf{x}^{\\top}\\mathbf{y}}{\\|\\mathbf{x}\\| \\|\\mathbf{y}\\|}',
    euclidean_distance: 'd(\\mathbf{x}, \\mathbf{y}) = \\|\\mathbf{x} - \\mathbf{y}\\|_2',
};
export function normalizeEquationType(raw) {
    const v = (raw ?? '').trim().toLowerCase();
    return EQUATION_TYPES.includes(v) ? v : 'custom';
}
function renderFromComponents(components) {
    const parts = [];
    for (const c of components) {
        const type = String(c.type ?? '');
        const content = c.content === undefined ? '' : String(c.content);
        const sub = c.subscript === undefined ? '' : String(c.subscript);
        const sup = c.superscript === undefined ? '' : String(c.superscript);
        switch (type) {
            case 'text':
                parts.push(content);
                break;
            case 'fraction':
                parts.push(`\\frac{${c.numerator ?? '1'}}{${c.denominator ?? '1'}}`);
                break;
            case 'sum':
                parts.push(`\\sum${sub ? `_{${sub}}` : ''}${sup ? `^{${sup}}` : ''}`);
                break;
            case 'paren':
                parts.push(`(${content})`);
                break;
            case 'bracket':
                parts.push(`[${content}]`);
                break;
            case 'superscript':
                parts.push(`^{${content}}`);
                break;
            case 'subscript':
                parts.push(`_{${content}}`);
                break;
            case 'sqrt':
                parts.push(`\\sqrt{${content}}`);
                break;
            case 'exp':
                parts.push(`\\exp(${content})`);
                break;
            case 'log':
                parts.push(`\\log(${content})`);
                break;
            default:
                parts.push(content);
                break;
        }
    }
    return parts.join(' ');
}
export function renderEquationBody(eq) {
    const type = normalizeEquationType(eq.equationType);
    if (type === 'custom') {
        const s = eq.structure ?? {};
        if (typeof s.latex === 'string' && s.latex)
            return s.latex;
        if (Array.isArray(s.components))
            return renderFromComponents(s.components);
        return eq.description ?? '';
    }
    return EQUATION_TEMPLATES[type] ?? eq.description ?? '';
}
export function renderEquation(eq, withLabel = true) {
    const body = renderEquationBody(eq);
    const lines = ['\\begin{equation}', body];
    if (withLabel && eq.label)
        lines.push(`\\label{${eq.label}}`);
    lines.push('\\end{equation}');
    return lines.join('\n');
}
export function injectEquationCode(text, equations) {
    if (!text || equations.length === 0)
        return text;
    const map = new Map();
    const add = (key, rendered) => {
        const placeholder = `<<EQ:${key}>>`;
        if (!map.has(placeholder))
            map.set(placeholder, rendered);
    };
    for (const eq of equations) {
        const rendered = renderEquation(eq, true);
        add(eq.equationId, rendered);
        add(`eq-${eq.equationId}`, rendered);
        add(eq.equationType, rendered);
        add(`eq-${eq.equationType}`, rendered);
        add(`$${eq.equationType}$`, rendered);
        if (eq.label) {
            add(eq.label, rendered);
            add(eq.label.replace(/:/g, '-'), rendered);
        }
    }
    let out = text;
    for (const [placeholder, rendered] of map) {
        if (out.includes(placeholder))
            out = out.split(placeholder).join(`\n\n${rendered}\n\n`);
    }
    return out;
}
export function composeDocument(input) {
    const warnings = [];
    const template = normalizeTemplate(input.template);
    const rawTitle = (input.title ?? '').split(/\r?\n/)[0]?.trim() ?? '';
    const title = safeText(rawTitle.slice(0, 200) || 'Untitled');
    const abstractRaw = safeText(input.abstract ?? '');
    const abstract = stripMarkdownHeaders(abstractRaw);
    const equations = input.equations ?? [];
    const figures = input.figures ?? [];
    const chapters = [];
    for (const section of input.sections) {
        let body = stripMarkdownHeaders(section.body);
        const tables = [];
        body = convertMarkdownTables(body, tables);
        body = embedFiguresInText(body, figures);
        body = injectEquationCode(body, equations);
        body = sanitizeLatexMath(body);
        body = injectFigureCode(body, figures);
        const intermediate = restoreMarkdownTables(body, tables);
        const citeOpts = {
            ...(input.knownKeys ? { knownKeys: input.knownKeys } : {}),
            ...(input.numberToKey ? { numberToKey: input.numberToKey } : {}),
        };
        const final = injectCitations(restoreMarkdownTables(injectCitations(body, citeOpts), tables), citeOpts);
        chapters.push({ title: section.title, intermediate, final });
    }
    const allText = chapters.map((c) => c.final).join('\n');
    const unmatched = [...new Set(allText.match(/<<EQ:([^>]+)>>/g) ?? [])];
    if (unmatched.length > 0) {
        warnings.push(`有 ${unmatched.length} 个公式占位符未匹配：${unmatched.slice(0, 5).join(', ')}`);
    }
    const bib = buildThebibliography(input.bibliography ?? []);
    const artifacts = [input.tablesLatex, input.figuresLatex].filter((s) => Boolean(s && s.trim()));
    const appendArtifacts = (text, chapterTitle) => {
        if (artifacts.length === 0)
            return text;
        return `${text}\n\n${artifacts.join('\n\n')}`;
    };
    const renderDoc = (pick) => {
        const parts = [];
        parts.push(`\\documentclass${template === 'journal' ? '[journal]' : ''}{IEEEtran}`);
        parts.push(PREAMBLE_PACKAGES);
        parts.push('');
        parts.push('\\begin{document}');
        parts.push('');
        parts.push(`\\title{${title}}`);
        parts.push('');
        const authors = safeText(input.authors ?? 'Authors');
        const affiliation = safeText(input.affiliation ?? '');
        if (affiliation.length > 0) {
            parts.push('\\author{\\IEEEauthorblockN{' + authors + '} \\\\');
            parts.push('\\IEEEauthorblockA{' + affiliation + '}}');
        }
        else {
            parts.push('\\author{\\IEEEauthorblockN{' + authors + '}}');
        }
        parts.push('');
        parts.push('\\maketitle');
        parts.push('');
        if (abstract) {
            parts.push('\\begin{abstract}');
            parts.push(abstract);
            parts.push('\\end{abstract}');
            parts.push('');
        }
        if (template === 'journal' && input.keywords && input.keywords.length > 0) {
            parts.push('\\begin{IEEEkeywords}');
            parts.push(input.keywords.join(', '));
            parts.push('\\end{IEEEkeywords}');
            parts.push('');
        }
        for (const ch of chapters) {
            const body = appendArtifacts(pick === 'final' ? ch.final : ch.intermediate, ch.title);
            parts.push(`\\section{${escapeSectionTitle(ch.title)}}`);
            parts.push(body);
            parts.push('');
        }
        if (bib) {
            parts.push(bib);
            parts.push('');
        }
        parts.push('\\end{document}');
        return sanitizeUnicodeChars(parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n');
    };
    return {
        latex: renderDoc('final'),
        latexIntermediate: renderDoc('intermediate'),
        warnings,
    };
}
export function escapeSectionTitle(title) {
    const withoutNumber = title.replace(/^\s*\d+(?:\.\d+)*[.、)]?\s*/, '').trim() || title.trim();
    return withoutNumber
        .replace(/[&%#_]/g, (ch) => `\\${ch}`)
        .replace(/\$/g, '\\$');
}
//# sourceMappingURL=latex.js.map