import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { listClaims, listDecisions } from './claims.js';
import { listEvidence } from './evidence.js';
import { listPlanDocuments } from './plans.js';
import { loadProjectFile } from './project.js';
import { hasManuscript as hasManuscriptIn } from './paper.js';
import { FULLTEXT_DIR } from './paper-download.js';
import { ACTION_STATE_FILE, summariseActionRecords } from './action-construction/index.js';
export const STAGE_SIGNALS = [
    'topic-proposed',
    'problem-defined',
    'literature-evidence',
    'claims',
    'method-plan',
    'experiments',
    'settled-evidence',
    'decisions',
    'manuscript',
    'resource-estimate',
    'simulation-result',
    'fulltext-analyzed',
    'experiment-budget',
    'paper-outline',
    'action-construction',
];
export function buildSignalContext(workspace) {
    const project = loadProjectFile(workspace);
    const evidence = listEvidence(workspace);
    const claims = listClaims(workspace);
    const decisions = listDecisions(workspace);
    const plans = listPlanDocuments(workspace);
    const literatureEvidence = evidence.filter((e) => e.sourceKind === 'literature');
    const settledEvidence = evidence.filter((e) => e.status === 'supported' || e.status === 'verified');
    const hasExperiments = existsSync(join(workspace, 'experiments'));
    const hasManuscript = hasManuscriptIn(workspace);
    let topicCount = 0;
    try {
        topicCount = readFileSync(join(workspace, 'research', 'topics.md'), 'utf8')
            .split(/\r?\n/)
            .filter((line) => /^(?:[-*+]|\d+[.)])\s+\S/.test(line)).length;
    }
    catch {
        topicCount = 0;
    }
    let fulltextCount = 0;
    try {
        fulltextCount = readdirSync(join(workspace, FULLTEXT_DIR)).filter((f) => /\.(pdf|html|txt)$/i.test(f)).length;
    }
    catch {
        fulltextCount = 0;
    }
    let budgetPlan = null;
    let latestRunArtifactMs = 0;
    try {
        const plansDir = join(workspace, 'plans');
        for (const f of readdirSync(plansDir)) {
            if (!/budget/i.test(f) || /template/i.test(f) || !/\.md$/i.test(f))
                continue;
            const st = statSync(join(plansDir, f));
            if (!budgetPlan || st.mtimeMs > budgetPlan.mtimeMs)
                budgetPlan = { path: `plans/${f}`, mtimeMs: st.mtimeMs };
        }
    }
    catch {
        budgetPlan = null;
    }
    try {
        const expDir = join(workspace, 'experiments');
        const stack = [expDir];
        while (stack.length) {
            const dir = stack.pop();
            for (const f of readdirSync(dir)) {
                const full = join(dir, f);
                const st = statSync(full);
                if (st.isDirectory()) {
                    stack.push(full);
                    continue;
                }
                const rel = relative(workspace, full).split(sep).join('/');
                if (!/\.(json|jsonl)$/i.test(f) || !/(cache|results?)/i.test(rel))
                    continue;
                if (st.mtimeMs > latestRunArtifactMs)
                    latestRunArtifactMs = st.mtimeMs;
            }
        }
    }
    catch {
        latestRunArtifactMs = 0;
    }
    let paperOutline = null;
    let latestManuscriptMs = 0;
    try {
        const papersDir = join(workspace, 'papers');
        for (const d of readdirSync(papersDir)) {
            const dir = join(papersDir, d);
            if (!statSync(dir).isDirectory())
                continue;
            const outline = join(dir, 'paper-outlines.md');
            if (existsSync(outline)) {
                const st = statSync(outline);
                if (!paperOutline || st.mtimeMs > paperOutline.mtimeMs) {
                    paperOutline = { path: `papers/${d}/paper-outlines.md`, mtimeMs: st.mtimeMs };
                }
            }
            for (const rel of [join('latex', 'main.tex'), 'paper.md']) {
                const f = join(dir, rel);
                if (!existsSync(f))
                    continue;
                const st = statSync(f);
                if (st.mtimeMs > latestManuscriptMs)
                    latestManuscriptMs = st.mtimeMs;
            }
        }
    }
    catch {
        paperOutline = null;
        latestManuscriptMs = 0;
    }
    const hasActionState = existsSync(join(workspace, ACTION_STATE_FILE));
    const actionConstruction = summariseActionRecords(workspace);
    return { project, evidence, claims, decisions, plans, literatureEvidence, settledEvidence, hasExperiments, hasManuscript, topicCount, fulltextCount, budgetPlan, latestRunArtifactMs, hasActionState, actionConstruction, paperOutline, latestManuscriptMs };
}
export function judgeSignal(ctx, signal) {
    switch (signal) {
        case 'topic-proposed':
            return {
                satisfied: ctx.topicCount > 0,
                evidence: ctx.topicCount > 0
                    ? `research/topics.md 记录了 ${ctx.topicCount} 条研究话题`
                    : '尚无研究话题（`research/topics.md`）',
            };
        case 'problem-defined': {
            const questions = ctx.project?.questions?.length ?? 0;
            return {
                satisfied: questions > 0 && Boolean(ctx.project?.domain),
                evidence: questions > 0 ? `${questions} 个研究问题${ctx.project?.domain ? '、已定领域' : '（缺领域）'}` : '尚无研究问题',
            };
        }
        case 'literature-evidence':
            return {
                satisfied: ctx.literatureEvidence.length > 0,
                evidence: ctx.literatureEvidence.length > 0 ? `${ctx.literatureEvidence.length} 条文献证据` : '尚无文献证据（只有检索计划不算）',
            };
        case 'claims':
            return { satisfied: ctx.claims.length > 0, evidence: ctx.claims.length > 0 ? `${ctx.claims.length} 条主张` : '尚无主张／假设' };
        case 'method-plan': {
            const methodPlans = ctx.plans.filter((p) => /method|approach|design/i.test(p.id) || /方法|设计/.test(p.name));
            return {
                satisfied: methodPlans.length > 0,
                evidence: methodPlans.length > 0 ? `方法相关 Plan：${methodPlans.map((p) => p.id).join(', ')}` : '尚无方法设计的 Plan',
            };
        }
        case 'experiments':
            return { satisfied: ctx.hasExperiments, evidence: ctx.hasExperiments ? '存在 `experiments/`' : '尚无实验目录' };
        case 'settled-evidence':
            return {
                satisfied: ctx.settledEvidence.length > 0,
                evidence: ctx.settledEvidence.length > 0
                    ? `${ctx.settledEvidence.length} 条已确认证据`
                    : `尚无 confirmed 证据（现有 ${ctx.evidence.length} 条，均未确认）`,
            };
        case 'decisions':
            return { satisfied: ctx.decisions.length > 0, evidence: ctx.decisions.length > 0 ? `${ctx.decisions.length} 条决策记录` : '尚无决策记录' };
        case 'manuscript':
            return { satisfied: ctx.hasManuscript, evidence: ctx.hasManuscript ? '存在论文正文' : '尚无论文正文' };
        case 'resource-estimate': {
            const resourcePlans = ctx.plans.filter((p) => /resource|cost|feasibility|infrastructure/i.test(p.id) || /资源|成本|可行性|基础设施/.test(p.name));
            return {
                satisfied: resourcePlans.length > 0,
                evidence: resourcePlans.length > 0 ? `资源相关 Plan：${resourcePlans.map((p) => p.id).join(', ')}` : '尚无资源/可行性 Plan',
            };
        }
        case 'simulation-result': {
            const simEvidence = ctx.evidence.filter((e) => e.sourceKind === 'computation');
            return {
                satisfied: simEvidence.length > 0,
                evidence: simEvidence.length > 0 ? `${simEvidence.length} 条计算/仿真证据` : '尚无计算/仿真证据',
            };
        }
        case 'fulltext-analyzed': {
            const downloaded = ctx.fulltextCount > 0;
            const analyzed = ctx.literatureEvidence.length > 0;
            return {
                satisfied: downloaded && analyzed,
                evidence: downloaded && analyzed
                    ? `${ctx.fulltextCount} 篇全文已下载、${ctx.literatureEvidence.length} 条文献证据已记录`
                    : downloaded
                        ? `已下载 ${ctx.fulltextCount} 篇全文，但尚无文献证据（摘要/计划不算分析）`
                        : '尚无全文（`research/literature/fulltext/`）',
            };
        }
        case 'action-construction': {
            const { count, inBudget, latest } = ctx.actionConstruction;
            if (!ctx.hasActionState) {
                return {
                    satisfied: false,
                    evidence: `尚无动作状态（\`${ACTION_STATE_FILE}\`）—— 动作尚未写成可度量的设计`,
                };
            }
            if (count === 0 || !latest) {
                return { satisfied: false, evidence: '已有动作状态，但还没有任何构造评测记录（`research/action-construction.jsonl`）' };
            }
            const at = latest.at.slice(0, 16).replace('T', ' ');
            const cost = latest.cost === null ? 'n/a' : latest.cost.toFixed(2);
            if (!latest.feasible) {
                return {
                    satisfied: false,
                    evidence: `最近一次构造超出题面预算（cost ${cost} > budget ${latest.budget.toFixed(1)}，` +
                        `合规口径 0）—— 先改设计或上调预算，再发真实调用（${at}）`,
                };
            }
            return {
                satisfied: true,
                evidence: `最近一次构造在预算内：IG/cost ${latest.ig_per_cost.toFixed(4)}（占上界 ` +
                    `${(100 * latest.bound_share).toFixed(1)}%，cost ${cost} ≤ ${latest.budget.toFixed(1)}，${at}）；` +
                    `共 ${count} 条记录、${inBudget} 条在预算内`,
            };
        }
        case 'experiment-budget': {
            if (!ctx.budgetPlan) {
                return { satisfied: false, evidence: '尚无执行前预算（`plans/<run>-budget.md`）—— 未经用户确认不得发出真实调用' };
            }
            const fresh = ctx.budgetPlan.mtimeMs >= ctx.latestRunArtifactMs;
            const at = new Date(ctx.budgetPlan.mtimeMs).toISOString().slice(0, 16).replace('T', ' ');
            return {
                satisfied: fresh,
                evidence: fresh
                    ? `${ctx.budgetPlan.path}（${at}）不早于最近实验产物，可用于授权本次执行`
                    : `${ctx.budgetPlan.path}（${at}）早于最近实验产物 —— 预算已过期，需重新报预算并取得确认`,
            };
        }
        case 'paper-outline': {
            if (!ctx.paperOutline) {
                return { satisfied: false, evidence: '尚无论文大纲（`papers/<id>/paper-outlines.md`）—— 先定大纲再起草正文' };
            }
            const drifted = ctx.paperOutline.mtimeMs < ctx.latestManuscriptMs;
            const at = new Date(ctx.paperOutline.mtimeMs).toISOString().slice(0, 16).replace('T', ' ');
            return {
                satisfied: !drifted,
                evidence: drifted
                    ? `${ctx.paperOutline.path}（${at}）早于论文正文 —— 结构已漂移，需先改大纲再改正文`
                    : `${ctx.paperOutline.path}（${at}）不早于论文正文，可作为起草的结构依据`,
            };
        }
        default:
            return { satisfied: true, evidence: '该阶段未声明判定信号，不参与"当前阶段"判定' };
    }
}
//# sourceMappingURL=stage-signals.js.map