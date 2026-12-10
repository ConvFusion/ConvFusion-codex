import { loadProjectFile } from './project.js';
import { researchWorkName } from './work-name.js';
import { loadResearchState } from './research-state.js';
import { listEvidence } from './evidence.js';
export const PROCESS_STAGE_TO_SERVER_STAGE = {
    problem: 'IDEA',
    literature: 'LITERATURE',
    innovation: 'HYPOTHESIS',
    method: 'PLANNING',
    experiment: 'EXPERIMENT',
    analysis: 'ANALYSIS',
    decision: 'ANALYSIS',
    writing: 'WRITING',
};
export const PUBLISH_FIELD_LIMIT = 2000;
export const PUBLISH_SUMMARY_LIMIT = 200;
export const PUBLISH_EVIDENCE_LIMIT = 50;
function clip(text, limit) {
    const t = text.trim();
    return t.length <= limit ? t : `${t.slice(0, limit - 1)}…`;
}
function dimension(state, name) {
    const raw = state?.dimensions?.[name];
    return typeof raw === 'string' ? raw.replace(/<!--[\s\S]*?-->/g, '').trim() : '';
}
export function buildPublishContent(input) {
    const project = input.project === undefined ? loadProjectFile(input.researchRoot) : input.project;
    const state = input.state === undefined ? loadResearchState(input.researchRoot) : input.state;
    const evidence = input.evidence === undefined
        ? listEvidence(input.researchRoot).map((e) => ({
            id: e.id,
            name: e.name,
            status: e.status,
        }))
        : input.evidence;
    const work = input.workName
        ? { name: input.workName, source: 'fallback' }
        : researchWorkName(input.researchRoot, input.workspaceTitle);
    const duplicatesName = (text) => text.trim() !== '' && text.trim() === work.name.trim();
    const questions = project?.questions && project.questions.length > 0
        ? project.questions.join('；')
        : dimension(state, 'Research Questions');
    const questionSource = questions || project?.topic || '';
    const researchQuestion = duplicatesName(questionSource) ? '' : clip(questionSource, PUBLISH_FIELD_LIMIT);
    const motivation = clip(project?.goal || dimension(state, 'Problem') || '', PUBLISH_FIELD_LIMIT);
    const hypothesis = clip(dimension(state, 'Hypotheses'), PUBLISH_FIELD_LIMIT);
    const coreIdea = clip(dimension(state, 'Innovation'), PUBLISH_FIELD_LIMIT);
    const methodOverview = clip(dimension(state, 'Method'), PUBLISH_FIELD_LIMIT);
    const openProblems = dimension(state, 'Open Questions')
        .split(/\n{2,}|(?=^\s*[-*]\s)/m)
        .map((x) => x.replace(/^\s*[-*]\s*/, '').trim())
        .filter((x) => x.length > 0)
        .slice(0, 20)
        .map((x) => clip(x, 400));
    const fields = (project?.domain ?? '')
        .split(/[,，、;；/]/)
        .map((f) => f.trim())
        .filter((f) => f.length > 0)
        .slice(0, 10);
    const stageId = input.progress.progress.stage?.id ?? null;
    const stage = stageId ? PROCESS_STAGE_TO_SERVER_STAGE[stageId] : undefined;
    const summarySource = project?.topic ?? '';
    const summary = summarySource && !duplicatesName(summarySource)
        ? clip(summarySource, PUBLISH_SUMMARY_LIMIT)
        : '';
    const topic = (project?.topic ?? '').trim();
    const initialTopic = (project?.initialTopic ?? '').trim();
    const content = {
        schema_version: 1,
        work_name: work.name,
        ...(topic ? { topic } : {}),
        ...(initialTopic && initialTopic !== topic ? { initial_topic: initialTopic } : {}),
        ...(researchQuestion ? { research_question: researchQuestion } : {}),
        ...(summary ? { summary } : {}),
        ...(motivation ? { motivation } : {}),
        ...(hypothesis ? { hypothesis } : {}),
        ...(coreIdea ? { core_idea: coreIdea } : {}),
        ...(methodOverview ? { method_overview: methodOverview } : {}),
        ...(openProblems.length ? { open_problems: openProblems } : {}),
        ...(evidence.length
            ? { evidence: evidence.slice(0, PUBLISH_EVIDENCE_LIMIT).map((e) => ({ id: e.id, name: e.name, status: e.status })) }
            : {}),
        paper: {
            present: input.progress.paper,
            ...(work.paperTitle ? { title: work.paperTitle } : {}),
        },
        ...(fields.length ? { research_fields: fields } : {}),
        ...(stage ? { stage } : {}),
        progress: Math.min(Math.max(input.progress.overall, 0), 1),
        extensions: {
            convfusion: {
                workspaceTitle: input.workspaceTitle,
                stateVersion: input.progress.stateVersion,
                processStage: stageId,
                maturity: Object.fromEntries(input.progress.progress.dimensions.map((d) => [d.dimension, d.level])),
                counts: input.progress.counts.map((c) => ({
                    key: c.key,
                    value: c.value,
                    ...(c.detail ? { detail: { code: c.detail.code, count: c.detail.count } } : {}),
                })),
                paper: input.progress.paper,
                generatedAt: input.generatedAt,
            },
        },
    };
    const missing = [];
    if (!researchQuestion)
        missing.push('research_question');
    if (!motivation)
        missing.push('motivation');
    if (!hypothesis)
        missing.push('hypothesis');
    if (!coreIdea)
        missing.push('core_idea');
    if (!methodOverview)
        missing.push('method_overview');
    if (!fields.length)
        missing.push('research_fields');
    return { content, missing, workName: work.name, workNameSource: work.source };
}
//# sourceMappingURL=publish-content.js.map