import { isAbsolute, relative, resolve } from 'node:path';
import { Service } from '@deepseek-ai/cordis';
import { isResearchWorkspace, loadPaper, loadProject } from './workspace.js';
import { researchTargetsForSession } from './session-workspace.js';
import { recommendSkills, skillSummaries } from './library.js';
import { assessResearchProcess, PROCESS_SKILL_ID } from './research-process.js';
import { BASE_SECTION_HEADER, USER_SECTION_HEADER } from './skill-customization.js';
import { buildSignalContext } from './stage-signals.js';
import { assessPrerequisites, renderUnmetPrerequisites } from './prerequisites.js';
import { buildResearchIndex, loadResearchState, openQuestions } from './research-state.js';
import { getActivePaperId, listPapers } from './paper.js';
import { paperStatusSummary } from './paper-evolution.js';
import { prioritizeGaps, listPaperGaps } from './paper-gaps.js';
import { listAllOutputs } from './output.js';
import { OUTPUT_DIRS } from './output-data.js';
import { listPlans } from './plan-library.js';
import { listSystemSkills, skillPurpose, skillWhenToUse } from './skills.js';
export const RESEARCH_CONTEXT_ORDER = 205;
export const RESEARCH_GUIDE_ORDER = 400;
export const RESEARCH_CONTEXT_NAME = 'convfusion:research-context';
export const RESEARCH_STATE_REF = 'research-state.md';
export const RESEARCH_GUIDE_NAME = 'convfusion:research-guide';
export const RESEARCH_GUIDE_TEXT = [
    '# Research project mode',
    '',
    'This session is attached to a long-lived ConvFusion research project.',
    'All research files live under one research root — by default the `workspace/` ' +
        'subdirectory of the session workspace (the context below states the actual root ' +
        'for this session).',
    'The research context below reflects that project as it currently stands.',
    '',
    'How to work here:',
    '',
    '- Treat the research context as the authoritative state of the project.',
    '- Decide what the project needs next from the state, the user message and the',
    '  available skills — there is no fixed pipeline to follow, and no step order',
    '  to complete.',
    '- When a skill matches what the project needs, read that skill file and follow',
    '  its method. Skills are research methods, not commands.',
    '- When a task needs substantial execution (experiments, coding, data work),',
    '  write the plan into `plans/*.md` first so the user can review it, then carry',
    '  it out with the native tools.',
    '- Keep research knowledge in the workspace (`project.md`, `research-state.md`,',
    '  `plans/`, `research/`, `papers/`), not only in the conversation.',
    '',
    'Language:',
    '',
    '- **Talk to the user in the language they use.** Answer in the language of the user',
    '  message — 中文提问就用中文回答，English in English — for explanations, questions,',
    '  progress reports and plan summaries alike. Never switch the user to English just',
    '  because the system prompt, skills and this note are written in English.',
    '- **Write paper materials and data in English**, whatever the conversation language:',
    '  the manuscript and everything under `papers/` (LaTeX source, figures, captions,',
    '  tables, references), experiment code and configuration, datasets, result files',
    '  and logs. These are shared artefacts that outlive the conversation.',
    '- Everything else — plans, research state and other working notes — follows the',
    '  conversation language; the user reads them, so do not make them a wall of English.',
].join('\n');
export function extractProcessGuidance(composed) {
    if (!composed)
        return undefined;
    const userAt = composed.indexOf(USER_SECTION_HEADER);
    if (userAt < 0)
        return undefined;
    const baseAt = composed.indexOf(BASE_SECTION_HEADER);
    const block = composed.slice(userAt + USER_SECTION_HEADER.length, baseAt < 0 ? undefined : baseAt).trim();
    if (!block)
        return undefined;
    const heading = /^##\s+Research Method\s*$/m.exec(block);
    if (!heading)
        return undefined;
    const after = block.slice(heading.index + heading[0].length);
    const next = /^##\s+\S/m.exec(after);
    const picked = (next ? after.slice(0, next.index) : after).trim();
    const withoutStages = picked.replace(/```[^\n]*\n[\s\S]*?```/g, (fenced) => /^[ \t]*stage:/m.test(fenced) ? '' : fenced);
    const cleaned = withoutStages
        .split(/\r?\n/)
        .filter((line) => !/^[^：:]{0,40}[：:]$/.test(line.trim()))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    return cleaned || undefined;
}
export function collectResearchContext(source) {
    const ws = source.workspace;
    const activePaperId = getActivePaperId(ws);
    const allPapers = listPapers(ws).map((p) => ({
        id: p.id,
        title: p.metadata.title,
        status: p.metadata.status,
        version: p.metadata.version,
        track: p.metadata.researchTrack,
        type: p.metadata.paperType,
        active: p.id === activePaperId,
    }));
    const paper = loadPaper(ws, activePaperId);
    let rootPrefix;
    if (source.sessionWorkspace) {
        const rel = relative(resolve(source.sessionWorkspace), resolve(ws));
        if (rel && rel !== '.' && !isAbsolute(rel) && !rel.startsWith('..'))
            rootPrefix = rel;
    }
    const suggestedSkills = suggestSkillsFor(ws, source.userInput, source.skillContent);
    const prereqWarnings = new Map();
    if (suggestedSkills.length > 0) {
        const signalCtx = buildSignalContext(ws);
        const statuses = assessPrerequisites(suggestedSkills.map((s) => ({ id: s.id, content: source.skillContent?.(s.id) })), signalCtx);
        for (const st of statuses) {
            if (!st.satisfied)
                prereqWarnings.set(st.skillId, renderUnmetPrerequisites(st));
        }
    }
    return {
        ...(rootPrefix ? { rootPrefix } : {}),
        researchRoot: resolve(ws),
        project: loadProject(ws),
        activePaperId,
        allPapers,
        paperTitle: paper.title,
        paperExcerpt: paper.excerpt,
        plans: listPlans(ws),
        skills: skillSummaries(ws),
        process: assessResearchProcess(ws, { ...(source.skillContent ? { skillContent: source.skillContent } : {}) }),
        ...(() => {
            const guidance = extractProcessGuidance(source.skillContent?.(PROCESS_SKILL_ID));
            return guidance ? { processGuidance: guidance } : {};
        })(),
        suggestedSkills,
        prereqWarnings,
        state: loadResearchState(ws),
        index: buildResearchIndex(ws),
        openQuestions: openQuestions(ws),
        paper: paperStatusSummary(ws, activePaperId) ?? null,
        paperGaps: prioritizeGaps(listPaperGaps(ws, activePaperId)).filter((g) => !g.resolved),
        outputs: listAllOutputs(ws).map((o) => ({
            id: o.id,
            type: o.type,
            status: o.status,
            version: o.version,
            title: o.title,
            relPath: o.relPath,
        })),
    };
}
const MAX_SUGGESTED_SKILLS = 6;
function suggestSkillsFor(ws, userInput, skillContent) {
    const out = [];
    const seen = new Set();
    const add = (s) => {
        if (seen.has(s.id) || out.length >= MAX_SUGGESTED_SKILLS)
            return;
        seen.add(s.id);
        out.push(s);
    };
    const toSummary = (e) => ({
        id: e.document.id,
        name: e.document.name,
        purpose: e.purpose,
        whenToUse: e.whenToUse,
        ...(e.document.category ? { category: e.document.category } : {}),
        type: e.document.type,
        path: e.document.relPath,
    });
    const input = (userInput ?? '').trim();
    if (input) {
        for (const e of recommendSkills(ws, { topic: input, keywords: [input] }))
            add(toSummary(e));
    }
    const process = assessResearchProcess(ws, { ...(skillContent ? { skillContent } : {}) });
    if (process.current) {
        const all = listSystemSkills().filter((d) => d.status === 'active');
        for (const doc of all) {
            if ((doc.category ?? '').split('/')[0] !== process.current.stage.category)
                continue;
            add({
                id: doc.id,
                name: doc.name,
                purpose: skillPurpose(doc),
                whenToUse: skillWhenToUse(doc),
                ...(doc.category ? { category: doc.category } : {}),
                type: doc.type,
                path: doc.relPath,
            });
        }
    }
    return out;
}
function isRelevant(text, input) {
    if (!input)
        return false;
    const haystack = input.toLowerCase();
    const needle = text.toLowerCase().trim();
    if (needle.length < 3)
        return false;
    if (haystack.includes(needle))
        return true;
    const words = needle.split(/[\s\-_/]+/).filter((w) => w.length >= 4);
    return words.length > 0 && words.some((w) => haystack.includes(w));
}
export function renderResearchContext(ctx, userInput = '') {
    if (!ctx.project)
        return '';
    const lines = [];
    lines.push('# Current research context');
    lines.push('');
    const p = ctx.project;
    const root = ctx.rootPrefix ? `${ctx.rootPrefix}/` : '';
    lines.push('## Research project');
    lines.push('');
    if (ctx.researchRoot) {
        const relativeNote = ctx.rootPrefix ? ` (\`${root}\` relative to the session workspace)` : '';
        lines.push(`- Files root: \`${ctx.researchRoot}\`${relativeNote} — all research files live there; ` +
            'every path in this context is relative to that root. The root is fixed to the directory ' +
            'the session was created in: changing the working directory (`cd`) does not move it, so ' +
            'resolve research paths against the absolute root above, not against the current directory.');
    }
    else if (ctx.rootPrefix) {
        lines.push(`- Files root: \`${root}\` — all research files live in this subdirectory of the session ` +
            'workspace; every path in this context is relative to that root.');
    }
    lines.push(`- Topic: ${p.topic}`);
    if (p.initialTopic && p.initialTopic !== p.topic)
        lines.push(`- Initial topic: ${p.initialTopic}`);
    if (p.domain)
        lines.push(`- Domain: ${p.domain}`);
    if (p.goal)
        lines.push(`- Goal: ${p.goal}`);
    if (p.questions && p.questions.length > 0) {
        lines.push('- Open questions:');
        for (const q of p.questions)
            lines.push(`  - ${q}`);
    }
    lines.push('');
    if (ctx.allPapers.length > 0) {
        lines.push('## Papers in workspace');
        lines.push('');
        lines.push(`Current active paper: **${ctx.activePaperId}**`);
        lines.push('');
        for (const p of ctx.allPapers) {
            const flags = [
                p.active ? '✅ active' : '',
                p.track ? `track: ${p.track}` : '',
                p.type ? `type: ${p.type}` : ''
            ].filter(Boolean).join(' | ');
            lines.push(`- ${p.active ? '*' : ' '} \`${p.id}\` v${p.version} [${p.status}] — ${p.title ?? '(untitled)'}`);
            if (flags)
                lines.push(`    ${flags}`);
        }
        lines.push(`- Use \`research_paper action=switch paper=<id/alias>\` to switch active paper.`);
        lines.push('');
    }
    if (ctx.paperTitle || ctx.paperExcerpt) {
        lines.push(`## Current active paper (${ctx.activePaperId})`);
        lines.push('');
        if (ctx.paperTitle)
            lines.push(`- Title: ${ctx.paperTitle}`);
        const wantsPaper = /\b(paper|manuscript|section|abstract|writ|论文|写作|章节)\b/i.test(userInput);
        if (!userInput || wantsPaper) {
            if (ctx.paperExcerpt) {
                lines.push('');
                lines.push('Excerpt:');
                lines.push('');
                lines.push(ctx.paperExcerpt);
            }
        }
        else {
            lines.push(`- (Full manuscript available at \`${root}papers/${ctx.activePaperId}/\`; read it when the task needs it.)`);
        }
        lines.push('');
    }
    if (ctx.plans.length > 0) {
        lines.push('## Plans');
        lines.push('');
        for (const plan of ctx.plans) {
            const status = plan.status ? ` [${plan.status}]` : '';
            lines.push(`- \`${root}${plan.path}\` — ${plan.title}${status}`);
        }
        lines.push('');
    }
    if (ctx.state) {
        const established = Object.entries(ctx.state.dimensions)
            .filter(([, v]) => v)
            .map(([k]) => k);
        const maturity = Object.entries(ctx.state.maturity)
            .filter(([, v]) => v && v !== 'Unknown')
            .map(([k, v]) => `${k}=${v}`);
        lines.push('## Research state');
        lines.push('');
        lines.push(`- Version: v${ctx.state.version}`);
        if (established.length > 0)
            lines.push(`- Established dimensions: ${established.join(', ')}`);
        else
            lines.push('- Established dimensions: none yet (an empty state is normal early on)');
        if (maturity.length > 0)
            lines.push(`- Maturity: ${maturity.join(', ')}`);
        lines.push(`- Full state: \`${root}${RESEARCH_STATE_REF}\``);
        lines.push('');
    }
    if (ctx.index && (ctx.index.unsupportedClaims.length > 0 || ctx.index.contestedClaims.length > 0)) {
        lines.push('## Evidence gaps');
        lines.push('');
        if (ctx.index.unsupportedClaims.length > 0) {
            lines.push(`- Claims with no supporting evidence yet: ${ctx.index.unsupportedClaims.join(', ')}`);
        }
        if (ctx.index.contestedClaims.length > 0) {
            lines.push(`- Claims with contradicting evidence: ${ctx.index.contestedClaims.join(', ')}`);
        }
        if (ctx.index.evidenceWithoutRawArtifact.length > 0) {
            lines.push(`- Evidence lacking a raw artifact reference: ${ctx.index.evidenceWithoutRawArtifact.join(', ')} (provenance is incomplete)`);
        }
        lines.push('');
    }
    if (ctx.openQuestions.length > 0) {
        lines.push('## Open questions');
        lines.push('');
        for (const q of ctx.openQuestions)
            lines.push(`- ${q}`);
        lines.push('');
    }
    if (ctx.paper) {
        const p = ctx.paper;
        lines.push('## Paper');
        lines.push('');
        lines.push(`- Title: ${p.title}`);
        lines.push(`- Version: v${p.version} [${p.status}]`);
        lines.push(`- Sections with content: ${p.sections.substantive}/${p.sections.total}`);
        lines.push(`- Claims: ${p.claims.total}${p.claims.withoutEvidence ? ` (${p.claims.withoutEvidence} without evidence)` : ''}`);
        lines.push(`- Evidence used in the manuscript: ${p.evidence.usedInManuscript}/${p.evidence.total}`);
        if (p.maturity.established.length)
            lines.push(`- Maturity established: ${p.maturity.established.join(', ')}`);
        if (p.openProposals > 0)
            lines.push(`- ${p.openProposals} revision proposal(s) awaiting your review`);
        lines.push(`- Paper files: \`${root}papers/${p.paperId}/\``);
        lines.push('');
    }
    if (ctx.outputs.length > 0) {
        lines.push('## Research outputs');
        lines.push('');
        lines.push('The same research expressed in other forms (a paper is one of them):');
        lines.push('');
        for (const o of ctx.outputs) {
            lines.push(`- \`${o.id}\` [${o.status}] v${o.version} (${o.type}) — ${o.title}  · \`${root}${o.relPath}\``);
        }
        const drafts = ctx.outputs.filter((o) => o.status === 'draft').length;
        if (drafts > 0)
            lines.push('', `${drafts} output(s) are drafts awaiting review.`);
        lines.push('');
        void OUTPUT_DIRS;
    }
    if (ctx.paperGaps.length > 0) {
        lines.push('## Current paper gaps');
        lines.push('');
        lines.push('These are what the paper is missing right now (from rule checks + recorded notes):');
        lines.push('');
        for (const g of ctx.paperGaps.slice(0, 6)) {
            lines.push(`- [${g.priority}] ${g.type}: ${g.description}${g.suggestedSkill ? ` (a suitable skill: \`${g.suggestedSkill}\`)` : ''}`);
        }
        if (ctx.paperGaps.length > 6)
            lines.push(`- …and ${ctx.paperGaps.length - 6} more`);
        lines.push('');
        lines.push('Gaps only *suggest* what could be done — decide yourself what to act on.');
        lines.push('');
    }
    if (ctx.process.stages.length > 0) {
        lines.push('## Research process');
        lines.push('');
        if (ctx.process.current) {
            lines.push(`Current stage: **${ctx.process.current.stage.label}** — ${ctx.process.current.stage.produces}.`);
            const stageState = ctx.process.current.stage.state ?? [];
            if (stageState.length > 0) {
                lines.push(`Write-back: this stage's results belong in the Research State dimension(s) ` +
                    `${stageState.map((d) => `\`${d}\``).join(' / ')} — use \`research_state_propose\` ` +
                    `(artifact-indexed dimensions are auto-synced into \`${RESEARCH_STATE_REF}\`).`);
            }
            lines.push(`Basis: ${ctx.process.current.evidence}.`);
        }
        else {
            lines.push('Every stage of the research process has landed artifacts; there is no obvious missing step.');
        }
        const landed = ctx.process.stages.filter((s) => s.satisfied).map((s) => s.stage.label);
        const pending = ctx.process.missing.map((s) => s.stage.label);
        if (landed.length > 0)
            lines.push(`Landed: ${landed.join(' → ')}`);
        if (pending.length > 0)
            lines.push(`Not yet: ${pending.join(' · ')}`);
        lines.push('');
        if (ctx.processGuidance) {
            lines.push("## Research process (this project's own flow)");
            lines.push('');
            lines.push(ctx.processGuidance);
            lines.push('');
            lines.push('This flow is defined by the researcher for this project — follow it when choosing the next ' +
                'step; where it is more specific, it takes precedence.');
            lines.push('');
        }
        lines.push('The stage list above is a description of the research assets, not a procedure to follow: ' +
            'stages do not gate anything, and you may work on any of them in any order the research ' +
            'actually needs.');
        lines.push('');
    }
    if (ctx.skills.length > 0) {
        lines.push('## Research skills');
        lines.push('');
        lines.push(`The capability library holds ${ctx.skills.length} research skills; the full catalogue and its ` +
            'on-demand loading are provided by the native skill list. Load a skill before following its method.');
        if (ctx.suggestedSkills.length > 0) {
            lines.push('');
            lines.push('Possibly relevant to this request (navigation only — no execution order):');
            for (const s of ctx.suggestedSkills) {
                const purpose = s.purpose ? ` — ${s.purpose.split('\n')[0]}` : '';
                const warning = ctx.prereqWarnings.get(s.id);
                lines.push(`- **${s.name}** (\`${s.path}\`)${purpose}${warning ? ` · ⚠ 前置未满足: ${warning}` : ''}`);
            }
        }
        lines.push('');
    }
    return lines.join('\n').trim();
}
function agentIdOf(context) {
    const agent = context?.agent;
    const id = agent?.id;
    return typeof id === 'string' && id.trim() ? id : undefined;
}
export class ResearchContextService extends Service {
    resolveWorkspace;
    resolveSessionWorkspace;
    skillContent;
    lastRendered = '';
    lastWorkspace = '';
    constructor(ctx, resolveWorkspace, skillContent, resolveSessionWorkspace) {
        super(ctx, 'convfusionResearch');
        this.resolveWorkspace = resolveWorkspace;
        this.skillContent = skillContent;
        this.resolveSessionWorkspace = resolveSessionWorkspace;
    }
    get current() {
        return this.lastRendered;
    }
    get workspace() {
        return this.lastWorkspace;
    }
    targetsFor(context) {
        const agentId = agentIdOf(context);
        const viaSession = researchTargetsForSession(this.ctx, agentId);
        if (viaSession)
            return viaSession;
        return { root: this.resolveWorkspace(), session: this.resolveSessionWorkspace?.() ?? '' };
    }
    mount() {
        const disposers = [];
        const guide = {
            name: RESEARCH_GUIDE_NAME,
            order: RESEARCH_GUIDE_ORDER,
            interpolate: false,
            text: (context) => (isResearchWorkspace(this.targetsFor(context).root) ? RESEARCH_GUIDE_TEXT : ''),
        };
        disposers.push(this.ctx.systemPrompt.section(guide));
        const snapshot = {
            name: RESEARCH_CONTEXT_NAME,
            order: RESEARCH_CONTEXT_ORDER,
            interpolate: false,
            required: true,
            text: (context) => {
                const targets = this.targetsFor(context);
                const ws = targets.root;
                this.lastWorkspace = ws;
                if (!isResearchWorkspace(ws)) {
                    this.lastRendered = '';
                    return '';
                }
                const collected = collectResearchContext({
                    workspace: ws,
                    ...(this.skillContent ? { skillContent: this.skillContent } : {}),
                    ...(targets.session ? { sessionWorkspace: targets.session } : {}),
                });
                const rendered = renderResearchContext(collected);
                this.lastRendered = rendered;
                return rendered;
            },
        };
        disposers.push(this.ctx.systemPrompt.context(snapshot));
        return disposers;
    }
}
//# sourceMappingURL=context.js.map