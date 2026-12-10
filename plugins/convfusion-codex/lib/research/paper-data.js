export const PAPERS_DIR = 'papers';
export const DEFAULT_PAPER_ID = 'paper-main';
export const PAPER_FILES = {
    manuscript: 'paper.md',
    metadata: 'metadata.md',
    evolution: 'evolution.md',
    claims: 'claims.md',
    evidence: 'evidence.md',
    gaps: 'gaps.md',
    proposalsDir: 'proposals',
    historyDir: 'history',
};
export const PAPER_STATUSES = ['draft', 'evolving', 'frozen', 'archived', 'submitted'];
export const PAPER_TYPES = [
    'benchmark',
    'method',
    'survey',
    'demo',
    'position',
    'technical-report',
    'system',
    'other'
];
export const ACTIVE_PAPER_FILE = '.active-paper';
export const PAPER_MATURITY_DIMENSIONS = [
    'Problem',
    'Literature',
    'Innovation',
    'Method',
    'Experiment',
    'Evidence',
    'Claims',
    'Writing',
    'Reproducibility',
];
export const PAPER_MATURITY_LEVELS = [
    'Unknown',
    'Weak',
    'Emerging',
    'Strong',
    'Established',
];
export const REQUIRED_PAPER_SECTIONS = [
    'Abstract',
    'Introduction',
    'Related Work',
    'Method',
    'Experiments',
    'Results',
    'Discussion',
    'Conclusion',
];
export const REQUIRED_SECTION_ALIASES = {
    Abstract: ['abstract', 'summary'],
    Introduction: ['introduction', 'intro'],
    'Related Work': ['related work', 'background', 'prior work', 'literature review', 'related literature'],
    Method: ['method', 'methods', 'methodology', 'approach', 'framework', 'model', 'formulation', 'technical'],
    Experiments: ['experiment', 'experiments', 'experimental', 'evaluation', 'empirical', 'benchmark', 'setup', 'protocol'],
    Results: ['result', 'results', 'evaluation', 'analysis', 'findings', 'experiments'],
    Discussion: ['discussion', 'limitations', 'threats to validity'],
    Conclusion: ['conclusion', 'conclusions', 'concluding', 'summary'],
};
export function sectionPlaysRole(sectionTitle, want) {
    const title = normalizeSectionName(sectionTitle).toLowerCase();
    if (!title)
        return false;
    const aliases = REQUIRED_SECTION_ALIASES[want] ?? [want.toLowerCase()];
    return aliases.some((alias) => {
        const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(title);
    });
}
export function hasSectionFor(titles, want) {
    return titles.some((t) => sectionPlaysRole(t, want));
}
export function normalizeSectionName(title) {
    return title
        .replace(/^\s*\d+[.、)]\s*/, '')
        .replace(/\s+/g, ' ')
        .trim();
}
//# sourceMappingURL=paper-data.js.map