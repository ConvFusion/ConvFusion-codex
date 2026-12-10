
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import type { SkillDocument } from './skills.js'
import { isMethodSkill, listSkillDocuments, skillMethod, skillPurpose, skillWhenToUse } from './skills.js'
import { categoryName } from './taxonomy.js'
import { categoryCodeInfo, looksLikeSkillCode, skillIdByCode, skillSortKey } from './skill-codes.js'
import { findSection } from './markdown.js'


export interface CustomizationPoint {
  skillId: string
  skillName: string
  skillCode?: string
  skillLabel?: string
  category: string
  section: string
  base: string
  overridden: boolean
  userText?: string
}

export const CUSTOMIZABLE_SECTIONS: readonly string[] = [
  'Purpose',
  'When to Use',
  'Prerequisites',
  'Research Method',
  'Reasoning Guidance',
  'Evidence Requirements',
  'Expected Output',
]

export const GLOBAL_CATEGORY_ID = 'global-capabilities'
export const GLOBAL_CUSTOMIZABLE_SECTIONS: readonly string[] = ['Research Method']

export function sectionOrderIndex(section: string): number {
  const i = CUSTOMIZABLE_SECTIONS.indexOf(section)
  return i < 0 ? CUSTOMIZABLE_SECTIONS.length : i
}


export type SkillCustomizations = Record<string, Record<string, string>>

export interface SkillCustomizationStore {
  load(): SkillCustomizations
  set(skillId: string, section: string, text: string): void
  readonly description: string
}

export function normalizeCustomizationKey(rawKey: string): string | undefined {
  const key = rawKey.trim()
  if (!key) return undefined
  if (looksLikeSkillCode(key)) return skillIdByCode(key) ?? key
  return key
}

export function sortCustomizations(c: SkillCustomizations): SkillCustomizations {
  const out: SkillCustomizations = {}
  for (const skillId of Object.keys(c).sort((a, b) => skillSortKey(a).localeCompare(skillSortKey(b)))) {
    out[skillId] = c[skillId]
  }
  return out
}

export function parseCustomizations(raw: string | undefined): SkillCustomizations {
  if (!raw || !raw.trim()) return {}
  try {
    const v = JSON.parse(raw) as unknown
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    const out: SkillCustomizations = {}
    for (const [rawKey, sections] of Object.entries(v as Record<string, unknown>)) {
      if (!sections || typeof sections !== 'object' || Array.isArray(sections)) continue
      const skillId = normalizeCustomizationKey(rawKey)
      if (!skillId) continue
      const clean: Record<string, string> = { ...(out[skillId] ?? {}) }
      for (const [section, text] of Object.entries(sections as Record<string, unknown>)) {
        if (typeof text === 'string' && text.trim()) clean[section] = text
      }
      if (Object.keys(clean).length > 0) out[skillId] = clean
    }
    return sortCustomizations(out)
  } catch {
    return {}
  }
}

export function serializeCustomizations(c: SkillCustomizations): string {
  return JSON.stringify(sortCustomizations(c))
}

export function createFileCustomizationStore(resolvePath: () => string): SkillCustomizationStore {
  const readAll = (): SkillCustomizations => {
    const file = resolvePath()
    if (!existsSync(file)) return {}
    try {
      return parseCustomizations(readFileSync(file, 'utf8'))
    } catch {
      return {}
    }
  }
  const writeAll = (c: SkillCustomizations): void => {
    const file = resolvePath()
    if (Object.keys(c).length === 0) {
      rmSync(file, { force: true })
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(sortCustomizations(c), null, 2) + '\n', 'utf8')
  }
  return {
    get description(): string {
      return `file: ${resolvePath()}`
    },
    load: readAll,
    set: (skillId, section, text) => {
      const c = readAll()
      const sections = { ...(c[skillId] ?? {}) }
      if (text.trim()) sections[section] = text
      else delete sections[section]
      if (Object.keys(sections).length > 0) c[skillId] = sections
      else delete c[skillId]
      writeAll(c)
    },
  }
}

export function clearAllCustomizations(store: SkillCustomizationStore, skillId?: string): void {
  const c = store.load()
  const ids = skillId ? [skillId] : Object.keys(c)
  for (const id of ids) {
    for (const section of Object.keys(c[id] ?? {})) store.set(id, section, '')
  }
}

export function createMemoryCustomizationStore(initial: SkillCustomizations = {}): SkillCustomizationStore & {
  current(): SkillCustomizations
} {
  let state: SkillCustomizations = { ...initial }
  return {
    description: 'in-memory (not persisted)',
    load: () => state,
    set: (skillId, section, text) => {
      const sections = { ...(state[skillId] ?? {}) }
      if (text.trim()) sections[section] = text
      else delete sections[section]
      state = { ...state }
      if (Object.keys(sections).length > 0) state[skillId] = sections
      else delete state[skillId]
    },
    current: () => state,
  }
}


export const USER_SECTION_HEADER = '=== 用户额外要求（User additions）==='
export const BASE_SECTION_HEADER = '=== 原有方法（Original method）==='

export function composeSkillContent(baseContent: string, overrides: Record<string, string> | undefined): string {
  const entries = Object.entries(overrides ?? {}).filter(([, t]) => t.trim())
  if (entries.length === 0) return baseContent

  const userBlocks = entries.map(([section, text]) => `## ${section}\n\n${text.trim()}`)
  return [
    USER_SECTION_HEADER,
    '',
    'The researcher has specified the following additions to this method. Follow them as part of',
    'the method; where they are more specific than the original, they take precedence.',
    '',
    ...userBlocks,
    '',
    BASE_SECTION_HEADER,
    '',
    baseContent,
  ].join('\n')
}

export function sectionBase(doc: SkillDocument, section: string): string {
  const hit = doc.sections.find((s) => s.title.toLowerCase() === section.toLowerCase())
  return hit?.body ?? ''
}


export interface CategoryCustomization {
  categoryId: string
  categoryName: string
  categoryCode?: string
  categoryLabel?: string
  points: CustomizationPoint[]
  overriddenCount: number
}

export function listCustomizationPoints(
  workspace: string,
  customizations: SkillCustomizations,
): CategoryCustomization[] {
  const docs = listSkillDocuments(workspace).filter(isMethodSkill)
  const byCategory = new Map<string, CustomizationPoint[]>()

  for (const doc of docs) {
    const categoryId = doc.category?.split('/')[0] ?? 'uncategorized'
    const points = byCategory.get(categoryId) ?? []
    const sections = categoryId === GLOBAL_CATEGORY_ID ? GLOBAL_CUSTOMIZABLE_SECTIONS : CUSTOMIZABLE_SECTIONS
    for (const section of sections) {
      const base = sectionBase(doc, section)
      if (!base.trim()) continue
      const userText = customizations[doc.id]?.[section]
      points.push({
        skillId: doc.id,
        skillName: doc.name,
        ...(doc.code ? { skillCode: doc.code } : {}),
        ...(doc.label ? { skillLabel: doc.label } : {}),
        category: categoryId,
        section,
        base,
        overridden: Boolean(userText?.trim()),
        ...(userText?.trim() ? { userText } : {}),
      })
    }
    byCategory.set(categoryId, points)
  }

  return [...byCategory.entries()]
    .map(([categoryId, points]) => {
      const info = categoryCodeInfo(categoryId)
      return {
        categoryId,
        categoryName: categoryName(categoryId),
        ...(info ? { categoryCode: info.code, categoryLabel: info.label } : {}),
        points: points.sort(
          (a, b) =>
            skillSortKey(a.skillId).localeCompare(skillSortKey(b.skillId)) ||
            sectionOrderIndex(a.section) - sectionOrderIndex(b.section) ||
            a.section.localeCompare(b.section),
        ),
        overriddenCount: points.filter((p) => p.overridden).length,
      }
    })
    .sort((a, b) => (a.categoryCode ?? 'C99').localeCompare(b.categoryCode ?? 'C99'))
}


const here = dirname(fileURLToPath(import.meta.url))

export function systemSkillRoot(): string {
  const candidates = [
    join(here, '..', '..', 'skills', 'convfusion-research', 'references'),
    join(here, '..', '..', 'skills'),
    join(here, '..', '..', '..', 'skills'),
    join(process.cwd(), 'skills'),
  ]
  for (const c of candidates) {
    if (existsSync(c)) {
      try {
        if (readdirSync(c).some((f) => f.endsWith('.md') || existsSync(join(c, f, '')))) return c
      } catch {
      }
    }
  }
  return candidates[0]
}

export function systemLibraryStatus(): { root: string; skillCount: number } {
  const root = systemSkillRoot()
  let count = 0
  try {
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(dir, e.name))
        else if (e.name.endsWith('.md') && !e.name.startsWith('.')) count++
      }
    }
    walk(root)
  } catch {
    count = 0
  }
  return { root, skillCount: count }
}

export function readBaseSkillContent(workspace: string, skillId: string): string | undefined {
  return listSkillDocuments(workspace).find((d) => d.id === skillId)?.body
}

export function skillBrief(doc: SkillDocument): { id: string; name: string; purpose: string; whenToUse: string } {
  return {
    id: doc.id,
    name: doc.name,
    purpose: skillPurpose(doc),
    whenToUse: skillWhenToUse(doc),
  }
}

export function skillMethodBody(workspace: string, skillId: string): string | undefined {
  const doc = listSkillDocuments(workspace).find((d) => d.id === skillId)
  return doc ? skillMethod(doc) : undefined
}

export function skillSectionBody(workspace: string, skillId: string, section: string): string | undefined {
  const doc = listSkillDocuments(workspace).find((d) => d.id === skillId)
  return doc ? findSection(doc.sections, section) : undefined
}

export function readSkillDocument(workspace: string, skillId: string): SkillDocument | undefined {
  return listSkillDocuments(workspace).find((d) => d.id === skillId)
}

export function tryRead(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}
