import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAPERS_DIR, PAPER_FILES, REQUIRED_PAPER_SECTIONS, hasSectionFor, normalizeSectionName, } from './paper-data.js';
import { buildEvidenceMap, paperDir, paperRelDir, readClaimMap, readPaper } from './paper.js';
import { parseListItems, stripFrontmatter } from './markdown.js';
import { listClaims } from './claims.js';
import { listEvidence } from './evidence.js';
import { loadResearchState } from './research-state.js';
function gapsPath(workspace, paperId) {
    return join(paperDir(workspace, paperId), PAPER_FILES.gaps);
}
export function listPaperGaps(workspace, paperId) {
    let source;
    try {
        source = readFileSync(gapsPath(workspace, paperId), 'utf8');
    }
    catch {
        return [];
    }
    const body = stripFrontmatter(source);
    const lines = body.split(/\r?\n/);
    const heads = [];
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^##\s+(G\d{1,4})\s*$/);
        if (m)
            heads.push({ index: i, id: m[1] });
    }
    const out = [];
    for (let h = 0; h < heads.length; h++) {
        const block = lines.slice(heads[h].index + 1, h + 1 < heads.length ? heads[h + 1].index : lines.length).join('\n');
        const field = (name) => {
            const m = block.match(new RegExp(`^\\*\\*${name}\\*\\*:\\s*(.*)$`, 'm')) ??
                block.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'));
            return m?.[1]?.trim() ?? '';
        };
        out.push({
            id: heads[h].id,
            type: (field('Type') || 'experimental-validation'),
            description: field('Description'),
            ...(field('Related Claim') ? { relatedClaim: field('Related Claim') } : {}),
            ...(field('Related Section') ? { relatedSection: field('Related Section') } : {}),
            ...(field('Suggested Capability') ? { suggestedSkill: field('Suggested Capability') } : {}),
            priority: (field('Priority') || 'medium'),
            detectedBy: (field('Detected By') || 'rule'),
            createdAt: field('Created At') || new Date().toISOString(),
            ...(field('Resolved') ? { resolved: { at: field('Resolved'), by: field('Resolved By') || 'user' } } : {}),
        });
    }
    return out;
}
export function serializePaperGaps(gaps) {
    const parts = [
        '# Research Gaps',
        '',
        '<!-- 论文当前缺什么。每条 Gap 只**推荐**能力，不触发执行（Stage 5 §15）。 -->',
        '',
    ];
    if (gaps.length === 0)
        parts.push('<!-- 规则检查未发现缺口。 -->', '');
    for (const g of gaps) {
        parts.push(`## ${g.id}`, '');
        parts.push(`**Type**: ${g.type}`);
        parts.push(`**Description**: ${g.description}`);
        if (g.relatedClaim)
            parts.push(`**Related Claim**: ${g.relatedClaim}`);
        if (g.relatedSection)
            parts.push(`**Related Section**: ${g.relatedSection}`);
        if (g.suggestedSkill)
            parts.push(`**Suggested Capability**: ${g.suggestedSkill}`);
        parts.push(`**Priority**: ${g.priority}`);
        parts.push(`**Detected By**: ${g.detectedBy}`);
        parts.push(`**Created At**: ${g.createdAt}`);
        if (g.resolved)
            parts.push(`**Resolved**: ${g.resolved.at}`, `**Resolved By**: ${g.resolved.by}`);
        parts.push('');
    }
    return parts.join('\n').trim() + '\n';
}
export function writePaperGaps(workspace, paperId, gaps) {
    mkdirSync(paperDir(workspace, paperId), { recursive: true });
    writeFileSync(gapsPath(workspace, paperId), serializePaperGaps(gaps), 'utf8');
    return `${paperRelDir(paperId)}/${PAPER_FILES.gaps}`;
}
export function nextGapId(existing) {
    const max = existing.reduce((n, g) => Math.max(n, Number(g.id.replace(/^G/, '')) || 0), 0);
    return `G${String(max + 1).padStart(3, '0')}`;
}
export const GAP_SKILL_HINTS = {
    'unsupported-claim': 'evidence-assessment',
    'contested-claim': 'comparative-analysis',
    'missing-evidence': 'experiment-design',
    'evidence-without-artifact': 'reproducible-implementation-spec',
    'missing-ablation': 'ablation-design',
    'experimental-validation': 'evaluation-protocol',
    'missing-section': 'paper-architecture',
    'thin-section': 'section-drafting',
    'unreferenced-evidence': 'section-drafting',
    'no-claim-map': 'section-drafting',
    'outdated-related-work': 'literature-review',
    reproducibility: 'reproducible-implementation-spec',
};
export function detectPaperGaps(workspace, paperId) {
    const paper = readPaper(workspace, paperId);
    if (!paper)
        return [];
    const out = [];
    const sectionNames = paper.sections.map((s) => s.title);
    for (const want of REQUIRED_PAPER_SECTIONS) {
        if (!hasSectionFor(sectionNames, want)) {
            const priority = want === 'Abstract' || want === 'Method' ? 'high' : 'medium';
            out.push({
                type: 'missing-section',
                description: `The manuscript has no \`${want}\` section.`,
                relatedSection: want,
                priority,
            });
        }
    }
    for (const s of paper.sections) {
        const substantive = s.body.replace(/<!--[\s\S]*?-->/g, '').trim();
        if (substantive.length === 0) {
            out.push({
                type: 'thin-section',
                description: `Section \`${s.title}\` has no substantive content (only a placeholder).`,
                relatedSection: s.title,
                priority: ['method', 'experiments', 'results'].includes(s.title.toLowerCase()) ? 'high' : 'low',
            });
        }
    }
    const claims = readClaimMap(workspace, paperId);
    const researchClaims = new Map(listClaims(workspace).map((c) => [c.id, c]));
    for (const c of claims) {
        const authoritative = researchClaims.get(c.id);
        const evidence = authoritative?.evidence ?? c.evidence;
        const contradictions = authoritative?.contradictions ?? c.contradictions;
        const status = (authoritative?.status ?? c.status ?? '').toLowerCase();
        const inManuscript = c.sections.length > 0;
        const settled = status === 'rejected' || status === 'superseded';
        if (!inManuscript || settled)
            continue;
        if (evidence.length === 0) {
            out.push({
                type: 'unsupported-claim',
                description: `Claim ${c.id} appears in the manuscript with no supporting evidence.`,
                relatedClaim: c.id,
                ...(c.sections[0] ? { relatedSection: c.sections[0] } : {}),
                priority: 'high',
            });
        }
        if (contradictions.length > 0) {
            out.push({
                type: 'contested-claim',
                description: `Claim ${c.id} has contradicting evidence (${contradictions.join(', ')}) that the manuscript does not address.`,
                relatedClaim: c.id,
                ...(c.sections[0] ? { relatedSection: c.sections[0] } : {}),
                priority: 'high',
            });
        }
    }
    const evidenceIds = new Set(listEvidence(workspace).map((e) => e.id));
    for (const c of claims) {
        if (!researchClaims.has(c.id)) {
            out.push({
                type: 'missing-evidence',
                description: `The manuscript cites claim ${c.id}, but no such claim is recorded in the research state.`,
                relatedClaim: c.id,
                priority: 'high',
            });
        }
    }
    for (const e of listEvidence(workspace)) {
        if (e.provenance.rawArtifacts.length === 0 && e.status !== 'rejected') {
            out.push({
                type: 'evidence-without-artifact',
                description: `Evidence ${e.id} (${e.name}) has no raw artifact reference, so it cannot be reproduced or checked.`,
                priority: 'medium',
            });
        }
    }
    const map = buildEvidenceMap(workspace, paperId);
    const claimsFile = join(paperDir(workspace, paperId), PAPER_FILES.claims);
    const mappedClaims = claims.filter((c) => c.sections.length > 0);
    if (!existsSync(claimsFile) && mappedClaims.length === 0 && listEvidence(workspace).length > 0) {
        out.push({
            type: 'no-claim-map',
            description: 'The manuscript has no Claim/Evidence map (no `claims.md`, and the text references no Claim ids), ' +
                'so "which section does this evidence support?" cannot be answered for any of it. ' +
                'Until that map exists, per-evidence "unused" reports would be noise, not findings.',
            priority: 'medium',
        });
    }
    else {
        for (const entry of map) {
            if (entry.sections.length === 0) {
                out.push({
                    type: 'unreferenced-evidence',
                    description: `Evidence ${entry.id} is recorded but never used in the manuscript. (Deleting it would change nothing.)`,
                    priority: 'low',
                });
            }
        }
        const usedEvidence = new Set(map.map((m) => m.id));
        for (const e of listEvidence(workspace)) {
            if (!usedEvidence.has(e.id) && e.status === 'verified') {
                out.push({
                    type: 'unreferenced-evidence',
                    description: `Verified evidence ${e.id} is not referenced anywhere in the manuscript — either use it or record why it is excluded.`,
                    priority: 'medium',
                });
            }
        }
    }
    void evidenceIds;
    const hasExperiment = paper.sections.some((s) => /experiment|result/i.test(s.title) && s.body.replace(/<!--[\s\S]*?-->/g, '').trim().length > 80);
    const mentionsAblation = /ablation/i.test(paper.manuscript);
    const hasAblationEvidence = listEvidence(workspace).some((e) => /ablation/i.test(e.name) || /ablation/i.test(e.type));
    if (hasExperiment && !mentionsAblation && !hasAblationEvidence) {
        out.push({
            type: 'missing-ablation',
            description: 'The manuscript reports experiments but contains no ablation. There is no evidence isolating which component causes the reported effect.',
            relatedSection: 'Experiments',
            priority: 'high',
        });
    }
    const reproText = paper.sections
        .filter((s) => /method|experiment/i.test(s.title))
        .map((s) => s.body)
        .join('\n');
    if (reproText.length > 80 &&
        !/(dataset|data set|benchmark|seed|environment|version|hyperparameter|hyper-parameter)/i.test(reproText)) {
        out.push({
            type: 'reproducibility',
            description: 'The method/experiment sections do not mention dataset, seeds, environment or hyper-parameters, so the result cannot be reproduced from the paper.',
            priority: 'medium',
        });
    }
    const state = loadResearchState(workspace);
    const openQ = state?.dimensions['Open Questions'];
    if (openQ) {
        for (const q of parseListItems(openQ)) {
            const key = q.split(/\s+/).slice(0, 4).join(' ').toLowerCase();
            if (key.length > 12 && !paper.manuscript.toLowerCase().includes(key)) {
                out.push({
                    type: 'missing-section',
                    description: `Open research question not addressed in the paper: "${q}"`,
                    relatedSection: 'Discussion',
                    priority: 'medium',
                });
            }
        }
    }
    return out;
}
export function mergeDetectedGaps(existing, detected) {
    const key = (g) => {
        return `${g.type}|${g.relatedClaim ?? ''}|${g.relatedSection ?? ''}|${g.description.slice(0, 60)}`;
    };
    const seen = new Set(existing.filter((g) => !g.resolved).map(key));
    const added = [];
    const gaps = [...existing];
    for (const d of detected) {
        if (seen.has(key(d)))
            continue;
        const gap = {
            id: nextGapId(gaps),
            type: d.type,
            description: d.description,
            ...(d.relatedClaim ? { relatedClaim: d.relatedClaim } : {}),
            ...(d.relatedSection ? { relatedSection: d.relatedSection } : {}),
            ...(GAP_SKILL_HINTS[d.type] ? { suggestedSkill: GAP_SKILL_HINTS[d.type] } : {}),
            priority: d.priority,
            detectedBy: 'rule',
            createdAt: new Date().toISOString(),
        };
        gaps.push(gap);
        added.push(gap);
        seen.add(key(d));
    }
    return { gaps, added };
}
export function detectAndRecordGaps(workspace, paperId) {
    const existing = listPaperGaps(workspace, paperId);
    const merged = mergeDetectedGaps(existing, detectPaperGaps(workspace, paperId));
    const path = writePaperGaps(workspace, paperId, merged.gaps);
    return { ...merged, path };
}
export function recordPaperGap(workspace, paperId, input) {
    const gaps = listPaperGaps(workspace, paperId);
    const gap = {
        ...input,
        id: nextGapId(gaps),
        detectedBy: input.detectedBy ?? 'agent',
        createdAt: new Date().toISOString(),
        ...(input.suggestedSkill ?? GAP_SKILL_HINTS[input.type]
            ? { suggestedSkill: input.suggestedSkill ?? GAP_SKILL_HINTS[input.type] }
            : {}),
    };
    const next = [...gaps, gap];
    const path = writePaperGaps(workspace, paperId, next);
    return { gap, path };
}
export function resolvePaperGap(workspace, paperId, gapId, note) {
    const gaps = listPaperGaps(workspace, paperId);
    const i = gaps.findIndex((g) => g.id === gapId);
    if (i < 0)
        return undefined;
    gaps[i] = {
        ...gaps[i],
        resolved: { at: new Date().toISOString(), by: 'user', ...(note ? { note } : {}) },
    };
    writePaperGaps(workspace, paperId, gaps);
    return gaps;
}
export function prioritizeGaps(gaps) {
    const rank = { high: 0, medium: 1, low: 2 };
    return [...gaps].sort((a, b) => {
        if (Boolean(a.resolved) !== Boolean(b.resolved))
            return a.resolved ? 1 : -1;
        return rank[a.priority] - rank[b.priority] || a.id.localeCompare(b.id);
    });
}
export function recommendCapabilities(workspace, paperId, knownSkillIds) {
    const known = new Set(knownSkillIds);
    return prioritizeGaps(listPaperGaps(workspace, paperId))
        .filter((g) => !g.resolved)
        .map((g) => {
        const skillId = g.suggestedSkill ?? GAP_SKILL_HINTS[g.type];
        const usable = skillId && known.has(skillId) ? skillId : undefined;
        return {
            gapId: g.id,
            gapType: g.type,
            gapDescription: g.description,
            priority: g.priority,
            ...(usable ? { skillId: usable } : {}),
            ...(usable ? { suggestedPlanPath: `plans/${usable}.md` } : {}),
            executed: false,
        };
    });
}
export function gapSummary(gaps) {
    const byType = {};
    for (const g of gaps)
        byType[g.type] = (byType[g.type] ?? 0) + 1;
    const open = gaps.filter((g) => !g.resolved);
    return {
        total: gaps.length,
        open: open.length,
        high: open.filter((g) => g.priority === 'high').length,
        byType,
    };
}
export function paperExists(workspace, paperId) {
    return existsSync(join(workspace, PAPERS_DIR, paperId));
}
export function paperTitle(paper) {
    return paper.metadata.title ?? paper.manuscript.match(/^#\s+(.+)$/m)?.[1] ?? paper.id;
}
export { normalizeSectionName };
//# sourceMappingURL=paper-gaps.js.map