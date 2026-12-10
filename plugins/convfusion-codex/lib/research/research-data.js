export const ID_PREFIX = {
    evidence: 'E',
    claim: 'C',
    decision: 'D',
    plan: 'P',
};
export function makeResearchId(kind, n) {
    return `${ID_PREFIX[kind]}${String(n).padStart(3, '0')}`;
}
export function parseResearchId(id) {
    const m = id.trim().match(/^([ECD P])(\d{1,4})$/i);
    if (!m)
        return undefined;
    const prefix = m[1].toUpperCase();
    const entry = Object.entries(ID_PREFIX).find(([, p]) => p === prefix);
    if (!entry)
        return undefined;
    return { kind: entry[0], n: Number(m[2]) };
}
export const EVIDENCE_SOURCES = [
    'literature',
    'experiment',
    'computation',
    'observation',
    'dataset',
    'implementation',
    'analysis',
    'user-judgment',
    'external',
];
export const EVIDENCE_STATUSES = [
    'unverified',
    'supported',
    'verified',
    'rejected',
    'superseded',
];
export const CLAIM_STATUSES = [
    'unverified',
    'supported',
    'verified',
    'rejected',
    'superseded',
];
export const STATE_DIMENSIONS = [
    'Problem',
    'Research Questions',
    'Current Knowledge',
    'Literature',
    'Innovation',
    'Hypotheses',
    'Method',
    'Experiments',
    'Claims',
    'Evidence',
    'Decisions',
    'Risks',
    'Open Questions',
];
export const MATURITY_LEVELS = ['Unknown', 'Weak', 'Emerging', 'Strong', 'Established'];
export const MATURITY_DIMENSIONS = [
    'Problem',
    'Knowledge',
    'Innovation',
    'Method',
    'Experiment',
    'Evidence',
];
export const RESEARCH_DIR = 'research';
export const RESEARCH_STATE_FILE = 'research-state.md';
export const PROJECT_FILE = 'project.md';
export const EVIDENCE_DIR = `${RESEARCH_DIR}/evidence`;
export const CLAIMS_DIR = `${RESEARCH_DIR}/claims`;
export const DECISIONS_DIR = `${RESEARCH_DIR}/decisions`;
export const STATE_HISTORY_DIR = `${RESEARCH_DIR}/state-history`;
export const PROPOSALS_DIR = `${RESEARCH_DIR}/state-proposals`;
export const RESEARCH_INDEX_FILE = `${RESEARCH_DIR}/index.json`;
//# sourceMappingURL=research-data.js.map