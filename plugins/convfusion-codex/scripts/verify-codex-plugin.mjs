#!/usr/bin/env node

import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, realpath, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const temp = await realpath(await mkdtemp(join(tmpdir(), 'convfusion-codex-')))
process.env.CONVFUSION_CODEX_HOME = join(temp, 'plugin-home')
const packageInfo = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const originalFetch = globalThis.fetch
const newerVersion = packageInfo.version.replace(/\d+$/, (number) => String(Number(number) + 1))
let versionRequests = 0
let respondToStartup
const startupManifest = new Promise((resolve) => { respondToStartup = resolve })
let manifestVersion = packageInfo.version
globalThis.fetch = async (url, options) => {
  if (url !== 'https://raw.githubusercontent.com/ConvFusion/ConvFusion-codex/main/plugins/convfusion-codex/.codex-plugin/plugin.json') return originalFetch(url, options)
  assert.equal(options.headers.authorization, undefined)
  versionRequests += 1
  if (versionRequests === 1) return startupManifest
  if (manifestVersion === null) throw new Error('Offline fixture')
  return Response.json({ name: packageInfo.name, version: manifestVersion })
}
const { handleRequest, closeUiHost } = await import('./convfusion-mcp.mjs')
const { handleLifecycle } = await import('../lib/codex/lifecycle.js')
const { stateKey } = await import('../lib/codex/storage.js')

try {
  const initialized = await handleRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18' },
  })
  assert.equal(initialized.result.serverInfo.name, 'convfusion-codex')
  assert.equal(initialized.result.serverInfo.version, packageInfo.version)
  assert.equal(versionRequests, 0, 'MCP initialization is silent until the workbench requests an update check')
  assert.match(initialized.result.instructions, /explicit ConvFusion plugin mention.*even if it is sent alone/)
  assert.match(initialized.result.instructions, /action status first.*action init and the topic before proceeding/)
  assert.match(initialized.result.instructions, /skip setup and topic questions.*standalone invocation, call research_context.*current research stage/)
  assert.match(initialized.result.instructions, /ask for the research topic.*will create the workspace in the current task directory/)
  assert.match(initialized.result.instructions, /later turn, continue setup with action init without requiring another mention/)
  assert.match(initialized.result.instructions, /Honor explicit no-write or chat-only instructions and Plan mode/)

  const listed = await handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  const names = listed.result.tools.map((tool) => tool.name)
  assert.equal(names.length, 25)
  for (const expected of [
    'research_action_construction',
    'research_diagram',
    'research_schematic',
    'research_ir',
    'research_context',
    'research_gpu_hosts',
    'research_methods',
    'research_sync',
    'research_ui',
    'research_progress_ui',
    'research_ui_action',
    'research_workspace',
    'research_plan',
    'research_project',
    'research_evidence',
    'research_claim',
    'research_decision',
    'research_decision_assist',
    'research_state_read',
    'research_state_propose',
    'research_paper',
    'research_output',
    'research_literature_search',
    'research_paper_download',
    'research_paper_latex',
  ]) assert.ok(names.includes(expected), `missing tool: ${expected}`)
  assert.deepEqual(listed.result.tools.find(tool => tool.name === 'research_decision_assist').annotations,
    { readOnlyHint: true, destructiveHint: false, openWorldHint: true }, 'consultation is advertised as read-only, with external service access')
  assert.match(listed.result.tools.find(tool => tool.name === 'research_workspace').description,
    /explicit ConvFusion plugin mention.*even if it is sent alone/, 'setup guidance is also advertised when the hook is inactive')

  const call = async (name, arguments_ = {}) => (await handleRequest({ jsonrpc: '2.0', id: 20, method: 'tools/call', params: { name, arguments: { workspace_root: temp, ...arguments_ } } })).result
  const inactive = { content: [], structuredContent: { status: 'inactive' } }
  assert.deepEqual(await call('research_gpu_hosts', { action: 'list' }), inactive)
  assert.deepEqual(await call('research_context'), inactive)
  assert.deepEqual(await call('research_methods', { action: 'export' }), inactive)
  assert.deepEqual(await call('research_claim', { action: 'create', statement: 'Ordinary task' }), inactive)
  assert.equal((await call('research_workspace')).structuredContent.isResearch, false)
  assert.equal((await call('research_workspace', { action: 'init' })).isError, true)
  assert.deepEqual(await readdir(temp), [], 'inactive calls and missing topics leave the directory untouched')
  const missing = await handleRequest({ jsonrpc: '2.0', id: 21, method: 'tools/call', params: { name: 'research_context', arguments: {} } })
  assert.equal(missing.result.isError, true)
  assert.equal((await call('research_methods', { id: 'sync' })).isError, false)
  const resources = await handleRequest({ jsonrpc: '2.0', id: 22, method: 'resources/list' })
  const resource = await handleRequest({ jsonrpc: '2.0', id: 23, method: 'resources/read', params: { uri: resources.result.resources[0].uri } })
  assert.equal(resource.result.contents[0].mimeType, 'text/html;profile=mcp-app')
  assert.ok(resource.result.contents[0].text.includes('<!doctype html>'))
  assert.deepEqual(listed.result.tools.find((t) => t.name === 'research_ui_action')._meta.ui.visibility, ['app'])
  const uiTool = listed.result.tools.find((t) => t.name === 'research_ui')
  const progressTool = listed.result.tools.find((t) => t.name === 'research_progress_ui')
  assert.equal(progressTool.title, '研究进展')
  assert.deepEqual(uiTool._meta['openai/ui'].entrypoints, [{ type: 'global' }])
  assert.deepEqual(progressTool._meta['openai/ui'].entrypoints, [{ type: 'thread' }])
  assert.deepEqual(progressTool._meta.ui.visibility, ['app'])
  assert.deepEqual(uiTool.inputSchema.required, [], 'global entrypoint must accept {}')
  assert.deepEqual(progressTool.inputSchema.required, [], 'thread entrypoint must accept {}')
  assert.match(uiTool.icons[0].src, /^data:image\/svg\+xml;base64,/)
  for (const tool of listed.result.tools.filter((tool) => !['research_ui', 'research_progress_ui', 'research_ui_action'].includes(tool.name))) {
    assert.ok(tool.inputSchema.required.includes('workspace_root'), `${tool.name} must retain explicit workspace routing`)
  }
  const global = (await handleRequest({ jsonrpc: '2.0', id: 24, method: 'tools/call', params: { name: 'research_ui', arguments: {} } })).result
  assert.equal(global.isError, false)
  assert.equal(global.structuredContent.uiScope, 'global')
  assert.equal(global.structuredContent.progressOnly, false)
  assert.equal(global.structuredContent.isResearchWorkspace, false)
  assert.equal(global.structuredContent.initialTab, 'community')
  assert.equal(global.structuredContent.workspaceRoot, null, 'global launch must not use process cwd')
  const uiCall = async (payload) => (await handleRequest({ jsonrpc: '2.0', id: 25, method: 'tools/call', params: { name: 'research_ui_action', arguments: { ui_session: global.structuredContent.uiSession, ...payload } } })).result
  assert.equal(global.structuredContent.autoCheckUpdates, true)
  const check = async (manual = false) => (await uiCall({ endpoint: 'version/check', payload: { manual } })).structuredContent.value
  const firstCheck = check()
  respondToStartup(Response.json({ name: packageInfo.name, version: newerVersion }))
  assert.equal((await firstCheck).outdated, true)
  assert.equal(versionRequests, 1, 'the workbench requests the first update check')
  assert.equal((await check()).latest, packageInfo.version, 'each subsequent workbench opening refreshes the remote version')
  assert.equal(versionRequests, 2)
  const disable = await uiCall({ endpoint: 'codex/settings', payload: { field: 'autoCheckUpdates', value: false } })
  assert.equal(disable.isError, false)
  assert.equal((await uiCall({ endpoint: 'codex/bootstrap' })).structuredContent.value.autoCheckUpdates, false)
  const preferences = JSON.parse(await readFile(join(process.env.CONVFUSION_CODEX_HOME, 'config.json'), 'utf8'))
  assert.equal(preferences.autoCheckUpdates, false)
  await handleRequest({ jsonrpc: '2.0', id: 26, method: 'initialize' })
  assert.equal((await check()).checkedAt, null)
  assert.equal(versionRequests, 2, 'disabling auto-check skips both triggers')
  manifestVersion = newerVersion
  assert.equal((await check(true)).latest, newerVersion, 'manual checks refresh even when automatic checks are off')
  manifestVersion = 'invalid-version'
  assert.equal((await check(true)).latest, null, 'reject malformed manifests')
  manifestVersion = null
  assert.equal((await check(true)).latest, null, 'a network failure does not masquerade as the latest version')
  const selected = await uiCall({ endpoint: 'codex/select-workspace', payload: { path: temp } })
  assert.equal(selected.isError, true, "global workbench cannot select a directory manually")
  assert.equal((await uiCall({ endpoint: "codex/bootstrap" })).structuredContent.value.workspaceRoot, null)
  const badSession = await uiCall({ ui_session: 'unregistered', endpoint: 'state' })
  assert.equal(badSession.isError, true)

  const referenceRoot = join(temp, 'referenced-dcrm')
  await mkdir(referenceRoot)
  const referenceProject = '---\ntype: research-project\ntopic: Previous DCRM research\n---\n\nReference project.\n'
  await writeFile(join(referenceRoot, 'project.md'), referenceProject)
  const explorationTopic = 'DCRM extensions with Decision Graph and DeAct'
  const init = await handleRequest({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'research_workspace',
      arguments: {
        workspace_root: temp,
        action: 'init',
        topic: explorationTopic,
        domain: 'research agents',
      },
    },
  })
  assert.equal(init.result.isError, false)
  assert.equal(init.result.structuredContent.workspace, join(temp, 'workspace'))
  const projectPath = join(temp, 'workspace', 'project.md')
  const statePath = join(temp, 'workspace', 'research-state.md')
  const markerPath = join(temp, 'workspace', '.convfusion/workspace.json')
  const project = await readFile(projectPath, 'utf8')
  const state = await readFile(statePath, 'utf8')
  const marker = await readFile(markerPath, 'utf8')
  assert.ok(project.includes(explorationTopic))
  assert.match(state, /Research State/)
  assert.equal(JSON.parse(marker).format, 'convfusion-workspace')
  assert.equal((await call('research_workspace', { action: 'status' })).structuredContent.isResearch, true)
  const editedProject = project + '\nResearcher notes.\n'
  await writeFile(projectPath, editedProject)
  const repeated = await call('research_workspace', { action: 'init', topic: 'A different topic' })
  assert.equal(repeated.isError, false)
  assert.equal(repeated.structuredContent.project.topic, explorationTopic)
  assert.deepEqual(repeated.structuredContent.createdDirectories, [])
  assert.equal(await readFile(projectPath, 'utf8'), editedProject)
  assert.equal(await readFile(statePath, 'utf8'), state)
  assert.equal(await readFile(markerPath, 'utf8'), marker)
  assert.deepEqual(await readdir(referenceRoot), ['project.md'])
  assert.equal(await readFile(join(referenceRoot, 'project.md'), 'utf8'), referenceProject)
  const gpu = await call('research_gpu_hosts', { action: 'list' })
  assert.equal(gpu.structuredContent.error.code, 'not-configured')
  const advice = await call('research_decision_assist', { decision_type: 'C1_next_action_selection', decision_question: 'What next?', candidate_options: [{ label: 'A', text: 'Ablate' }, { label: 'B', text: 'Write' }] })
  assert.equal(advice.isError, false)
  assert.equal(advice.structuredContent.status, 'skipped', 'decision assistance falls back without a login')
  const methods = await call('research_methods')
  assert.equal(methods.structuredContent.methods.length, 58)
  assert.equal(methods.structuredContent.methods.filter((m) => m.kind === 'method').length, 57)

  // Static entrypoints call with {}, while the desktop host puts the thread in _meta.
  const click = async (meta, args = {}) => (await handleRequest({ jsonrpc: '2.0', id: 30, method: 'tools/call', params: { name: 'research_progress_ui', arguments: args, _meta: meta } })).result
  handleLifecycle({ hook_event_name: 'SessionStart', cwd: temp, session_id: 'click-first' })
  const firstPage = (await click({ thread_id: 'click-first', threadId: 'click-first' })).structuredContent
  assert.equal(firstPage.workspaceRoot, await realpath(temp))
  assert.equal(firstPage.uiScope, 'workspace')
  assert.equal(firstPage.progressOnly, true)
  assert.equal(firstPage.isResearchWorkspace, true)
  assert.equal(firstPage.initialTab, 'progress')
  handleLifecycle({ hook_event_name: 'SessionStart', cwd: temp, session_id: 'same-workspace' })
  const sameWorkspace = (await click({ threadId: 'same-workspace' })).structuredContent
  assert.equal(sameWorkspace.workspaceRoot, firstPage.workspaceRoot)
  assert.equal(sameWorkspace.sessionId, firstPage.sessionId, 'chats in one workspace share the progress key')
  assert.equal(sameWorkspace.initialTab, 'progress')
  const secondRoot = join(temp, 'second-project')
  await mkdir(secondRoot)
  await call('research_workspace', { workspace_root: secondRoot, action: 'init', topic: 'Second click project' })
  handleLifecycle({ hook_event_name: 'SessionStart', cwd: secondRoot, session_id: 'click-second' })
  const secondPage = (await click({ threadId: 'click-second' })).structuredContent
  assert.equal(secondPage.workspaceRoot, secondRoot)
  assert.equal(secondPage.initialTab, 'progress')
  const firstProgress = await handleRequest({ jsonrpc: '2.0', id: 31, method: 'tools/call', params: { name: 'research_ui_action', arguments: { ui_session: firstPage.uiSession, endpoint: 'progress/workspace', payload: { sessionId: secondPage.sessionId } }, _meta: { thread_id: 'click-second' } } })
  assert.equal(firstProgress.result.structuredContent.value.workspace, join(await realpath(temp), 'workspace'), 'later calls and UI payloads cannot switch the original page to another project')
  const secondBootstrap = await handleRequest({ jsonrpc: '2.0', id: 32, method: 'tools/call', params: { name: 'research_ui_action', arguments: { ui_session: secondPage.uiSession, endpoint: 'codex/bootstrap' } } })
  assert.equal(secondBootstrap.result.structuredContent.value.workspaceRoot, secondRoot)
  assert.equal(secondBootstrap.result.structuredContent.value.progressOnly, true)
  const outOfScope = await uiCall({ ui_session: firstPage.uiSession, endpoint: 'account/state' })
  assert.equal(outOfScope.structuredContent.error.code, 'scope')
  const ordinary = join(temp, 'ordinary-folder')
  await mkdir(ordinary)
  handleLifecycle({ hook_event_name: 'SessionStart', cwd: ordinary, session_id: 'click-ordinary' })
  for (const meta of [undefined, {}, [], { thread_id: 'unknown-thread' }, { thread_id: '../click-first' }, { threadId: 1 }, { thread_id: 'click-first', threadId: 'click-second' }]) {
    const fallback = await click(meta)
    assert.equal(fallback.isError, false)
    assert.equal(fallback.structuredContent.workspaceRoot, null)
    assert.equal(fallback.structuredContent.progressOnly, true)
    assert.equal(fallback.structuredContent.isResearchWorkspace, false)
  }
  const ordinaryPage = (await click({ thread_id: 'click-ordinary' })).structuredContent
  assert.equal(ordinaryPage.workspaceRoot, null)
  assert.equal(ordinaryPage.progressOnly, true)
  assert.equal(ordinaryPage.isResearchWorkspace, false)
  assert.deepEqual(await readdir(ordinary), [], 'opening an ordinary thread never initializes research')
  assert.deepEqual(await click(undefined, { workspace_root: ordinary }), inactive)
  await mkdir(join(ordinary, 'workspace'))
  const unrelated = join(ordinary, 'workspace', 'project.md')
  await writeFile(unrelated, '# Ordinary project')
  assert.deepEqual(await call('research_context', { workspace_root: ordinary }), inactive)
  assert.equal((await call('research_workspace', { workspace_root: ordinary, action: 'init', topic: 'New topic' })).isError, true)
  assert.equal(await readFile(unrelated, 'utf8'), '# Ordinary project')
  assert.equal((await click({ thread_id: 'click-second' }, { workspace_root: temp })).structuredContent.workspaceRoot, await realpath(temp), 'explicit task routing takes precedence')
  // Corrupt and ambiguous mappings must not silently borrow another research project.
  const firstSession = join(process.env.CONVFUSION_CODEX_HOME, 'sessions', `${stateKey(`${await realpath(temp)}\nclick-first`)}.json`)
  const originalSession = await readFile(firstSession, 'utf8')
  await writeFile(firstSession, '{')
  assert.equal((await click({ thread_id: 'click-first' })).structuredContent.workspaceRoot, null)
  await writeFile(firstSession, originalSession)
  handleLifecycle({ hook_event_name: 'SessionStart', cwd: secondRoot, session_id: 'click-first' })
  assert.equal((await click({ thread_id: 'click-first' })).structuredContent.workspaceRoot, null, 'one thread mapped to two directories must fall back')
  const registryPath = join(process.env.CONVFUSION_CODEX_HOME, 'workspaces.json')
  const originalRegistry = await readFile(registryPath, 'utf8')
  await writeFile(registryPath, '{')
  assert.equal((await click({ thread_id: 'click-second' })).structuredContent.workspaceRoot, null)
  await writeFile(registryPath, originalRegistry)

  const claim = await handleRequest({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'research_claim',
      arguments: {
        workspace_root: temp,
        action: 'create',
        statement: 'The Codex MCP adapter preserves deterministic claim IDs.',
      },
    },
  })
  assert.equal(claim.result.isError, false)
  assert.equal(claim.result.structuredContent.claim.id, 'C001')

  const evidence = await handleRequest({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: {
      name: 'research_evidence',
      arguments: {
        workspace_root: temp,
        action: 'create',
        name: 'Adapter verification',
        source_kind: 'implementation',
        claim: 'The adapter initialized and wrote a claim.',
        result: 'project.md and C001.md exist in the generated workspace.',
        raw_artifacts: ['workspace/project.md', 'workspace/research/claims/C001.md'],
        supports: ['C001'],
      },
    },
  })
  assert.equal(evidence.result.isError, false)
  assert.equal(evidence.result.structuredContent.evidence.id, 'E001')

  const status = await handleRequest({
    jsonrpc: '2.0',
    id: 6,
    method: 'tools/call',
    params: { name: 'research_workspace', arguments: { workspace_root: temp, action: 'status' } },
  })
  assert.deepEqual(status.result.structuredContent.counts, {
    evidence: 1,
    claims: 1,
    decisions: 0,
    plans: 0,
    pendingStateProposals: 0,
  })

  const stateBefore = await readFile(join(temp, 'workspace/research-state.md'), 'utf8')
  const proposal = await call('research_state_propose', { action: 'propose', apply: false, changes: { Problem: 'Reviewed research direction' }, rationale: 'Explicit pending review.' })
  assert.equal(proposal.isError, false)
  assert.equal(await readFile(join(temp, 'workspace/research-state.md'), 'utf8'), stateBefore)
  const applied = await call('research_state_propose', { action: 'propose', changes: { Problem: 'State follows the adopted direction' }, rationale: 'DSH default application semantics.' })
  assert.equal(applied.isError, false)
  assert.ok(applied.structuredContent.applied?.version)
  assert.notEqual(await readFile(join(temp, 'workspace/research-state.md'), 'utf8'), stateBefore)
  assert.ok((await call('research_context')).structuredContent.context.includes(explorationTopic))
  assert.match((await call('research_context')).structuredContent.context, /Write paper materials and data in English/)
  assert.ok(!(await call('research_context')).structuredContent.context.includes('native skill list'))

  const plan = await call('research_plan', { action: 'create', id: 'adapter-plan', name: 'Adapter plan', objective: 'Original objective' })
  assert.equal(plan.isError, false)
  const planPath = join(temp, 'workspace/plans/adapter-plan.md')
  const originalPlan = await readFile(planPath, 'utf8')
  const historyBefore = await call('research_plan', { action: 'history', id: 'adapter-plan' })
  assert.equal(historyBefore.structuredContent.versions.length, 1, 'creation archives a baseline before native edits')
  await writeFile(planPath, originalPlan.replace('Original objective', 'Native edit'))
  assert.equal((await call('research_plan', { action: 'handoff', id: 'adapter-plan' })).isError, true, 'draft cannot execute without review')
  const revised = await call('research_plan', { action: 'revise', id: 'adapter-plan', body: originalPlan.replace('Original objective', 'Reviewed revision'), note: 'Revision after native edit' })
  assert.equal(revised.isError, false)
  const versions = (await call('research_plan', { action: 'history', id: 'adapter-plan' })).structuredContent.versions
  assert.equal(versions.length, 3)
  assert.match((await call('research_plan', { action: 'read_version', id: 'adapter-plan', version: versions[1].version })).structuredContent.content, /Native edit/)
  assert.equal((await call('research_plan', { action: 'read_version', id: 'adapter-plan', version: '../../project' })).isError, true)
  await call('research_plan', { action: 'review', id: 'adapter-plan' })
  await call('research_plan', { action: 'approve', id: 'adapter-plan' })
  assert.match((await call('research_plan', { action: 'handoff', id: 'adapter-plan' })).structuredContent.text, /Execute the research plan/)
  const custom = await uiCall({ endpoint: 'customization/save', payload: { skillId: 'literature-search', section: 'Research Method', text: 'Customized export marker' } })
  assert.equal(custom.isError, false)
  const exported = await call('research_methods', { action: 'export' })
  assert.equal(exported.isError, false)
  assert.equal(exported.structuredContent.skillCount, 57)
  assert.match(await readFile(exported.structuredContent.path, 'utf8'), /Customized export marker/)
  const fullExport = await call('research_methods', { action: 'export', full: true })
  assert.match(await readFile(fullExport.structuredContent.path, 'utf8'), /Source Prompts/)
  assert.equal(fullExport.structuredContent.markdown, undefined, 'export returns an artifact path instead of flooding model context')

  console.log(`Codex adapter verification passed (${names.length} MCP tools).`)
} finally {
  globalThis.fetch = originalFetch
  await closeUiHost()
  await rm(temp, { recursive: true, force: true })
}
