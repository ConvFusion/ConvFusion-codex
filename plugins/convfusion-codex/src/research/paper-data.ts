

export const PAPERS_DIR = 'papers'
export const DEFAULT_PAPER_ID = 'paper-main'

export const PAPER_FILES = {
  manuscript: 'paper.md',
  metadata: 'metadata.md',
  evolution: 'evolution.md',
  claims: 'claims.md',
  evidence: 'evidence.md',
  gaps: 'gaps.md',
  proposalsDir: 'proposals',
  historyDir: 'history',
} as const


export type PaperStatus = 'draft' | 'evolving' | 'frozen' | 'archived' | 'submitted'

export const PAPER_STATUSES: readonly PaperStatus[] = ['draft', 'evolving', 'frozen', 'archived', 'submitted']

export interface PaperMetadata {
  id: string
  title?: string
  status: PaperStatus
  version: string
  researchProject?: string
  researchStateVersion?: string
  authors?: string
  affiliation?: string
  targetVenue?: string
  researchDomain?: string
  researchTrack?: string
  paperType?: string
  createdAt?: string
  updatedAt?: string
}

export const PAPER_TYPES: readonly string[] = [
  'benchmark',
  'method',
  'survey',
  'demo',
  'position',
  'technical-report',
  'system',
  'other'
] as const

export const ACTIVE_PAPER_FILE = '.active-paper'


export interface PaperDocument {
  id: string
  dir: string
  relDir: string
  metadata: PaperMetadata
  manuscript: string
  sections: Array<{ title: string; body: string }>
  present: {
    manuscript: boolean
    metadata: boolean
    evolution: boolean
    claims: boolean
    evidence: boolean
    gaps: boolean
  }
}


export interface PaperClaimEntry {
  id: string
  statement: string
  status: string
  evidence: string[]
  contradictions: string[]
  sections: string[]
}

export interface PaperEvidenceEntry {
  id: string
  supports: string[]
  contradicts: string[]
  sections: string[]
}


export type PaperGapType =
  | 'experimental-validation'
  | 'missing-ablation'
  | 'unsupported-claim'
  | 'contested-claim'
  | 'missing-evidence'
  | 'evidence-without-artifact'
  | 'missing-section'
  | 'thin-section'
  | 'unreferenced-evidence'
  | 'no-claim-map'
  | 'outdated-related-work'
  | 'reproducibility'

export type GapPriority = 'high' | 'medium' | 'low'

export interface PaperGap {
  id: string
  type: PaperGapType
  description: string
  relatedClaim?: string
  relatedSection?: string
  suggestedSkill?: string
  priority: GapPriority
  detectedBy: 'rule' | 'agent' | 'user'
  createdAt: string
  resolved?: { at: string; by: string; note?: string }
}


export type ProposalStatus = 'proposed' | 'accepted' | 'edited' | 'rejected'

export interface RevisionProposal {
  id: string
  reason: string
  affectedClaims: string[]
  affectedSections: string[]
  proposedChanges: string
  supportingEvidence: string[]
  relatedResearchState?: string
  risk?: string
  trigger?: string
  status: ProposalStatus
  proposedBy: 'agent' | 'user'
  createdAt: string
  resolved?: { at: string; by: 'user' | 'agent'; fromVersion: string; toVersion: string; note?: string }
}


export type EvolutionTrigger =
  | 'evidence-added'
  | 'new-claim'
  | 'claim-status-changed'
  | 'research-state-changed'
  | 'new-decision'
  | 'experiment-completed'
  | 'user-revision-request'
  | 'literature-update'
  | 'gap-detected'
  | 'plan-completed'
  | 'manual'

export interface EvolutionEvent {
  id: string
  fromVersion: string
  toVersion: string
  trigger: EvolutionTrigger
  researchStateVersion?: string
  plan?: string
  evidence: string[]
  claims: string[]
  sections: string[]
  action: 'accepted' | 'edited' | 'rejected' | 'recorded'
  author: 'user' | 'agent'
  timestamp: string
  summary?: string
}


export type PaperMaturityDimension =
  | 'Problem'
  | 'Literature'
  | 'Innovation'
  | 'Method'
  | 'Experiment'
  | 'Evidence'
  | 'Claims'
  | 'Writing'
  | 'Reproducibility'

export const PAPER_MATURITY_DIMENSIONS: readonly PaperMaturityDimension[] = [
  'Problem',
  'Literature',
  'Innovation',
  'Method',
  'Experiment',
  'Evidence',
  'Claims',
  'Writing',
  'Reproducibility',
]

export type PaperMaturityLevel = 'Unknown' | 'Weak' | 'Emerging' | 'Strong' | 'Established'

export const PAPER_MATURITY_LEVELS: readonly PaperMaturityLevel[] = [
  'Unknown',
  'Weak',
  'Emerging',
  'Strong',
  'Established',
]

export interface PaperMaturity {
  status: PaperMaturityLevel
  reason: string
  evidence: string[]
}

export interface PaperVersionEntry {
  version: string
  path: string
  reason?: string
  at?: string
}


export const REQUIRED_PAPER_SECTIONS: readonly string[] = [
  'Abstract',
  'Introduction',
  'Related Work',
  'Method',
  'Experiments',
  'Results',
  'Discussion',
  'Conclusion',
]

export const REQUIRED_SECTION_ALIASES: Readonly<Record<string, readonly string[]>> = {
  Abstract: ['abstract', 'summary'],
  Introduction: ['introduction', 'intro'],
  'Related Work': ['related work', 'background', 'prior work', 'literature review', 'related literature'],
  Method: ['method', 'methods', 'methodology', 'approach', 'framework', 'model', 'formulation', 'technical'],
  Experiments: ['experiment', 'experiments', 'experimental', 'evaluation', 'empirical', 'benchmark', 'setup', 'protocol'],
  Results: ['result', 'results', 'evaluation', 'analysis', 'findings', 'experiments'],
  Discussion: ['discussion', 'limitations', 'threats to validity'],
  Conclusion: ['conclusion', 'conclusions', 'concluding', 'summary'],
}

export function sectionPlaysRole(sectionTitle: string, want: string): boolean {
  const title = normalizeSectionName(sectionTitle).toLowerCase()
  if (!title) return false
  const aliases = REQUIRED_SECTION_ALIASES[want] ?? [want.toLowerCase()]
  return aliases.some((alias) => {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z])${escaped}([^a-z]|$)`, 'i').test(title)
  })
}

export function hasSectionFor(titles: readonly string[], want: string): boolean {
  return titles.some((t) => sectionPlaysRole(t, want))
}

export function normalizeSectionName(title: string): string {
  return title
    .replace(/^\s*\d+[.、)]\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}
