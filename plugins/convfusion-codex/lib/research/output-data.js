export const OUTPUT_TYPES = ['paper', 'patent', 'technical-report', 'slides'];
export const RESERVED_OUTPUT_TYPES = [
    'proposal',
    'project-report',
    'technical-document',
    'poster',
];
export const OUTPUT_DIRS = {
    paper: 'papers',
    patent: 'patents',
    'technical-report': 'reports',
    slides: 'slides',
};
export const OUTPUT_STATUSES = ['draft', 'reviewed', 'approved', 'archived'];
export const OUTPUTS_DIR = 'outputs';
export const OUTPUT_VERSIONS_DIR = 'outputs/.history';
export const OUTPUT_ID_PREFIX = {
    paper: 'paper',
    patent: 'patent',
    'technical-report': 'report',
    slides: 'presentation',
};
export const OUTPUT_MAIN_FILE = {
    paper: 'paper.md',
    patent: 'patent.md',
    'technical-report': 'report.md',
    slides: 'slides.md',
};
export const OUTPUT_AUX_FILES = {
    paper: [],
    patent: ['metadata.md', 'claims.md', 'provenance.md'],
    'technical-report': ['metadata.md', 'provenance.md'],
    slides: ['metadata.md', 'provenance.md'],
};
export const OUTPUT_AUX_DIRS = {
    paper: ['history', 'latex', 'figures'],
    patent: [],
    'technical-report': [],
    slides: ['assets'],
};
//# sourceMappingURL=output-data.js.map