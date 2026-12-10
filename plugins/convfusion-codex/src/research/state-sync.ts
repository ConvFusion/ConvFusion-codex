
import { readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { listClaims, listDecisions } from './claims.js'
import { listEvidence } from './evidence.js'
import {
  isPlaceholderSection,
  loadProjectFile,
  updateProjectDefinition,
  updateProjectTopic,
} from './project.js'
import { researchWorkName } from './work-name.js'
import {
  STATE_DIMENSIONS,
  type ResearchStateDocument,
  type StateDimension,
} from './research-data.js'
import {
  appendStateUpdateRecord,
  archiveStateVersion,
  bumpStateVersion,
  ensureResearchState,
  isStateWriteError,
  serializeResearchState,
} from './research-state.js'
import { FULLTEXT_DIR } from './paper-download.js'

/** 该小标题是已落盘自动段的定位标记，修改时须兼容旧状态。 */
export const STATE_AUTO_HEADING = '### Auto-synced artifacts'

const AUTO_NOTE =
  '*Auto-maintained by ConvFusion: everything from this heading to the end of this section is ' +
  'rewritten on every sync. Keep hand-written content above this line.*'

export const STATE_AUTO_MAX_ITEMS = 40

export interface StateSyncResult {
  synced: StateDimension[]
  version?: { from: string; to: string }
  archived?: string
  sources: string[]
}

function oneLine(input: string, limit = 120): string {
  const text = input.replace(/\s+/g, ' ').trim()
  const chars = [...text]
  return chars.length <= limit ? text : `${chars.slice(0, limit - 1).join('')}…`
}

function firstLine(input: string): string {
  return oneLine(input.split(/\r?\n/).find((l) => l.trim()) ?? '')
}

function countResultFiles(workspace: string, experiment: string): number {
  const dir = join(workspace, 'experiments', experiment, 'results')
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).length
  } catch {
    return 0
  }
}

function listExperimentDirs(workspace: string): string[] {
  try {
    return readdirSync(join(workspace, 'experiments'), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort()
  } catch {
    return []
  }
}

function countFulltexts(workspace: string): number {
  try {
    return readdirSync(join(workspace, FULLTEXT_DIR)).filter((f) => /\.(pdf|html|txt)$/i.test(f))
      .length
  } catch {
    return 0
  }
}

function newestMtimeMs(paths: string[]): number {
  let newest = 0
  for (const p of paths) {
    try {
      newest = Math.max(newest, statSync(p).mtimeMs)
    } catch {
    }
  }
  return newest
}

export function deriveAutoBlock(workspace: string, dimension: StateDimension): string {
  const lines: string[] = []

  if (dimension === 'Decisions') {
    const items = listDecisions(workspace).sort((a, b) => a.id.localeCompare(b.id))
    for (const d of items.slice(0, STATE_AUTO_MAX_ITEMS)) {
      const head = firstLine(d.decision || d.id)
      lines.push(`- **${d.id}** ${head}${d.status ? ` — \`${d.status}\`` : ''}（\`${d.relPath}\`）`)
    }
    if (items.length > STATE_AUTO_MAX_ITEMS) lines.push(`- …共 ${items.length} 条`)
  }

  if (dimension === 'Claims') {
    const items = listClaims(workspace).sort((a, b) => a.id.localeCompare(b.id))
    for (const c of items.slice(0, STATE_AUTO_MAX_ITEMS)) {
      lines.push(`- **${c.id}** ${firstLine(c.statement || c.id)} — \`${c.status}\``)
    }
    if (items.length > STATE_AUTO_MAX_ITEMS) lines.push(`- …共 ${items.length} 条`)
  }

  if (dimension === 'Evidence') {
    const items = listEvidence(workspace).sort((a, b) => a.id.localeCompare(b.id))
    for (const e of items.slice(0, STATE_AUTO_MAX_ITEMS)) {
      const kind = e.sourceKind ? `，${e.sourceKind}` : ''
      lines.push(`- **${e.id}** ${oneLine(e.name || e.id)} — \`${e.status}\`${kind}`)
    }
    if (items.length > STATE_AUTO_MAX_ITEMS) lines.push(`- …共 ${items.length} 条`)
  }

  if (dimension === 'Literature') {
    const literature = listEvidence(workspace)
      .filter((e) => e.sourceKind === 'literature')
      .sort((a, b) => a.id.localeCompare(b.id))
    const fulltexts = countFulltexts(workspace)
    if (fulltexts > 0) lines.push(`- 已下载全文 **${fulltexts}** 篇（\`${FULLTEXT_DIR}/\`）`)
    for (const e of literature.slice(0, STATE_AUTO_MAX_ITEMS)) {
      lines.push(`- **${e.id}** ${oneLine(e.name || e.id)} — \`${e.status}\``)
    }
    if (literature.length > STATE_AUTO_MAX_ITEMS) lines.push(`- …共 ${literature.length} 条文献证据`)
  }

  if (dimension === 'Experiments') {
    const dirs = listExperimentDirs(workspace)
    for (const name of dirs.slice(0, STATE_AUTO_MAX_ITEMS)) {
      const files = countResultFiles(workspace, name)
      lines.push(`- **${name}** — ${files} 个结果文件（\`experiments/${name}/results/\`）`)
    }
    if (dirs.length > STATE_AUTO_MAX_ITEMS) lines.push(`- …共 ${dirs.length} 项实验`)
  }

  return lines.join('\n')
}

function splitAutoBlock(body: string): { head: string; block: string | null } {
  const at = body.indexOf(STATE_AUTO_HEADING)
  if (at < 0) return { head: body.trim(), block: null }
  return {
    head: body.slice(0, at).trim(),
    block: body.slice(at).trim(),
  }
}

function joinDimension(head: string, auto: string): string {
  if (!auto) return head
  const block = `${STATE_AUTO_HEADING}\n\n${AUTO_NOTE}\n\n${auto}`
  return head ? `${head}\n\n${block}` : block
}

export function syncStateFromArtifacts(
  workspace: string,
  options: { dimensions?: readonly StateDimension[]; reason?: string } = {},
): StateSyncResult | { error: string } {
  const current = ensureResearchState(workspace)
  if (isStateWriteError(current)) return { error: current.error }

  const scope: StateDimension[] = options.dimensions
    ? [...options.dimensions]
    : (['Decisions', 'Claims', 'Evidence', 'Literature', 'Experiments'] as StateDimension[])

  const dimensions: Partial<Record<StateDimension, string>> = { ...current.dimensions }
  const synced: StateDimension[] = []
  const sources: string[] = []

  for (const dim of scope) {
    const auto = deriveAutoBlock(workspace, dim)
    const existing = dimensions[dim] ?? ''
    const { head, block } = splitAutoBlock(existing)
    const next = joinDimension(head, auto)
    if (next === existing.trim()) continue
    if (auto) sources.push(`research/${dim.toLowerCase()}`)
    if (next) dimensions[dim] = next
    else delete dimensions[dim]
    synced.push(dim)
  }

  if (synced.length === 0) return { synced, sources }

  const archived = archiveStateVersion(
    workspace,
    current,
    options.reason ?? `auto-sync ${synced.join(', ')}`,
  )
  const from = current.version
  const to = bumpStateVersion(from)

  writeFileSync(
    current.path,
    serializeResearchState({
      version: to,
      dimensions,
      // 产物同步不能推断研究成熟度，保留已有判断。
      maturity: current.maturity,
      createdAt: current.createdAt,
      updatedAt: new Date().toISOString(),
    }),
    'utf8',
  )

  appendStateUpdateRecord(workspace, {
    proposalId: `auto-sync:${synced.join('+')}`,
    action: 'auto-synced',
    at: new Date().toISOString(),
    fromVersion: from,
    toVersion: to,
    by: 'agent',
  })

  return { synced, version: { from, to }, ...(archived ? { archived } : {}), sources }
}

export interface StateReconciliationRow {
  dimension: StateDimension
  hasArtifacts: boolean
  hasAutoBlock: boolean
  stateEmpty: boolean
  stale: boolean
}

export function reconcileStateWithArtifacts(workspace: string): StateReconciliationRow[] {
  const state: ResearchStateDocument | null = (() => {
    const doc = ensureResearchState(workspace)
    return isStateWriteError(doc) ? null : doc
  })()
  const rows: StateReconciliationRow[] = []
  for (const dim of ['Decisions', 'Claims', 'Evidence', 'Literature', 'Experiments'] as StateDimension[]) {
    const auto = deriveAutoBlock(workspace, dim)
    const body = state?.dimensions[dim] ?? ''
    const { block } = splitAutoBlock(body)
    const paths = artifactPathsFor(workspace, dim)
    rows.push({
      dimension: dim,
      hasArtifacts: auto.length > 0,
      hasAutoBlock: block !== null,
      stateEmpty: body.trim() === '',
      stale: auto.length > 0 && newestMtimeMs(paths) > newestMtimeMs([state?.path ?? '']),
    })
  }
  return rows
}

function artifactPathsFor(workspace: string, dimension: StateDimension): string[] {
  const dirOf = (rel: string): string[] => {
    try {
      return readdirSync(join(workspace, rel)).map((f) => join(workspace, rel, f))
    } catch {
      return []
    }
  }
  switch (dimension) {
    case 'Decisions':
      return dirOf('research/decisions')
    case 'Claims':
      return dirOf('research/claims')
    case 'Evidence':
      return dirOf('research/evidence')
    case 'Literature':
      return dirOf('research/literature')
    case 'Experiments':
      return listExperimentDirs(workspace).map((d) => join(workspace, 'experiments', d))
    default:
      return []
  }
}

export function isAutoSyncedDimension(dimension: StateDimension): boolean {
  return (['Decisions', 'Claims', 'Evidence', 'Literature', 'Experiments'] as string[]).includes(dimension)
}

export const AUTO_SYNCED_DIMENSIONS: readonly StateDimension[] = STATE_DIMENSIONS.filter((d) =>
  isAutoSyncedDimension(d),
)


export interface TopicSyncResult {
  changed: boolean
  source: string | null
  previous?: string
  current?: string
  reason?: string
  error?: string
}

export function syncProjectTopic(workspace: string): TopicSyncResult {
  const project = loadProjectFile(workspace)
  if (!project) return { changed: false, source: null, error: 'No project.md in this workspace.' }

  const current = project.topic ?? ''
  const work = researchWorkName(workspace, current)
  if (work.source !== 'paper' || !work.paperTitle) return { changed: false, source: null }
  if (work.paperTitle.trim() === current.trim()) return { changed: false, source: null, current }

  const source = `papers/${work.paperId}/`
  const reason =
    `论文标题已定为「${work.paperTitle}」（${source}latex/main.tex），主题随之收敛（自动同步）`
  const res = updateProjectTopic(workspace, { topic: work.paperTitle, reason, by: 'agent' })
  if (!res.changed) {
    if ('error' in res) return { changed: false, source, error: res.error }
    return { changed: false, source, current: res.current }
  }
  return { changed: true, source, previous: res.previous, current: res.current, reason }
}

export function selfEvolve(
  workspace: string,
  options: { dimensions?: readonly StateDimension[]; reason?: string } = {},
): { state: StateSyncResult | { error: string }; topic: TopicSyncResult; definition: DefinitionSyncResult } {
  return selfEvolveFull(workspace, options)
}


export interface DefinitionSyncResult {
  filled: Array<{ field: string; reason: string }>
  skipped: Array<{ field: string; reason: string }>
}

export function syncProjectDefinition(workspace: string): DefinitionSyncResult {
  const filled: Array<{ field: string; reason: string }> = []
  const skipped: Array<{ field: string; reason: string }> = []
  const project = loadProjectFile(workspace)
  if (!project) return { filled, skipped }

  const state = ensureResearchState(workspace)
  const dimension = (d: StateDimension): string =>
    isStateWriteError(state) ? '' : (state.dimensions[d] ?? '')

  const attempt = (
    field: 'statement' | 'questions' | 'motivation',
    value: string | readonly string[],
    reason: string,
  ): void => {
    const section = field === 'statement' ? 'Research Statement' : field === 'questions' ? 'Research Questions' : 'Motivation'
    const flat = Array.isArray(value) ? value.join('\n') : value
    if (!String(flat).trim()) return
    if (field !== 'statement' && !isPlaceholderSection(workspace, section)) {
      skipped.push({ field, reason: `${section} 已有人手写内容，不覆盖` })
      return
    }
    const res = updateProjectDefinition(workspace, { field, value, reason })
    if (res.changed) filled.push({ field, reason })
    else if ('error' in res && res.error) skipped.push({ field, reason: res.error })
  }

  if (project.topic) {
    attempt('statement', project.topic, '研究陈述跟随当前主题（自动同步）')
  }

  const questions = dimension('Research Questions')
    .split(/\n(?=\s*(?:[-*]|\d+[.)])\s)/)
    .map((q) => q.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim())
    .filter((q) => q.length > 0)
  if (questions.length > 0) {
    attempt('questions', questions, `研究问题来自 Research State 的 Research Questions 维度（自动同步）`)
  }

  const problem = dimension('Problem').trim()
  if (problem) {
    attempt('motivation', problem, '动机来自 Research State 的 Problem 维度（自动同步）')
  }

  return { filled, skipped }
}

export function selfEvolveFull(
  workspace: string,
  options: { dimensions?: readonly StateDimension[]; reason?: string } = {},
): {
  state: StateSyncResult | { error: string }
  topic: TopicSyncResult
  definition: DefinitionSyncResult
} {
  const state = syncStateFromArtifacts(workspace, options)
  const topic = syncProjectTopic(workspace)
  const definition = syncProjectDefinition(workspace)
  return { state, topic, definition }
}
