

export const ID_PREFIX = {
  evidence: 'E',
  claim: 'C',
  decision: 'D',
  plan: 'P',
} as const

export type ResearchAssetKind = keyof typeof ID_PREFIX

export function makeResearchId(kind: ResearchAssetKind, n: number): string {
  return `${ID_PREFIX[kind]}${String(n).padStart(3, '0')}`
}

export function parseResearchId(id: string): { kind: ResearchAssetKind; n: number } | undefined {
  const m = id.trim().match(/^([ECD P])(\d{1,4})$/i)
  if (!m) return undefined
  const prefix = m[1].toUpperCase()
  const entry = (Object.entries(ID_PREFIX) as Array<[ResearchAssetKind, string]>).find(([, p]) => p === prefix)
  if (!entry) return undefined
  return { kind: entry[0], n: Number(m[2]) }
}


export type EvidenceSource =
  | 'literature'
  | 'experiment'
  | 'computation'
  | 'observation'
  | 'dataset'
  | 'implementation'
  | 'analysis'
  | 'user-judgment'
  | 'external'

export const EVIDENCE_SOURCES: readonly EvidenceSource[] = [
  'literature',
  'experiment',
  'computation',
  'observation',
  'dataset',
  'implementation',
  'analysis',
  'user-judgment',
  'external',
]

export type EvidenceStatus = 'unverified' | 'supported' | 'verified' | 'rejected' | 'superseded'

export const EVIDENCE_STATUSES: readonly EvidenceStatus[] = [
  'unverified',
  'supported',
  'verified',
  'rejected',
  'superseded',
]

export type EvidenceLinkKind = 'supports' | 'contradicts'

export interface EvidenceProvenance {
  plan?: string
  harnessSession?: string
  rawArtifacts: string[]
  sourceSkill?: string
  citation?: string
  source?: string
  paper?: string
}

export interface EvidenceDocument {
  id: string
  name: string
  type: string
  sourceKind: EvidenceSource
  status: EvidenceStatus
  supports: string[]
  contradicts: string[]
  supersedes?: string
  supersededBy?: string
  provenance: EvidenceProvenance
  createdAt?: string
  updatedAt?: string
  sections: Array<{ title: string; body: string }>
  body: string
  path: string
  relPath: string
}


export type ClaimStatus = 'unverified' | 'supported' | 'verified' | 'rejected' | 'superseded'

export const CLAIM_STATUSES: readonly ClaimStatus[] = [
  'unverified',
  'supported',
  'verified',
  'rejected',
  'superseded',
]

export interface ClaimDocument {
  id: string
  statement: string
  status: ClaimStatus
  evidence: string[]
  contradictions: string[]
  requiredEvidence?: string
  paper?: string
  createdAt?: string
  updatedAt?: string
  sections: Array<{ title: string; body: string }>
  body: string
  path: string
  relPath: string
}


export interface DecisionDocument {
  id: string
  decision: string
  reason: string
  evidence: string[]
  alternatives: string
  status: string
  createdAt?: string
  updatedAt?: string
  sections: Array<{ title: string; body: string }>
  body: string
  path: string
  relPath: string
}


export type StateDimension =
  | 'Problem'
  | 'Research Questions'
  | 'Current Knowledge'
  | 'Literature'
  | 'Innovation'
  | 'Hypotheses'
  | 'Method'
  | 'Experiments'
  | 'Claims'
  | 'Evidence'
  | 'Decisions'
  | 'Risks'
  | 'Open Questions'

export const STATE_DIMENSIONS: readonly StateDimension[] = [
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
]

export type MaturityLevel = 'Unknown' | 'Weak' | 'Emerging' | 'Strong' | 'Established'

export const MATURITY_LEVELS: readonly MaturityLevel[] = ['Unknown', 'Weak', 'Emerging', 'Strong', 'Established']

export type MaturityDimension = 'Problem' | 'Knowledge' | 'Innovation' | 'Method' | 'Experiment' | 'Evidence'

export const MATURITY_DIMENSIONS: readonly MaturityDimension[] = [
  'Problem',
  'Knowledge',
  'Innovation',
  'Method',
  'Experiment',
  'Evidence',
]

export interface ResearchStateDocument {
  version: string
  dimensions: Partial<Record<StateDimension, string>>
  maturity: Record<MaturityDimension, MaturityLevel>
  createdAt?: string
  updatedAt?: string
  body: string
  path: string
  relPath: string
}


export interface StateUpdateProposal {
  id: string
  origin: {
    actor: 'agent' | 'user'
    evidence: string[]
    plan?: string
    harnessSession?: string
  }
  changes: Partial<Record<StateDimension, string | null>>
  maturityChanges: Partial<Record<MaturityDimension, MaturityLevel>>
  rationale: string
  confidence: MaturityLevel
  at: string
}

export interface StateUpdateRecord {
  proposalId: string
  action: 'accepted' | 'edited' | 'rejected' | 'auto-synced'
  at: string
  fromVersion: string
  toVersion: string
  by: 'user' | 'agent'
  appliedChanges?: Partial<Record<StateDimension, string | null>>
}


export const RESEARCH_DIR = 'research'
export const RESEARCH_STATE_FILE = 'research-state.md'
export const PROJECT_FILE = 'project.md'
export const EVIDENCE_DIR = `${RESEARCH_DIR}/evidence`
export const CLAIMS_DIR = `${RESEARCH_DIR}/claims`
export const DECISIONS_DIR = `${RESEARCH_DIR}/decisions`
export const STATE_HISTORY_DIR = `${RESEARCH_DIR}/state-history`
export const PROPOSALS_DIR = `${RESEARCH_DIR}/state-proposals`
export const RESEARCH_INDEX_FILE = `${RESEARCH_DIR}/index.json`
