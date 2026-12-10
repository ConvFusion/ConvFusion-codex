import { mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { ensureWorkspaceLayout } from './workspace-layout.js';
import { ensureResearchState } from './research-state.js';
import { hasProjectDefinition, loadProjectFile, saveProjectFile } from './project.js';
import { researchWorkspaceOf } from './workspace.js';
import { loadSkillLibrary } from './library.js';
import { listPlans, loadPlanLibrary, syncPlanHistoryDetailed } from './plan-library.js';
import { createPlanMessage } from './plan.js';
import { listEvidence } from './evidence.js';
import { readActionRecords, readActionState, summariseActionRecords } from './action-construction/index.js';
import { writeMethodsExport } from './methods-export.js';
import { buildSyncText, collectSyncFacts, isSyncArg, resolveZipReference, syncReceipt, zipRefOf, } from './sync-request.js';
function isMethodsExportArg(arg) {
    return /^(导出研究方法|导出方法|export-methods|export\s+methods)/i.test(arg.trim());
}
export const RESEARCH_LABEL = '/research';
const ACTION_STATE_HINT = 'research/action-state.json — write it via research_action_construction action="set_state"';
const SKELETON_DIRS = [];
function sessionWorkspaceOf(invocation) {
    const session = invocation.agent?.session;
    const cwd = session?.header?.cwd;
    return cwd && cwd.trim() ? cwd : process.cwd();
}
function workspaceOf(invocation) {
    return researchWorkspaceOf(sessionWorkspaceOf(invocation));
}
function rootPrefixOf(invocation) {
    const rel = relative(resolve(sessionWorkspaceOf(invocation)), resolve(workspaceOf(invocation)));
    return rel && rel !== '.' && !isAbsolute(rel) && !rel.startsWith('..') ? `${rel}/` : '';
}
function openProject(workspace, topic) {
    try {
        mkdirSync(workspace, { recursive: true });
    }
    catch {
    }
    for (const d of SKELETON_DIRS) {
        try {
            mkdirSync(join(workspace, d), { recursive: true });
        }
        catch {
        }
    }
    const created = !hasProjectDefinition(workspace);
    try {
        ensureWorkspaceLayout(workspace);
        saveProjectFile(workspace, { topic });
        ensureResearchState(workspace);
    }
    catch {
    }
    return { created };
}
export function actionConstructionStatus(workspace) {
    const actionState = readActionState(workspace);
    const actionSummary = summariseActionRecords(workspace);
    if (!actionState && actionSummary.count === 0)
        return [];
    const lines = [''];
    if (actionState) {
        const belief = actionState.prior.map((p, i) => `h${i} ${p.toFixed(2)}`).join(' | ');
        lines.push(`Action state: budget ${actionState.budget} · belief ${belief} · ` +
            `${actionState.mechanisms.length} candidate mechanisms`);
    }
    else {
        lines.push(`Action state: not set (\`${ACTION_STATE_HINT}\`)`);
    }
    if (actionSummary.count > 0) {
        lines.push(`Action construction: ${actionSummary.count} evaluation(s), ` +
            `${actionSummary.inBudget} within the stated budget`);
        for (const record of readActionRecords(workspace, 3).reverse()) {
            const cost = record.cost === null ? 'n/a' : record.cost.toFixed(2);
            lines.push(`  - ${record.at.slice(0, 16).replace('T', ' ')} ${record.level}: ` +
                `IG/cost ${record.ig_per_cost.toFixed(4)} · ${(100 * record.bound_share).toFixed(1)}% of the bound · ` +
                `cost ${cost}/${record.budget.toFixed(1)} · ${record.feasible ? 'in budget' : 'OVER BUDGET'}`);
        }
    }
    else {
        lines.push('Action construction: state set, no evaluation recorded yet');
    }
    return lines;
}
function describeProject(workspace) {
    const project = loadProjectFile(workspace);
    if (!project) {
        return [
            'This workspace is not a research project yet.',
            '',
            `Start one with: \`${RESEARCH_LABEL} <research topic>\``,
        ].join('\n');
    }
    const plans = loadPlanLibrary(workspace);
    const skills = loadSkillLibrary(workspace);
    const evidence = listEvidence(workspace);
    const lines = [`Research project: ${project.topic}`];
    if (project.initialTopic && project.initialTopic !== project.topic) {
        lines.push(`Initial topic: ${project.initialTopic}（开题输入；主题已演进）`);
    }
    if (project.domain)
        lines.push(`Domain: ${project.domain}`);
    if (project.goal)
        lines.push(`Goal: ${project.goal}`);
    if (project.questions?.length) {
        lines.push('Questions:');
        for (const q of project.questions)
            lines.push(`  - ${q}`);
    }
    lines.push('');
    if (plans.entries.length === 0) {
        lines.push('Plans: none yet — describe what you want to do and the agent will produce one.');
    }
    else {
        lines.push(`Plans (${plans.counts.total}) — edit the Markdown to refine, then continue:`);
        for (const e of plans.entries) {
            const d = e.document;
            const extra = [d.sourceSkill ? `skill:${d.sourceSkill}` : '', d.paper ? `paper:${d.paper}` : '']
                .filter(Boolean)
                .join(' ');
            lines.push(`  - \`${d.relPath}\` [${d.status}] v${d.version} — ${d.name}${extra ? `  (${extra})` : ''}`);
        }
        const pending = plans.entries.filter((e) => e.document.status === 'draft' || e.document.status === 'reviewed');
        if (pending.length > 0) {
            lines.push('');
            lines.push(`${pending.length} plan(s) are waiting for review. Edit the file and set \`status: ready\` when`);
            lines.push('you are happy with it — or just continue and the latest one becomes the current task.');
        }
    }
    lines.push('');
    lines.push(`Skills: ${skills.counts.total} (system ${skills.counts.system} · user ${skills.counts.user} · derived ${skills.counts.derived})`);
    lines.push(`Evidence: ${evidence.length} item(s)`);
    lines.push(...actionConstructionStatus(workspace));
    lines.push('');
    lines.push('Continue with natural language — e.g. "analyse the direction", "design the experiment",');
    lines.push('"re-check the baseline claim". The agent decides what to do; there is no step list to follow.');
    return lines.join('\n');
}
function followup(ctx, agent, text, kind) {
    ctx.logger?.info(`[convfusion] /research ${kind} → agent.followup (${text.length} chars)`);
    agent.followup?.(createPlanMessage(text));
}
function buildKickoffText(workspace, topic, root = 'workspace/') {
    void workspace;
    return [
        `开始这项研究：${topic}`,
        '',
        `研究定义已经写在 \`${root}project.md\`（研究根目录是 \`${root || '.'}\`，相对会话工作区）。`,
        '',
        '这是一项**长期研究**，不是一次问答。请自己判断现在最该做什么 —— 澄清问题、查文献、',
        '研判新意、设计方案、跑实验、写论文都可以，没有固定流程，也不需要按任何阶段顺序。',
        '',
        `如果这件事需要真正的执行（写代码、跑实验、处理数据），先把方案写进 \`${root}plans/*.md\`，`,
        '让用户能先看再改，然后再执行。',
    ].join('\n');
}
function buildContinueText(workspace, intent, root = '') {
    const project = loadProjectFile(workspace);
    const plans = listPlans(workspace);
    const lines = [];
    lines.push(intent.trim());
    lines.push('');
    lines.push('---');
    lines.push('');
    lines.push('Context for this request:');
    if (project) {
        lines.push(`- Research project: ${project.topic}${project.domain ? ` (${project.domain})` : ''}`);
        if (project.goal)
            lines.push(`- Goal: ${project.goal}`);
        if (project.questions?.length)
            lines.push(`- Open questions: ${project.questions.join('; ')}`);
    }
    if (plans.length > 0) {
        lines.push('- Existing plans (Markdown assets you can read and refine):');
        for (const p of plans)
            lines.push(`  - \`${root}${p.path}\` [${p.status ?? 'draft'}] — ${p.title}`);
    }
    lines.push('');
    lines.push(`Read the research workspace as needed (research root \`${root || '.'}\`, relative to the session workspace: ` +
        `\`${root}project.md\`, \`${root}research-state.md\`, \`${root}plans/\`, \`${root}papers/\`, \`${root}research/\`). ` +
        'Decide yourself what this needs — there is no fixed pipeline. ' +
        `If this work needs substantial execution, write or update a plan under \`${root}plans/\` first so the ` +
        'user can refine it, then carry it out.');
    return lines.join('\n');
}
export function defineResearchCommand(ctx, resolveCurrentWorkspace, customizationStore, syncNoteStore, workIdentity) {
    const commands = ctx.get('commands');
    if (!commands || typeof commands.register !== 'function')
        return null;
    const syncNotes = syncNoteStore;
    const identities = workIdentity;
    return [
        commands.register({
            name: 'research',
            description: 'Open, inspect or continue the ConvFusion research project in this workspace.',
            input: { hint: '<what to do next> | sync @workspace.zip — omit to show the current research state' },
            recordInput: true,
            handler: (invocation) => {
                const arg = (invocation.rawInput ?? '').trim();
                const workspace = workspaceOf(invocation);
                const root = rootPrefixOf(invocation);
                void resolveCurrentWorkspace;
                try {
                    const snapshots = syncPlanHistoryDetailed(workspace);
                    if (!arg) {
                        const body = describeProject(workspace);
                        const saved = snapshots.length > 0
                            ? ['', '', 'Plan versions recorded in this pass:', ...snapshots.map((s) => `- \`${s.snapshot}\``)].join('\n')
                            : '';
                        return { kind: 'success', text: body + saved };
                    }
                    if (isMethodsExportArg(arg)) {
                        const full = /--full\b/i.test(arg);
                        const res = writeMethodsExport(workspace, {
                            full,
                            ...(customizationStore ? { store: customizationStore } : {}),
                        });
                        const kb = Math.max(1, Math.round(res.bytes / 1024));
                        return {
                            kind: 'success',
                            text: [
                                `已导出 ${res.skillCount} 个研究方法 · ${res.categoryCount} 个类别 · ${kb} KB`,
                                `文件：\`${res.path}\``,
                                full
                                    ? '内容：完整正文（含 `Source Prompts` 逐字历史提示词）'
                                    : '内容：7 个可定制章节（生效版本）；需要完整正文加 `--full`',
                                '编号：`CxxPyy` —— 类别 `C01`–`C09` 按研究过程排序，可直接用于排序与将来的按编号合并。',
                            ].join('\n'),
                        };
                    }
                    const project = loadProjectFile(workspace);
                    const agent = invocation.agent;
                    if (typeof agent.followup !== 'function') {
                        return {
                            kind: 'error',
                            text: '当前 Harness 不提供 agent.followup()，无法把研究任务交给 Agent。',
                        };
                    }
                    if (isSyncArg(arg)) {
                        const sessionWorkspace = sessionWorkspaceOf(invocation);
                        const ref = zipRefOf(arg);
                        const resolved = resolveZipReference(ref, sessionWorkspace);
                        if (!resolved.ok) {
                            const hint = ['在输入框里打 `@` 选文件，会自动带出路径。'];
                            if (resolved.candidates.length > 0) {
                                hint.push('', '同前缀的候选（宿主同名会加序号）：');
                                for (const c of resolved.candidates)
                                    hint.push(`- \`${c}\``);
                            }
                            return {
                                kind: 'error',
                                text: [`${resolved.error ?? '无法解析压缩包'}`, '', ...hint].join('\n'),
                            };
                        }
                        const facts = collectSyncFacts({
                            zip: resolved.path,
                            sessionWorkspace,
                            researchRoot: workspace,
                            ...(syncNotes ? { noteStore: syncNotes } : {}),
                            ...(identities ? { identityStore: identities } : {}),
                        });
                        if (!facts.zipOk) {
                            return {
                                kind: 'error',
                                text: [
                                    facts.zipError ?? '这个压缩包现在不能用',
                                    '',
                                    '下载完成之后再发一次这条命令即可。',
                                ].join('\n'),
                            };
                        }
                        followup(ctx, agent, buildSyncText(facts, root), 'continue');
                        return { kind: 'success', text: syncReceipt(facts) };
                    }
                    if (!project) {
                        openProject(workspace, arg);
                        followup(ctx, agent, buildKickoffText(workspace, arg, root), 'kickoff');
                        return {
                            kind: 'success',
                            text: [`研究项目已创建：${arg}`, `研究根目录：\`${workspace}\``, '', 'Agent 已开始推进。'].join('\n'),
                        };
                    }
                    try {
                        ensureResearchState(workspace);
                    }
                    catch {
                    }
                    followup(ctx, agent, buildContinueText(workspace, arg, root), 'continue');
                    return {
                        kind: 'success',
                        text: [
                            `继续推进：${project.topic}`,
                            ...(snapshots.length > 0
                                ? ['', '本次记录了 Plan 版本：', ...snapshots.map((s) => `- \`${s.snapshot}\``)]
                                : []),
                        ].join('\n'),
                    };
                }
                catch (e) {
                    return {
                        kind: 'error',
                        text: `Research command failed: ${e instanceof Error ? e.message : String(e)}`,
                    };
                }
            },
        }),
    ];
}
//# sourceMappingURL=commands.js.map