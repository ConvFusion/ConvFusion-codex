

export type OutputType = 'paper' | 'patent' | 'technical-report' | 'slides'

export const OUTPUT_TYPES: readonly OutputType[] = ['paper', 'patent', 'technical-report', 'slides']

export const RESERVED_OUTPUT_TYPES: readonly string[] = [
  'proposal',
  'project-report',
  'technical-document',
  'poster',
]

export const OUTPUT_DIRS: Record<OutputType, string> = {
  paper: 'papers',
  patent: 'patents',
  'technical-report': 'reports',
  slides: 'slides',
}


export interface OutputSource {
  researchState?: string
  paper?: string
  claims: string[]
  evidence: string[]
  plans: string[]
}


export type OutputStatus = 'draft' | 'reviewed' | 'approved' | 'archived'

export const OUTPUT_STATUSES: readonly OutputStatus[] = ['draft', 'reviewed', 'approved', 'archived']

export interface OutputReviewRecord {
  action: 'reviewed' | 'approved' | 'rejected' | 'edited' | 'archived'
  at: string
  by: 'user' | 'agent'
  fromVersion: string
  toVersion: string
  note?: string
}


export interface OutputArtifact {
  id: string
  type: OutputType
  title: string
  status: OutputStatus
  version: string
  goal?: string
  source: OutputSource
  skill?: string
  plan?: string
  harnessSession?: string
  sections: Array<{ title: string; body: string }>
  body: string
  reviews: OutputReviewRecord[]
  createdAt?: string
  updatedAt?: string
  path: string
  relPath: string
}


export interface OutputQualityCheck {
  id: string
  description: string
  pattern?: string
  kind: 'require' | 'forbid'
  advice: string
}

export interface OutputProfile {
  type: OutputType
  name: string
  audience: string
  purpose: string
  structure: string[]
  constraints: string[]
  qualityChecks: OutputQualityCheck[]
  format: {
    primary: 'markdown' | 'latex' | 'markdown+latex'
    requiresClaimTraceability: boolean
  }
  recommendedSkill?: string
}


export const OUTPUTS_DIR = 'outputs'
export const OUTPUT_VERSIONS_DIR = 'outputs/.history'

export const OUTPUT_ID_PREFIX: Record<OutputType, string> = {
  paper: 'paper',
  patent: 'patent',
  'technical-report': 'report',
  slides: 'presentation',
}

export const OUTPUT_MAIN_FILE: Record<OutputType, string> = {
  paper: 'paper.md',
  patent: 'patent.md',
  'technical-report': 'report.md',
  slides: 'slides.md',
}

export const OUTPUT_AUX_FILES: Record<OutputType, readonly string[]> = {
  paper: [],
  patent: ['metadata.md', 'claims.md', 'provenance.md'],
  'technical-report': ['metadata.md', 'provenance.md'],
  slides: ['metadata.md', 'provenance.md'],
}

export const OUTPUT_AUX_DIRS: Record<OutputType, readonly string[]> = {
  paper: ['history', 'latex', 'figures'],
  patent: [],
  'technical-report': [],
  slides: ['assets'],
}

export interface OutputVersionEntry {
  version: string
  path: string
  reason?: string
  at?: string
}

export interface OutputQualityResult {
  profile: OutputType
  passed: boolean
  checks: Array<{
    id: string
    description: string
    ok: boolean
    advice: string
  }>
  missingSections: string[]
}

export interface OutputDependency {
  dependsOn: string
  kind: 'claim' | 'evidence' | 'research-state' | 'paper' | 'plan'
  outputs: Array<{ id: string; type: OutputType; version: string; relPath: string }>
}
