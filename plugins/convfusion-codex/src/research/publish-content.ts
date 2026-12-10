
import { loadProjectFile } from './project.js'
import { researchWorkName, type WorkNameSource } from './work-name.js'
import type { ResearchProject } from './data.js'
import { loadResearchState } from './research-state.js'
import { listEvidence } from './evidence.js'
import type { ResearchStateDocument } from './research-data.js'
import type { WorkspaceProgress } from './progress.js'

export type ServerStage =
  | 'IDEA'
  | 'LITERATURE'
  | 'HYPOTHESIS'
  | 'PLANNING'
  | 'IMPLEMENTATION'
  | 'EXPERIMENT'
  | 'ANALYSIS'
  | 'WRITING'
  | 'COMPLETED'

export const PROCESS_STAGE_TO_SERVER_STAGE: Record<string, ServerStage> = {
  problem: 'IDEA',
  literature: 'LITERATURE',
  innovation: 'HYPOTHESIS',
  method: 'PLANNING',
  experiment: 'EXPERIMENT',
  analysis: 'ANALYSIS',
  decision: 'ANALYSIS',
  writing: 'WRITING',
}

export const PUBLISH_FIELD_LIMIT = 2000
export const PUBLISH_SUMMARY_LIMIT = 200
export const PUBLISH_EVIDENCE_LIMIT = 50

export interface PublishContent {
  schema_version: 1
  work_name?: string
  topic?: string
  initial_topic?: string
  research_question?: string
  summary?: string
  motivation?: string
  hypothesis?: string
  core_idea?: string
  method_overview?: string
  open_problems?: string[]
  evidence?: Array<{ id: string; name: string; status: string }>
  paper?: { present: boolean; title?: string }
  research_fields?: string[]
  stage?: ServerStage
  progress?: number
  extensions: {
    convfusion: {
      workspaceTitle: string
      stateVersion: string
      processStage: string | null
      maturity: Record<string, string>
      counts: Array<{ key: string; value: number; detail?: { code: string; count: number } }>
      paper: boolean
      generatedAt: string
    }
  }
}

export interface PublishContentInput {
  researchRoot: string
  workspaceTitle: string
  progress: WorkspaceProgress
  generatedAt: string
  workName?: string
  project?: ResearchProject | null
  state?: ResearchStateDocument | null
  evidence?: Array<{ id: string; name: string; status: string }>
}

function clip(text: string, limit: number): string {
  const t = text.trim()
  return t.length <= limit ? t : `${t.slice(0, limit - 1)}…`
}

function dimension(state: ResearchStateDocument | null, name: string): string {
  const raw = state?.dimensions?.[name as keyof typeof state.dimensions]
  return typeof raw === 'string' ? raw.replace(/<!--[\s\S]*?-->/g, '').trim() : ''
}

export function buildPublishContent(input: PublishContentInput): {
  content: PublishContent
  missing: string[]
  workName: string
  workNameSource: WorkNameSource
} {
  const project = input.project === undefined ? loadProjectFile(input.researchRoot) : input.project
  const state = input.state === undefined ? loadResearchState(input.researchRoot) : input.state
  const evidence =
    input.evidence === undefined
      ? listEvidence(input.researchRoot).map((e) => ({
          id: e.id,
          name: e.name,
          status: e.status,
        }))
      : input.evidence

  const work = input.workName
    ? { name: input.workName, source: 'fallback' as WorkNameSource }
    : researchWorkName(input.researchRoot, input.workspaceTitle)

  const duplicatesName = (text: string): boolean =>
    text.trim() !== '' && text.trim() === work.name.trim()

  const questions =
    project?.questions && project.questions.length > 0
      ? project.questions.join('；')
      : dimension(state, 'Research Questions')
  const questionSource = questions || project?.topic || ''
  const researchQuestion = duplicatesName(questionSource) ? '' : clip(questionSource, PUBLISH_FIELD_LIMIT)

  const motivation = clip(project?.goal || dimension(state, 'Problem') || '', PUBLISH_FIELD_LIMIT)
  const hypothesis = clip(dimension(state, 'Hypotheses'), PUBLISH_FIELD_LIMIT)
  const coreIdea = clip(dimension(state, 'Innovation'), PUBLISH_FIELD_LIMIT)
  const methodOverview = clip(dimension(state, 'Method'), PUBLISH_FIELD_LIMIT)
  const openProblems = dimension(state, 'Open Questions')
    .split(/\n{2,}|(?=^\s*[-*]\s)/m)
    .map((x) => x.replace(/^\s*[-*]\s*/, '').trim())
    .filter((x) => x.length > 0)
    .slice(0, 20)
    .map((x) => clip(x, 400))

  const fields = (project?.domain ?? '')
    .split(/[,，、;；/]/)
    .map((f: string) => f.trim())
    .filter((f: string) => f.length > 0)
    .slice(0, 10)

  const stageId = input.progress.progress.stage?.id ?? null
  const stage = stageId ? PROCESS_STAGE_TO_SERVER_STAGE[stageId] : undefined



  const summarySource = project?.topic ?? ''
  const summary = summarySource && !duplicatesName(summarySource)
    ? clip(summarySource, PUBLISH_SUMMARY_LIMIT)
    : ''

  const topic = (project?.topic ?? '').trim()
  const initialTopic = (project?.initialTopic ?? '').trim()

  const content: PublishContent = {
    schema_version: 1,
    work_name: work.name,
    ...(topic ? { topic } : {}),
    ...(initialTopic && initialTopic !== topic ? { initial_topic: initialTopic } : {}),
    ...(researchQuestion ? { research_question: researchQuestion } : {}),
    ...(summary ? { summary } : {}),
    ...(motivation ? { motivation } : {}),
    ...(hypothesis ? { hypothesis } : {}),
    ...(coreIdea ? { core_idea: coreIdea } : {}),
    ...(methodOverview ? { method_overview: methodOverview } : {}),
    ...(openProblems.length ? { open_problems: openProblems } : {}),
    ...(evidence.length
      ? { evidence: evidence.slice(0, PUBLISH_EVIDENCE_LIMIT).map((e) => ({ id: e.id, name: e.name, status: e.status })) }
      : {}),
    paper: {
      present: input.progress.paper,
      ...(work.paperTitle ? { title: work.paperTitle } : {}),
    },
    ...(fields.length ? { research_fields: fields } : {}),
    ...(stage ? { stage } : {}),
    progress: Math.min(Math.max(input.progress.overall, 0), 1),
    extensions: {
      convfusion: {
        workspaceTitle: input.workspaceTitle,
        stateVersion: input.progress.stateVersion,
        processStage: stageId,
        maturity: Object.fromEntries(
          input.progress.progress.dimensions.map((d) => [d.dimension, d.level]),
        ),
        counts: input.progress.counts.map((c) => ({
          key: c.key,
          value: c.value,
          ...(c.detail ? { detail: { code: c.detail.code, count: c.detail.count } } : {}),
        })),
        paper: input.progress.paper,
        generatedAt: input.generatedAt,
      },
    },
  }

  const missing: string[] = []
  if (!researchQuestion) missing.push('research_question')
  if (!motivation) missing.push('motivation')
  if (!hypothesis) missing.push('hypothesis')
  if (!coreIdea) missing.push('core_idea')
  if (!methodOverview) missing.push('method_overview')
  if (!fields.length) missing.push('research_fields')
  return { content, missing, workName: work.name, workNameSource: work.source }
}
