const SYSTEM_TAXONOMY = [
    {
        group: 'global-capabilities',
        name: 'Global Capabilities',
        leaves: [['research-process', 'Research Process']],
    },
    {
        group: 'research-understanding',
        name: 'Research Understanding',
        leaves: [
            ['input-understanding', 'Input Understanding'],
            ['research-intent-assessment', 'Research Intent Assessment'],
            ['research-topic-proposal', 'Research Topic Proposal'],
            ['research-domain-profiling', 'Research Domain Profiling'],
            ['research-foundation-assessment', 'Research Foundation Assessment'],
            ['research-direction-steering', 'Research Direction Steering'],
        ],
    },
    {
        group: 'literature',
        name: 'Literature',
        leaves: [
            ['literature-search', 'Literature Search'],
            ['literature-screening', 'Literature Screening'],
            ['paper-fulltext-download', 'Paper Full-Text Download'],
            ['literature-review', 'Literature Review'],
            ['research-landscape', 'Research Landscape'],
        ],
    },
    {
        group: 'innovation',
        name: 'Innovation',
        leaves: [
            ['research-theme-generation', 'Research Theme Generation'],
            ['innovation-gap-analysis', 'Innovation Gap Analysis'],
            ['idea-novelty-assessment', 'Idea Novelty Assessment'],
            ['hypothesis-formulation', 'Hypothesis Formulation'],
            ['contribution-design', 'Contribution Design'],
        ],
    },
    {
        group: 'research-planning',
        name: 'Research Planning',
        leaves: [
            ['research-strategy-portfolio', 'Research Strategy Portfolio'],
            ['research-method-design', 'Research Method Design'],
            ['experiment-pipeline-design', 'Experiment Pipeline Design'],
            ['plan-risk-assessment', 'Plan Risk Assessment'],
            ['research-risk-assessment', 'Research Risk Assessment'],
        ],
    },
    {
        group: 'resource-estimation',
        name: 'Resource Estimation',
        leaves: [
            ['resource-requirement-estimation', 'Resource Requirement Estimation'],
            ['infrastructure-cost-selection', 'Infrastructure Cost Selection'],
            ['feasibility-cost-and-resource-plan', 'Feasibility, Cost and Resource Plan'],
        ],
    },
    {
        group: 'research-decision',
        name: 'Research Decision',
        leaves: [
            ['research-topic-ranking', 'Research Topic Ranking'],
            ['research-direction', 'Research Direction'],
            ['research-direction-selection', 'Research Direction Selection'],
            ['go-no-go-decision', 'Go / No-Go Decision'],
        ],
    },
    {
        group: 'experiment',
        name: 'Experiment',
        leaves: [
            ['experiment-design', 'Experiment Design'],
            ['simulation-baseline', 'Simulation Baseline'],
            ['dataset-selection', 'Dataset Selection'],
            ['baseline-selection', 'Baseline Selection'],
            ['evaluation-protocol', 'Evaluation Protocol'],
            ['ablation-design', 'Ablation Design'],
            ['reproducible-implementation-spec', 'Reproducible Implementation Spec'],
            ['method-implementation-spec', 'Method Implementation Specification'],
            ['result-analysis', 'Result Analysis'],
            ['comparative-analysis', 'Comparative Analysis'],
            ['evidence-assessment', 'Evidence Assessment'],
        ],
    },
    {
        group: 'academic-writing',
        name: 'Academic Writing',
        leaves: [
            ['venue-fit-decision', 'Venue Fit Decision'],
            ['paper-architecture', 'Paper Architecture'],
            ['research-narrative', 'Research Narrative'],
            ['section-drafting', 'Section Drafting'],
            ['equation-formalization', 'Equation Formalization'],
            ['visual-evidence-selection', 'Visual Evidence Selection'],
            ['paper-diagrams', 'Paper Diagrams'],
            ['manuscript-revision', 'Manuscript Revision'],
            ['submission-compile-and-format', 'Submission Compile and Format'],
            ['technical-report-writing', 'Technical Report Writing'],
            ['patent-drafting', 'Patent Drafting'],
            ['presentation-design', 'Presentation Design'],
        ],
    },
    {
        group: 'review',
        name: 'Review',
        leaves: [
            ['research-direction-review', 'Research Direction Review'],
            ['research-quality-review', 'Research Quality Review'],
            ['experimental-evidence-review', 'Experimental Evidence Review'],
            ['paper-claim-review', 'Paper and Claim Review'],
            ['pre-submission-review', 'Pre-submission Review'],
        ],
    },
];
export const SYSTEM_CATEGORIES = (() => {
    const out = [];
    for (const g of SYSTEM_TAXONOMY) {
        out.push({ id: g.group, name: g.name, origin: 'system' });
        for (const [leaf, leafName] of g.leaves) {
            out.push({
                id: `${g.group}/${leaf}`,
                name: leafName,
                parent: g.group,
                origin: 'system',
            });
        }
    }
    return out;
})();
export function systemGroups() {
    return SYSTEM_CATEGORIES.filter((c) => !c.parent);
}
export function normalizeCategoryId(input) {
    if (!input)
        return undefined;
    const raw = input.trim();
    if (!raw)
        return undefined;
    const lower = raw.toLowerCase();
    const byId = SYSTEM_CATEGORIES.find((c) => c.id === lower);
    if (byId)
        return byId.id;
    const byName = SYSTEM_CATEGORIES.find((c) => c.parent && c.name.toLowerCase() === lower) ??
        SYSTEM_CATEGORIES.find((c) => c.name.toLowerCase() === lower);
    if (byName)
        return byName.id;
    const kebab = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const byKebab = SYSTEM_CATEGORIES.find((c) => c.id.endsWith(`/${kebab}`) || c.id === kebab);
    if (byKebab)
        return byKebab.id;
    return undefined;
}
export function categoryName(id, userCategories = []) {
    if (!id)
        return 'Uncategorized';
    const hit = [...SYSTEM_CATEGORIES, ...userCategories].find((c) => c.id === id);
    return hit ? hit.name : id;
}
export function categoryGroup(id) {
    if (!id)
        return undefined;
    return id.includes('/') ? id.split('/')[0] : id;
}
//# sourceMappingURL=taxonomy.js.map