#!/usr/bin/env node

import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createCodexUiHost, UI_URI, UI_MIME } from './codex-ui-server.mjs'
import { defineResearchTools } from '../lib/research/research-tools.js'
import { createDecisionAssistant, DECISION_TYPES } from '../lib/research/decision-assist.js'
import { decisionAssistSummary } from '../lib/codex/decision-assist-display.js'
import { recordMcpToolTelemetry } from '../lib/codex/trajectory.js'
import { CODEX_WORKSPACE_SETUP, codexResearchWorkspace, codexResearchTarget, writeCodexWorkspaceMarker } from '../lib/codex/workspace.js'
import { stateKey, withPrivateLock } from '../lib/codex/storage.js'
import { PROJECT_FILE, RESEARCH_STATE_FILE } from '../lib/research/research-data.js'
import { ensureWorkspaceLayout, inspectWorkspace } from '../lib/research/workspace-layout.js'
import { loadProjectFile, saveProjectFile } from '../lib/research/project.js'
import {
  ensureResearchState,
  loadResearchState,
  listStateProposals,
} from '../lib/research/research-state.js'
import { listEvidence } from '../lib/research/evidence.js'
import { listClaims, listDecisions } from '../lib/research/claims.js'
import {
  approvePlan,
  archivePlan,
  completePlan,
  createPlan,
  isPlanWriteError,
  loadPlanLibrary,
  markPlanExecuting,
  reviewPlan,
  setPlanStatus,
  syncPlanHistoryDetailed,
  revisePlan,
  listPlanVersions,
  readPlanVersion,
} from '../lib/research/plan-library.js'
import { readPlan, parsePlanFrontmatter, PLAN_STATUSES } from '../lib/research/plans.js'
import { loadPlanHandoff } from '../lib/research/plan.js'

const packageInfo = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const workbenchIcons = [{ src: `data:image/svg+xml;base64,${readFileSync(new URL('../assets/sidebar-icon.svg', import.meta.url)).toString('base64')}`, mimeType: 'image/svg+xml', sizes: ['any'] }]
if (typeof packageInfo.name !== 'string' || typeof packageInfo.version !== 'string') {
  throw new Error('package.json must define string name and version fields')
}
const SERVER_INFO = Object.freeze({ name: packageInfo.name, version: packageInfo.version })

const uiHost = createCodexUiHost()
const decisionAssist = createDecisionAssistant(() => uiHost.getConfig())

function objectSchema(properties, required = []) {
  return { type: 'object', properties, required, additionalProperties: false }
}

function workspaceProperty() {
  return {
    type: 'string',
    description:
      'Absolute path of the current Codex task workspace. Pass the task cwd, not the plugin installation directory. ConvFusion stores its data in the workspace/ child when using the current layout.',
  }
}

function sessionRoot(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('workspace_root is required')
  if (!isAbsolute(value)) throw new Error('workspace_root must be an absolute path')
  return resolve(value)
}

function researchRoot(value) {
  return codexResearchTarget(sessionRoot(value))
}

function concisePlan(doc) {
  return {
    id: doc.id,
    name: doc.name,
    status: doc.status,
    version: doc.version,
    sourceSkill: doc.sourceSkill,
    paper: doc.paper,
    path: doc.relPath,
  }
}

const workspaceTool = {
  name: 'research_workspace',
  description:
    `Inspect or initialize a ConvFusion research workspace. Status is read-only. Init creates the minimal workspace layout, project.md, research-state.md, and the marker. ${CODEX_WORKSPACE_SETUP}`,
  parameters: {
    workspace_root: workspaceProperty(),
    action: { type: 'string', enum: ['status', 'init'] },
    topic: { type: 'string', description: 'Required for init: the research topic.' },
    domain: { type: 'string' },
    goal: { type: 'string' },
    questions: { type: 'array', items: { type: 'string' } },
  },
  async execute(args) {
    const action = args.action ?? 'status'
    if (action === 'init') {
      const topic = typeof args.topic === 'string' ? args.topic.trim() : ''
      if (!topic) return { ok: false, error: 'topic is required for init' }
      const lock = join(uiHost.home, 'workspace-init', stateKey(realpathSync(args.workspace_root)))
      return withPrivateLock(lock, () => {
        const existing = codexResearchWorkspace(args.workspace_root)
        const root = existing ?? researchRoot(args.workspace_root)
        const projectExists = Boolean(lstatSync(join(root, PROJECT_FILE), { throwIfNoEntry: false }))
        const stateExists = Boolean(lstatSync(join(root, RESEARCH_STATE_FILE), { throwIfNoEntry: false }))
        if (!existing && (projectExists || stateExists)) {
          return { ok: false, error: 'The workspace/ folder already contains a conflicting project.md or research-state.md.' }
        }
        if (existing && projectExists && stateExists) {
          return {
            ok: true, action, workspace: root, createdDirectories: [],
            project: loadProjectFile(root), stateVersion: loadResearchState(root)?.version ?? null,
          }
        }
        const createdDirectories = ensureWorkspaceLayout(root)
        const project = projectExists ? loadProjectFile(root) : saveProjectFile(root, {
          topic,
          ...(args.domain ? { domain: String(args.domain) } : {}),
          ...(args.goal ? { goal: String(args.goal) } : {}),
          ...(Array.isArray(args.questions) ? { questions: args.questions.map(String) } : {}),
        })
        const state = stateExists ? loadResearchState(root) : ensureResearchState(root)
        if (state && 'error' in state) return { ok: false, error: state.error }
        writeCodexWorkspaceMarker(root)
        return { ok: true, action, workspace: root, createdDirectories, project, stateVersion: state?.version ?? null }
      })
    }
    if (action !== 'status') return { ok: false, error: `Unknown action "${action}".` }
    const existing = codexResearchWorkspace(args.workspace_root)
    const root = existing ?? researchRoot(args.workspace_root)
    if (!existing) return { ok: true, action, workspace: root, isResearch: false }
    const project = loadProjectFile(root)
    const state = loadResearchState(root)
    const inspection = inspectWorkspace(root)
    return {
      ok: true,
      action,
      workspace: root,
      isResearch: true,
      project,
      state: state
        ? { version: state.version, dimensions: state.dimensions, maturity: state.maturity }
        : null,
      counts: {
        evidence: listEvidence(root).length,
        claims: listClaims(root).length,
        decisions: listDecisions(root).length,
        plans: loadPlanLibrary(root).counts.total,
        pendingStateProposals: listStateProposals(root).length,
      },
      layout: inspection.entries,
      unexpectedTopLevel: inspection.unexpectedTopLevel,
      unexpectedOutputDirs: inspection.unexpectedOutputDirs,
    }
  },
}

const planTool = {
  name: 'research_plan',
  description:
    'Create, list, and move research Plan assets through their validated lifecycle. A plan is data, not a workflow engine. Do not mark a draft reviewed/ready unless the user actually reviewed or approved it; auto-execute plans are the explicit exception encoded in the plan.',
  parameters: {
    workspace_root: workspaceProperty(),
    action: {
      type: 'string',
      enum: ['list', 'read', 'create', 'revise', 'history', 'read_version', 'handoff', 'set_status', 'review', 'approve', 'executing', 'complete', 'archive'],
    },
    id: { type: 'string' },
    name: { type: 'string' },
    type: { type: 'string' },
    status: { type: 'string' },
    source_skill: { type: 'string' },
    source_skill_version: { type: 'string' },
    paper: { type: 'string' },
    research_context: { type: 'string' },
    review_policy: { type: 'string', enum: ['review-required', 'auto-execute'] },
    objective: { type: 'string' },
    strategy: { type: 'string' },
    expected_evidence: { type: 'string' },
    completion_criteria: { type: 'string' },
    body: { type: 'string', description: 'Complete Markdown source, including frontmatter, for revise.' },
    note: { type: 'string' },
    version: { type: 'string', description: 'Snapshot sequence for read_version.' },
    bump: { type: 'string', enum: ['minor', 'major'] },
  },
  async execute(args) {
    const root = researchRoot(args.workspace_root)
    const action = args.action ?? 'list'
    if (args.id !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(String(args.id))) return { ok: false, error: 'Invalid plan id' }
    if (action === 'read_version' && !/^v?\d+$/.test(String(args.version ?? ''))) return { ok: false, error: 'Invalid plan version' }
    if (action === 'list') {
      const library = loadPlanLibrary(root)
      return { ok: true, counts: library.counts, plans: library.entries.map((entry) => concisePlan(entry.document)) }
    }
    const id = String(args.id ?? '')
    if (['read', 'history', 'read_version', 'revise', 'handoff'].includes(action)) {
      if (!id) return { ok: false, error: 'id is required for this action' }
      if (action === 'history') return { ok: true, versions: listPlanVersions(root, id) }
      if (action === 'read_version') {
        const content = readPlanVersion(root, id, String(args.version ?? ''))
        return content === undefined ? { ok: false, error: 'Plan version not found' } : { ok: true, content }
      }
      if (action === 'read') {
        const doc = readPlan(root, id)
        return doc ? { ok: true, plan: concisePlan(doc), content: doc.body, sections: doc.sections } : { ok: false, error: 'Plan not found' }
      }
      if (action === 'handoff') {
        const handoff = loadPlanHandoff(root, id)
        if ('error' in handoff) return { ok: false, ...handoff }
        syncPlanHistoryDetailed(root)
        return { ok: true, ...handoff, instructions: 'Continue this authorized plan in the current Codex turn using native tools. This tool returns task input; it does not start another agent.' }
      }
    }
    // Preserve the pre-edit source and reconcile external Markdown edits before any mutation.
    syncPlanHistoryDetailed(root)
    let result
    if (action === 'revise') {
      if (typeof args.body !== 'string') return { ok: false, error: 'body is required for revise' }
      const frontmatter = parsePlanFrontmatter(args.body)
      if (!frontmatter.name || !frontmatter.version || !PLAN_STATUSES.includes(frontmatter.status)) return { ok: false, error: 'revise requires complete Plan Markdown with name, version and valid status frontmatter' }
      result = revisePlan(root, id, { body: args.body, note: args.note, bump: args.bump })
    } else if (action === 'create') {
      result = createPlan(root, {
        name: String(args.name ?? ''),
        ...(args.id ? { id: String(args.id) } : {}),
        ...(args.type ? { type: String(args.type) } : {}),
        ...(args.status ? { status: String(args.status) } : {}),
        ...(args.source_skill ? { sourceSkill: String(args.source_skill) } : {}),
        ...(args.source_skill_version ? { sourceSkillVersion: String(args.source_skill_version) } : {}),
        ...(args.paper ? { paper: String(args.paper) } : {}),
        ...(args.research_context ? { researchContext: String(args.research_context) } : {}),
        ...(args.review_policy ? { reviewPolicy: String(args.review_policy) } : {}),
        ...(args.objective ? { objective: String(args.objective) } : {}),
        ...(args.strategy ? { strategy: String(args.strategy) } : {}),
        ...(args.expected_evidence ? { expectedEvidence: String(args.expected_evidence) } : {}),
        ...(args.completion_criteria ? { completionCriteria: String(args.completion_criteria) } : {}),
      })
    } else {
      const id = String(args.id ?? '')
      if (!id) return { ok: false, error: 'id is required for this action' }
      if (action === 'set_status') result = setPlanStatus(root, id, String(args.status ?? ''))
      else if (action === 'review') result = reviewPlan(root, id)
      else if (action === 'approve') result = approvePlan(root, id)
      else if (action === 'executing') result = markPlanExecuting(root, id)
      else if (action === 'complete') result = completePlan(root, id)
      else if (action === 'archive') result = archivePlan(root, id)
      else return { ok: false, error: `Unknown action "${action}".` }
    }
    if (isPlanWriteError(result)) return { ok: false, error: result.error }
    syncPlanHistoryDetailed(root)
    return { ok: true, action, plan: concisePlan(result) }
  },
}

const nativeTools = defineResearchTools(
  (agent) => {
    if (typeof agent?.id !== 'string') throw new Error('workspace_root was not supplied')
    return agent.id
  },
  {
    apiKey: () => uiHost.getConfig().openalexApiKey || process.env.OPENALEX_API_KEY || '',
    mailto: () => process.env.OPENALEX_MAILTO,
    fetchImpl: globalThis.fetch,
  },
  { fetchImpl: globalThis.fetch },
)

const codexTools = [
  {
    name: 'research_decision_assist',
    title: 'DCRM 决策辅助',
    description: 'When DCRM is enabled, consult it before choosing the next research action, judging evidence sufficiency/claim consistency, or changing direction, including read-only/chat-only analysis. Reads existing local Research State and uses the ConvFusion login; never writes workspace files. Use a prominent DCRM label in visible commentary; after a used result, explain its recommendation and whether/why you adopt, partially adopt or reject it. Include its actual role in the final task summary. Distinguish fresh, cached and shared results; skipped means no advice was used. Advice cannot authorize actions or replace evidence. Save research outcomes separately only when the current task permits workspace changes.',
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    parameters: objectSchema({
      decision_type: { type: 'string', enum: [...DECISION_TYPES] },
      decision_question: { type: 'string', minLength: 1, maxLength: 1000 },
      candidate_options: { type: 'array', minItems: 2, maxItems: 26, items: objectSchema({
        label: { type: 'string', minLength: 1, maxLength: 64 },
        text: { type: 'string', minLength: 1, maxLength: 500 },
      }, ['label', 'text']) },
    }, ['decision_type', 'decision_question', 'candidate_options']),
    execute: (args, context) => decisionAssist(researchRoot(args.workspace_root), args, context?.onRequest),
  },
  {
    name: 'research_context',
    description: 'Read the current research context, process guidance, stage, gaps and recommended methods before research work. Does not initialize a workspace.',
    parameters: { input: { type: 'string', description: 'Current research request for relevant method selection.' } },
    execute: (args) => ({ ok: true, context: uiHost.context(args.workspace_root, args.input ?? '') }),
  },
  {
    name: 'research_methods',
    description: 'For the current ConvFusion research workspace, list, read, or export effective methods with user customizations. Export writes research/methods-export.md; full includes historical source prompts. The sync method is also available for an explicit ConvFusion archive import.',
    parameters: { id: { type: 'string', description: 'Method id; omit to list all methods and operations.' }, action: { type: 'string', enum: ['list', 'read', 'export'] }, full: { type: 'boolean' } },
    execute: (args) => args.action === 'export'
      ? { ok: true, ...uiHost.exportMethods(args.workspace_root, args.full === true) }
      : { ok: true, methods: uiHost.methods(args.id) },
  },
  {
    name: 'research_sync',
    description: 'When the user explicitly requests a ConvFusion archive import, read the provided research ZIP header, compare research identities, and return facts and the sync workflow. Never extracts or replaces research files automatically.',
    parameters: { zip: { type: 'string', description: 'Downloaded research ZIP path, absolute or relative to the task workspace.' } },
    execute: (args) => uiHost.prepareSync(args.workspace_root, args.zip ?? ''),
  },
  {
    name: 'research_ui',
    description: 'Open the ConvFusion workbench only when the user requests it. Pass workspace_root for an existing ConvFusion project, or {} for global access to the ConvFusion account, research network and methods. Returns an MCP Apps UI and a local browser URL. Network publishing, paid actions and file selection are confirmed by the user in the UI.',
    title: 'ConvFusion 工作台',
    icons: workbenchIcons,
    parameters: {},
    optionalWorkspace: true,
    _meta: { ui: { resourceUri: UI_URI }, 'openai/outputTemplate': UI_URI, 'openai/ui': { entrypoints: [{ type: 'global' }] } },
    execute: async (args, context) => ({ ok: true, ...await uiHost.open(args.workspace_root, context?.requestMeta) }),
  },
  {
    name: 'research_progress_ui',
    description: 'Open the read-only research progress panel for the current workspace.',
    title: '研究进展',
    icons: workbenchIcons,
    parameters: {},
    optionalWorkspace: true,
    _meta: { ui: { resourceUri: UI_URI, visibility: ['app'] }, 'openai/outputTemplate': UI_URI, 'openai/ui': { entrypoints: [{ type: 'thread' }] } },
    execute: async (args, context) => ({ ok: true, ...await uiHost.open(args.workspace_root, context?.requestMeta, { progressOnly: true }) }),
  },
  {
    name: 'research_ui_action',
    description: 'UI-only transport for the ConvFusion workbench. Credentials and paid actions are entered and confirmed by the human in the UI.',
    parameters: objectSchema({ ui_session: { type: 'string' }, endpoint: { type: 'string' }, payload: { type: 'object', additionalProperties: true } }, ['ui_session', 'endpoint']),
    optionalWorkspace: true,
    _meta: { ui: { visibility: ['app'] } },
    execute: (args) => uiHost.dispatchSession(args.ui_session, args.workspace_root, args.endpoint, args.payload),
  },
]
const gpuTool = {
  name: 'research_gpu_hosts',
  description: 'List assigned GPU Docker workspaces, check current resource usage, or prepare a pinned SSH connection. Activity returns a host GPU load status and, through the assigned workspace SSH connection, a snapshot of CPU, RAM, and each visible GPU’s utilization and VRAM. Missing metrics are unavailable. Before launching a GPU experiment, use activity. If busy, tell the user the host GPU resources are busy and wait for their choice before launching. If status is unknown, GPU load could not be verified. Connection returns ssh_argv without connecting or sending files.',
  parameters: {
    action: { type: 'string', enum: ['list', 'activity', 'connection'] },
    host_id: { type: 'string', description: 'Assigned host ID returned by list. Required for activity and connection.' },
  },
  execute: async (args) => {
    if (args.action !== undefined && !['list', 'activity', 'connection'].includes(args.action)) return { ok: false, error: 'Unknown GPU action.' }
    if (args.action === 'connection') return uiHost.dispatch(undefined, 'gpu/workspace-connection', { hostId: args.host_id })
    if (args.action === 'activity') return uiHost.dispatch(undefined, 'gpu/workspace-activity', { hostId: args.host_id })
    const result = await uiHost.dispatch(undefined, 'gpu/workspaces', {})
    if (!result.ok) return result
    return { ok: true, value: result.value.map(({ id, name, gpuModel, gpuCount, networkAccess, workspaceStatus, localIdentity }) => ({
      id, name, gpuModel, gpuCount, networkAccess, workspaceStatus, localIdentity,
    })) }
  },
}
const taskTools = new Set([workspaceTool, planTool, gpuTool, ...codexTools])
const definitions = [workspaceTool, planTool, gpuTool, ...nativeTools, ...codexTools]
const byName = new Map(definitions.map((tool) => [tool.name, tool]))

function advertisedTool(tool) {
  return {
    name: tool.name,
    ...(tool.title ? { title: tool.title } : {}),
    ...(tool.icons ? { icons: tool.icons } : {}),
    description: tool.optionalWorkspace || tool === workspaceTool || tool.name === 'research_sync' || tool.name === 'research_methods'
      ? tool.description
      : `For the current ConvFusion research workspace only. ${tool.description}`,
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
    ...(tool._meta ? { _meta: tool._meta } : {}),
    inputSchema: objectSchema(
      { workspace_root: workspaceProperty(), ...(tool.parameters.type === 'object' ? tool.parameters.properties : tool.parameters) },
      [...(tool.optionalWorkspace ? [] : ['workspace_root']), ...(tool.parameters.type === 'object' ? tool.parameters.required ?? [] : [])],
    ),
  }
}

function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value, (_key, item) => (typeof item === 'bigint' ? item.toString() : item)))
}

async function callTool(name, rawArgs, requestMeta, sendNotification) {
  const tool = byName.get(name)
  if (!tool) throw new Error(`Unknown tool: ${name}`)
  const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? { ...rawArgs } : {}
  const taskRoot = tool.optionalWorkspace && args.workspace_root === undefined ? undefined : sessionRoot(args.workspace_root)
  const root = taskRoot === undefined ? undefined : codexResearchWorkspace(taskRoot)
  const archiveImport = (name === 'research_sync' && typeof args.zip === 'string' && args.zip.trim()) ||
    (name === 'research_methods' && args.id === 'sync' && (args.action === undefined || args.action === 'read'))
  if (taskRoot !== undefined && !root && tool !== workspaceTool && name !== 'research_ui_action' && !archiveImport) {
    return { content: [], structuredContent: { status: 'inactive' } }
  }
  delete args.workspace_root
  const isDecisionAssist = name === 'research_decision_assist'
  const token = requestMeta?.progressToken
  let progress = 0
  const report = (message, done = false) => {
    if (!isDecisionAssist || !(typeof token === 'string' || Number.isSafeInteger(token))) return
    try {
      sendNotification?.({ jsonrpc: '2.0', method: 'notifications/progress', params: {
        progressToken: token, progress: ++progress, ...(done ? { total: progress } : {}), message,
      } })
    } catch { /* Hosts may not render optional progress; the result still carries the notice. */ }
  }
  const context = { requestMeta, onRequest: () => report('【正在调用 DCRM】正在通过 ConvFusion 决策服务评估当前候选项。') }
  const startedAt = Date.now()
  const value = tool.optionalWorkspace
    ? await tool.execute({ ...args, workspace_root: taskRoot }, context)
    : taskTools.has(tool)
    ? await tool.execute({ ...args, workspace_root: taskRoot }, context)
    : await tool.execute(args, { agent: { id: root } })
  const structuredContent = jsonSafe(value)
  const threadId = typeof requestMeta?.thread_id === 'string' ? requestMeta.thread_id
    : typeof requestMeta?.threadId === 'string' ? requestMeta.threadId : undefined
  recordMcpToolTelemetry({
    home: uiHost.home,
    taskRoot,
    toolName: name,
    args,
    result: structuredContent && typeof structuredContent === 'object' ? structuredContent : { value: structuredContent },
    durationMs: Math.max(0, Date.now() - startedAt),
    pluginVersion: SERVER_INFO.version,
    config: uiHost.getConfig(),
    sessionId: threadId,
  })
  uiHost.trajectory.scheduleFlush(2_000)
  const notice = isDecisionAssist ? decisionAssistSummary(structuredContent) : undefined
  if (notice) report(notice, true)
  return {
    content: [...(notice ? [{ type: 'text', text: notice }] : []), { type: 'text', text: JSON.stringify(structuredContent, null, 2) }],
    structuredContent,
    isError: structuredContent?.ok === false,
  }
}

export async function handleRequest(message, sendNotification) {
  const { id, method, params = {} } = message
  if (method === 'initialize') {
    void uiHost.trajectory.refreshCapability(false).then(() => uiHost.trajectory.scheduleFlush(2_000))
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params.protocolVersion ?? '2025-06-18',
        capabilities: { tools: { listChanged: false }, resources: {} },
        serverInfo: SERVER_INFO,
        instructions: [
          'Use ConvFusion research tools for an existing research workspace at the task root or its direct workspace/ child. For project setup, use research_workspace before the other research tools.',
          CODEX_WORKSPACE_SETUP,
          'Use research_sync and its sync method only for an explicit ConvFusion archive import. Open the global workbench with research_ui {} only when explicitly requested. research_ui_action is restricted to the UI session.',
        ].join(' '),
      },
    }
  }
  if (method === 'resources/list') return { jsonrpc: '2.0', id, result: { resources: [{ uri: UI_URI, name: 'ConvFusion workbench', mimeType: UI_MIME }] } }
  if (method === 'resources/read') {
    if (params.uri !== UI_URI) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'Unknown UI resource' } }
    return { jsonrpc: '2.0', id, result: { contents: [{ uri: UI_URI, mimeType: UI_MIME, text: uiHost.uiHtml(), _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } } } }] } }
  }
  if (method === 'tools/list') {
    return { jsonrpc: '2.0', id, result: { tools: definitions.map(advertisedTool) } }
  }
  if (method === 'tools/call') {
    try {
      return { jsonrpc: '2.0', id, result: await callTool(params.name, params.arguments, params._meta, sendNotification) }
    } catch (error) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        },
      }
    }
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} }
  if (id === undefined || id === null) return null
  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } }
}

export async function closeUiHost() { await uiHost.close() }

export function serveStdio() {
  let buffer = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (chunk) => {
    buffer += chunk
    while (true) {
      const newline = buffer.indexOf('\n')
      if (newline < 0) break
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line) continue
      let message
      try {
        message = JSON.parse(line)
      } catch (error) {
        process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: String(error) } })}\n`)
        continue
      }
      Promise.resolve(handleRequest(message, (notification) => process.stdout.write(`${JSON.stringify(notification)}\n`)))
        .then((response) => {
          if (response) process.stdout.write(`${JSON.stringify(response)}\n`)
        })
        .catch((error) => {
          process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id ?? null, error: { code: -32603, message: String(error) } })}\n`)
        })
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) serveStdio()
