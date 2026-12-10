import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MATURITY_DIMENSIONS, MATURITY_LEVELS, RESEARCH_DIR, RESEARCH_STATE_FILE, STATE_DIMENSIONS, STATE_HISTORY_DIR, PROPOSALS_DIR, } from './research-data.js';
import { findSection, parseListItems, parseFrontmatter, parseSections, renderFrontmatter, renderSections, stripFrontmatter } from './markdown.js';
import { listEvidence } from './evidence.js';
import { listClaims } from './claims.js';
function normalizeMaturity(raw) {
    const v = (raw ?? '').trim();
    const hit = MATURITY_LEVELS.find((l) => l.toLowerCase() === v.toLowerCase());
    return hit ?? 'Unknown';
}
function extractDimensions(sections) {
    const out = {};
    for (const d of STATE_DIMENSIONS) {
        const body = findSection(sections, d);
        const cleaned = body.replace(/<!--[\s\S]*?-->/g, '').trim();
        if (cleaned)
            out[d] = cleaned;
    }
    return out;
}
export function parseResearchState(absPath, relPath) {
    let source;
    try {
        source = readFileSync(absPath, 'utf8');
    }
    catch {
        return null;
    }
    const fm = parseFrontmatter(source);
    const body = stripFrontmatter(source).trim();
    const parsed = parseSections(body);
    const maturity = {};
    for (const m of MATURITY_DIMENSIONS) {
        maturity[m] = normalizeMaturity(fm[`maturity_${m.toLowerCase()}`] ?? fm[m.toLowerCase()]);
    }
    return {
        version: fm.version || '1',
        dimensions: extractDimensions(parsed.sections),
        maturity,
        ...(fm.created_at ? { createdAt: fm.created_at } : {}),
        ...(fm.updated_at ? { updatedAt: fm.updated_at } : {}),
        body,
        path: absPath,
        relPath,
    };
}
export function serializeResearchState(input) {
    const maturityFields = {};
    for (const m of MATURITY_DIMENSIONS) {
        maturityFields[`maturity_${m.toLowerCase()}`] = input.maturity[m];
    }
    const front = renderFrontmatter({
        name: 'Research State',
        type: 'research-state',
        version: input.version,
        ...maturityFields,
        created_at: input.createdAt,
        updated_at: input.updatedAt ?? new Date().toISOString(),
    });
    const sections = [];
    for (const d of STATE_DIMENSIONS) {
        const body = input.dimensions[d];
        if (body && body.trim())
            sections.push({ title: d, body });
    }
    for (const s of input.extraSections ?? [])
        sections.push(s);
    return `${front}\n\n${renderSections('Research State', sections)}`;
}
export function isStateWriteError(v) {
    return typeof v === 'object' && v !== null && 'error' in v;
}
export function statePath(workspace) {
    return join(workspace, RESEARCH_STATE_FILE);
}
export function loadResearchState(workspace) {
    return parseResearchState(statePath(workspace), RESEARCH_STATE_FILE);
}
export function emptyMaturity() {
    const out = {};
    for (const m of MATURITY_DIMENSIONS)
        out[m] = 'Unknown';
    return out;
}
export function createResearchState(workspace, input = {}) {
    const file = statePath(workspace);
    if (existsSync(file))
        return { error: 'Research State 已存在，请用 applyStateUpdate 更新。' };
    const now = new Date().toISOString();
    const maturity = { ...emptyMaturity(), ...(input.maturity ?? {}) };
    const dimensions = input.dimensions ?? {};
    writeFileSync(file, serializeResearchState({ version: '1', dimensions, maturity, createdAt: now, updatedAt: now }), 'utf8');
    return parseResearchState(file, RESEARCH_STATE_FILE) ?? { error: '创建后解析失败。' };
}
export function ensureResearchState(workspace) {
    return loadResearchState(workspace) ?? createResearchState(workspace);
}
export function archiveStateVersion(workspace, doc, note) {
    if (!existsSync(doc.path))
        return undefined;
    let current;
    try {
        current = readFileSync(doc.path, 'utf8');
    }
    catch {
        return undefined;
    }
    const dir = join(workspace, STATE_HISTORY_DIR);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `v${doc.version.replace(/^v/i, '')}.md`);
    if (existsSync(file)) {
        const existing = readFileSync(file, 'utf8').replace(/^<!--\s*snapshot:[\s\S]*?-->\r?\n/, '');
        if (existing.trim() === current.trim())
            return undefined;
    }
    const header = note ? `<!-- snapshot: ${new Date().toISOString()} — ${note} -->\n` : '';
    writeFileSync(file, header + current, 'utf8');
    return `${STATE_HISTORY_DIR}/v${doc.version.replace(/^v/i, '')}.md`;
}
export function listStateVersions(workspace) {
    const dir = join(workspace, STATE_HISTORY_DIR);
    try {
        return readdirSync(dir)
            .filter((f) => f.endsWith('.md'))
            .map((f) => ({ version: f.replace(/^v/, '').replace(/\.md$/, ''), path: `${STATE_HISTORY_DIR}/${f}` }))
            .sort((a, b) => Number(a.version) - Number(b.version));
    }
    catch {
        return [];
    }
}
export function readStateVersion(workspace, version) {
    try {
        return readFileSync(join(workspace, STATE_HISTORY_DIR, `v${version.replace(/^v/i, '')}.md`), 'utf8');
    }
    catch {
        return undefined;
    }
}
function nextProposalId(workspace) {
    const dir = join(workspace, PROPOSALS_DIR);
    let max = 0;
    try {
        for (const f of readdirSync(dir)) {
            const m = f.match(/^S(\d+)\.json$/);
            if (m)
                max = Math.max(max, Number(m[1]));
        }
    }
    catch {
        max = 0;
    }
    return `S${String(max + 1).padStart(3, '0')}`;
}
export function proposeStateUpdate(workspace, input) {
    const proposal = {
        id: input.id ?? nextProposalId(workspace),
        origin: {
            actor: input.actor ?? 'agent',
            evidence: (input.evidence ?? []).map((e) => e.toUpperCase()),
            ...(input.plan ? { plan: input.plan.replace(/^plans\//, '').replace(/\.md$/, '') } : {}),
            ...(input.harnessSession ? { harnessSession: input.harnessSession } : {}),
        },
        changes: input.changes,
        maturityChanges: input.maturityChanges ?? {},
        rationale: input.rationale,
        confidence: input.confidence ?? 'Emerging',
        at: new Date().toISOString(),
    };
    const dir = join(workspace, PROPOSALS_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${proposal.id}.json`), JSON.stringify(proposal, null, 2) + '\n', 'utf8');
    return proposal;
}
const APPLIED_LOG_FILE = 'applied.json';
export function listStateProposals(workspace) {
    const dir = join(workspace, PROPOSALS_DIR);
    let files;
    try {
        files = readdirSync(dir)
            .filter((f) => f.endsWith('.json') && f !== APPLIED_LOG_FILE)
            .sort();
    }
    catch {
        return [];
    }
    const out = [];
    for (const f of files) {
        try {
            out.push(JSON.parse(readFileSync(join(dir, f), 'utf8')));
        }
        catch {
        }
    }
    return out;
}
export function readStateProposal(workspace, id) {
    return listStateProposals(workspace).find((p) => p.id === id);
}
const UPDATE_LOG = `${PROPOSALS_DIR}/${APPLIED_LOG_FILE}`;
export function listStateUpdateLog(workspace) {
    try {
        const raw = JSON.parse(readFileSync(join(workspace, UPDATE_LOG), 'utf8'));
        return Array.isArray(raw) ? raw : [];
    }
    catch {
        return [];
    }
}
export function appendStateUpdateRecord(workspace, record) {
    appendUpdateLog(workspace, record);
}
function appendUpdateLog(workspace, record) {
    const log = listStateUpdateLog(workspace);
    log.push(record);
    mkdirSync(join(workspace, PROPOSALS_DIR), { recursive: true });
    writeFileSync(join(workspace, UPDATE_LOG), JSON.stringify(log, null, 2) + '\n', 'utf8');
}
export function bumpStateVersion(version) {
    const n = Number(version.replace(/^v/i, ''));
    return String(Number.isFinite(n) && n > 0 ? n + 1 : 1);
}
function discardProposalFile(workspace, id) {
    try {
        rmSync(join(workspace, PROPOSALS_DIR, `${id}.json`));
    }
    catch {
    }
}
export function applyStateUpdate(workspace, proposal, options) {
    const current = ensureResearchState(workspace);
    if (isStateWriteError(current))
        return current;
    const fromVersion = current.version;
    if (options.action === 'rejected') {
        appendUpdateLog(workspace, {
            proposalId: proposal.id,
            action: 'rejected',
            at: new Date().toISOString(),
            fromVersion,
            toVersion: fromVersion,
            by: options.by ?? 'user',
        });
        discardProposalFile(workspace, proposal.id);
        return current;
    }
    archiveStateVersion(workspace, current, `${options.action} ${proposal.id}`);
    const changes = options.action === 'edited' ? (options.editedChanges ?? proposal.changes) : proposal.changes;
    const dimensions = { ...current.dimensions };
    for (const [dim, value] of Object.entries(changes)) {
        if (value === null)
            delete dimensions[dim];
        else if (value !== undefined)
            dimensions[dim] = value;
    }
    const maturity = { ...current.maturity, ...proposal.maturityChanges };
    const toVersion = bumpStateVersion(fromVersion);
    writeFileSync(current.path, serializeResearchState({
        version: toVersion,
        dimensions,
        maturity,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
    }), 'utf8');
    appendUpdateLog(workspace, {
        proposalId: proposal.id,
        action: options.action,
        at: new Date().toISOString(),
        fromVersion,
        toVersion,
        by: options.by ?? 'user',
        ...(options.action === 'edited' ? { appliedChanges: changes } : {}),
    });
    discardProposalFile(workspace, proposal.id);
    const next = loadResearchState(workspace);
    return next ?? { error: '应用后解析失败。' };
}
export function suggestMaturity(workspace) {
    const state = loadResearchState(workspace);
    const dims = state?.dimensions ?? {};
    const evidence = listEvidence(workspace);
    const claims = listClaims(workspace);
    const has = (d) => Boolean(dims[d]?.trim());
    const established = (ids, pick) => evidence.filter((e) => pick(e) && ids.includes(e.id)).length;
    const out = [];
    {
        const q = has('Research Questions');
        const p = has('Problem');
        out.push({
            dimension: 'Problem',
            suggested: p && q ? 'Established' : p ? 'Emerging' : 'Unknown',
            basis: p ? (q ? 'Problem 与 Research Questions 都已写明' : '只有 Problem，尚无明确研究问题') : 'Problem 维度为空',
        });
    }
    {
        const k = has('Current Knowledge');
        const l = has('Literature');
        out.push({
            dimension: 'Knowledge',
            suggested: k && l ? 'Strong' : k || l ? 'Emerging' : 'Unknown',
            basis: `Current Knowledge=${k ? '有' : '无'}，Literature=${l ? '有' : '无'}`,
        });
    }
    {
        const i = has('Innovation');
        const h = has('Hypotheses');
        out.push({
            dimension: 'Innovation',
            suggested: i && h ? 'Strong' : i ? 'Emerging' : 'Unknown',
            basis: i ? (h ? 'Innovation 与 Hypotheses 都已写明' : '有 Innovation，尚无 Hypotheses') : 'Innovation 维度为空',
        });
    }
    {
        const m = has('Method');
        const verifiedMethod = evidence.filter((e) => e.sourceKind === 'implementation' || e.sourceKind === 'computation');
        out.push({
            dimension: 'Method',
            suggested: m ? (verifiedMethod.length > 0 ? 'Strong' : 'Emerging') : 'Unknown',
            basis: m
                ? verifiedMethod.length > 0
                    ? `Method 已写明，且有 ${verifiedMethod.length} 条实现/计算证据`
                    : 'Method 已写明，但尚无实现/计算证据'
                : 'Method 维度为空',
        });
    }
    {
        const x = has('Experiments');
        const expEvidence = evidence.filter((e) => e.sourceKind === 'experiment');
        const anyVerified = expEvidence.some((e) => e.status === 'verified');
        out.push({
            dimension: 'Experiment',
            suggested: expEvidence.length === 0 ? 'Unknown' : anyVerified ? 'Strong' : x ? 'Emerging' : 'Weak',
            basis: expEvidence.length === 0
                ? '尚无实验类证据'
                : `${expEvidence.length} 条实验证据${anyVerified ? '，其中已验证' : '，尚未验证'}`,
        });
    }
    {
        const verified = evidence.filter((e) => e.status === 'verified').length;
        const supported = evidence.filter((e) => e.status === 'supported').length;
        const linked = claims.filter((c) => c.evidence.length > 0).length;
        const level = verified > 0 && linked > 0
            ? verified >= 3
                ? 'Established'
                : 'Strong'
            : supported > 0 || verified > 0
                ? 'Emerging'
                : evidence.length > 0
                    ? 'Weak'
                    : 'Unknown';
        out.push({
            dimension: 'Evidence',
            suggested: level,
            basis: `${evidence.length} 条证据（verified ${verified} / supported ${supported}）；${linked}/${claims.length} 个 Claim 已关联证据`,
        });
    }
    void established;
    return out;
}
export function applyMaturitySuggestions(workspace, suggestions) {
    const current = ensureResearchState(workspace);
    if (isStateWriteError(current))
        return current;
    archiveStateVersion(workspace, current, 'apply maturity suggestions');
    const maturity = { ...current.maturity };
    for (const s of suggestions)
        maturity[s.dimension] = s.suggested;
    writeFileSync(current.path, serializeResearchState({
        version: bumpStateVersion(current.version),
        dimensions: current.dimensions,
        maturity,
        createdAt: current.createdAt,
        updatedAt: new Date().toISOString(),
    }), 'utf8');
    return loadResearchState(workspace) ?? { error: '写入后解析失败。' };
}
export function openQuestions(workspace) {
    const state = loadResearchState(workspace);
    const raw = state?.dimensions['Open Questions'];
    if (!raw)
        return [];
    return parseListItems(raw);
}
export function risks(workspace) {
    const state = loadResearchState(workspace);
    const raw = state?.dimensions['Risks'];
    if (!raw)
        return [];
    return parseListItems(raw);
}
export function buildResearchIndex(workspace) {
    const state = loadResearchState(workspace);
    const evidence = listEvidence(workspace);
    const claims = listClaims(workspace);
    const dimensions = {};
    for (const d of STATE_DIMENSIONS)
        dimensions[d] = Boolean(state?.dimensions[d]?.trim());
    return {
        generatedAt: new Date().toISOString(),
        stateVersion: state?.version ?? '0',
        dimensions,
        maturity: state?.maturity ?? emptyMaturity(),
        claims: claims.map((c) => ({
            id: c.id,
            status: c.status,
            evidence: c.evidence,
            contradictions: c.contradictions,
        })),
        evidence: evidence.map((e) => ({
            id: e.id,
            status: e.status,
            sourceKind: e.sourceKind,
            supports: e.supports,
            contradicts: e.contradicts,
        })),
        openQuestions: openQuestions(workspace),
        unsupportedClaims: claims.filter((c) => c.evidence.length === 0).map((c) => c.id),
        contestedClaims: claims.filter((c) => c.contradictions.length > 0).map((c) => c.id),
        evidenceWithoutRawArtifact: evidence
            .filter((e) => e.provenance.rawArtifacts.length === 0 && e.status !== 'rejected')
            .map((e) => e.id),
    };
}
export function writeResearchIndex(workspace) {
    const index = buildResearchIndex(workspace);
    const dir = join(workspace, RESEARCH_DIR);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.json'), JSON.stringify(index, null, 2) + '\n', 'utf8');
    return index;
}
//# sourceMappingURL=research-state.js.map