
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSections } from './markdown.js'


export type PlanStatus = 'draft' | 'reviewed' | 'ready' | 'executing' | 'completed' | 'refined' | 'archived'

export const PLAN_STATUSES: readonly PlanStatus[] = [
  'draft',
  'reviewed',
  'ready',
  'executing',
  'completed',
  'refined',
  'archived',
]

const ALLOWED_TRANSITIONS: Record<PlanStatus, readonly PlanStatus[]> = {
  draft: ['reviewed', 'ready', 'archived'],
  reviewed: ['ready', 'draft', 'archived'],
  ready: ['executing', 'draft', 'archived'],
  executing: ['completed', 'refined', 'ready', 'archived'],
  completed: ['refined', 'archived'],
  refined: ['ready', 'executing', 'archived'],
  archived: [],
}

export type PlanReviewPolicy = 'review-required' | 'auto-execute'

export interface PlanDocument {
  id: string
  name: string
  type: string
  status: PlanStatus
  version: string
  sourceSkill?: string
  sourceSkillVersion?: string
  paper?: string
  researchContext?: string
  createdAt?: string
  updatedAt?: string
  reviewPolicy?: PlanReviewPolicy
  sections: Array<{ title: string; body: string }>
  body: string
  path: string
  relPath: string
}

export const PLANS_DIR = 'plans'
export const PLAN_HISTORY_DIR = 'plans/history'


export function parsePlanFrontmatter(source: string): Record<string, string> {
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

export function stripPlanFrontmatter(source: string): string {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
}

export function parsePlanSections(body: string): {
  title: string | null
  sections: Array<{ title: string; body: string }>
} {
  const parsed = parseSections(body)
  return { title: parsed.title?.replace(/^Plan:\s*/i, '') ?? null, sections: parsed.sections }
}

function normalizeStatus(raw: string | undefined): PlanStatus {
  const v = (raw ?? '').trim().toLowerCase()
  if ((PLAN_STATUSES as readonly string[]).includes(v)) return v as PlanStatus
  return STATUS_SYNONYMS[v] ?? 'draft'
}

export function parseBodyStatusLine(body: string): string | undefined {
  const m = body.match(/^\s*[-*]\s*状态\s*[:：]\s*([^\s（(]+)/m)
  return m ? m[1] : undefined
}

const STATUS_SYNONYMS: Record<string, PlanStatus> = {
  complete: 'completed',
  done: 'completed',
  finalized: 'completed',
  定稿: 'completed',
  已执行: 'completed',
  executed: 'completed',
  'in-progress': 'executing',
  inprogress: 'executing',
  进行中: 'executing',
  执行中: 'executing',
  已评审: 'reviewed',
  就绪: 'ready',
  已归档: 'archived',
}

export function parsePlanDocument(absPath: string, relPath: string): PlanDocument | null {
  let source: string
  try {
    source = readFileSync(absPath, 'utf8')
  } catch {
    return null
  }
  const fm = parsePlanFrontmatter(source)
  const body = stripPlanFrontmatter(source).trim()
  const parsed = parsePlanSections(body)
  const id = absPath.split('/').pop()!.replace(/\.md$/, '')

  return {
    id,
    name: parsed.title || fm.name || id,
    type: fm.type || 'research-plan',
    status: normalizeStatus(fm.status ?? parseBodyStatusLine(body)),
    version: fm.version || '1.0',
    ...(fm.source_skill || fm.sourceSkill ? { sourceSkill: fm.source_skill || fm.sourceSkill } : {}),
    ...(fm.source_skill_version || fm.sourceSkillVersion
      ? { sourceSkillVersion: fm.source_skill_version || fm.sourceSkillVersion }
      : {}),
    ...(fm.paper ? { paper: fm.paper } : {}),
    ...(fm.research_context || fm.researchContext
      ? { researchContext: fm.research_context || fm.researchContext }
      : {}),
    ...(fm.created_at ? { createdAt: fm.created_at } : {}),
    ...(fm.updated_at ? { updatedAt: fm.updated_at } : {}),
    ...(fm.review_policy === 'auto-execute' || fm.review_policy === 'review-required'
      ? { reviewPolicy: fm.review_policy as PlanReviewPolicy }
      : {}),
    sections: parsed.sections,
    body,
    path: absPath,
    relPath,
  }
}

export function serializePlanDocument(input: {
  name: string
  type: string
  status: PlanStatus
  version: string
  sourceSkill?: string
  sourceSkillVersion?: string
  paper?: string
  researchContext?: string
  createdAt?: string
  updatedAt?: string
  reviewPolicy?: PlanReviewPolicy
  sections: Array<{ title: string; body: string }>
}): string {
  const front = ['---', `name: ${input.name}`, `type: ${input.type}`, `status: ${input.status}`, `version: ${input.version}`]
  if (input.sourceSkill) front.push(`source_skill: ${input.sourceSkill}`)
  if (input.sourceSkillVersion) front.push(`source_skill_version: ${input.sourceSkillVersion}`)
  if (input.paper) front.push(`paper: ${input.paper}`)
  if (input.researchContext) front.push(`research_context: ${input.researchContext}`)
  if (input.reviewPolicy) front.push(`review_policy: ${input.reviewPolicy}`)
  if (input.createdAt) front.push(`created_at: ${input.createdAt}`)
  front.push(`updated_at: ${input.updatedAt ?? new Date().toISOString()}`, '---')

  const parts = [`# Plan: ${input.name}`, '']
  for (const s of input.sections) parts.push(`## ${s.title}`, '', s.body.trim(), '')
  return `${front.join('\n')}\n\n${parts.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}


export function planSection(doc: PlanDocument, ...names: string[]): string {
  for (const want of names) {
    const w = want.toLowerCase().replace(/[^a-z]/g, '')
    const hit = doc.sections.find((s) => s.title.toLowerCase().replace(/[^a-z]/g, '') === w)
    if (hit) return hit.body
  }
  return ''
}

export function planObjective(doc: PlanDocument): string {
  return planSection(doc, 'Objective', '目标')
}

export function planExpectedEvidence(doc: PlanDocument): string {
  return planSection(doc, 'Expected Evidence', 'Evidence Requirements', '预期证据')
}

export function planCompletionCriteria(doc: PlanDocument): string {
  return planSection(doc, 'Completion Criteria', '完成标准')
}

export function planExecutionStrategy(doc: PlanDocument): string {
  return planSection(doc, 'Execution Strategy', '执行策略')
}

export function withSection(doc: PlanDocument, title: string, body: string): Array<{ title: string; body: string }> {
  const idx = doc.sections.findIndex((s) => s.title.toLowerCase() === title.toLowerCase())
  const next = [...doc.sections]
  if (idx >= 0) next[idx] = { title: next[idx].title, body }
  else next.push({ title, body })
  return next
}


function listMarkdown(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith('.md') && !f.startsWith('.'))
      .sort()
  } catch {
    return []
  }
}

export function listPlanDocuments(workspace: string): PlanDocument[] {
  const dir = join(workspace, PLANS_DIR)
  const out: PlanDocument[] = []
  for (const file of listMarkdown(dir)) {
    const doc = parsePlanDocument(join(dir, file), `${PLANS_DIR}/${file}`)
    if (doc) out.push(doc)
  }
  return out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id))
}

export function readPlan(workspace: string, id: string): PlanDocument | undefined {
  return listPlanDocuments(workspace).find((p) => p.id === id)
}


export interface PlanQuery {
  search?: string
  status?: readonly PlanStatus[]
  skill?: string
  paper?: string
  type?: string
  recent?: number
}

export function filterPlans(docs: readonly PlanDocument[], query: PlanQuery): PlanDocument[] {
  let out = [...docs]
  if (query.status?.length) out = out.filter((d) => query.status!.includes(d.status))
  if (query.skill) {
    const k = query.skill.toLowerCase()
    out = out.filter((d) => (d.sourceSkill ?? '').toLowerCase().includes(k))
  }
  if (query.paper) {
    const k = query.paper.toLowerCase()
    out = out.filter((d) => (d.paper ?? '').toLowerCase().includes(k))
  }
  if (query.type) out = out.filter((d) => d.type === query.type)
  if (query.search) {
    const q = query.search.trim().toLowerCase()
    if (q) {
      out = out.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          d.id.toLowerCase().includes(q) ||
          (d.sourceSkill ?? '').toLowerCase().includes(q) ||
          d.body.toLowerCase().includes(q),
      )
    }
  }
  if (query.recent && query.recent > 0) out = out.slice(0, query.recent)
  return out
}


export interface PlanWriteError {
  error: string
}
export function isPlanWriteError(v: unknown): v is PlanWriteError {
  return typeof v === 'object' && v !== null && 'error' in v
}

export function canTransition(from: PlanStatus, to: PlanStatus): boolean {
  if (from === to) return true
  return ALLOWED_TRANSITIONS[from].includes(to)
}

export function transitionError(from: PlanStatus, to: PlanStatus): string {
  if (from === 'archived') return 'Plan 已归档，不能再进入执行状态。'
  return `非法状态迁移：${from} → ${to}（允许：${ALLOWED_TRANSITIONS[from].join(' / ') || '无'}）`
}

export function toPlanId(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
}

export function isLegacyStylePlanId(id: string): boolean {
  if (/^step\d+$/i.test(id)) return true
  if (/^module\d+/i.test(id)) return true
  if (/(^|-)step(-|$)/i.test(id)) return true
  if (/^plan-\d+$/i.test(id)) return true
  return false
}
