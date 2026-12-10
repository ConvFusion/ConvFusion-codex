import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
export const COMPILE_TIMEOUT_MS = 300000;
export const TECTONIC_ENV = 'CONVFUSION_TECTONIC';
const TECTONIC_CANDIDATES = [
    'tectonic',
    '/opt/homebrew/bin/tectonic',
    '/usr/local/bin/tectonic',
    '/Library/TeX/texbin/tectonic',
];
export function findTectonic(env = process.env) {
    const override = (env[TECTONIC_ENV] ?? '').trim();
    if (override && existsSync(override))
        return override;
    for (const c of TECTONIC_CANDIDATES) {
        if (!c.includes('/')) {
            const which = spawnSync('which', [c], { encoding: 'utf8' });
            const out = (which.stdout ?? '').trim();
            if (which.status === 0 && out)
                return out;
            continue;
        }
        if (existsSync(c))
            return c;
    }
    return undefined;
}
export function tectonicVersion(bin) {
    try {
        const res = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 10000 });
        const out = `${res.stdout ?? ''}${res.stderr ?? ''}`.trim().split(/\r?\n/)[0];
        return out || undefined;
    }
    catch {
        return undefined;
    }
}
export function parseCompileErrors(raw) {
    if (!raw || !raw.trim())
        return [];
    const lines = raw.split(/\r?\n/);
    const found = [];
    const seen = new Set();
    const push = (line, message, severity) => {
        const msg = message.trim();
        if (!msg)
            return;
        const lower = msg.toLowerCase();
        if (lower.includes('underfull') || lower.includes('overfull'))
            return;
        const key = `${line}|${msg.slice(0, 60)}`;
        if (seen.has(key))
            return;
        seen.add(key);
        found.push({ line, message: msg, severity });
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const m1 = line.match(/^\s*error:\s*(?:.*?[/\\])?([^/\s\\]+\.tex):(\d+):\s*(.*)$/i);
        if (m1) {
            push(Number(m1[2]), m1[3], 'error');
            continue;
        }
        const m1b = line.match(/^\s*error:\s*(.+)$/i);
        if (m1b) {
            const msg = m1b[1].trim();
            if (!/^(halted on|Running |Rerunning |Writing |Skipped |downloading )/i.test(msg)) {
                push(0, msg.replace(/^!\s*/, ''), 'error');
            }
            continue;
        }
        if (/^!/.test(line.trim())) {
            const msg = line.trim().replace(/^!\s*/, '');
            let lineNo = 0;
            for (let j = i + 1; j < Math.min(i + 7, lines.length); j++) {
                const ml = lines[j].match(/^l\.(\d+)\s/);
                if (ml) {
                    lineNo = Number(ml[1]);
                    break;
                }
            }
            push(lineNo, msg, 'error');
            continue;
        }
        const mw = line.match(/LaTeX (?:Font )?Warning:\s*(.*)$/i);
        if (mw) {
            const msg = mw[1].trim();
            if (/undefined|Missing character|Invalid UTF-8/i.test(msg) && !/Font shape/i.test(msg)) {
                push(0, msg, 'warning');
            }
            continue;
        }
    }
    return found.sort((a, b) => {
        if (a.line === 0 && b.line !== 0)
            return 1;
        if (b.line === 0 && a.line !== 0)
            return -1;
        return a.line - b.line;
    });
}
export function compileLatex(texPath, opts = {}) {
    const bin = findTectonic(opts.env);
    if (!bin) {
        return {
            success: false,
            pdfPath: '',
            logs: '',
            errors: [],
            reason: '未找到 tectonic 可执行文件（试过 PATH、/opt/homebrew/bin、/usr/local/bin、/Library/TeX/texbin）。',
        };
    }
    if (!existsSync(texPath)) {
        return { success: false, pdfPath: '', logs: '', errors: [], reason: `LaTeX 文件不存在：${texPath}` };
    }
    const workDir = dirname(texPath);
    const fileName = texPath.slice(workDir.length + 1);
    const cacheDir = opts.cacheDir ?? join(workDir, '.tectonic-cache');
    const timeoutMs = opts.timeoutMs ?? COMPILE_TIMEOUT_MS;
    const res = spawnSync(bin, [fileName, '--keep-logs'], {
        cwd: workDir,
        encoding: 'utf8',
        timeout: timeoutMs,
        env: { ...(opts.env ?? process.env), TECTONIC_CACHE_DIR: cacheDir },
    });
    const logs = `${res.stderr ?? ''}${res.stdout ?? ''}`.trim();
    const pdfPath = texPath.replace(/\.tex$/i, '.pdf');
    const pdfExists = existsSync(pdfPath);
    let fullLog = logs;
    const logPath = texPath.replace(/\.tex$/i, '.log');
    if (existsSync(logPath)) {
        try {
            fullLog = `${logs}\n${readFileSync(logPath, 'utf8')}`;
        }
        catch {
        }
    }
    if (res.error && res.error.code === 'ETIMEDOUT') {
        return {
            success: false,
            pdfPath: '',
            logs: fullLog,
            errors: parseCompileErrors(fullLog),
            reason: `编译超时（${Math.round(timeoutMs / 1000)} 秒）。`,
        };
    }
    return {
        success: res.status === 0 && pdfExists,
        pdfPath: pdfExists ? pdfPath : '',
        logs: fullLog,
        errors: parseCompileErrors(fullLog),
        ...(pdfExists ? {} : { reason: '编译未产出 PDF。' }),
    };
}
export function escapePercentOutsideMath(latex) {
    const regions = [];
    let out = latex
        .replace(/\$\$[^$]*\$\$/g, (m) => {
        regions.push(m);
        return `\u0000PMATH${regions.length - 1}\u0000`;
    })
        .replace(/\$[^$]*\$/g, (m) => {
        regions.push(m);
        return `\u0000PMATH${regions.length - 1}\u0000`;
    });
    if (out.includes('%'))
        out = out.replace(/(?<!\\)%/g, '\\%');
    for (let i = 0; i < regions.length; i++)
        out = out.split(`\u0000PMATH${i}\u0000`).join(regions[i]);
    return out;
}
export function extractErrorContext(latex, lineNum, contextSize = 6) {
    const lines = latex.split('\n');
    const total = lines.length;
    const start = Math.max(1, lineNum - contextSize);
    const end = Math.min(total, lineNum + contextSize);
    const out = [];
    for (let i = start; i <= end; i++) {
        const marker = i === lineNum ? '→ ' : '  ';
        out.push(`${marker}${String(i).padStart(4)}: ${lines[i - 1] ?? ''}`);
    }
    return { startLine: start, endLine: end, text: out.join('\n') };
}
function fixSingleLine(line, errorMessage) {
    const lower = errorMessage.toLowerCase();
    let out = line;
    if (lower.includes('double subscript')) {
        out = out.replace(/(\w+)_\(/g, '$1(');
        out = out.replace(/\(_\{([^}]+)\}\^\{([^}]+)\}\s+_(\w)/g, '\\sum_{$1}^{$2} \\theta_{$3}');
        out = out.replace(/\(_\{([^}]+)\}\^\{([^}]+)\}/g, '\\sum_{$1}^{$2}');
        out = out.replace(/(\$[^$]+)_([a-zA-Z])\$.*?\$([a-zA-Z])\s+\\\{/g, '$1_{$2}$ where $3 \\in \\{');
        out = out.replace(/\$_\{([^}]+)\}\^([a-zA-Z])\s*=/g, '$\\alpha_{$1}^{$2} =');
    }
    if (lower.includes('missing') && (lower.includes('control sequence') || lower.includes('inserted'))) {
        out = out.replace(/\$_(\w+)/g, '$\\theta_{$1}');
        out = out.replace(/\$([a-zA-Z])\s+\\\{/g, '$$1 \\in \\{');
    }
    if (lower.includes('invalid in math mode')) {
        out = out.replace(/\$([^$]*?)\\cite\{([^}]+)\}([^$]*)\$/g, (_m, pre, key, post) => {
            const tail = post.trim() ? `$${post}$` : '';
            return `$${pre}$\\cite{${key}}${tail}`;
        });
        if (out.includes('\\bfseries')) {
            out = out.replace(/\$([^$]*?)\\bfseries([^$]*)\$/g, '$$1$2$');
        }
    }
    return out;
}
export function repairLatex(latex, errors) {
    let out = escapePercentOutsideMath(latex);
    const remaining = [];
    let fixedCount = 0;
    const ordered = [...errors].filter((e) => e.severity === 'error').sort((a, b) => b.line - a.line);
    for (const err of ordered) {
        if (!Number.isInteger(err.line) || err.line <= 0) {
            remaining.push(err);
            continue;
        }
        const lines = out.split('\n');
        const idx = err.line - 1;
        if (idx < 0 || idx >= lines.length) {
            remaining.push(err);
            continue;
        }
        const before = lines[idx];
        const after = fixSingleLine(before, err.message);
        if (after === before) {
            remaining.push(err);
            continue;
        }
        lines[idx] = after;
        out = lines.join('\n');
        fixedCount++;
    }
    return { latex: out, fixedCount, remaining };
}
const KNOWN_COMMANDS = new Set([
    'documentclass', 'usepackage', 'begin', 'end', 'title', 'author', 'maketitle',
    'begin', 'end', 'item', 'and', 'thanks', 'footnote',
    'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'appendix',
    'textbf', 'textit', 'emph', 'texttt', 'textsc', 'textrm', 'textsf', 'textsl', 'underline',
    'textsuperscript', 'textsubscript', 'text', 'mathrm', 'mathbf', 'mathit', 'mathcal', 'mathsf',
    'mathtt', 'mbox', 'hbox', 'newline', 'linebreak', 'pagebreak', 'noindent', 'centering',
    'cite', 'citep', 'citet', 'ref', 'eqref', 'label', 'bibitem', 'bibliographystyle', 'bibliography',
    'includegraphics', 'caption', 'centering', 'hline', 'toprule', 'midrule', 'bottomrule', 'cline',
    'frac', 'sqrt', 'sum', 'prod', 'int', 'log', 'exp', 'min', 'max', 'argmax', 'argmin',
    'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'iota',
    'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi', 'chi',
    'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi',
    'Psi', 'Omega', 'times', 'cdot', 'pm', 'mp', 'leq', 'geq', 'neq', 'approx', 'equiv', 'propto',
    'in', 'notin', 'subset', 'supset', 'cup', 'cap', 'forall', 'exists', 'nabla', 'partial',
    'infty', 'rightarrow', 'leftarrow', 'leftrightarrow', 'top', 'bot', 'odot', 'oplus', 'otimes',
    'mathbb', 'mathbf', 'boldsymbol', 'tilde', 'hat', 'bar', 'vec', 'dot', 'ddot', 'prime',
    'left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'displaystyle', 'textstyle', 'limits', 'nonumber',
    'sim', 'simeq', 'll', 'gg', 'to', 'mapsto', 'langle', 'rangle', 'lceil', 'rceil', 'lfloor', 'rfloor',
    'IEEEauthorblockN', 'IEEEauthorblockA', 'IEEEkeywords', 'IEEEeqnarray',
    'url', 'href', 'input', 'include', 'vspace', 'hspace', 'small', 'large', 'footnotesize',
    'scriptsize', 'tiny', 'normalsize', 'bfseries', 'itshape', 'rmfamily', 'sffamily', 'ttfamily',
]);
const KNOWN_ENVS = new Set([
    'document', 'abstract', 'itemize', 'enumerate', 'description', 'equation', 'equation*',
    'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*',
    'figure', 'figure*', 'table', 'table*', 'tabular', 'tabular*', 'center', 'flushleft', 'flushright',
    'thebibliography', 'IEEEkeywords', 'IEEEeqnarray', 'quote', 'verbatim', 'minipage', 'array',
    'cases', 'split', 'matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'smallmatrix', 'subfigure',
]);
export function scanUnsafeTokens(latex) {
    const unknownCommands = [];
    const unknownEnvs = [];
    const seenCmd = new Set();
    const seenEnv = new Set();
    for (const m of latex.matchAll(/\\([a-zA-Z]+)/g)) {
        const cmd = m[1];
        if (KNOWN_COMMANDS.has(cmd) || seenCmd.has(cmd))
            continue;
        seenCmd.add(cmd);
        unknownCommands.push(cmd);
    }
    for (const m of latex.matchAll(/\\begin\{([^}]+)\}/g)) {
        const env = m[1];
        if (KNOWN_ENVS.has(env) || seenEnv.has(env))
            continue;
        seenEnv.add(env);
        unknownEnvs.push(env);
    }
    return {
        unknownCommands,
        unknownEnvs,
        allKnown: unknownCommands.length === 0 && unknownEnvs.length === 0,
    };
}
//# sourceMappingURL=latex-compile.js.map