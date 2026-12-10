import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PLANS_DIR, PLAN_HISTORY_DIR, canTransition, filterPlans, isLegacyStylePlanId, listPlanDocuments, parsePlanDocument, parsePlanFrontmatter, readPlan, serializePlanDocument, toPlanId, transitionError, } from './plans.js';
function planHistoryDir(workspace, id) {
    return join(workspace, PLAN_HISTORY_DIR, id);
}
export function loadPlanLibrary(workspace) {
    const docs = listPlanDocuments(workspace);
    const entries = docs.map((document) => ({
        document,
        versionCount: listPlanVersions(workspace, document.id).length,
    }));
    const counts = { total: entries.length };
    for (const s of ['draft', 'reviewed', 'ready', 'executing', 'completed', 'refined', 'archived']) {
        counts[s] = entries.filter((e) => e.document.status === s).length;
    }
    return { workspace, entries, counts };
}
export function listPlans(workspace) {
    return listPlanDocuments(workspace).map((d) => ({
        id: d.id,
        title: d.name,
        status: d.status,
        path: d.relPath,
    }));
}
export function discoverPlans(workspace, query = {}) {
    const view = loadPlanLibrary(workspace);
    const docs = filterPlans(view.entries.map((e) => e.document), query);
    const byId = new Map(view.entries.map((e) => [e.document.id, e]));
    return docs.map((d) => byId.get(d.id));
}
export function isPlanWriteError(v) {
    return typeof v === 'object' && v !== null && 'error' in v;
}
function ensurePlansDir(workspace) {
    const dir = join(workspace, PLANS_DIR);
    mkdirSync(dir, { recursive: true });
    return dir;
}
export function planSectionsTemplate(input) {
    const sections = [];
    sections.push({ title: 'Objective', body: input.objective?.trim() || '<!-- 本次任务要达成什么？一句话。 -->' });
    sections.push({
        title: 'Context',
        body: [
            '### Research Problem',
            '',
            input.context?.trim() || '<!-- 当前研究问题 -->',
            '',
            '### Current Research State',
            '',
            '<!-- 相关的研究现状（来自 Research Context） -->',
        ].join('\n'),
    });
    if (input.questions)
        sections.push({ title: 'Research Questions', body: input.questions });
    sections.push({
        title: 'Execution Strategy',
        body: input.strategy?.trim() || '<!-- 这一次具体怎么做。写方案，不要写成流程引擎的步骤定义。 -->',
    });
    sections.push({
        title: 'Expected Evidence',
        body: input.expectedEvidence?.trim() || '<!-- 产出哪些证据才能支撑结论？ -->',
    });
    if (input.expectedOutputs)
        sections.push({ title: 'Expected Outputs', body: input.expectedOutputs });
    if (input.constraints)
        sections.push({ title: 'Constraints', body: input.constraints });
    sections.push({
        title: 'Completion Criteria',
        body: input.completionCriteria?.trim() || '<!-- 满足什么条件才算完成？（与 Expected Evidence 对应） -->',
    });
    sections.push({ title: 'User Notes', body: '<!-- 你的补充、偏好、风险提示 -->' });
    return sections;
}
export function createPlan(workspace, input) {
    const name = input.name.trim();
    if (!name)
        return { error: 'Plan 名称不能为空。' };
    const id = toPlanId(input.id ?? name);
    if (!id)
        return { error: `无法从名称生成合法 id：${name}` };
    if (isLegacyStylePlanId(id)) {
        return {
            error: `id \`${id}\` 是旧 Step 风格命名（§27 禁止）。请用能力/任务命名，` +
                '例如 `literature-gap-analysis` / `experiment-design` / `paper-revision`。',
        };
    }
    const dir = ensurePlansDir(workspace);
    const file = join(dir, `${id}.md`);
    if (existsSync(file))
        return { error: `Plan \`${id}\` 已存在。` };
    const now = new Date().toISOString();
    const sections = input.sections ?? planSectionsTemplate(input);
    writeFileSync(file, serializePlanDocument({
        name,
        type: input.type ?? 'research-plan',
        status: input.status ?? 'draft',
        version: input.version ?? '1.0',
        sourceSkill: input.sourceSkill,
        sourceSkillVersion: input.sourceSkillVersion,
        paper: input.paper,
        researchContext: input.researchContext,
        reviewPolicy: input.reviewPolicy,
        createdAt: now,
        updatedAt: now,
        sections,
    }), 'utf8');
    return parsePlanDocument(file, `${PLANS_DIR}/${id}.md`) ?? { error: '创建后解析失败。' };
}
export function savePlanBody(workspace, id, body) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return { error: `找不到 Plan \`${id}\`。` };
    writeFileSync(doc.path, body, 'utf8');
    return parsePlanDocument(doc.path, doc.relPath) ?? { error: '保存后解析失败。' };
}
export function updatePlanMeta(workspace, id, patch) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return { error: `找不到 Plan \`${id}\`。` };
    writeFileSync(doc.path, serializePlanDocument({
        name: patch.name ?? doc.name,
        type: patch.type ?? doc.type,
        status: doc.status,
        version: patch.version ?? doc.version,
        sourceSkill: patch.sourceSkill ?? doc.sourceSkill,
        sourceSkillVersion: patch.sourceSkillVersion ?? doc.sourceSkillVersion,
        paper: patch.paper ?? doc.paper,
        researchContext: doc.researchContext,
        reviewPolicy: patch.reviewPolicy ?? doc.reviewPolicy,
        createdAt: doc.createdAt,
        updatedAt: new Date().toISOString(),
        sections: doc.sections,
    }), 'utf8');
    return parsePlanDocument(doc.path, doc.relPath) ?? { error: '更新后解析失败。' };
}
export function updatePlanSection(workspace, id, title, body) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return { error: `找不到 Plan \`${id}\`。` };
    const idx = doc.sections.findIndex((s) => s.title.toLowerCase() === title.toLowerCase());
    const sections = [...doc.sections];
    if (idx >= 0)
        sections[idx] = { title: sections[idx].title, body };
    else
        sections.push({ title, body });
    return writeSections(workspace, doc, sections);
}
function writeSections(workspace, doc, sections) {
    writeFileSync(doc.path, serializePlanDocument({
        name: doc.name,
        type: doc.type,
        status: doc.status,
        version: doc.version,
        sourceSkill: doc.sourceSkill,
        sourceSkillVersion: doc.sourceSkillVersion,
        paper: doc.paper,
        researchContext: doc.researchContext,
        reviewPolicy: doc.reviewPolicy,
        createdAt: doc.createdAt,
        updatedAt: new Date().toISOString(),
        sections,
    }), 'utf8');
    return parsePlanDocument(doc.path, doc.relPath) ?? { error: '写入后解析失败。' };
}
export function deletePlan(workspace, id) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return { error: `找不到 Plan \`${id}\`。` };
    try {
        rmSync(doc.path);
        rmSync(join(workspace, PLAN_HISTORY_DIR, id), { recursive: true, force: true });
    }
    catch (e) {
        return { error: `删除失败：${e instanceof Error ? e.message : String(e)}` };
    }
    return { ok: true, id };
}
export function setPlanStatus(workspace, id, status) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return { error: `找不到 Plan \`${id}\`。` };
    if (!canTransition(doc.status, status))
        return { error: transitionError(doc.status, status) };
    writeFileSync(doc.path, serializePlanDocument({
        name: doc.name,
        type: doc.type,
        status,
        version: doc.version,
        sourceSkill: doc.sourceSkill,
        sourceSkillVersion: doc.sourceSkillVersion,
        paper: doc.paper,
        researchContext: doc.researchContext,
        reviewPolicy: doc.reviewPolicy,
        createdAt: doc.createdAt,
        updatedAt: new Date().toISOString(),
        sections: doc.sections,
    }), 'utf8');
    return parsePlanDocument(doc.path, doc.relPath) ?? { error: '状态更新后解析失败。' };
}
export function reviewPlan(workspace, id) {
    return setPlanStatus(workspace, id, 'reviewed');
}
export function approvePlan(workspace, id) {
    return setPlanStatus(workspace, id, 'ready');
}
export function markPlanExecuting(workspace, id) {
    return setPlanStatus(workspace, id, 'executing');
}
export function completePlan(workspace, id) {
    return setPlanStatus(workspace, id, 'completed');
}
export function archivePlan(workspace, id) {
    return setPlanStatus(workspace, id, 'archived');
}
export function bumpPlanVersion(version, kind = 'minor') {
    const m = version.replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?/);
    const major = m ? Number(m[1]) : 1;
    const minor = m && m[2] ? Number(m[2]) : 0;
    return kind === 'major' ? `${major + 1}.0` : `${major}.${minor + 1}`;
}
const ARCHIVE_HEADER_RE = /^<!--\s*archived:[\s\S]*?-->\r?\n/;
export function stripPlanArchiveHeader(source) {
    return source.replace(ARCHIVE_HEADER_RE, '');
}
export function archivePlanVersion(workspace, doc, note) {
    const dir = planHistoryDir(workspace, doc.id);
    let current;
    try {
        current = readFileSync(doc.path, 'utf8');
    }
    catch {
        return undefined;
    }
    const existing = listPlanVersions(workspace, doc.id);
    const last = existing[existing.length - 1];
    if (last) {
        const previous = readPlanVersion(workspace, doc.id, last.version);
        if (previous !== undefined && stripPlanArchiveHeader(previous).trim() === current.trim())
            return undefined;
    }
    const seq = String(existing.length + 1).padStart(3, '0');
    const header = `<!-- archived: ${new Date().toISOString()} — plan_version: ${doc.version}` +
        `${note ? ` — ${note}` : ''} -->\n`;
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `v${seq}.md`), header + current, 'utf8');
    return `${PLAN_HISTORY_DIR}/${doc.id}/v${seq}.md`;
}
export function syncPlanHistory(workspace) {
    const created = [];
    for (const doc of listPlanDocuments(workspace)) {
        const snap = archivePlanVersion(workspace, doc);
        if (snap)
            created.push(snap);
    }
    return created;
}
export function syncPlanHistoryDetailed(workspace) {
    const out = [];
    for (const doc of listPlanDocuments(workspace)) {
        const snap = archivePlanVersion(workspace, doc);
        if (snap)
            out.push({ id: doc.id, snapshot: snap });
    }
    return out;
}
export function readPlanVersion(workspace, id, version) {
    const file = join(planHistoryDir(workspace, id), `v${version.replace(/^v/i, '')}.md`);
    try {
        return readFileSync(file, 'utf8');
    }
    catch {
        return undefined;
    }
}
export function listPlanVersions(workspace, id) {
    let files;
    try {
        files = readdirSync(planHistoryDir(workspace, id)).filter((f) => /^v\d+\.md$/.test(f));
    }
    catch {
        return [];
    }
    return files
        .map((f) => {
        const version = f.replace(/^v/, '').replace(/\.md$/, '');
        const source = readPlanVersion(workspace, id, version);
        const fm = source ? parsePlanFrontmatter(stripPlanArchiveHeader(source)) : {};
        return {
            version,
            ...(fm.version ? { planVersion: fm.version } : {}),
            id,
            path: `${PLAN_HISTORY_DIR}/${id}/${f}`,
        };
    })
        .sort((a, b) => Number(a.version) - Number(b.version));
}
export function revisePlan(workspace, id, input) {
    const before = readPlan(workspace, id);
    if (!before)
        return { error: `找不到 Plan \`${id}\`。` };
    archivePlanVersion(workspace, before, input.note);
    if (input.body !== undefined) {
        writeFileSync(before.path, input.body, 'utf8');
    }
    const nextVersion = bumpPlanVersion(before.version, input.bump ?? 'minor');
    return updatePlanMeta(workspace, id, { version: nextVersion });
}
export function setPlanExpectedEvidence(workspace, id, evidence) {
    return updatePlanSection(workspace, id, 'Expected Evidence', evidence);
}
export function linkPlanToPaper(workspace, id, paper) {
    return updatePlanMeta(workspace, id, { paper });
}
export function planProvenance(workspace, id) {
    const doc = readPlan(workspace, id);
    if (!doc)
        return undefined;
    const body = doc.body;
    return {
        planId: doc.id,
        ...(doc.sourceSkill ? { sourceSkill: doc.sourceSkill } : {}),
        ...(doc.sourceSkillVersion ? { sourceSkillVersion: doc.sourceSkillVersion } : {}),
        ...(doc.paper ? { paper: doc.paper } : {}),
        ...(doc.researchContext ? { researchContext: doc.researchContext } : {}),
        version: doc.version,
        status: doc.status,
        versions: listPlanVersions(workspace, id),
        hasExpectedEvidence: /^##\s+Expected Evidence/im.test(body) || /^##\s+Evidence Requirements/im.test(body),
        hasCompletionCriteria: /^##\s+Completion Criteria/im.test(body),
    };
}
export function buildPlanGenerationText(workspace, request, skill) {
    const suggestedId = request.planId ? toPlanId(request.planId) : toPlanId(`${skill.id}-${request.paper ?? 'plan'}`);
    const suggestedPath = `${PLANS_DIR}/${suggestedId}.md`;
    const lines = [
        `Generate a research execution plan using the skill **${skill.name}** (\`${skill.id}\`).`,
        '',
        'Write the plan as a Markdown file and save it with your normal file tools.',
        '',
        `- Path: \`${suggestedPath}\``,
        `- Required frontmatter:`,
        '  ```yaml',
        '  ---',
        `  name: <a short plan name>`,
        '  type: research-plan',
        '  status: draft',
        '  version: 1.0',
        `  source_skill: ${skill.id}`,
        skill.version ? `  source_skill_version: ${skill.version}` : '  source_skill_version: 1',
        ...(request.paper ? [`  paper: ${request.paper}`] : []),
        ...(request.researchContext ? [`  research_context: ${request.researchContext}`] : []),
        '  ---',
        '  ```',
        '',
        'Recommended sections (Markdown, keep it a *weak* structure — not a DSL):',
        '`## Objective`, `## Context`, `## Research Questions`, `## Execution Strategy`,',
        '`## Expected Evidence`, `## Expected Outputs`, `## Constraints`, `## Completion Criteria`.',
        '',
        'Rules:',
        '- This is a plan for **this specific piece of research**, not a copy of the skill.',
        '- Write what should be done and why. The agent executing it owns the step order —',
        '  do not encode a workflow, and do not write steps as if some engine will run them.',
        '- `## Expected Evidence` must state which claims the evidence will support.',
        '- `## Completion Criteria` must correspond to that evidence.',
        '- Keep the file readable and editable by a human researcher.',
        '',
        '---',
        '',
        '## User intent',
        '',
        request.intent.trim() || '(none specified)',
    ];
    if (skill.method?.trim()) {
        lines.push('', '## Skill method (follow this reasoning)', '', skill.method.trim());
    }
    if (skill.expectedOutput?.trim()) {
        lines.push('', '## Skill expected output', '', skill.expectedOutput.trim());
    }
    lines.push('', '---', '', `After writing the file, tell the user it is at \`${suggestedPath}\` and that they can review`, 'and edit it before approving execution.');
    void workspace;
    return { text: lines.join('\n'), suggestedId, suggestedPath };
}
//# sourceMappingURL=plan-library.js.map