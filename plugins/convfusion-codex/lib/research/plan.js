import { createUserMessage } from '../codex/message-shim.js';
import { CONVFUSION_MESSAGE_SOURCE } from './message-source.js';
import { listPlanDocuments, planCompletionCriteria, planExpectedEvidence, planObjective, readPlan, } from './plans.js';
import { archivePlanVersion } from './plan-library.js';
const HANDOFF_STATUSES = ['ready', 'refined'];
export function loadPlanHandoff(workspace, planId, options = {}) {
    const plans = listPlanDocuments(workspace);
    if (plans.length === 0) {
        return { error: '这个 workspace 里还没有 Plan（`plans/*.md`）。' };
    }
    const wanted = planId?.trim();
    const doc = wanted ? readPlan(workspace, wanted) : plans.length === 1 ? plans[0] : undefined;
    if (!doc) {
        if (wanted) {
            return {
                error: `找不到 id 为 \`${wanted}\` 的 Plan。`,
                available: plans.map(summarize),
            };
        }
        return { error: '存在多个 Plan，请指定要执行哪一个。', available: plans.map(summarize) };
    }
    const autoExecute = doc.reviewPolicy === 'auto-execute';
    if (!options.force && !autoExecute && !HANDOFF_STATUSES.includes(doc.status)) {
        const hint = doc.status === 'draft'
            ? '先用 `/plan review ' + doc.id + '` 标记为 reviewed，再用 `/plan approve ' + doc.id + '` 允许执行。'
            : `当前状态是 \`${doc.status}\`，只有 ready / refined 的 Plan 可以交接执行。`;
        return { error: `Plan \`${doc.id}\` 还不能执行。${hint}`, available: plans.map(summarize) };
    }
    return {
        planId: doc.id,
        path: doc.relPath,
        status: doc.status,
        text: buildHandoffText(doc),
    };
}
function summarize(d) {
    return { id: d.id, name: d.name, status: d.status, relPath: d.relPath };
}
export function buildHandoffText(doc) {
    const evidence = planExpectedEvidence(doc);
    const criteria = planCompletionCriteria(doc);
    const objective = planObjective(doc);
    const lines = [
        `Execute the research plan \`${doc.relPath}\` (${doc.name}).`,
        '',
        'This plan has been reviewed and is the current task. Carry it out end to end using your',
        'own native capabilities — decide the steps, run the tools you need, write and debug code,',
        'and verify the result. Do not wait for a fixed pipeline: you own the execution order.',
        '',
        'If the plan turns out to be wrong or incomplete, say so and propose the correction instead',
        'of forcing it through. If it is blocked, report precisely what is missing.',
        '',
        '---',
        '',
        doc.body,
    ];
    if (criteria.trim() || evidence.trim()) {
        lines.push('', '---', '', 'Reminder — you are done only when:');
        if (objective.trim())
            lines.push('', `Objective: ${objective.split('\n')[0]}`);
        if (criteria.trim())
            lines.push('', 'Completion criteria:', '', criteria);
        if (evidence.trim())
            lines.push('', 'Evidence to produce:', '', evidence);
    }
    lines.push('', '---', '', 'When finished, summarise: what was done, what was produced (paths), what was verified,', 'and what remains uncertain.');
    return lines.join('\n');
}
export function createPlanMessage(text) {
    return createUserMessage({
        content: [{ type: 'text', text }],
        source: { ...CONVFUSION_MESSAGE_SOURCE },
    });
}
export function handoffPlanToAgent(agent, text) {
    agent.followup(createPlanMessage(text));
}
export function handoffPlan(workspace, agent, planId) {
    const handoff = loadPlanHandoff(workspace, planId);
    if ('error' in handoff)
        return handoff;
    const doc = readPlan(workspace, handoff.planId);
    if (doc)
        archivePlanVersion(workspace, doc, 'handoff');
    handoffPlanToAgent(agent, handoff.text);
    return { ok: true, planId: handoff.planId };
}
//# sourceMappingURL=plan.js.map