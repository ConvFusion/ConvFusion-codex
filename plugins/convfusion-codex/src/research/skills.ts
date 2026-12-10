
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SkillOrigin } from './taxonomy.js'
import { normalizeCategoryId } from './taxonomy.js'
import { parseSections } from './markdown.js'
import { skillCode, skillLabel, skillSortKey } from './skill-codes.js'


export type SkillType = SkillOrigin | 'derived'

export type SkillStatus = 'active' | 'draft' | 'archived'

export interface SkillDocument {
  id: string
  name: string
  category?: string
  code?: string
  label?: string
  type: SkillType
  kind: SkillKind
  status: SkillStatus
  version: string
  sections: Array<{ title: string; body: string }>
  body: string
  path: string
  relPath: string
  editable: boolean
}

export const SKILLS_DIR = 'skills'

export type SkillKind = 'method' | 'operation'


function findSection(doc: Pick<SkillDocument, 'sections'>, ...names: string[]): string {
  for (const want of names) {
    const w = want.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
    const hit = doc.sections.find((s) => s.title.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '') === w)
    if (hit) return hit.body
  }
  return ''
}

export function isMethodSkill(doc: Pick<SkillDocument, 'kind'>): boolean {
  return doc.kind === 'method'
}

export function skillPurpose(doc: SkillDocument): string {
  return findSection(doc, 'Purpose', '目的')
}

export function skillWhenToUse(doc: SkillDocument): string {
  return findSection(doc, 'When to Use', 'When To Use', 'When')
}

export function skillMethod(doc: SkillDocument): string {
  return findSection(doc, 'Research Method', 'Method')
}

export function skillExpectedOutput(doc: SkillDocument): string {
  return findSection(doc, 'Expected Output')
}


export function parseSkillFrontmatter(source: string): Record<string, string> {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return {}
  const out: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) continue
    out[key] = line
      .slice(idx + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
  }
  return out
}

export function stripSkillFrontmatter(source: string): string {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
}

function normalizeStatus(raw: string | undefined): SkillStatus {
  const v = (raw ?? '').trim().toLowerCase()
  return v === 'draft' || v === 'archived' || v === 'active' ? v : 'active'
}

export function parseSkillDocument(
  absPath: string,
  relPath: string,
  typeDefault: SkillType = 'system',
): SkillDocument | null {
  let source: string
  try {
    source = readFileSync(absPath, 'utf8')
  } catch {
    return null
  }
  const fm = parseSkillFrontmatter(source)
  const body = stripSkillFrontmatter(source).trim()
  const parsed = parseSections(body)
  const skillTitle = parsed.title?.replace(/^Skill:\s*/i, '') ?? null
  const id = (absPath.split(/[\\/]/).pop() ?? '').replace(/\.md$/, '')
  const category = normalizeCategoryId(fm.category)
  const code = skillCode(id)
  const label = skillLabel(id)
  const type: SkillType =
    fm.type === 'system' || fm.type === 'user' || fm.type === 'derived' ? (fm.type as SkillType) : typeDefault

  return {
    id,
    name: skillTitle || fm.name || id,
    kind: fm.kind === 'operation' ? 'operation' : 'method',
    ...(category ? { category } : {}),
    ...(code ? { code } : {}),
    ...(label ? { label } : {}),
    type,
    status: normalizeStatus(fm.status),
    version: fm.version || '1.0',
    sections: parsed.sections,
    body,
    path: absPath,
    relPath,
    editable: false,
  }
}

export function serializeSkillDocument(input: {
  name: string
  category?: string
  type?: SkillType
  kind?: SkillKind
  status?: SkillStatus
  version?: string
  sections: Array<{ title: string; body: string }>
}): string {
  const front = ['---', `name: ${input.name}`, `type: ${input.type ?? 'system'}`]
  if (input.category) front.push(`category: ${input.category}`)
  if (input.kind === 'operation') front.push('kind: operation')
  front.push(`status: ${input.status ?? 'active'}`, `version: ${input.version ?? '1.0'}`, '---')
  const parts = [`# Skill: ${input.name}`, '']
  for (const s of input.sections) parts.push(`## ${s.title}`, '', s.body.trim(), '')
  return `${front.join('\n')}\n\n${parts.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}


function listMarkdownRecursive(root: string): Array<{ abs: string; rel: string }> {
  const out: Array<{ abs: string; rel: string }> = []
  const walk = (dir: string): void => {
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.name.startsWith('.')) continue
      const abs = join(dir, e.name)
      if (e.isDirectory()) walk(abs)
      else if (e.name.endsWith('.md')) {
        const rel = relative(root, abs).replace(/\\/g, '/')
        out.push({ abs, rel })
      }
    }
  }
  walk(root)
  return out
}

export function systemSkillRoot(): string {
  const hereDir = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(hereDir, '..', '..', 'skills', 'convfusion-research', 'references'),
    join(hereDir, '..', '..', SKILLS_DIR),
    join(hereDir, '..', '..', '..', SKILLS_DIR),
    join(process.cwd(), SKILLS_DIR),
  ]
  for (const c of candidates) {
    if (existsSync(c)) return c
  }
  return candidates[0]
}

export function listSystemSkills(root?: string): SkillDocument[] {
  const base = root ?? systemSkillRoot()
  const docs: SkillDocument[] = []
  for (const { abs, rel } of listMarkdownRecursive(base)) {
    const doc = parseSkillDocument(abs, `${SKILLS_DIR}/${rel}`, 'system')
    if (doc) docs.push({ ...doc, type: 'system', editable: false })
  }
  return docs.sort((a, b) => skillSortKey(a.id).localeCompare(skillSortKey(b.id)))
}

export function listSkillDocuments(
  _workspace: string,
  options: { types?: readonly SkillType[] } = {},
): SkillDocument[] {
  const docs = listSystemSkills()
  if (!options.types?.length) return docs
  return docs.filter((d) => options.types!.includes(d.type))
}

export function readSkill(_workspace: string, id: string): SkillDocument | undefined {
  const norm = id.trim()
  return listSystemSkills().find((s) => s.id === norm)
}


export interface SkillQuery {
  search?: string
  category?: string
  types?: readonly SkillType[]
  status?: readonly SkillStatus[]
  ids?: readonly string[]
}

export function filterSkills(docs: readonly SkillDocument[], query: SkillQuery): SkillDocument[] {
  let out = [...docs]
  if (query.types?.length) out = out.filter((d) => query.types!.includes(d.type))
  if (query.status?.length) out = out.filter((d) => query.status!.includes(d.status))
  if (query.ids) {
    const set = new Set(query.ids)
    out = out.filter((d) => set.has(d.id))
  }
  if (query.category) {
    const want = normalizeCategoryId(query.category) ?? query.category
    out = out.filter((d) => d.category === want || (d.category?.startsWith(`${want}/`) ?? false))
  }
  if (query.search) {
    const q = query.search.trim().toLowerCase()
    if (q) {
      out = out.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.id.toLowerCase().includes(q) ||
          (d.category ?? '').toLowerCase().includes(q) ||
          d.body.toLowerCase().includes(q),
      )
    }
  }
  return out
}
