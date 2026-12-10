
import type { Context } from '@deepseek-ai/cordis'
import { dirname } from 'node:path'
import type { SkillCategory } from './taxonomy.js'
import { SYSTEM_CATEGORIES, categoryGroup, categoryName, systemGroups } from './taxonomy.js'
import type { SkillCustomizationStore, SkillCustomizations } from './skill-customization.js'
import { composeSkillContent, createMemoryCustomizationStore } from './skill-customization.js'
import type { SkillDocument, SkillType } from './skills.js'
import { filterSkills, isMethodSkill, listSystemSkills, skillMethod, skillPurpose, skillWhenToUse } from './skills.js'


export interface SkillEntry {
  document: SkillDocument
  purpose: string
  whenToUse: string
  categoryName: string
  group?: string
  customizedSections: number
  effectiveContent: string
}

export interface SkillLibraryView {
  workspace: string
  entries: SkillEntry[]
  categories: SkillCategory[]
  groups: SkillCategory[]
  counts: { system: number; user: number; derived: number; total: number; customized: number }
}

export function effectiveSkillContentById(
  id: string,
  store?: SkillCustomizationStore,
): string | undefined {
  const doc = listSystemSkills().find((d) => d.id === id)
  if (!doc) return undefined
  return effectiveSkillContent(doc, store?.load() ?? {})
}

export function effectiveSkillContent(doc: SkillDocument, customizations: SkillCustomizations): string {
  return composeSkillContent(doc.body, customizations[doc.id])
}

export function loadSkillLibrary(workspace: string, store?: SkillCustomizationStore): SkillLibraryView {
  const customizations = store?.load() ?? {}
  const docs = listSystemSkills().filter(isMethodSkill)

  const entries: SkillEntry[] = docs.map((document) => {
    const overrides = customizations[document.id] ?? {}
    return {
      document,
      purpose: skillPurpose(document),
      whenToUse: skillWhenToUse(document),
      categoryName: categoryName(document.category, []),
      ...(categoryGroup(document.category) ? { group: categoryGroup(document.category) } : {}),
      customizedSections: Object.values(overrides).filter((t) => t.trim()).length,
      effectiveContent: effectiveSkillContent(document, customizations),
    }
  })

  const count = (t: SkillType): number => entries.filter((e) => e.document.type === t).length
  return {
    workspace,
    entries,
    categories: [...SYSTEM_CATEGORIES],
    groups: [...systemGroups()],
    counts: {
      system: count('system'),
      user: count('user'),
      derived: count('derived'),
      total: entries.length,
      customized: entries.filter((e) => e.customizedSections > 0).length,
    },
  }
}


export interface DiscoverRequest {
  search?: string
  category?: string
  types?: readonly SkillType[]
  limit?: number
}

export function discoverSkills(
  workspace: string,
  request: DiscoverRequest = {},
  store?: SkillCustomizationStore,
): SkillEntry[] {
  const view = loadSkillLibrary(workspace, store)
  let entries = view.entries

  const docs = filterSkills(
    entries.map((e) => e.document),
    {
      ...(request.search ? { search: request.search } : {}),
      ...(request.category ? { category: request.category } : {}),
      ...(request.types ? { types: request.types } : {}),
    },
  )
  const keep = new Set(docs.map((d) => d.id))
  entries = entries.filter((e) => keep.has(e.document.id))

  if (request.limit && request.limit > 0) entries = entries.slice(0, request.limit)
  return entries
}

export function recommendSkills(
  workspace: string,
  context: { topic?: string; keywords?: readonly string[] },
  store?: SkillCustomizationStore,
): SkillEntry[] {
  const view = loadSkillLibrary(workspace, store)
  const terms = [context.topic ?? '', ...(context.keywords ?? [])]
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/)
    .filter((t) => t.length >= 3)
  if (terms.length === 0) return []

  return view.entries
    .map((e) => {
      const hay = `${e.document.name} ${e.document.id} ${e.purpose} ${e.whenToUse} ${e.document.category ?? ''}`.toLowerCase()
      const score = terms.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0)
      return { e, score }
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((x) => x.e)
}


export interface SkillSummary {
  id: string
  name: string
  purpose: string
  whenToUse: string
  category?: string
  type: SkillType
  path: string
}

export function skillSummaries(_workspace: string): SkillSummary[] {
  return listSystemSkills()
    .filter((d) => d.status === 'active')
    .map((d) => ({
      id: d.id,
      name: d.name,
      purpose: skillPurpose(d),
      whenToUse: skillWhenToUse(d),
      ...(d.category ? { category: d.category } : {}),
      type: d.type,
      path: d.relPath,
    }))
}

export function skillMethodBody(_workspace: string, id: string): string | undefined {
  const doc = listSystemSkills().find((d) => d.id === id)
  return doc ? skillMethod(doc) : undefined
}


export const SKILL_PROVIDER_NAME = 'convfusion'

export const CONVFUSION_SKILL_RANK = 500

interface SkillInvocationPolicy {
  readonly modelInvocable: boolean
  readonly userInvocable: boolean
}
interface SkillCandidate {
  readonly name: string
  readonly description: string
  readonly whenToUse?: string
  readonly invocation: SkillInvocationPolicy
  readonly source: string
  readonly provider: string
  readonly rank: number
  readonly locator: unknown
  readonly path?: string
}
interface SkillDefinition extends Omit<SkillCandidate, 'rank' | 'locator'> {
  readonly content: string
  readonly resourceBase?: { readonly kind: 'directory'; readonly path: string }
  readonly metadata?: Readonly<Record<string, unknown>>
}
interface SkillLookupOptions {
  readonly cwd?: string | undefined
  readonly signal?: AbortSignal | undefined
}
export interface ConvFusionSkillProvider {
  readonly name: string
  readonly list: (options: SkillLookupOptions) => Promise<readonly SkillCandidate[]>
  readonly get: (candidate: SkillCandidate, options: SkillLookupOptions) => Promise<SkillDefinition | undefined>
}

export function createConvFusionSkillProvider(
  store?: SkillCustomizationStore,
): (control: { signal: AbortSignal; invalidate: () => void }) => ConvFusionSkillProvider {
  return (control) => {
    void control
    return {
      name: SKILL_PROVIDER_NAME,
      async list(options: SkillLookupOptions) {
        if (options.signal?.aborted) return []
        return listSystemSkills()
          .filter((d) => d.status === 'active')
          .map((d) => ({
            name: d.id,
            description: skillPurpose(d).split('\n')[0] || d.name,
            ...(skillWhenToUse(d).split('\n')[0] ? { whenToUse: skillWhenToUse(d).split('\n')[0] } : {}),
            invocation: { modelInvocable: true, userInvocable: false },
            source: 'bundled',
            provider: SKILL_PROVIDER_NAME,
            rank: CONVFUSION_SKILL_RANK,
            locator: { id: d.id } as unknown,
            path: d.path,
          }))
      },
      async get(candidate: SkillCandidate, options: SkillLookupOptions) {
        if (options.signal?.aborted) return undefined
        const doc = listSystemSkills().find((d) => d.id === candidate.name)
        if (!doc) return undefined
        const customizations = store?.load() ?? {}
        const overrides = customizations[doc.id] ?? {}
        return {
          name: candidate.name,
          description: candidate.description,
          ...(candidate.whenToUse ? { whenToUse: candidate.whenToUse } : {}),
          invocation: candidate.invocation,
          source: candidate.source,
          provider: SKILL_PROVIDER_NAME,
          resourceBase: { kind: 'directory', path: dirname(doc.path) },
          content: effectiveSkillContent(doc, customizations),
          path: doc.path,
          metadata: {
            type: doc.type,
            ...(doc.category ? { category: doc.category } : {}),
            version: doc.version,
            customizedSections: Object.values(overrides).filter((t) => t.trim()).length,
          },
        }
      },
    }
  }
}

interface SkillRegistryView {
  registerProvider(create: (control: { signal: AbortSignal; invalidate: () => void }) => ConvFusionSkillProvider): () => void
}

export function mountSkillProvider(ctx: Context, store?: SkillCustomizationStore): () => void {
  const skills = (ctx as unknown as { skills: SkillRegistryView }).skills
  return skills.registerProvider(createConvFusionSkillProvider(store))
}

export function orEmptyStore(store?: SkillCustomizationStore): SkillCustomizationStore {
  return store ?? createMemoryCustomizationStore()
}

export function skillCounts(): { total: number } {
  return { total: listSystemSkills().length }
}

export function skillCategoryName(doc: SkillDocument): string {
  return categoryName(doc.category, [])
}
