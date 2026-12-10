
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  OUTPUT_AUX_DIRS,
  OUTPUT_AUX_FILES,
  OUTPUT_DIRS,
  OUTPUT_ID_PREFIX,
  OUTPUT_MAIN_FILE,
  OUTPUT_STATUSES,
  OUTPUT_TYPES,
  OUTPUT_VERSIONS_DIR,
  OUTPUTS_DIR,
  type OutputArtifact,
  type OutputDependency,
  type OutputProfile,
  type OutputQualityResult,
  type OutputReviewRecord,
  type OutputSource,
  type OutputStatus,
  type OutputType,
  type OutputVersionEntry,
} from './output-data.js'
import { getOutputProfile } from './output-profiles.js'
import {
  findSection,
  parseFrontmatter,
  parseIdList,
  parseSections,
  renderFrontmatter,
  renderSections,
  stripFrontmatter,
} from './markdown.js'


export function outputDir(workspace: string, type: OutputType, id: string): string {
  if (type === 'paper') return join(workspace, 'papers', id)
  return join(workspace, OUTPUTS_DIR, OUTPUT_DIRS[type], id)
}

export function outputRelDir(type: OutputType, id: string): string {
  if (type === 'paper') return `papers/${id}`
  return `${OUTPUTS_DIR}/${OUTPUT_DIRS[type]}/${id}`
}

export function outputTypeDir(workspace: string, type: OutputType): string {
  if (type === 'paper') return join(workspace, 'papers')
  return join(workspace, OUTPUTS_DIR, OUTPUT_DIRS[type])
}

export function outputTypeRelDir(type: OutputType): string {
  if (type === 'paper') return 'papers'
  return `${OUTPUTS_DIR}/${OUTPUT_DIRS[type]}`
}

function outputPath(workspace: string, type: OutputType, id: string): string {
  return join(outputDir(workspace, type, id), OUTPUT_MAIN_FILE[type])
}

function outputAuxPath(workspace: string, type: OutputType, id: string, name: string): string {
  return join(outputDir(workspace, type, id), name)
}

function readTextOrNull(p: string): string | null {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return null
  }
}


function normalizeStatus(raw: string | undefined): OutputStatus {
  const v = (raw ?? '').trim().toLowerCase()
  return (OUTPUT_STATUSES as readonly string[]).includes(v) ? (v as OutputStatus) : 'draft'
}

function normalizeType(raw: string | undefined): OutputType {
  const v = (raw ?? '').trim().toLowerCase()
  return (OUTPUT_TYPES as readonly string[]).includes(v) ? (v as OutputType) : 'technical-report'
}

function deriveOutputId(absPath: string, frontmatterId?: string): string {
  const explicit = (frontmatterId ?? '').trim()
  if (explicit) return explicit
  const segments = absPath.split('/').filter(Boolean)
  const file = segments.pop() ?? ''
  const parent = segments.pop() ?? ''
  const typeDirs = new Set<string>(Object.values(OUTPUT_DIRS))
  if (parent && !typeDirs.has(parent)) return parent
  return file.replace(/\.md$/, '')
}

export function parseOutputArtifact(absPath: string, relPath: string, typeHint?: OutputType): OutputArtifact | null {
  const source = readTextOrNull(absPath)
  if (source === null) return null
  const fm = parseFrontmatter(source)
  const body = stripFrontmatter(source).trim()
  const parsed = parseSections(body)
  const id = deriveOutputId(absPath, fm.id)

  const reviews: OutputReviewRecord[] = []

  return {
    id,
    type: typeHint ?? normalizeType(fm.type),
    title: (parsed.title ?? '').replace(/^(?:Output|Patent|Report|Slides|Presentation|Paper):\s*/i, '').trim() || fm.title || id,
    status: normalizeStatus(fm.status),
    version: fm.version || '0.1',
    ...(fm.goal ? { goal: fm.goal } : {}),
    source: {
      ...(fm.source_research_state ? { researchState: fm.source_research_state } : {}),
      ...(fm.source_paper ? { paper: fm.source_paper } : {}),
      claims: parseIdList(fm.source_claims),
      evidence: parseIdList(fm.source_evidence),
      plans: (fm.source_plans ?? '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean),
    },
    ...(fm.skill ? { skill: fm.skill } : {}),
    ...(fm.plan ? { plan: fm.plan } : {}),
    ...(fm.harness_session ? { harnessSession: fm.harness_session } : {}),
    sections: parsed.sections,
    body,
    reviews,
    ...(fm.created_at ? { createdAt: fm.created_at } : {}),
    ...(fm.updated_at ? { updatedAt: fm.updated_at } : {}),
    path: absPath,
    relPath,
  }
}

export function serializeOutputArtifact(input: {
  id?: string
  title: string
  type: OutputType
  status: OutputStatus
  version: string
  goal?: string
  source: OutputSource
  skill?: string
  plan?: string
  harnessSession?: string
  createdAt?: string
  updatedAt?: string
  sections: Array<{ title: string; body: string }>
}): string {
  const front = renderFrontmatter({
    id: input.id,
    title: input.title,
    type: input.type,
    status: input.status,
    version: input.version,
    goal: input.goal,
    source_research_state: input.source.researchState,
    source_paper: input.source.paper,
    source_claims: input.source.claims.length ? input.source.claims.join(', ') : undefined,
    source_evidence: input.source.evidence.length ? input.source.evidence.join(', ') : undefined,
    source_plans: input.source.plans.length ? input.source.plans.join(', ') : undefined,
    skill: input.skill,
    plan: input.plan,
    harness_session: input.harnessSession,
    created_at: input.createdAt,
    updated_at: input.updatedAt ?? new Date().toISOString(),
  })
  const label = profileHeading(input.type, input.title)
  return `${front}\n\n${renderSections(label, input.sections)}`
}

function profileHeading(type: OutputType, title: string): string {
  const prefix: Record<OutputType, string> = {
    paper: 'Paper',
    patent: 'Patent',
    'technical-report': 'Technical Report',
    slides: 'Presentation',
  }
  return `${prefix[type]}: ${title}`
}


function listMarkdown(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort()
  } catch {
    return []
  }
}

export function listOutputs(workspace: string, type: OutputType): OutputArtifact[] {
  if (type === 'paper') return []
  const out: OutputArtifact[] = []
  let dirs: import('node:fs').Dirent[]
  try {
    dirs = readdirSync(outputTypeDir(workspace, type), { withFileTypes: true })
  } catch {
    return out
  }
  for (const d of dirs.filter((e) => e.isDirectory() && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))) {
    const file = OUTPUT_MAIN_FILE[type]
    const abs = join(outputTypeDir(workspace, type), d.name, file)
    if (!existsSync(abs)) continue
    const doc = parseOutputArtifact(abs, `${outputTypeRelDir(type)}/${d.name}/${file}`, type)
    if (doc) out.push(doc)
  }
  return out
}

export function listAllOutputs(workspace: string): OutputArtifact[] {
  return OUTPUT_TYPES.filter((t) => t !== 'paper').flatMap((t) => listOutputs(workspace, t))
}

export function readOutput(workspace: string, id: string): OutputArtifact | undefined {
  return listAllOutputs(workspace).find((o) => o.id === id)
}

export function nextOutputId(workspace: string, type: OutputType): string {
  const existing = listOutputs(workspace, type)
  const prefix = OUTPUT_ID_PREFIX[type]
  const max = existing.reduce((n, o) => {
    const m = o.id.match(/(\d+)$/)
    return m ? Math.max(n, Number(m[1])) : n
  }, 0)
  return `${prefix}-${String(max + 1).padStart(3, '0')}`
}


export interface OutputWriteError {
  error: string
}
export function isOutputWriteError(v: unknown): v is OutputWriteError {
  return typeof v === 'object' && v !== null && 'error' in v
}

export function outputSectionsTemplate(profile: OutputProfile, context: { goal?: string } = {}): Array<{ title: string; body: string }> {
  return profile.structure.map((title) => ({
    title,
    body:
      title.toLowerCase().includes('claim') && profile.type === 'patent'
        ? '<!-- 专利权利要求：由技术特征限定，**不是**研究主张（见 PATENT_CLAIM_NOTE）。 -->'
        : `<!-- ${title} -->`,
  }))
}

export function createOutput(
  workspace: string,
  input: {
    id?: string
    type: OutputType
    title: string
    goal?: string
    source?: Partial<OutputSource>
    skill?: string
    plan?: string
    harnessSession?: string
    sections?: Array<{ title: string; body: string }>
  },
): OutputArtifact | OutputWriteError {
  const title = input.title.trim()
  if (!title) return { error: 'Output 需要一个标题。' }

  const id = (input.id ?? nextOutputId(workspace, input.type)).trim()
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return { error: `非法 Output id：${id}（kebab-case）` }

  const file = outputPath(workspace, input.type, id)
  if (existsSync(file)) return { error: `Output \`${id}\` 已存在。` }

  const profile = getOutputProfile(input.type)
  const now = new Date().toISOString()
  const dir = outputDir(workspace, input.type, id)
  mkdirSync(dir, { recursive: true })
  for (const sub of OUTPUT_AUX_DIRS[input.type]) mkdirSync(join(dir, sub), { recursive: true })
  writeFileSync(
    file,
    serializeOutputArtifact({
      id,
      title,
      type: input.type,
      status: 'draft',
      version: '0.1',
      ...(input.goal ? { goal: input.goal } : {}),
      source: {
        ...(input.source?.researchState ? { researchState: input.source.researchState } : {}),
        ...(input.source?.paper ? { paper: input.source.paper } : {}),
        claims: [...(input.source?.claims ?? [])],
        evidence: [...(input.source?.evidence ?? [])],
        plans: [...(input.source?.plans ?? [])],
      },
      ...(input.skill ?? profile.recommendedSkill ? { skill: input.skill ?? profile.recommendedSkill } : {}),
      ...(input.plan ? { plan: input.plan } : {}),
      ...(input.harnessSession ? { harnessSession: input.harnessSession } : {}),
      createdAt: now,
      updatedAt: now,
      sections: input.sections ?? outputSectionsTemplate(profile, { ...(input.goal ? { goal: input.goal } : {}) }),
    }),
    'utf8',
  )
  const created = parseOutputArtifact(file, `${outputRelDir(input.type, id)}/${OUTPUT_MAIN_FILE[input.type]}`, input.type)
  if (!created) return { error: '创建后解析失败。' }

  writeOutputMetadata(workspace, id)
  if (input.type === 'patent') writePatentClaimsFile(workspace, id)
  writeOutputProvenance(workspace, id)

  return created
}

export function writeOutputMetadata(workspace: string, id: string): string | undefined {
  const doc = readOutput(workspace, id)
  if (!doc) return undefined
  const front = renderFrontmatter({
    id: doc.id,
    type: doc.type,
    title: doc.title,
    status: doc.status,
    version: doc.version,
    goal: doc.goal,
    skill: doc.skill,
    plan: doc.plan,
    harness_session: doc.harnessSession,
    source_paper: doc.source.paper,
    source_research_state: doc.source.researchState,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
  })
  const lines = [
    front,
    '',
    `# ${doc.title}`,
    '',
    `- **Type**: ${doc.type}`,
    `- **Status**: ${doc.status}`,
    `- **Version**: v${doc.version}`,
    ...(doc.goal ? [`- **Goal**: ${doc.goal}`] : []),
    ...(doc.skill ? [`- **Skill**: ${doc.skill}`] : []),
    ...(doc.plan ? [`- **Plan**: ${doc.plan}`] : []),
    ...(doc.source.paper ? [`- **Paper**: ${doc.source.paper}`] : []),
    `- **Claims used**: ${doc.source.claims.length ? doc.source.claims.join(', ') : '(none)'}`,
    `- **Evidence used**: ${doc.source.evidence.length ? doc.source.evidence.join(', ') : '(none)'}`,
    '',
  ]
  const rel = `${outputRelDir(doc.type, id)}/metadata.md`
  writeFileSync(outputAuxPath(workspace, doc.type, id, 'metadata.md'), lines.join('\n'), 'utf8')
  return rel
}

export function writePatentClaimsFile(workspace: string, id: string): string | undefined {
  const doc = readOutput(workspace, id)
  if (!doc || doc.type !== 'patent') return undefined
  const lines = [
    '# Patent Claims (draft)',
    '',
    '<!--',
    '  A patent claim defines the boundary of an exclusive right through technical features.',
    '  It is NOT a research claim: a research claim states what is true about the world.',
    '',
    '  Do not copy research claims here. Restate the solution as a feature combination,',
    '  e.g. "A localization calibration method, comprising: receiving ...; determining ...;',
    '  calibrating ...". See the Patent Drafting skill.',
    '-->',
    '',
    '## Claims',
    '',
    '1. <!-- claim 1: independent claim as a feature combination -->',
    '',
    '## Notes',
    '',
    ...(doc.source.claims.length
      ? [`Research claims that informed this draft: ${doc.source.claims.join(', ')}.`]
      : ['No research claims recorded as the source of this draft.']),
    '',
  ]
  const rel = `${outputRelDir(doc.type, id)}/claims.md`
  writeFileSync(outputAuxPath(workspace, doc.type, id, 'claims.md'), lines.join('\n'), 'utf8')
  return rel
}

export function saveOutputBody(workspace: string, id: string, body: string): OutputArtifact | OutputWriteError {
  const doc = readOutput(workspace, id)
  if (!doc) return { error: `找不到 Output \`${id}\`。` }
  const sections = parseSections(stripFrontmatter(body)).sections
  return writeOutput(workspace, doc, { sections })
}

export function updateOutputSection(
  workspace: string,
  id: string,
  section: string,
  body: string,
): OutputArtifact | OutputWriteError {
  const doc = readOutput(workspace, id)
  if (!doc) return { error: `找不到 Output \`${id}\`。` }
  const idx = doc.sections.findIndex((s) => s.title.toLowerCase() === section.toLowerCase())
  const sections = [...doc.sections]
  if (idx >= 0) sections[idx] = { title: sections[idx].title, body }
  else sections.push({ title: section, body })
  return writeOutput(workspace, doc, { sections })
}

function touchOutput(workspace: string, doc: OutputArtifact): OutputArtifact | OutputWriteError {
  void workspace
  return writeOutput(workspace, doc, {})
}

function writeOutput(
  workspace: string,
  doc: OutputArtifact,
  patch: {
    status?: OutputStatus
    version?: string
    source?: OutputSource
    sections?: Array<{ title: string; body: string }>
    skill?: string
    plan?: string
    harnessSession?: string
    goal?: string
    title?: string
  },
): OutputArtifact | OutputWriteError {
  void workspace
  writeFileSync(
    doc.path,
    serializeOutputArtifact({
      id: doc.id,
      title: patch.title ?? doc.title,
      type: doc.type,
      status: patch.status ?? doc.status,
      version: patch.version ?? doc.version,
      goal: patch.goal ?? doc.goal,
      source: patch.source ?? doc.source,
      skill: patch.skill ?? doc.skill,
      plan: patch.plan ?? doc.plan,
      harnessSession: patch.harnessSession ?? doc.harnessSession,
      createdAt: doc.createdAt,
      updatedAt: new Date().toISOString(),
      sections: patch.sections ?? doc.sections,
    }),
    'utf8',
  )
  const next = parseOutputArtifact(doc.path, doc.relPath, doc.type)
  if (!next) return { error: '写入后解析失败。' }
  writeOutputMetadata(workspace, next.id)
  writeOutputProvenance(workspace, next.id)
  return next
}


export function bumpOutputVersion(version: string, kind: 'minor' | 'major' = 'minor'): string {
  const m = version.replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?/)
  const major = m ? Number(m[1]) : 0
  const minor = m && m[2] ? Number(m[2]) : 0
  return kind === 'major' ? `${major + 1}.0` : `${major}.${minor + 1}`
}

const ARCHIVE_HEADER_RE = /^<!--\s*(?:snapshot|archived):[\s\S]*?-->\r?\n/

export function archiveOutputVersion(
  workspace: string,
  id: string,
  options: { reason?: string; version?: string } = {},
): OutputVersionEntry | undefined {
  const doc = readOutput(workspace, id)
  if (!doc) return undefined
  const version = options.version ?? doc.version
  const dir = join(outputDir(workspace, doc.type, id), 'history')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `v${version.replace(/^v/i, '')}.md`)

  let current: string
  try {
    current = readFileSync(doc.path, 'utf8')
  } catch {
    return undefined
  }
  if (existsSync(file)) {
    const existing = readFileSync(file, 'utf8').replace(ARCHIVE_HEADER_RE, '')
    if (existing.trim() === current.trim()) return undefined
  }
  const header = options.reason ? `<!-- snapshot: ${new Date().toISOString()} — ${options.reason} -->\n` : ''
  writeFileSync(file, header + current, 'utf8')
  return {
    version,
    path: `${outputRelDir(doc.type, id)}/history/v${version.replace(/^v/i, '')}.md`,
    ...(options.reason ? { reason: options.reason } : {}),
    at: new Date().toISOString(),
  }
}

export function listOutputVersions(workspace: string, id: string): OutputVersionEntry[] {
  const doc = readOutput(workspace, id)
  if (!doc) return []
  const dir = join(outputDir(workspace, doc.type, id), 'history')
  let files: string[]
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.md'))
  } catch {
    return []
  }
  return files
    .map((f) => {
      const version = f.replace(/^v/, '').replace(/\.md$/, '')
      const source = readTextOrNull(join(dir, f)) ?? ''
      const reason = source.match(/^<!--\s*snapshot:[^—]*—\s*(.*?)\s*-->/)?.[1]
      const at = source.match(/^<!--\s*snapshot:\s*([0-9T:.\-Z]+)/)?.[1]
      return {
        version,
        path: `${outputRelDir(doc.type, id)}/history/${f}`,
        ...(reason ? { reason } : {}),
        ...(at ? { at } : {}),
      }
    })
    .sort((a, b) => {
      const [a1, a2 = 0] = a.version.split('.').map(Number)
      const [b1, b2 = 0] = b.version.split('.').map(Number)
      return a1 - b1 || a2 - b2
    })
}

export function readOutputVersion(workspace: string, id: string, version: string): string | undefined {
  const doc = readOutput(workspace, id)
  if (!doc) return undefined
  return (
    readTextOrNull(join(outputDir(workspace, doc.type, id), 'history', `v${version.replace(/^v/i, '')}.md`)) ?? undefined
  )
}


function reviewsPath(workspace: string, id: string): string {
  const doc = readOutput(workspace, id)
  if (!doc) return join(workspace, OUTPUT_VERSIONS_DIR, id, 'reviews.json')
  return join(outputDir(workspace, doc.type, id), 'history', 'reviews.json')
}

export function readOutputReviews(workspace: string, id: string): OutputReviewRecord[] {
  const raw = readTextOrNull(reviewsPath(workspace, id))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as OutputReviewRecord[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function appendReview(workspace: string, id: string, record: OutputReviewRecord): void {
  const doc = readOutput(workspace, id)
  const dir = doc
    ? join(outputDir(workspace, doc.type, id), 'history')
    : join(workspace, OUTPUT_VERSIONS_DIR, id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(reviewsPath(workspace, id), JSON.stringify([...readOutputReviews(workspace, id), record], null, 2) + '\n', 'utf8')
}

export interface OutputReviewOutcome {
  output: OutputArtifact
  fromVersion: string
  toVersion: string
  action: OutputReviewRecord['action']
}

export function reviewOutput(
  workspace: string,
  id: string,
  action: 'reviewed' | 'approved' | 'rejected' | 'edited' | 'archived',
  options: { note?: string; finalText?: string; by?: 'user' | 'agent' } = {},
): OutputReviewOutcome | OutputWriteError {
  const doc = readOutput(workspace, id)
  if (!doc) return { error: `找不到 Output \`${id}\`。` }

  if (doc.status === 'archived' && action !== 'archived') {
    return {
      error: `Output \`${id}\` 已归档，不能再 ${action}。如需继续演化，请新建一个成果（历史保持可读）。`,
    }
  }

  const fromVersion = doc.version

  if (action === 'rejected') {
    appendReview(workspace, id, {
      action,
      at: new Date().toISOString(),
      by: options.by ?? 'user',
      fromVersion,
      toVersion: fromVersion,
      ...(options.note ? { note: options.note } : {}),
    })
    return { output: doc, fromVersion, toVersion: fromVersion, action }
  }

  archiveOutputVersion(workspace, id, { reason: `${action}${options.note ? `: ${options.note}` : ''}` })

  const nextStatus: OutputStatus =
    action === 'approved' ? 'approved' : action === 'reviewed' ? 'reviewed' : action === 'archived' ? 'archived' : doc.status
  const advances = action !== 'archived'
  const toVersion = advances ? bumpOutputVersion(fromVersion) : fromVersion

  const written = writeOutput(workspace, doc, {
    status: nextStatus,
    version: toVersion,
    ...(action === 'edited' && options.finalText !== undefined
      ? { sections: parseSections(stripFrontmatter(options.finalText)).sections }
      : {}),
  })
  if (isOutputWriteError(written)) return written

  appendReview(workspace, id, {
    action,
    at: new Date().toISOString(),
    by: options.by ?? 'user',
    fromVersion,
    toVersion,
    ...(options.note ? { note: options.note } : {}),
  })
  return { output: written, fromVersion, toVersion, action }
}

export function archiveOutput(workspace: string, id: string, note?: string): OutputReviewOutcome | OutputWriteError {
  return reviewOutput(workspace, id, 'archived', { ...(note ? { note } : {}) })
}

export function deleteOutput(
  workspace: string,
  id: string,
  options: { confirm?: boolean } = {},
): { ok: true; id: string } | OutputWriteError {
  if (!options.confirm) {
    return { error: `删除 Output \`${id}\` 会丢失其历史与处置记录。请先考虑 archive；确需删除请显式确认。` }
  }
  const doc = readOutput(workspace, id)
  if (!doc) return { error: `找不到 Output \`${id}\`。` }
  try {
    rmSync(outputDir(workspace, doc.type, doc.id), { recursive: true, force: true })
  } catch (e) {
    return { error: `删除失败：${e instanceof Error ? e.message : String(e)}` }
  }
  return { ok: true, id }
}


export function checkOutputQuality(workspace: string, id: string): OutputQualityResult | OutputWriteError {
  const doc = readOutput(workspace, id)
  if (!doc) return { error: `找不到 Output \`${id}\`。` }
  const profile = getOutputProfile(doc.type)
  const text = doc.body

  const checks = profile.qualityChecks.map((c) => {
    let hit = false
    if (c.pattern) {
      try {
        hit = new RegExp(c.pattern, 'm').test(text)
      } catch {
        hit = false
      }
    } else {
      hit = text.length < 4000
    }
    const ok = c.kind === 'require' ? hit : !hit
    return { id: c.id, description: c.description, ok, advice: c.advice }
  })

  const sectionTitles = new Set(doc.sections.map((s) => s.title.toLowerCase()))
  const missingSections = profile.structure.filter((s) => !sectionTitles.has(s.toLowerCase()))

  return { profile: doc.type, passed: checks.every((c) => c.ok), checks, missingSections }
}


export interface OutputProvenance {
  output: string
  hops: Array<{
    kind: 'output' | 'skill' | 'plan' | 'session' | 'source' | 'evidence' | 'claim'
    ref: string
    relation: string
  }>
  reachesEvidence: boolean
}

export function traceOutputProvenance(workspace: string, id: string): OutputProvenance | undefined {
  const doc = readOutput(workspace, id)
  if (!doc) return undefined

  const hops: OutputProvenance['hops'] = [{ kind: 'output', ref: doc.id, relation: `${doc.type} v${doc.version}` }]
  if (doc.skill) hops.push({ kind: 'skill', ref: doc.skill, relation: 'produced by skill' })
  if (doc.plan) hops.push({ kind: 'plan', ref: doc.plan, relation: 'via plan' })
  if (doc.harnessSession) hops.push({ kind: 'session', ref: doc.harnessSession, relation: 'executed in session' })
  if (doc.source.researchState) {
    hops.push({ kind: 'source', ref: `research-state v${doc.source.researchState}`, relation: 'from research state' })
  }
  if (doc.source.paper) hops.push({ kind: 'source', ref: doc.source.paper, relation: 'from paper' })
  for (const p of doc.source.plans) hops.push({ kind: 'plan', ref: p, relation: 'from plan' })
  for (const c of doc.source.claims) hops.push({ kind: 'claim', ref: c, relation: 'uses claim' })
  for (const e of doc.source.evidence) hops.push({ kind: 'evidence', ref: e, relation: 'uses evidence' })

  return { output: doc.id, hops, reachesEvidence: doc.source.evidence.length > 0 }
}

export function writeOutputProvenance(workspace: string, id: string): string | undefined {
  const prov = traceOutputProvenance(workspace, id)
  if (!prov) return undefined
  const doc = readOutput(workspace, id)
  if (!doc) return undefined

  const lines = [
    '# Provenance',
    '',
    `This ${doc.type} was transformed from the research below. Nothing here is copied —`,
    'these are references, so the source of every statement stays answerable.',
    '',
    '## Chain',
    '',
    '```text',
    ...prov.hops.map((h, i) => `${i === 0 ? h.kind : '  ↓ ' + h.kind}: ${h.ref}${h.relation ? `  (${h.relation})` : ''}`),
    '```',
    '',
    '## Source references',
    '',
    `- output type: ${doc.type}`,
    `- output version: v${doc.version}`,
    `- skill: ${doc.skill ?? '(none recorded)'}`,
    `- plan: ${doc.plan ?? '(none recorded)'}`,
    `- harness session: ${doc.harnessSession ?? '(none recorded)'}`,
    `- research state: ${doc.source.researchState ? `v${doc.source.researchState}` : '(none recorded)'}`,
    `- paper: ${doc.source.paper ?? '(none recorded)'}`,
    `- claims: ${doc.source.claims.length ? doc.source.claims.join(', ') : '(none)'}`,
    `- evidence: ${doc.source.evidence.length ? doc.source.evidence.join(', ') : '(none)'}`,
    `- plans used: ${doc.source.plans.length ? doc.source.plans.join(', ') : '(none)'}`,
    '',
    '> If any referenced claim or evidence changes, this output must be re-checked.',
    '> Run the impact analysis (`research_output` action `impact`) to see what would be affected.',
    '',
  ]
  const dir = outputDir(workspace, doc.type, id)
  mkdirSync(dir, { recursive: true })
  const rel = `${outputRelDir(doc.type, id)}/provenance.md`
  writeFileSync(join(dir, 'provenance.md'), lines.join('\n'), 'utf8')
  return rel
}


export function buildOutputDependencyMap(workspace: string): OutputDependency[] {
  const byKey = new Map<string, OutputDependency>()

  const add = (kind: OutputDependency['kind'], key: string, doc: OutputArtifact): void => {
    const mapKey = `${kind}:${key}`
    const entry = byKey.get(mapKey) ?? { dependsOn: key, kind, outputs: [] }
    if (!entry.outputs.some((o) => o.id === doc.id)) {
      entry.outputs.push({ id: doc.id, type: doc.type, version: doc.version, relPath: doc.relPath })
    }
    byKey.set(mapKey, entry)
  }

  for (const doc of listAllOutputs(workspace)) {
    for (const c of doc.source.claims) add('claim', c, doc)
    for (const e of doc.source.evidence) add('evidence', e, doc)
    for (const p of doc.source.plans) add('plan', p, doc)
    if (doc.source.paper) add('paper', doc.source.paper, doc)
    if (doc.source.researchState) add('research-state', `v${doc.source.researchState}`, doc)
  }

  return [...byKey.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.dependsOn.localeCompare(b.dependsOn))
}

export interface OutputImpact {
  changed: string
  kind: OutputDependency['kind']
  affected: Array<{
    id: string
    type: OutputType
    version: string
    relPath: string
    recommendation: string
  }>
}

export function analyzeOutputImpact(workspace: string, changed: string, kind?: OutputDependency['kind']): OutputImpact[] {
  const map = buildOutputDependencyMap(workspace)
  const key = changed.trim()
  const matches = map.filter(
    (d) => (kind ? d.kind === kind : true) && (d.dependsOn === key || d.dependsOn === key.toUpperCase()),
  )

  return matches.map((d) => ({
    changed: d.dependsOn,
    kind: d.kind,
    affected: d.outputs.map((o) => ({
      ...o,
      recommendation:
        d.kind === 'claim'
          ? `Claim ${d.dependsOn} changed. Re-check whether ${o.id} still states it correctly; if the status dropped, the text may now overclaim.`
          : d.kind === 'evidence'
            ? `Evidence ${d.dependsOn} changed. Re-check every number or statement in ${o.id} that depends on it.`
            : `Source ${d.dependsOn} changed. Re-check ${o.id} against the updated source.`,
    })),
  }))
}

export function outputImpactSummary(workspace: string): {
  totalOutputs: number
  byType: Record<OutputType, number>
  pendingReview: number
  dependencies: number
} {
  const all = listAllOutputs(workspace)
  const byType = {} as Record<OutputType, number>
  for (const t of OUTPUT_TYPES) byType[t] = all.filter((o) => o.type === t).length
  return {
    totalOutputs: all.length,
    byType,
    pendingReview: all.filter((o) => o.status === 'draft').length,
    dependencies: buildOutputDependencyMap(workspace).length,
  }
}

export function outputProfileFor(doc: OutputArtifact): OutputProfile {
  return getOutputProfile(doc.type)
}

export function missingStructure(workspace: string, id: string): string[] {
  const result = checkOutputQuality(workspace, id)
  return 'error' in result ? [] : result.missingSections
}

export function outputSection(doc: OutputArtifact, ...names: string[]): string {
  return findSection(doc.sections, ...names)
}
