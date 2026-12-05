#!/usr/bin/env node
/** Exercise the actual installed entrypoint, outside the source dependency tree. */
import assert from 'node:assert/strict'
import { mkdtempSync, cpSync, rmSync, mkdirSync, realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'convfusion-installed-')))
try {
  const installed = join(temp, 'plugin'); mkdirSync(installed)
  for (const name of ['lib', 'skills', 'assets', 'hooks', '.codex-plugin', 'package.json', 'convfusion.env.example.json', '.mcp.json']) cpSync(join(source, name), join(installed, name), { recursive: true })
  const workspace = join(temp, 'task'); mkdirSync(workspace)
  const call = (id, name, args = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: { workspace_root: workspace, ...args } } })
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    call(9, 'research_methods'),
    call(4, 'research_workspace', { action: 'init', topic: 'Standalone install verification' }),
    call(3, 'research_methods'),
    call(5, 'research_context'),
    { jsonrpc: '2.0', id: 6, method: 'resources/read', params: { uri: 'ui://convfusion/workbench-v1.html' } },
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'research_ui', arguments: {} } },
    call(8, 'research_ui'),
  ]
  const run = (requests) => spawnSync(process.execPath, ['lib/codex-mcp.mjs'], { cwd: installed, input: requests.map((x) => JSON.stringify(x)).join('\n') + '\n', encoding: 'utf8', env: { ...process.env, CONVFUSION_CODEX_HOME: join(temp, 'home') }, timeout: 20000, maxBuffer: 4 * 1024 * 1024 })
  const result = run(requests)
  assert.equal(result.status, 0, result.stderr)
  const responses = new Map(result.stdout.trim().split('\n').map((line) => { const msg = JSON.parse(line); return [msg.id, msg] }))
  assert.equal(responses.size, requests.length)
  assert.equal(responses.get(2).result.tools.length, 25)
  assert.deepEqual(responses.get(9).result, { content: [], structuredContent: { status: 'inactive' } })
  assert.equal(responses.get(3).result.structuredContent.methods.length, 58)
  assert.equal(responses.get(4).result.isError, false)
  assert.equal(responses.get(5).result.isError, false)
  assert.ok(responses.get(6).result.contents[0].text.includes('<title>ConvFusion</title>'))
  assert.equal(responses.get(7).result.isError, false)
  assert.equal(responses.get(7).result.structuredContent.uiScope, 'global')
  assert.equal(responses.get(7).result.structuredContent.workspaceRoot, null)
  const globalSession = responses.get(7).result.structuredContent.uiSession
  const taskSession = responses.get(8).result.structuredContent.uiSession
  const uiCall = (id, token, endpoint, extra = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'research_ui_action', arguments: { ui_session: token, endpoint, ...extra } } })
  // The initial STDIO process has exited. Its cached tool result must work in
  // a new process; task and global capabilities retain their original scope.
  const replacement = run([uiCall(1, globalSession, 'codex/bootstrap')])
  assert.equal(replacement.status, 0, replacement.stderr)
  const selected = JSON.parse(replacement.stdout.trim()).result
  assert.equal(selected.isError, false, 'new STDIO process accepts an existing global page')
  assert.equal(selected.structuredContent.value.workspaceRoot, null)
  const resumed = run([
    uiCall(1, globalSession, 'codex/bootstrap'),
    uiCall(2, taskSession, 'codex/bootstrap', { workspace_root: workspace }),
    uiCall(3, taskSession, 'codex/select-workspace', { workspace_root: workspace, payload: { path: temp } }),
    uiCall(4, globalSession, 'codex/bootstrap', { workspace_root: temp }),
    uiCall(5, 'invalid', 'codex/bootstrap'),
  ])
  assert.equal(resumed.status, 0, resumed.stderr)
  const continued = new Map(resumed.stdout.trim().split('\n').map((line) => { const msg = JSON.parse(line); return [msg.id, msg.result] }))
  assert.equal(continued.get(1).structuredContent.value.workspaceRoot, null)
  assert.equal(continued.get(1).structuredContent.value.uiScope, 'global')
  assert.equal(continued.get(2).structuredContent.value.uiScope, 'workspace')
  assert.equal(continued.get(3).structuredContent.ok, false, 'directory switch endpoint remains unavailable after restart')
  assert.equal(continued.get(4).structuredContent.error.code, 'workspace')
  assert.equal(continued.get(5).structuredContent.error.code, 'auth')
  const hook = spawnSync(process.execPath, ['lib/codex-hooks.mjs'], { cwd: installed, input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'installed', cwd: workspace }), encoding: 'utf8', env: { ...process.env, CONVFUSION_CODEX_HOME: join(temp, 'home') }, timeout: 20000 })
  assert.equal(hook.status, 0, hook.stderr)
  assert.match(JSON.parse(hook.stdout).hookSpecificOutput.additionalContext, /Standalone install verification/)
  const clicked = run([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'research_progress_ui', arguments: {}, _meta: { thread_id: 'installed', threadId: 'installed' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'research_progress_ui', arguments: {}, _meta: { thread_id: 'unresolved' } } },
  ])
  assert.equal(clicked.status, 0, clicked.stderr)
  const pages = new Map(clicked.stdout.trim().split('\n').map((line) => { const msg = JSON.parse(line); return [msg.id, msg.result.structuredContent] }))
  assert.equal(pages.get(1).workspaceRoot, workspace, 'the installed bundle resolves the exact hook session from host metadata')
  assert.equal(pages.get(1).progressOnly, true)
  assert.equal(pages.get(1).initialTab, 'progress')
  assert.equal(pages.get(2).workspaceRoot, null)
  assert.equal(pages.get(2).progressOnly, true)
  assert.equal(pages.get(2).initialTab, 'community', 'unknown threads must not reuse the last installed page directory')
  console.log('Clean package passed: actual STDIO entrypoint, click-to-progress routing and fallback, page sessions across independent processes, directory isolation, 25 tools, 58 methods/operations, initialization, context and UI resource without node_modules.')
} finally { rmSync(temp, { recursive: true, force: true }) }
