
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { PROJECT_FILE } from './research-data.js'
import { parseListItems, stripFrontmatter, parseFrontmatter, renderFrontmatter } from './markdown.js'
import type { ResearchProject } from './data.js'

export const PROJECT_SECTIONS: readonly string[] = [
  'Research Statement',
  'Motivation',
  'Research Questions',
  'Scope',
  'Domain',
]

export function projectPath(workspace: string): string {
  return join(workspace, PROJECT_FILE)
}

export function loadProjectFile(workspace: string): ResearchProject | null {
  const file = projectPath(workspace)
  if (!existsSync(file)) return null
  let source: string
  try {
    source = readFileSync(file, 'utf8')
  } catch {
    return null
  }

  const fm = parseFrontmatter(source)
  const body = stripFrontmatter(source)
  const section = (name: string): string => {
    const re = new RegExp(`^##\\s+${name}\\s*$\\n([\\s\\S]*?)(?=\\n##\\s|(?![\\s\\S]))`, 'm')
    return body.match(re)?.[1]?.replace(/<!--[\s\S]*?-->/g, '').trim() ?? ''
  }

  const statement = section('Research Statement')
  const topic = fm.topic || firstLine(statement)
  if (!topic) return null
  const initialTopic = fm.initial_topic || undefined

  const questions = parseListItems(section('Research Questions'))

  return {
    topic,
    ...(initialTopic ? { initialTopic } : {}),
    ...(fm.domain || section('Domain') ? { domain: fm.domain || firstLine(section('Domain')) } : {}),
    ...(section('Scope') ? { scope: section('Scope') } : {}),
    ...(questions.length > 0 ? { questions } : {}),
    ...(section('Motivation') ? { goal: firstLine(section('Motivation')) } : {}),
    ...(fm.created_at ? { createdAt: fm.created_at } : {}),
    ...(fm.updated_at ? { updatedAt: fm.updated_at } : {}),
  }
}

function firstLine(text: string): string {
  return text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) ?? ''
}

export function serializeProject(input: {
  topic: string
  initialTopic?: string
  domain?: string
  goal?: string
  questions?: readonly string[]
  scope?: string
  createdAt?: string
  updatedAt?: string
}): string {
  const front = renderFrontmatter({
    type: 'research-project',
    topic: input.topic,
    initial_topic: input.initialTopic ?? input.topic,
    domain: input.domain,
    created_at: input.createdAt,
    updated_at: input.updatedAt ?? new Date().toISOString(),
  })

  const parts = [front, '', '# Research Project', '', '## Research Statement', '', input.topic, '']
  if (input.goal) parts.push('## Motivation', '', input.goal, '')
  parts.push(
    '## Research Questions',
    '',
    ...(input.questions?.length ? input.questions.map((q) => `- ${q}`) : ['<!-- 尚未凝练出可检验的研究问题 -->']),
    '',
  )
  parts.push('## Scope', '', input.scope || '<!-- 这项研究包含什么、明确不包含什么 -->', '')
  parts.push('## Domain', '', input.domain || '<!-- 研究领域 -->', '')
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function saveProjectFile(
  workspace: string,
  input: { topic: string; domain?: string; goal?: string; questions?: readonly string[] },
): ResearchProject {
  const file = projectPath(workspace)
  const now = new Date().toISOString()

  const existing = loadProjectFile(workspace)

  const merged: ResearchProject = {
    topic: input.topic.trim(),
    initialTopic: existing?.initialTopic ?? input.topic.trim(),
    ...(input.domain ?? existing?.domain ? { domain: (input.domain ?? existing?.domain)! } : {}),
    ...(input.goal ?? existing?.goal ? { goal: (input.goal ?? existing?.goal)! } : {}),
    ...(input.questions?.length ?? existing?.questions?.length
      ? { questions: [...(input.questions ?? existing?.questions ?? [])] }
      : {}),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  }

  writeFileSync(file, serializeProject(merged), 'utf8')
  return merged
}


export interface TopicChange {
  field?: 'topic' | 'statement' | 'questions' | 'scope' | 'domain' | 'motivation'
  from: string
  to: string
  at: string
  reason?: string
  evidence?: string[]
  by: 'agent' | 'user'
}

export const TOPIC_HISTORY_FILE = 'research/topic-history.json'

export function listTopicChanges(workspace: string): TopicChange[] {
  try {
    const raw = JSON.parse(readFileSync(join(workspace, TOPIC_HISTORY_FILE), 'utf8')) as TopicChange[]
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function sanitizeTopic(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().replace(/^["']+|["']+$/g, '')
}

export type TopicUpdateResult =
  | { changed: true; previous: string; current: string; initial: string }
  | { changed: false; previous: string; current: string }
  | { changed: false; error: string }

export function updateProjectTopic(
  workspace: string,
  input: { topic: string; reason?: string; evidence?: readonly string[]; by?: 'agent' | 'user' },
): TopicUpdateResult {
  const file = projectPath(workspace)
  if (!existsSync(file)) return { changed: false, error: 'No project.md in this workspace.' }

  const source = readFileSync(file, 'utf8')
  const current = loadProjectFile(workspace)?.topic ?? ''
  const next = sanitizeTopic(input.topic)
  if (!next) return { changed: false, error: 'Topic must be a non-empty single line.' }
  if (next === current) {
    return { changed: false, previous: current, current }
  }

  const fm = parseFrontmatter(source)
  const initial = fm.initial_topic || current

  const m = source.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/)
  if (!m) return { changed: false, error: 'project.md has no frontmatter block.' }

  const now = new Date().toISOString()
  const lines = m[2].split(/\r?\n/)
  const out: string[] = []
  let topicDone = false
  let initialDone = Boolean(fm.initial_topic)
  for (const line of lines) {
    const key = line.split(':')[0]?.trim()
    if (key === 'topic') {
      out.push(`topic: ${next}`)
      if (!initialDone) {
        out.push(`initial_topic: ${initial}`)
        initialDone = true
      }
      topicDone = true
      continue
    }
    if (key === 'initial_topic') {
      out.push(line)
      initialDone = true
      continue
    }
    if (key === 'updated_at') {
      out.push(`updated_at: ${now}`)
      continue
    }
    out.push(line)
  }
  if (!initialDone) out.unshift(`initial_topic: ${initial}`)
  if (!topicDone) out.unshift(`topic: ${next}`)
  if (!fm.updated_at) out.push(`updated_at: ${now}`)

  writeFileSync(file, `${m[1]}${out.join('\n')}${m[3]}${source.slice(m[0].length)}`, 'utf8')

  const change: TopicChange = {
    from: current,
    to: next,
    at: now,
    by: input.by ?? 'agent',
    ...(input.reason ? { reason: input.reason.replace(/\s+/g, ' ').trim() } : {}),
    ...(input.evidence && input.evidence.length ? { evidence: [...input.evidence] } : {}),
  }
  const history = listTopicChanges(workspace)
  history.push(change)
  const historyFile = join(workspace, TOPIC_HISTORY_FILE)
  mkdirSync(dirname(historyFile), { recursive: true })
  writeFileSync(historyFile, JSON.stringify(history, null, 2) + '\n', 'utf8')

  return { changed: true, previous: current, current: next, initial }
}

export function hasProjectDefinition(workspace: string): boolean {
  return existsSync(projectPath(workspace))
}

export function projectTopic(workspace: string): string | undefined {
  return loadProjectFile(workspace)?.topic
}


export function readProjectSection(workspace: string, section: string): string | null {
  const file = projectPath(workspace)
  if (!existsSync(file)) return null
  const body = stripFrontmatter(readFileSync(file, 'utf8'))
  const m = body.match(sectionRegex(section))
  if (!m) return null
  return m[2].replace(/<!--[\s\S]*?-->/g, '').trim()
}

function sectionRegex(section: string): RegExp {
  const name = section.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^##[ \\t]+${name}[ \\t]*$)([\\s\\S]*?)(?=^##[ \\t]|(?![\\s\\S]))`, 'm')
}

export function isPlaceholderSection(workspace: string, section: string): boolean {
  const raw = readProjectSection(workspace, section)
  return raw === null || raw === ''
}

export type DefinitionField = Exclude<NonNullable<TopicChange['field']>, 'topic'>

function writeSection(source: string, section: string, text: string): string | null {
  const re = sectionRegex(section)
  if (!re.test(source)) return null
  return source.replace(re, (_m, head: string) => `${head}\n\n${text.trim()}\n\n`)
}

export type DefinitionUpdateResult =
  | { changed: true; field: DefinitionField; previous: string; current: string }
  | { changed: false; field: DefinitionField; current: string }
  | { changed: false; field: DefinitionField; error: string }

export function updateProjectDefinition(
  workspace: string,
  input: {
    field: DefinitionField
    value: string | readonly string[]
    reason?: string
    force?: boolean
  },
): DefinitionUpdateResult {
  const field = input.field
  const file = projectPath(workspace)
  if (!existsSync(file)) return { changed: false, field, error: 'No project.md in this workspace.' }

  const sectionOf: Record<DefinitionField, string> = {
    statement: 'Research Statement',
    questions: 'Research Questions',
    scope: 'Scope',
    domain: 'Domain',
    motivation: 'Motivation',
  }
  const section = sectionOf[field]
  const source = readFileSync(file, 'utf8')
  const project = loadProjectFile(workspace)
  const previous = ((): string => {
    switch (field) {
      case 'statement':
        return readProjectSection(workspace, section) ?? ''
      case 'questions':
        return (project?.questions ?? []).join('\n')
      case 'scope':
        return project?.scope ?? ''
      case 'domain':
        return project?.domain ?? ''
      case 'motivation':
        return project?.goal ?? ''
    }
  })()

  const normalize = (raw: string): string => {
    const single = field === 'statement' || field === 'domain'
    if (single) return sanitizeTopic(raw)
    return raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .join('\n')
  }
  const text = Array.isArray(input.value)
    ? (input.value as readonly string[]).map((q) => `- ${sanitizeTopic(q)}`).join('\n')
    : normalize(String(input.value))
  if (!text.trim() || text.trim() === '') return { changed: false, field, error: 'Value must not be empty.' }
  if (text.trim() === previous.trim()) return { changed: false, field, current: previous }

  if (!input.force && !isPlaceholderSection(workspace, section) && field !== 'statement') {
    return { changed: false, field, current: previous, error: `${section} already has hand-written content.` }
  }

  let next = source
  if (section === 'Motivation' && !/^##[ \t]+Motivation[ \t]*$/m.test(source)) {
    const after = /^##[ \t]+Research Questions[ \t]*$/m.exec(source)
    const block = `## Motivation\n\n${text.trim()}\n\n`
    next = after
      ? `${source.slice(0, after.index)}${block}${source.slice(after.index)}`
      : `${source.trimEnd()}\n\n${block}`
  } else if (field === 'statement') {
    next = writeSection(source, section, text) ?? source
  } else {
    next = writeSection(source, section, text) ?? source
  }
  if (next === source) return { changed: false, field, error: `${section} section not found.` }

  const now = new Date().toISOString()
  writeFileSync(file, /^updated_at:/m.test(source) ? next.replace(/^updated_at:.*$/m, `updated_at: ${now}`) : next, 'utf8')

  const change: TopicChange = {
    field,
    from: previous,
    to: text.trim(),
    at: now,
    by: 'agent',
    ...(input.reason ? { reason: input.reason.replace(/\s+/g, ' ').trim() } : {}),
  }
  const history = listTopicChanges(workspace)
  history.push(change)
  const historyFile = join(workspace, TOPIC_HISTORY_FILE)
  mkdirSync(dirname(historyFile), { recursive: true })
  writeFileSync(historyFile, JSON.stringify(history, null, 2) + '\n', 'utf8')

  return { changed: true, field, previous, current: text.trim() }
}
