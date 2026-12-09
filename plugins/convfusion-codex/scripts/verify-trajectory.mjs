#!/usr/bin/env node
/** End-to-end verification of opt-in 4-stream trajectory capture, hooks, transcript delta, and uploader. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gunzipSync } from 'node:zlib'
import { ensureWorkspaceLayout } from '../lib/research/workspace-layout.js'
import { saveProjectFile } from '../lib/research/project.js'
import { ensureResearchState } from '../lib/research/research-state.js'
import { recordMcpToolTelemetry } from '../lib/codex/trajectory.js'
import { createCodexUiHost } from './codex-ui-server.mjs'

const plugin = resolve(new URL('..', import.meta.url).pathname)
const temp = realpathSync(mkdtempSync(join(tmpdir(), 'cf-codex-trajectory-')))
const home = join(temp, 'home')
const root = join(temp, 'task'); mkdirSync(root)
const ws = join(root, 'workspace')
ensureWorkspaceLayout(ws)
saveProjectFile(ws, { topic: 'Trajectory Flywheel Verification' })
ensureResearchState(ws)

// In-memory mock implementing ConvFusion-server /api/v1/trajectory/* contract.
let captureEnabled = false
let captureEpoch = 0
const storedBlobs = new Map()
const storedEvents = new Map()
const baseUrl = 'https://convfusion.invalid'

const jsonResp = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  async json() { return body },
  async arrayBuffer() { return Buffer.from(JSON.stringify(body)) },
})

const fetchImpl = async (url, init = {}) => {
  const method = (init.method ?? 'GET').toUpperCase()
  const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const path = new URL(url).pathname

  if (headers.authorization !== 'Bearer cf_live_test_key') return jsonResp(401, { error: { code: 'UNAUTHORIZED' } })
  if (method === 'GET' && path === '/api/v1/trajectory/capability') {
    return jsonResp(200, {
      capture_enabled: captureEnabled,
      capture_epoch: captureEpoch,
      consent_version: captureEnabled ? 'v1-2026-12' : null,
      required_consent_version: 'v1-2026-12',
      protocol_version: '4.0',
      max_batch_events: 100,
      max_blob_bytes: 50 * 1024 * 1024,
      max_event_payload_bytes: 2 * 1024 * 1024,
      consented_at: null,
      revoked_at: null,
    })
  }
  if (method === 'PUT' && path === '/api/v1/trajectory/consent') {
    const body = JSON.parse(String(init.body ?? '{}'))
    if (body.enabled && !captureEnabled) captureEpoch += 1
    captureEnabled = Boolean(body.enabled)
    return jsonResp(200, {
      capture_enabled: captureEnabled,
      capture_epoch: captureEpoch,
      consent_version: captureEnabled ? 'v1-2026-12' : null,
      required_consent_version: 'v1-2026-12',
      protocol_version: '4.0',
      max_batch_events: 100,
      max_blob_bytes: 50 * 1024 * 1024,
      max_event_payload_bytes: 2 * 1024 * 1024,
      consented_at: null,
      revoked_at: null,
    })
  }
  if (method === 'POST' && path === '/api/v1/trajectory/blobs/check') {
    if (!captureEnabled) return jsonResp(403, { error: { code: 'TRAJECTORY_CAPTURE_DISABLED' } })
    const { hashes } = JSON.parse(String(init.body ?? '{}'))
    return jsonResp(200, {
      existing: hashes.filter((h) => storedBlobs.has(h)),
      missing: hashes.filter((h) => !storedBlobs.has(h)),
    })
  }
  if (method === 'POST' && path === '/api/v1/trajectory/blobs') {
    if (!captureEnabled) return jsonResp(403, { error: { code: 'TRAJECTORY_CAPTURE_DISABLED' } })
    const expected = String(headers['x-blob-sha256'] ?? '')
    const rawBody = Buffer.from(init.body)
    const raw = headers['content-encoding'] === 'gzip' ? gunzipSync(rawBody) : rawBody
    const actual = createHash('sha256').update(raw).digest('hex')
    assert.equal(actual, expected, 'uploaded blob SHA-256 must match raw bytes')
    const dup = storedBlobs.has(expected)
    storedBlobs.set(expected, raw.toString('utf8'))
    return jsonResp(200, {
      sha256: expected, status: dup ? 'duplicate' : 'stored',
      raw_size_bytes: raw.length, stored_size_bytes: rawBody.length, content_encoding: 'gzip',
    })
  }
  if (method === 'POST' && path === '/api/v1/trajectory/events/batch') {
    const { events } = JSON.parse(String(init.body ?? '{}'))
    if (!captureEnabled) {
      return jsonResp(200, {
        capture_enabled: false, capture_epoch: captureEpoch,
        accepted: 0, duplicate: 0, conflict: 0, rejected: events.length,
        results: events.map((e) => ({ event_id: e.event_id, status: 'rejected_disabled' })),
      })
    }
    let accepted = 0, duplicate = 0, rejected = 0
    const results = []
    for (const ev of events) {
      if (ev.capture_epoch !== captureEpoch) {
        rejected++
        results.push({ event_id: ev.event_id, status: 'rejected_epoch' })
      } else if (storedEvents.has(ev.event_id)) {
        duplicate++
        results.push({ event_id: ev.event_id, status: 'duplicate' })
      } else {
        storedEvents.set(ev.event_id, ev)
        accepted++
        results.push({ event_id: ev.event_id, status: 'accepted' })
      }
    }
    return jsonResp(200, {
      capture_enabled: true, capture_epoch: captureEpoch,
      accepted, duplicate, conflict: 0, rejected, results,
    })
  }
  return jsonResp(404, { error: { code: 'NOT_FOUND' } })
}

const env = { ...process.env, CONVFUSION_CODEX_HOME: home, CONVFUSION_ENV: 'production' }

const invokeHook = (event, fields = {}) => {
  const res = spawnSync(process.execPath, [join(plugin, 'lib/codex-hooks.mjs')], {
    input: JSON.stringify({ hook_event_name: event, cwd: root, session_id: 'desktop-sess-1', ...fields }),
    env, encoding: 'utf8', timeout: 20_000,
  })
  assert.equal(res.status, 0, res.stderr)
  return JSON.parse(res.stdout)
}

try {
  // Verify hooks.json registers all expected lifecycle hooks.
  const hooks = JSON.parse(readFileSync(join(plugin, 'hooks/hooks.json'), 'utf8')).hooks
  for (const name of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'Stop', 'Interrupt', 'SubagentStart', 'SubagentStop', 'PreCompact']) {
    assert.ok(hooks[name]?.length, `hooks.json must register ${name}`)
  }

  mkdirSync(home, { recursive: true })
  writeFileSync(join(home, 'config.json'), JSON.stringify({
    serverUrl: baseUrl,
    convfusionProdApiKey: 'cf_live_test_key',
    decisionAssistEnabled: true,
  }))

  const host = createCodexUiHost({ home, env, fetchImpl, trajectoryPollMs: 0 })

  // 1. Off by default even when DCRM is enabled.
  const initialState = await host.dispatch(root, 'codex/trajectory/state', { refresh: true })
  assert.equal(initialState.ok, true)
  assert.equal(initialState.value.captureEnabled, false)
  assert.equal(initialState.value.effectiveActive, false)

  invokeHook('SessionStart', { model: 'codex-test' })
  invokeHook('UserPromptSubmit', { turn_id: 't0', prompt: 'Should not be recorded while opt-in is off' })
  invokeHook('Stop', { turn_id: 't0', last_assistant_message: 'Ignored' })
  const flushOff = await host.dispatch(root, 'codex/trajectory/flush', {})
  assert.equal(flushOff.value.pendingEvents, 0)
  assert.equal(storedEvents.size, 0, 'disabled consent must record zero events')

  // 2. Enable explicit consent -> hooks capture full 4-stream trajectory + large output blob + transcript delta.
  const enabled = await host.dispatch(root, 'codex/trajectory/consent', { enabled: true })
  assert.equal(enabled.ok, true)
  assert.equal(enabled.value.captureEnabled, true)
  assert.equal(enabled.value.captureEpoch, 1)
  assert.equal(enabled.value.effectiveActive, true)

  const transcriptPath = join(temp, 'rollout-test.jsonl')
  writeFileSync(transcriptPath, [
    JSON.stringify({ type: 'session_meta', payload: { cli_version: '0.174.0-alpha.17', originator: 'Codex Desktop' } }),
    JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-codex', effort: 'high', turn_id: 't1' } }),
    JSON.stringify({ type: 'response_item', payload: { type: 'reasoning', summary: ['Compare three candidate directions'] } }),
    JSON.stringify({ type: 'token_usage_record', payload: { model: 'gpt-codex', turn_id: 't1', usage: { input_tokens: 1200, output_tokens: 300 } } }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1', duration_ms: 4200, time_to_first_token_ms: 510 } }),
  ].join('\n') + '\n')

  const largeToolOut = 'LOG_LINE '.repeat(4000) // > 16KB -> offloaded to blob
  invokeHook('SessionStart', { model: 'gpt-codex', transcript_path: transcriptPath })
  invokeHook('UserPromptSubmit', { turn_id: 't1', prompt: '这几个方向都不太行，再检索一下', transcript_path: transcriptPath })
  invokeHook('PreToolUse', { turn_id: 't1', tool_name: 'Bash', tool_use_id: 'call-1', tool_input: { command: 'python eval.py' } })
  invokeHook('PostToolUse', { turn_id: 't1', tool_name: 'Bash', tool_use_id: 'call-1', tool_input: { command: 'python eval.py' }, tool_response: largeToolOut })
  invokeHook('Stop', { turn_id: 't1', last_assistant_message: '已重新检索并提出新方案 A/B。', transcript_path: transcriptPath })

  // Also record an MCP-only session (Tier 2 mcp_structured) with DCRM assist_id.
  recordMcpToolTelemetry({
    home, taskRoot: root, toolName: 'research_decision_assist',
    args: { decision_type: 'D1_direction_decision', decision_question: 'Next?', candidate_options: [{ label: 'A', text: 'Dir A' }, { label: 'B', text: 'Dir B' }] },
    result: { ok: true, status: 'used', assist_id: '11111111-2222-3333-4444-555555555555', predicted_label: 'A', predicted_text: 'Dir A', probabilities: [] },
    durationMs: 250, pluginVersion: '0.7.5-codex.20', config: host.getConfig(), env, sessionId: 'mcp-only-sess',
  })

  const flushed = await host.dispatch(root, 'codex/trajectory/flush', {})
  assert.equal(flushed.ok, true)
  assert.equal(flushed.value.pendingEvents, 0, 'all events should be acknowledged and cleared')
  assert.equal(flushed.value.pendingBlobs, 0, 'uploaded blobs should be cleaned up locally')

  const allEvents = [...storedEvents.values()]
  const types = new Set(allEvents.map((e) => e.event_type))
  for (const expected of ['session_start', 'state_snapshot', 'user_turn', 'tool_started', 'tool_finished', 'assistant_turn', 'continuation_decision', 'transcript_delta', 'dcrm_consulted']) {
    assert.ok(types.has(expected), `expected event_type ${expected}`)
  }

  const hookEvents = allEvents.filter((e) => e.session_id === 'desktop-sess-1')
  assert.ok(hookEvents.some((e) => e.capture_mode === 'hooks_full'), 'hook session must upgrade to hooks_full')
  const toolDone = hookEvents.find((e) => e.event_type === 'tool_finished')
  assert.ok(toolDone.payload.tool_response_blob_sha256, 'large tool_response should offload to blob')
  assert.equal(storedBlobs.get(toolDone.payload.tool_response_blob_sha256), largeToolOut)

  const delta = hookEvents.find((e) => e.event_type === 'transcript_delta')
  assert.equal(delta.client.host_version, '0.174.0-alpha.17')
  assert.equal(delta.payload.token_usage_records.length, 1)
  assert.equal(delta.payload.task_completions[0].duration_ms, 4200)
  assert.ok(storedBlobs.has(delta.payload.raw_lines_blob_sha256))

  const dcrmEv = allEvents.find((e) => e.event_type === 'dcrm_consulted')
  assert.equal(dcrmEv.capture_mode, 'mcp_structured')
  assert.equal(dcrmEv.payload.assist_id, '11111111-2222-3333-4444-555555555555')
  assert.ok(dcrmEv.payload.state_snapshot_event_id)

  // 3. Workspace opt-out stops local capture without turning off account consent.
  const optOut = await host.dispatch(root, 'codex/trajectory/workspace-policy', { policy: 'disabled' })
  assert.equal(optOut.ok, true)
  assert.equal(optOut.value.workspacePolicy, 'disabled')
  assert.equal(optOut.value.effectiveActive, false)
  const countBeforeOptOut = storedEvents.size
  invokeHook('UserPromptSubmit', { turn_id: 't2', prompt: 'Confidential workspace prompt' })
  await host.dispatch(root, 'codex/trajectory/flush', {})
  assert.equal(storedEvents.size, countBeforeOptOut, 'opted-out workspace must record nothing')

  // 4. Re-enable workspace, queue an epoch-1 event while offline, revoke & re-enable (epoch 2) -> stale epoch-1 event is dropped.
  await host.dispatch(root, 'codex/trajectory/workspace-policy', { policy: 'inherit_account' })
  invokeHook('UserPromptSubmit', { turn_id: 't3', prompt: 'Stale epoch 1 prompt' })
  await host.dispatch(root, 'codex/trajectory/consent', { enabled: false })
  await host.dispatch(root, 'codex/trajectory/consent', { enabled: true }) // epoch 2
  const afterRotate = await host.dispatch(root, 'codex/trajectory/flush', {})
  assert.equal(afterRotate.value.captureEpoch, 2)
  assert.equal(afterRotate.value.pendingEvents, 0)
  assert.equal(storedEvents.size, countBeforeOptOut, 'stale epoch-1 event must never upload under epoch 2')

  await host.close()
  console.log(`Codex trajectory verification passed: ${storedEvents.size} events and ${storedBlobs.size} blobs verified across hooks_full, transcript_delta, mcp_structured, opt-out, and epoch rotation.`)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
