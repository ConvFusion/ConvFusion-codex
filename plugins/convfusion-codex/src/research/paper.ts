
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ACTIVE_PAPER_FILE,
  DEFAULT_PAPER_ID,
  PAPERS_DIR,
  PAPER_FILES,
  PAPER_STATUSES,
  PAPER_TYPES,
  normalizeSectionName,
  type EvolutionEvent,
  type PaperClaimEntry,
  type PaperDocument,
  type PaperEvidenceEntry,
  type PaperMetadata,
  type PaperStatus,
  type PaperVersionEntry,
} from './paper-data.js'
import {
  findSection,
  parseFrontmatter,
  parseSections,
  renderFrontmatter,
  renderSections,
  stripFrontmatter,
} from './markdown.js'
import { listClaims } from './claims.js'
import { ensurePaperLayout } from './workspace-layout.js'


export function paperDir(workspace: string, paperId: string = DEFAULT_PAPER_ID): string {
  return join(workspace, PAPERS_DIR, paperId)
}

export function paperRelDir(paperId: string = DEFAULT_PAPER_ID): string {
  return `${PAPERS_DIR}/${paperId}`
}

function filePath(workspace: string, paperId: string, name: string): string {
  return join(paperDir(workspace, paperId), name)
}

function readTextOrNull(p: string): string | null {
  try {
    return readFileSync(p, 'utf8')
  } catch {
    return null
  }
}


function normalizeStatus(raw: string | undefined): PaperStatus {
  const v = (raw ?? '').trim().toLowerCase()
  return (PAPER_STATUSES as readonly string[]).includes(v) ? (v as PaperStatus) : 'evolving'
}

function parseMetadata(source: string | null, fallbackId: string): PaperMetadata {
  const fm = source ? parseFrontmatter(source) : {}
  const body = source ? stripFrontmatter(source) : ''
  const h1 = body.match(/^#\s+(.+)$/m)
  return {
    id: fm.id || fallbackId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'PAPER001',
    ...(fm.title ? { title: fm.title } : h1 ? { title: h1[1].trim() } : {}),
    status: normalizeStatus(fm.status),
    version: fm.version || '0.1',
    ...(fm.research_project ? { researchProject: fm.research_project } : {}),
    ...(fm.research_state_version ? { researchStateVersion: fm.research_state_version } : {}),
    ...(fm.authors ? { authors: fm.authors } : {}),
    ...(fm.affiliation ? { affiliation: fm.affiliation } : {}),
    ...(fm.target_venue ? { targetVenue: fm.target_venue } : {}),
    ...(fm.research_domain ? { researchDomain: fm.research_domain } : {}),
    ...(fm.research_track ? { researchTrack: String(fm.research_track).toLowerCase().trim() } : {}),
    ...(fm.paper_type ? { paperType: String(fm.paper_type).toLowerCase().trim() } : {}),
    ...(fm.created_at ? { createdAt: fm.created_at } : {}),
    ...(fm.updated_at ? { updatedAt: fm.updated_at } : {}),
  }
}

export function serializeMetadata(meta: PaperMetadata): string {
  const front = renderFrontmatter({
    id: meta.id,
    type: 'research-paper',
    title: meta.title,
    status: meta.status,
    version: meta.version,
    research_project: meta.researchProject,
    research_state_version: meta.researchStateVersion,
    authors: meta.authors,
    affiliation: meta.affiliation,
    target_venue: meta.targetVenue,
    research_domain: meta.researchDomain,
    research_track: meta.researchTrack,
    paper_type: meta.paperType,
    created_at: meta.createdAt,
    updated_at: meta.updatedAt ?? new Date().toISOString(),
  })
  const lines = [`# Paper: ${meta.title ?? meta.id}`, '']
  lines.push(`- **Status**: ${meta.status}`)
  lines.push(`- **Version**: ${meta.version}`)
  if (meta.researchDomain) lines.push(`- **Domain**: ${meta.researchDomain}`)
  if (meta.researchTrack) lines.push(`- **Research Track**: ${meta.researchTrack}`)
  if (meta.paperType) lines.push(`- **Paper Type**: ${meta.paperType}`)
  if (meta.researchStateVersion) lines.push(`- **Based on research state**: v${meta.researchStateVersion}`)
  if (meta.targetVenue) lines.push(`- **Target venue**: ${meta.targetVenue}`)
  if (meta.authors) lines.push(`- **Authors**: ${meta.authors}`)
  if (meta.affiliation) lines.push(`- **Affiliation**: ${meta.affiliation}`)
  return `${front}\n\n${lines.join('\n')}\n`
}


export function hasManuscript(workspace: string): boolean {
  const active = getActivePaperId(workspace)
  if (existsSync(join(paperDir(workspace, active), 'paper.md'))) return true
  return listPaperIds(workspace).some((id) => existsSync(join(paperDir(workspace, id), 'paper.md')))
}

export function listPaperIds(workspace: string): string[] {
  try {
    return readdirSync(join(workspace, PAPERS_DIR), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort()
  } catch {
    return []
  }
}

export function listPapers(workspace: string): PaperDocument[] {
  return listPaperIds(workspace)
    .map((id) => readPaper(workspace, id))
    .filter((p): p is PaperDocument => p !== null)
}

export function generatePaperId(
  workspace: string,
  track?: string,
  type?: string,
): string {
  const normalizedTrack = track?.toLowerCase().trim().replace(/[^a-z0-9]/g, '-') || 'main'
  const normalizedType = type?.toLowerCase().trim().replace(/[^a-z0-9]/g, '-') || 'paper'

  const existingIds = new Set(listPaperIds(workspace))
  const baseId = `paper-${normalizedTrack}-${normalizedType}`

  if (!existingIds.has(baseId)) return baseId

  let seq = 2
  while (existingIds.has(`${baseId}-${seq}`)) seq++
  return `${baseId}-${seq}`
}

export function resolvePaperId(
  workspace: string,
  input: string,
): string | undefined {
  const normalizedInput = input.toLowerCase().trim()
  if (!normalizedInput) return undefined

  const papers = listPapers(workspace)
  if (papers.length === 0) return undefined

  const exact = papers.find((p) => p.id.toLowerCase() === normalizedInput)
  if (exact) return exact.id

  const prefix = normalizedInput.startsWith('paper-') ? normalizedInput : `paper-${normalizedInput}`
  const prefixMatch = papers.find((p) => p.id.toLowerCase() === prefix)
  if (prefixMatch) return prefixMatch.id

  const parts = normalizedInput.split(/[-_\s]+/).filter(Boolean)
  const trackMatches = papers.filter((p) => p.metadata.researchTrack && parts.includes(p.metadata.researchTrack))
  const typeMatches = papers.filter((p) => p.metadata.paperType && parts.includes(p.metadata.paperType))

  if (trackMatches.length === 1 && typeMatches.length === 1 && trackMatches[0].id === typeMatches[0].id) {
    return trackMatches[0].id
  }
  if (trackMatches.length === 1 && parts.length === 1) return trackMatches[0].id
  if (typeMatches.length === 1 && parts.length === 1) return typeMatches[0].id

  const titleMatches = papers.filter((p) =>
    p.metadata.title?.toLowerCase().includes(normalizedInput)
  )
  if (titleMatches.length === 1) return titleMatches[0].id

  if (papers.length === 1) return papers[0].id

  return undefined
}

export function getActivePaperId(workspace: string): string {
  const activeFile = join(workspace, ACTIVE_PAPER_FILE)
  try {
    const id = readFileSync(activeFile, 'utf8').trim()
    if (readPaper(workspace, id)) return id
  } catch {}
  const papers = listPaperIds(workspace)
  if (papers.includes(DEFAULT_PAPER_ID)) return DEFAULT_PAPER_ID
  return papers[0] ?? DEFAULT_PAPER_ID
}

export function setActivePaperId(workspace: string, paperId: string): boolean {
  const paper = readPaper(workspace, paperId)
  if (!paper) return false
  writeFileSync(join(workspace, ACTIVE_PAPER_FILE), paperId, 'utf8')
  return true
}

export function resolvePaperParameter(workspace: string, paperParam?: string): string {
  if (!paperParam?.trim()) return getActivePaperId(workspace)
  const resolved = resolvePaperId(workspace, paperParam.trim())
  return resolved ?? paperParam.trim()
}

export function readPaper(workspace: string, paperId: string = DEFAULT_PAPER_ID): PaperDocument | null {
  const dir = paperDir(workspace, paperId)
  if (!existsSync(dir)) return null

  const manuscriptSource = readTextOrNull(filePath(workspace, paperId, PAPER_FILES.manuscript))
  const metadataSource = readTextOrNull(filePath(workspace, paperId, PAPER_FILES.metadata))
  if (manuscriptSource === null && metadataSource === null) return null

  const manuscript = manuscriptSource ? stripFrontmatter(manuscriptSource).trim() : ''
  const parsed = parseSections(manuscript)

  return {
    id: paperId,
    dir,
    relDir: paperRelDir(paperId),
    metadata: parseMetadata(metadataSource, paperId),
    manuscript,
    sections: parsed.sections.map((s) => ({ title: normalizeSectionName(s.title), body: s.body })),
    present: {
      manuscript: manuscriptSource !== null,
      metadata: metadataSource !== null,
      evolution: existsSync(filePath(workspace, paperId, PAPER_FILES.evolution)),
      claims: existsSync(filePath(workspace, paperId, PAPER_FILES.claims)),
      evidence: existsSync(filePath(workspace, paperId, PAPER_FILES.evidence)),
      gaps: existsSync(filePath(workspace, paperId, PAPER_FILES.gaps)),
    },
  }
}


export interface PaperWriteError {
  error: string
}
export function isPaperWriteError(v: unknown): v is PaperWriteError {
  return typeof v === 'object' && v !== null && 'error' in v
}

function mustRead(workspace: string, paperId: string, action: string): PaperDocument | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  return paper ?? { error: `找不到 Paper \`${paperId}\`，无法${action}。` }
}

export function manuscriptTemplate(title?: string): string {
  const h1 = title ? `# ${title}` : '# Title'
  const sections = ['Abstract', '1. Introduction', '2. Related Work', '3. Method', '4. Experiments', '5. Results', '6. Discussion', '7. Conclusion']
  return [`${h1}`, '', ...sections.flatMap((s) => [`## ${s}`, '', `<!-- ${s} -->`, ''])].join('\n').trim() + '\n'
}

export function createPaper(
  workspace: string,
  input: {
    id?: string
    title?: string
    researchDomain?: string
    researchTrack?: string
    paperType?: string
    targetVenue?: string
    authors?: string
    researchProject?: string
    researchStateVersion?: string
    manuscript?: string
    setActive?: boolean
  } = {},
): PaperDocument | PaperWriteError {
  const paperId = input.id?.trim() ?? generatePaperId(workspace, input.researchTrack, input.paperType)

  if (!/^[a-z0-9][a-z0-9-]*$/.test(paperId)) {
    return { error: `非法 Paper id：${paperId}（kebab-case，如 paper-d1-benchmark）` }
  }
  const dir = paperDir(workspace, paperId)
  if (existsSync(filePath(workspace, paperId, PAPER_FILES.manuscript))) {
    return { error: `Paper \`${paperId}\` 已存在。` }
  }

  if (input.paperType && !PAPER_TYPES.includes(input.paperType.toLowerCase())) {
    return { error: `非法 paper_type：${input.paperType}，可选值：${PAPER_TYPES.join(', ')}` }
  }

  mkdirSync(dir, { recursive: true })
  ensurePaperLayout(workspace, paperId)
  const now = new Date().toISOString()
  writeFileSync(
    filePath(workspace, paperId, PAPER_FILES.manuscript),
    input.manuscript ?? manuscriptTemplate(input.title),
    'utf8',
  )
  writeFileSync(
    filePath(workspace, paperId, PAPER_FILES.metadata),
    serializeMetadata({
      id: paperId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'PAPER001',
      ...(input.title ? { title: input.title } : {}),
      status: 'evolving',
      version: '0.1',
      ...(input.researchProject ? { researchProject: input.researchProject } : { researchProject: 'current' }),
      ...(input.researchStateVersion ? { researchStateVersion: input.researchStateVersion } : {}),
      ...(input.researchDomain ? { researchDomain: input.researchDomain } : {}),
      ...(input.researchTrack ? { researchTrack: input.researchTrack.toLowerCase().trim() } : {}),
      ...(input.paperType ? { paperType: input.paperType.toLowerCase().trim() } : {}),
      ...(input.targetVenue ? { targetVenue: input.targetVenue } : {}),
      ...(input.authors ? { authors: input.authors } : {}),
      createdAt: now,
      updatedAt: now,
    }),
    'utf8',
  )

  if (input.setActive !== false) {
    setActivePaperId(workspace, paperId)
  }

  return mustRead(workspace, paperId, '创建 Paper')
}

export function updatePaperMetadata(
  workspace: string,
  paperId: string,
  patch: Partial<Omit<PaperMetadata, 'id'>>,
): PaperDocument | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }
  const meta: PaperMetadata = { ...paper.metadata, ...patch, id: paper.metadata.id }
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.metadata), serializeMetadata(meta), 'utf8')
  return mustRead(workspace, paperId, '更新 metadata')
}


export function saveManuscript(workspace: string, paperId: string, manuscript: string): PaperDocument | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.manuscript), manuscript, 'utf8')
  return touchMetadata(workspace, paperId)
}

export function updatePaperSection(
  workspace: string,
  paperId: string,
  section: string,
  body: string,
): PaperDocument | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }
  const want = normalizeSectionName(section).toLowerCase()
  const idx = paper.sections.findIndex((s) => s.title.toLowerCase() === want)
  const sections = [...paper.sections]
  if (idx >= 0) sections[idx] = { title: sections[idx].title, body }
  else sections.push({ title: normalizeSectionName(section), body })

  const title = paper.manuscript.match(/^#\s+(.+)$/m)?.[1]
  const rendered = renderSections(title ?? 'Title', sections)
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.manuscript), rendered, 'utf8')
  return touchMetadata(workspace, paperId)
}

function touchMetadata(workspace: string, paperId: string): PaperDocument | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }
  writeFileSync(
    filePath(workspace, paperId, PAPER_FILES.metadata),
    serializeMetadata({ ...paper.metadata, updatedAt: new Date().toISOString() }),
    'utf8',
  )
  return mustRead(workspace, paperId, '更新 Paper')
}


export function bumpPaperVersion(version: string, kind: 'minor' | 'major' = 'minor'): string {
  const m = version.replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?/)
  const major = m ? Number(m[1]) : 0
  const minor = m && m[2] ? Number(m[2]) : 0
  return kind === 'major' ? `${major + 1}.0` : `${major}.${minor + 1}`
}

const ARCHIVE_HEADER_RE = /^<!--\s*(?:snapshot|archived):[\s\S]*?-->\r?\n/

export function archivePaperVersion(
  workspace: string,
  paperId: string,
  options: { reason?: string; version?: string } = {},
): PaperVersionEntry | undefined {
  const paper = readPaper(workspace, paperId)
  if (!paper || !paper.present.manuscript) return undefined

  const version = options.version ?? paper.metadata.version
  const dir = filePath(workspace, paperId, PAPER_FILES.historyDir)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `v${version.replace(/^v/i, '')}.md`)

  let current: string
  try {
    current = readFileSync(filePath(workspace, paperId, PAPER_FILES.manuscript), 'utf8')
  } catch {
    return undefined
  }

  if (existsSync(file)) {
    const existing = readFileSync(file, 'utf8').replace(ARCHIVE_HEADER_RE, '')
    if (existing.trim() === current.trim()) return undefined
  }

  const header = options.reason
    ? `<!-- snapshot: ${new Date().toISOString()} — ${options.reason} -->\n`
    : ''
  writeFileSync(file, header + current, 'utf8')
  return {
    version,
    path: `${paperRelDir(paperId)}/${PAPER_FILES.historyDir}/v${version.replace(/^v/i, '')}.md`,
    ...(options.reason ? { reason: options.reason } : {}),
    at: new Date().toISOString(),
  }
}

export function listPaperVersions(workspace: string, paperId: string): PaperVersionEntry[] {
  const dir = filePath(workspace, paperId, PAPER_FILES.historyDir)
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
        path: `${paperRelDir(paperId)}/${PAPER_FILES.historyDir}/${f}`,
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

export function readPaperVersion(workspace: string, paperId: string, version: string): string | undefined {
  return readTextOrNull(
    join(filePath(workspace, paperId, PAPER_FILES.historyDir), `v${version.replace(/^v/i, '')}.md`),
  ) ?? undefined
}

export function restorePaperVersion(
  workspace: string,
  paperId: string,
  version: string,
  reason = `restore from v${version}`,
): PaperDocument | PaperWriteError {
  const historical = readPaperVersion(workspace, paperId, version)
  if (historical === undefined) return { error: `找不到历史版本 v${version}。` }
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }

  archivePaperVersion(workspace, paperId, { reason })
  writeFileSync(
    filePath(workspace, paperId, PAPER_FILES.manuscript),
    historical.replace(ARCHIVE_HEADER_RE, ''),
    'utf8',
  )
  return updatePaperMetadata(workspace, paperId, {
    version: bumpPaperVersion(paper.metadata.version),
    status: 'evolving',
  })
}

export function diffManuscript(
  workspace: string,
  paperId: string,
  other: { version?: string; text?: string },
): { added: string[]; removed: string[]; changedLines: number } | PaperWriteError {
  const paper = readPaper(workspace, paperId)
  if (!paper) return { error: `找不到 Paper \`${paperId}\`。` }
  const target = other.text ?? (other.version ? readPaperVersion(workspace, paperId, other.version) : undefined)
  if (target === undefined) return { error: '需要提供 version 或 text 作为对比目标。' }

  const a = target.replace(ARCHIVE_HEADER_RE, '').split(/\r?\n/)
  const b = paper.manuscript.split(/\r?\n/)
  const aSet = new Set(a)
  const bSet = new Set(b)
  const added = b.filter((l) => l.trim() && !aSet.has(l))
  const removed = a.filter((l) => l.trim() && !bSet.has(l))
  return { added, removed, changedLines: added.length + removed.length }
}


export function readClaimMap(workspace: string, paperId: string = DEFAULT_PAPER_ID): PaperClaimEntry[] {
  const paper = readPaper(workspace, paperId)
  if (!paper) return []

  const source = readTextOrNull(filePath(workspace, paperId, PAPER_FILES.claims))
  if (source) {
    const sections = parseSections(stripFrontmatter(source)).sections
    const entries: PaperClaimEntry[] = []
    for (const s of sections) {
      if (!/^C\d{1,4}$/.test(s.title.trim())) continue
      entries.push({
        id: s.title.trim(),
        statement: findSection([s], 'Statement') || s.body.split('\n')[0] || '',
        status: (findSection([s], 'Status') || 'unknown').split('\n')[0].trim(),
        evidence: (findSection([s], 'Evidence').match(/E\d{1,4}/g) ?? []).map((x) => x.toUpperCase()),
        contradictions: (findSection([s], 'Contradicting Evidence').match(/E\d{1,4}/g) ?? []).map((x) => x.toUpperCase()),
        sections: (findSection([s], 'Paper Sections').match(/^[-*]\s*(.+)$/gm) ?? []).map((l) =>
          l.replace(/^[-*]\s*/, '').trim(),
        ),
      })
    }
    const isClaimId = manuscriptClaimIdMatcher(listClaims(workspace).map((c) => c.id))
    const fromManuscript = deriveClaimMapFromManuscript(paper, isClaimId)
    if (entries.length > 0) {
      return mergeWithResearchClaims(entries, workspace, { derived: fromManuscript })
    }
    return mergeWithResearchClaims([], workspace, { requireInManuscript: false, derived: fromManuscript })
  }

  const fallbackMatcher = manuscriptClaimIdMatcher(listClaims(workspace).map((c) => c.id))
  return mergeWithResearchClaims([], workspace, { requireInManuscript: false, derived: deriveClaimMapFromManuscript(paper, fallbackMatcher) })
}

function mergeWithResearchClaims(
  entries: readonly PaperClaimEntry[],
  workspace: string,
  options: { requireInManuscript?: boolean; derived?: readonly PaperClaimEntry[] } = {},
): PaperClaimEntry[] {
  const requireInManuscript = options.requireInManuscript ?? true
  const authoritative = new Map(listClaims(workspace).map((c) => [c.id, c]))
  const sectionsById = new Map((options.derived ?? []).map((d) => [d.id, d.sections]))

  const byId = new Map<string, PaperClaimEntry>()
  for (const e of entries) {
    byId.set(e.id, { ...e, sections: [...new Set([...e.sections, ...(sectionsById.get(e.id) ?? [])])] })
  }

  for (const d of options.derived ?? []) {
    if (!byId.has(d.id)) byId.set(d.id, { ...d })
  }

  for (const [id, c] of authoritative) {
    const existing = byId.get(id)
    if (!existing && requireInManuscript) continue
    byId.set(id, {
      id,
      statement: existing?.statement || c.statement,
      status: c.status,
      evidence: c.evidence,
      contradictions: c.contradictions,
      sections: existing?.sections ?? sectionsById.get(id) ?? [],
    })
  }

  return [...byId.values()]
}


export function manuscriptClaimIdMatcher(knownIds: readonly string[]): (id: string) => boolean {
  const known = new Set(knownIds.map((x) => x.trim().toUpperCase()))
  const shapes = new Set<string>()
  for (const id of known) {
    const m = /^([A-Z]+)(\d+)$/.exec(id)
    if (m) shapes.add(`${m[1]}${(m[2] as string).length}`)
  }
  return (id: string): boolean => {
    const up = id.trim().toUpperCase()
    if (known.has(up)) return true
    const m = /^([A-Z]+)(\d+)$/.exec(up)
    if (!m) return false
    const digits = (m[2] as string).length
    if (shapes.size === 0) return digits >= 3
    return shapes.has(`${m[1]}${digits}`)
  }
}

export function deriveClaimMapFromManuscript(
  paper: PaperDocument,
  isClaimId: (id: string) => boolean = manuscriptClaimIdMatcher([]),
): PaperClaimEntry[] {
  const byClaim = new Map<string, PaperClaimEntry>()
  for (const section of paper.sections) {
    const ids = [...new Set((section.body.match(/\b[A-Z]\d{1,4}\b/g) ?? []).map((x) => x.toUpperCase()))].filter(isClaimId)
    for (const id of ids) {
      const entry = byClaim.get(id) ?? { id, statement: '', status: 'unknown', evidence: [], contradictions: [], sections: [] }
      entry.sections.push(section.title)
      byClaim.set(id, entry)
    }
  }
  return [...byClaim.values()]
}

export function writeClaimMap(
  workspace: string,
  paperId: string,
  entries: readonly PaperClaimEntry[],
): string {
  const parts = ['# Claim Map', '']
  if (entries.length === 0) {
    parts.push('<!-- 尚无 Claim。先记录 Claim（research/claims/），再把它写进论文。 -->', '')
  }
  for (const e of entries) {
    parts.push(`## ${e.id}`, '')
    parts.push('Statement:', '', e.statement || '(none recorded)', '')
    parts.push('Status:', '', e.status, '')
    parts.push('Evidence:', '', ...(e.evidence.length ? e.evidence.map((x) => `- ${x}`) : ['- (none)']), '')
    if (e.contradictions.length) {
      parts.push('Contradicting Evidence:', '', ...e.contradictions.map((x) => `- ${x}`), '')
    }
    parts.push('Paper Sections:', '', ...(e.sections.length ? e.sections.map((x) => `- ${x}`) : ['- (none)']), '')
  }
  const content = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  mkdirSync(paperDir(workspace, paperId), { recursive: true })
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.claims), content, 'utf8')
  return `${paperRelDir(paperId)}/${PAPER_FILES.claims}`
}


export function buildEvidenceMap(workspace: string, paperId: string = DEFAULT_PAPER_ID): PaperEvidenceEntry[] {
  const paper = readPaper(workspace, paperId)
  if (!paper) return []
  const claims = readClaimMap(workspace, paperId)
  const byEvidence = new Map<string, PaperEvidenceEntry>()

  for (const c of claims) {
    for (const e of c.evidence) {
      const entry = byEvidence.get(e) ?? { id: e, supports: [], contradicts: [], sections: [] }
      if (!entry.supports.includes(c.id)) entry.supports.push(c.id)
      entry.sections.push(...c.sections)
      byEvidence.set(e, entry)
    }
    for (const e of c.contradictions) {
      const entry = byEvidence.get(e) ?? { id: e, supports: [], contradicts: [], sections: [] }
      if (!entry.contradicts.includes(c.id)) entry.contradicts.push(c.id)
      byEvidence.set(e, entry)
    }
  }

  for (const section of paper.sections) {
    const ids = [...new Set((section.body.match(/\bE\d{1,4}\b/g) ?? []).map((x) => x.toUpperCase()))]
    for (const id of ids) {
      const entry = byEvidence.get(id) ?? { id, supports: [], contradicts: [], sections: [] }
      if (!entry.sections.includes(section.title)) entry.sections.push(section.title)
      byEvidence.set(id, entry)
    }
  }

  return [...byEvidence.values()]
    .map((e) => ({ ...e, sections: [...new Set(e.sections)] }))
    .sort((a, b) => a.id.localeCompare(b.id))
}

export function writeEvidenceMap(
  workspace: string,
  paperId: string,
  entries: readonly PaperEvidenceEntry[],
): string {
  const parts = ['# Evidence Map', '', '<!-- Evidence → 论文使用位置。由 Claim Map 与正文引用推导。 -->', '']
  for (const e of entries) {
    parts.push(`## ${e.id}`, '')
    parts.push(`- supports: ${e.supports.length ? e.supports.join(', ') : '(none)'}`)
    parts.push(`- contradicts: ${e.contradicts.length ? e.contradicts.join(', ') : '(none)'}`)
    parts.push(`- referenced by: ${e.sections.length ? e.sections.join(', ') : '(not referenced in the manuscript)'}`)
    parts.push('')
  }
  const content = parts.join('\n').trim() + '\n'
  mkdirSync(paperDir(workspace, paperId), { recursive: true })
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.evidence), content, 'utf8')
  return `${paperRelDir(paperId)}/${PAPER_FILES.evidence}`
}


const EVOLUTION_INDEX = 'evolution.json'

function evolutionIndexPath(workspace: string, paperId: string): string {
  return filePath(workspace, paperId, EVOLUTION_INDEX)
}

export function listEvolutionEvents(workspace: string, paperId: string = DEFAULT_PAPER_ID): EvolutionEvent[] {
  const raw = readTextOrNull(evolutionIndexPath(workspace, paperId))
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as EvolutionEvent[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function recordEvolutionEvent(
  workspace: string,
  paperId: string,
  event: Omit<EvolutionEvent, 'id' | 'timestamp'> & { id?: string; timestamp?: string },
): EvolutionEvent {
  const events = listEvolutionEvents(workspace, paperId)
  const id = event.id ?? `EV${String(events.length + 1).padStart(3, '0')}`
  const full: EvolutionEvent = { ...event, id, timestamp: event.timestamp ?? new Date().toISOString() }

  mkdirSync(paperDir(workspace, paperId), { recursive: true })
  writeFileSync(evolutionIndexPath(workspace, paperId), JSON.stringify([...events, full], null, 2) + '\n', 'utf8')

  const existing = readTextOrNull(filePath(workspace, paperId, PAPER_FILES.evolution)) ?? '# Paper Evolution\n'
  const lines = [
    '',
    `## ${id} — ${full.fromVersion} → ${full.toVersion}`,
    '',
    `- Trigger: ${full.trigger}`,
    `- Action: ${full.action} (by ${full.author})`,
    `- When: ${full.timestamp}`,
    ...(full.researchStateVersion ? [`- Research state: v${full.researchStateVersion}`] : []),
    ...(full.plan ? [`- Plan: ${full.plan}`] : []),
    ...(full.evidence.length ? [`- Evidence: ${full.evidence.join(', ')}`] : []),
    ...(full.claims.length ? [`- Claims: ${full.claims.join(', ')}`] : []),
    ...(full.sections.length ? [`- Sections: ${full.sections.join(', ')}`] : []),
    ...(full.summary ? ['', full.summary] : []),
    '',
  ]
  writeFileSync(filePath(workspace, paperId, PAPER_FILES.evolution), existing.trimEnd() + '\n' + lines.join('\n'), 'utf8')

  return full
}


export function archivePaper(workspace: string, paperId: string): PaperDocument | PaperWriteError {
  return updatePaperMetadata(workspace, paperId, { status: 'archived' })
}

export function restoreArchivedPaper(workspace: string, paperId: string): PaperDocument | PaperWriteError {
  return updatePaperMetadata(workspace, paperId, { status: 'evolving' })
}

export function freezePaper(workspace: string, paperId: string): PaperDocument | PaperWriteError {
  return updatePaperMetadata(workspace, paperId, { status: 'frozen' })
}

export function deletePaper(
  workspace: string,
  paperId: string,
  options: { confirm?: boolean } = {},
): { ok: true; id: string } | PaperWriteError {
  if (!options.confirm) {
    return { error: `删除 Paper \`${paperId}\` 会丢失其演化历史。请先考虑 archive；确需删除请显式确认。` }
  }
  const dir = paperDir(workspace, paperId)
  if (!existsSync(dir)) return { error: `找不到 Paper \`${paperId}\`。` }
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch (e) {
    return { error: `删除失败：${e instanceof Error ? e.message : String(e)}` }
  }
  return { ok: true, id: paperId }
}
