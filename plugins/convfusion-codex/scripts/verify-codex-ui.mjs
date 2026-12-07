#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, stat, rm, readdir, realpath, writeFile, symlink, rename } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCodexUiHost } from './codex-ui-server.mjs'
import { compareVersions } from '../lib/settings-rpc.js'
import { classifyGpuHostLoad, GPU_PROBE_TTL_MS } from '../lib/client/gpu-host-types.js'
const temp = await realpath(await mkdtemp(join(tmpdir(), 'convfusion-codex-ui-')))
const home = join(temp, 'home')
const gpuSshHome = join(temp, 'shared-gpu-ssh')
const first = join(temp, 'task-one')
const second = join(temp, 'task-two')
await mkdir(first); await mkdir(second)
const key = 'cf_live_codex_offline_fixture_secret'
const otherKey = 'cf_live_codex_offline_other_account'
const calls = []
let emailPreferences = { email_research_updates: true, email_new_work: false }
let notificationsSupported = true
let gpuHostsSupported = true
let gpuHostsOffline = false
let accountOffline = false
let gpuRows = []
const gpuWorkspaceId = '7b9a8c51-4a1a-4ba1-8422-f8d445e372aa'
const gpuUsage = {
  cpuPercent: 22.5, memory: { usedMiB: 8192, totalMiB: 32768 },
  gpus: [
    { index: 0, utilizationPercent: 0, memory: { usedMiB: 124, totalMiB: 24576 } },
    { index: 1, utilizationPercent: 84, memory: { usedMiB: 11584, totalMiB: 24576 } },
  ],
}
const sleepingGpuUsage = {
  cpuPercent: 4.1, memory: gpuUsage.memory,
  gpus: [1121, 3039].map((usedMiB, index) => ({
    index, utilizationPercent: 0, memory: { usedMiB, totalMiB: 49140 },
  })),
}
assert.equal(classifyGpuHostLoad(sleepingGpuUsage), 'idle')
assert.equal(classifyGpuHostLoad({ ...sleepingGpuUsage, cpuPercent: 70 }), 'cpuBusy')
assert.equal(classifyGpuHostLoad(gpuUsage), 'gpuBusy')
assert.equal(classifyGpuHostLoad({ ...gpuUsage, cpuPercent: 70 }), 'busy')
assert.equal(classifyGpuHostLoad({ ...sleepingGpuUsage, gpus: [
  ...sleepingGpuUsage.gpus, { index: 2, utilizationPercent: 0, memory: { usedMiB: 80, totalMiB: 100 } },
] }), 'gpuBusy')
assert.equal(classifyGpuHostLoad({ ...sleepingGpuUsage, gpus: [] }), null)
assert.equal(classifyGpuHostLoad({ ...gpuUsage, cpuPercent: null }), null)
assert.equal(classifyGpuHostLoad({ ...sleepingGpuUsage, gpus: [
  ...sleepingGpuUsage.gpus, { index: 2, utilizationPercent: 0, memory: null },
] }), null)
let probeResult = gpuUsage
let probeCalls = 0
let gpuPublicKey
const gbBytes = 1024 ** 3
let capacityBytes = gbBytes
let available = 100
let bytesPerToken = gbBytes
let losePurchaseResponse = true
const purchases = new Map()
async function fixtureFetch(url, options) {
  calls.push({ url, method: options.method })
  if (url.endsWith('/gpu/hosts') && (options.headers.authorization === `Bearer ${otherKey}` || url.startsWith('https://other-fixture.example.com/'))) {
    return Response.json([])
  }
  assert.equal(options.headers.authorization, `Bearer ${key}`)
  if (url.endsWith('/auth/me')) {
    if (accountOffline) throw new Error('Offline account fixture')
    return Response.json({ id: 'offline-account', email: 'fixture@example.com', display_name: 'Offline fixture', status: 'ACTIVE', roles: ['RESEARCHER'] })
  }
  if (url.endsWith('/gpu/hosts')) {
    assert.equal(options.method, 'GET')
    if (gpuHostsOffline) throw new Error('Offline GPU list fixture')
    return gpuHostsSupported ? Response.json(gpuRows) : Response.json({}, { status: 404 })
  }
  if (url.endsWith('/workspace') && url.includes('/gpu/hosts/')) {
    assert.equal(options.method, 'PUT')
    const payload = JSON.parse(options.body)
    assert.deepEqual(Object.keys(payload), ['public_key'])
    gpuPublicKey = payload.public_key
    assert.match(gpuPublicKey, /^ssh-ed25519 [A-Za-z0-9+/]{68}$/)
    const blob = Buffer.from(gpuPublicKey.split(' ')[1], 'base64')
    const fingerprint = createHash('sha256').update(blob).digest('base64').replace(/=+$/, '')
    gpuRows[0].workspace = { id: gpuWorkspaceId, status: 'requested', key_fingerprint: `SHA256:${fingerprint}` }
    return Response.json(gpuRows[0].workspace)
  }
  if (url.endsWith('/tokens')) return Response.json({ available_balance: available, frozen_balance: 0, total_balance: available })
  if (url.endsWith('/usage')) {
    return Response.json({
      projects: { next_publish_cost: 1, paid_alive: 0, tier: 1 },
      storage: { used_bytes: 512, capacity_bytes: capacityBytes, available_bytes: capacityBytes - 512, bytes_per_token: bytesPerToken },
    })
  }
  if (url.endsWith('/tokens/storage/purchase')) {
    assert.equal(options.method, 'POST')
    const { gb } = JSON.parse(options.body)
    const intent = options.headers['idempotency-key']
    assert.ok(intent)
    if (purchases.has(intent)) return Response.json(purchases.get(intent))
    const cost = Math.ceil(gb * gbBytes / bytesPerToken)
    if (cost > available) {
      return Response.json({ error: { code: 'INSUFFICIENT_TOKENS', details: { required: cost, available } } }, { status: 402 })
    }
    capacityBytes += gb * gbBytes
    available -= cost
    const receipt = { purchased_gb: gb, capacity_bytes: capacityBytes, cost }
    purchases.set(intent, receipt)
    if (losePurchaseResponse) {
      losePurchaseResponse = false
      throw new Error('Fixture disconnected after the purchase committed')
    }
    return Response.json(receipt)
  }
  if (url.endsWith('/notifications/preferences')) {
    if (!notificationsSupported) return Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })
    if (options.method === 'PATCH') {
      const { account_id, preference, enabled } = JSON.parse(options.body)
      assert.equal(account_id, 'offline-account')
      assert.equal(preference, 'email_research_updates')
      assert.equal(enabled, false)
      emailPreferences[preference] = enabled
    } else assert.equal(options.method, 'GET')
    return Response.json(emailPreferences)
  }
  throw new Error(`Unexpected request: ${url}`)
}
let savePath = null
const saveSuggestions = []
const host = createCodexUiHost({
  home, env: { CONVFUSION_ENV: 'production', CONVFUSION_GPU_SSH_HOME: gpuSshHome },
  fetchImpl: fixtureFetch,
  pickMarkdownSaveFile: async (filename) => {
    saveSuggestions.push(filename)
    return savePath
  },
  probeGpuUsage: async (configPath, alias) => {
    probeCalls += 1
    const config = execFileSync('ssh', ['-T', '-G', '-F', configPath, alias], { encoding: 'utf8' })
    assert.match(config, /^hostname 100\.80\.12\.34$/m)
    assert.match(config, /^port 2333$/m)
    assert.ok(config.split('\n').includes(`hostkeyalias ${alias}`))
    assert.match(await readFile(configPath, 'utf8'), /StrictHostKeyChecking yes/)
    return probeResult
  },
})
try {
  assert.equal(compareVersions('0.6.2-codex.10', '0.6.2-codex.9'), 1)
  assert.equal(compareVersions('0.6.2-codex.1', '0.6.2-codex.2'), -1)
  assert.equal(compareVersions('0.6.2-codex.1', '0.6.2-codex.1'), 0)
  const bootstrap = host.bootstrap(first)
  assert.equal(bootstrap.workspaceRoot, first)
  assert.deepEqual(await readdir(first), [], 'reading a non-research folder must not initialize research')
  const global = await host.open()
  const anotherGlobal = await host.open()
  assert.equal(global.uiScope, 'global')
  assert.equal(global.workspaceRoot, null)
  assert.equal(global.sessionId, null)
  const globalCall = (endpoint, payload = {}, root) => host.dispatchSession(global.uiSession, root, endpoint, payload)
  assert.equal((await globalCall('state')).ok, true, 'settings are usable before choosing a directory')
  assert.equal((await globalCall('account/gpu-hosts')).error.code, 'not-configured')
  // Reset scopes must survive the Codex transport and persistence boundary.
  const custom = async (endpoint, payload) => {
    const result = await globalCall(`customization/${endpoint}`, payload)
    assert.equal(result.ok, true)
    return result.value
  }
  const literature = 'literature-search'
  const experiment = 'experiment-design'
  await custom('save', { skillId: literature, section: 'Purpose', text: 'fixture-purpose' })
  await custom('save', { skillId: literature, section: 'Research Method', text: 'fixture-method' })
  await custom('save', { skillId: experiment, section: 'Purpose', text: 'fixture-other-skill' })
  const skillOf = (state, id) => state.categories.flatMap((c) => c.skills).find((s) => s.skillId === id)
  const sectionReset = await custom('reset', { skillId: literature, section: 'Purpose' })
  assert.equal(skillOf(sectionReset, literature).sections.find((s) => s.section === 'Purpose').overridden, false)
  assert.equal(skillOf(sectionReset, literature).overriddenCount, 1, 'reset section keeps other sections')
  assert.equal(skillOf(sectionReset, experiment).overriddenCount, 1, 'reset section keeps other skills')
  const skillReset = await custom('resetSkill', { skillId: literature })
  assert.equal(skillOf(skillReset, literature).overriddenCount, 0)
  assert.equal(skillOf(skillReset, experiment).overriddenCount, 1, 'reset skill keeps unrelated skills')
  const persisted = JSON.parse(await readFile(join(home, 'skill-customizations.json'), 'utf8'))
  assert.deepEqual(persisted, { [experiment]: { Purpose: 'fixture-other-skill' } })
  const resetHost = createCodexUiHost({ home })
  assert.equal(skillOf((await resetHost.dispatch(undefined, 'state')).value, experiment).overriddenCount, 1, 'reset scope survives restart')
  await resetHost.close()
  await custom('resetSkill', { skillId: experiment })
  await assert.rejects(() => stat(join(home, 'skill-customizations.json')), { code: 'ENOENT' })
  await custom('save', { skillId: experiment, section: 'Purpose', text: 'fixture-export-customization' })
  const exportDir = join(temp, 'exports')
  await mkdir(exportDir)
  const exportFromPage = (payload) => {
    const url = new URL(global.url)
    return fetch(new URL('/rpc', url), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + url.hash.slice(1), 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceRoot: null, endpoint: 'codex/export-methods', payload }),
    }).then((response) => response.json())
  }
  const unchosenPath = join(exportDir, 'ignored.md')
  assert.equal((await exportFromPage({ path: unchosenPath })).value.path, null)
  assert.deepEqual(await readdir(exportDir), [], 'cancel never writes a client-provided path')
  savePath = join(exportDir, '我的研究方法.md')
  const standard = await exportFromPage({ path: unchosenPath })
  assert.equal(standard.value.path, savePath)
  assert.equal(standard.value.skillCount, 57)
  assert.equal(standard.value.full, false)
  const standardText = await readFile(savePath, 'utf8')
  assert.match(standardText, /fixture-export-customization/)
  assert.doesNotMatch(standardText, /^#{1,6} Source Prompts\b/m)
  savePath = join(exportDir, '完整正文.md')
  await writeFile(savePath, 'fixture to replace after the save dialog returns')
  const full = await exportFromPage({ full: true })
  assert.equal(full.value.path, savePath)
  assert.equal(full.value.full, true)
  const fullText = await readFile(savePath, 'utf8')
  assert.match(fullText, /fixture-export-customization/)
  assert.match(fullText, /^#{1,6} Source Prompts\b/m)
  assert.deepEqual(saveSuggestions, ['methods-export.md', 'methods-export.md', 'methods-full-export.md'])
  assert.deepEqual((await readdir(exportDir)).sort(), ['完整正文.md', '我的研究方法.md'].sort())
  assert.equal((await host.dispatchSession('invalid-session', undefined, 'codex/export-methods')).error.code, 'auth')
  savePath = join(home, 'private.md')
  assert.equal((await exportFromPage({})).error.code, 'save-location')
  savePath = join(exportDir, 'wrong.txt')
  assert.equal((await exportFromPage({})).error.code, 'save-location')
  await custom('resetSkill', { skillId: experiment })
  assert.equal((await globalCall('progress/workspace', { sessionId: bootstrap.sessionId })).value.workspace, null, 'unselected global page must not borrow another page workspace')
  for (const root of ['relative/path', join(temp, 'does-not-exist')]) await assert.rejects(() => host.open(root))
  await writeFile(join(temp, 'a-file'), '')
  await assert.rejects(() => host.open(join(temp, 'a-file')))
  const pluginRoot = await realpath(new URL('..', import.meta.url))
  await assert.rejects(() => host.open(pluginRoot))
  await symlink(pluginRoot, join(temp, 'plugin-link'), 'dir')
  await assert.rejects(() => host.open(join(temp, 'plugin-link')))
  assert.equal((await globalCall('codex/select-workspace', { path: first })).ok, false, 'global pages have no manual directory switch')
  assert.equal((await globalCall('codex/workspaces')).ok, false, 'unused directory listing route is removed')
  assert.equal((await host.dispatchSession(anotherGlobal.uiSession, undefined, 'codex/bootstrap')).value.workspaceRoot, null)
  const globalBrowser = new URL(global.url)
  const globalBrowserRpc = (body) => fetch(`${globalBrowser.origin}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${globalBrowser.hash.slice(1)}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal((await (await globalBrowserRpc({ endpoint: 'codex/bootstrap' })).json()).value.workspaceRoot, null)
  const local = await host.dispatch(first, 'work/mine', {})
  assert.equal(local.ok, true)
  assert.deepEqual(await readdir(first), [])
  const state = await host.dispatch(first, 'account/state', {})
  assert.equal(state.ok, true)
  assert.equal(calls.length, 0, 'account state must be available offline')
  const login = await host.dispatch(first, 'account/login', { apiKey: key, serverUrl: 'https://fixture.example.com' })
  assert.deepEqual((await globalCall('account/gpu-hosts')).value, [])
  gpuRows = [{
    id: 'gpu-fixture', name: 'Dual 4090', tailscale_ip: '100.80.12.34', ssh_port: 2222,
    ssh_username: 'research', gpu_model: 'RTX 4090', gpu_count: 2, password: 'never-project',
    tailscale_dns_name: 'fixture.example.ts.net', network_access: 'pending',
  }]
  assert.deepEqual((await globalCall('account/gpu-hosts')).value, [{
    id: 'gpu-fixture', name: 'Dual 4090', tailscaleIp: '100.80.12.34', sshPort: 2222,
    sshUsername: 'research', gpuModel: 'RTX 4090', gpuCount: 2,
    tailscaleDnsName: 'fixture.example.ts.net', networkAccess: 'pending',
  }])
  gpuHostsSupported = false
  assert.equal((await globalCall('account/gpu-hosts')).error.code, 'gpu-hosts-unavailable')
  gpuHostsSupported = true
  const assignedHostId = '79c2bc27-8111-4a42-9f2c-e53f27b6fbfa'
  const workspaceCall = (action, payload = {}) => globalCall(`gpu/${action}`, payload)
  const hostsFixture = [{ ...gpuRows[0], id: assignedHostId, workspace: null }]
  const hostReads = () => calls.filter(({ url }) => url.endsWith('/gpu/hosts')).length
  gpuRows = []
  const beforeColdLoad = hostReads()
  const accountReads = () => calls.filter(({ url }) => url.endsWith('/auth/me')).length
  const accountReadsAfterLogin = accountReads()
  assert.deepEqual(await Promise.all([workspaceCall('workspaces'), workspaceCall('workspaces')]), [
    { ok: true, value: [] }, { ok: true, value: [] },
  ])
  assert.equal(hostReads(), beforeColdLoad + 1, 'concurrent cold loads share one request')
  gpuRows = hostsFixture
  assert.deepEqual((await host.dispatchSession(anotherGlobal.uiSession, undefined, 'gpu/workspaces')).value, [])
  assert.equal(hostReads(), beforeColdLoad + 1, 'reopening the GPU tab reuses even an empty list')
  assert.equal((await workspaceCall('workspaces', { refresh: true })).value[0].id, assignedHostId)
  assert.equal(hostReads(), beforeColdLoad + 2, 'manual refresh fetches the latest list')
  assert.equal((await workspaceCall('workspaces')).value[0].workspaceStatus, 'unrequested')
  assert.equal(accountReads(), accountReadsAfterLogin, 'empty and unrequested workspaces require no identity lookup')
  gpuHostsOffline = true
  const offlineList = await workspaceCall('workspaces', { refresh: true })
  assert.equal(offlineList.refreshFailed, true)
  assert.equal(offlineList.value[0].id, assignedHostId, 'a failed refresh keeps the previous list')
  gpuHostsOffline = false
  const beforeProvision = hostReads()
  assert.equal((await workspaceCall('workspace-request', { hostId: assignedHostId })).ok, true)
  assert.equal((await workspaceCall('workspaces')).value[0].localIdentity, true)
  assert.equal(hostReads(), beforeProvision + 1, 'the provision receipt updates the list without a second inventory read')
  assert.equal(accountReads(), accountReadsAfterLogin, 'the account ID verified at login is reused for provisioning')

  gpuRows[0].workspace.status = 'ready'
  const coldHost = createCodexUiHost({ home, fetchImpl: fixtureFetch, env: { CONVFUSION_ENV: 'production', CONVFUSION_GPU_SSH_HOME: gpuSshHome } })
  const coldList = (payload = {}) => coldHost.dispatch(undefined, 'gpu/workspaces', payload)
  const beforeDefer = hostReads()
  assert.equal((await coldList({ deferIdentity: true })).value[0].localIdentity, null)
  assert.equal(accountReads(), accountReadsAfterLogin, 'cards can arrive before the account request')
  accountOffline = true
  assert.equal((await coldList()).value[0].localIdentity, null, 'account-service failure leaves the authenticated list visible')
  accountOffline = false
  const beforeConfirm = accountReads()
  const [firstIdentity, secondIdentity] = await Promise.all([coldList(), coldList()])
  assert.equal(firstIdentity.value[0].localIdentity, true)
  assert.equal(secondIdentity.value[0].localIdentity, true)
  assert.equal(accountReads(), beforeConfirm + 1, 'simultaneous account checks share one authenticated lookup')
  assert.equal(hostReads(), beforeDefer + 1, 'identity checks reuse the already fetched host data')
  const beforeRejectedAction = hostReads()
  assert.equal((await coldHost.dispatch(undefined, 'gpu/workspace-connection', { hostId: 'not-an-id' })).error.code, 'gpu-host-missing')
  assert.equal(hostReads(), beforeRejectedAction, 'an invalid host ID never starts a network request')
  await coldHost.close()
  gpuRows[0].workspace.status = 'requested'

  const configPath = join(home, 'config.json')
  const savedGpuConfig = await readFile(configPath, 'utf8')
  for (const patch of [{ convfusionProdApiKey: otherKey }, { serverUrl: 'https://other-fixture.example.com' }]) {
    await writeFile(configPath, JSON.stringify({ ...JSON.parse(savedGpuConfig), ...patch }))
    assert.deepEqual((await workspaceCall('workspaces')).value, [], 'lists are scoped to both account and server')
    await writeFile(configPath, savedGpuConfig)
    assert.equal((await workspaceCall('workspaces')).value[0].id, assignedHostId)
  }
  assert.equal((await workspaceCall('workspace-request', { hostId: assignedHostId })).ok, true)
  assert.equal((await workspaceCall('workspaces')).value[0].localIdentity, true)
  assert.equal((await workspaceCall('workspace-connection', { hostId: assignedHostId })).error.code, 'gpu-network-pending')
  assert.equal((await workspaceCall('workspace-usage', { hostId: assignedHostId })).error.code, 'gpu-network-pending')
  assert.equal(probeCalls, 0)
  gpuRows[0].network_access = 'accepted'
  Object.assign(gpuRows[0].workspace, { status: 'ready', ssh_port: 2333, host_public_key: gpuPublicKey })
  assert.deepEqual((await workspaceCall('workspace-usage', { hostId: assignedHostId })).value, gpuUsage)
  assert.deepEqual((await workspaceCall('workspace-activity', { hostId: assignedHostId })).value, { status: 'busy', usage: gpuUsage })
  const sample = await workspaceCall('workspace-activity', { hostId: assignedHostId, remember: true })
  assert.deepEqual(sample.value, { status: 'busy', usage: gpuUsage })
  const listCallsAfterSampling = hostReads()
  const clock = Date.now
  try {
    Date.now = () => sample.checkedAt + GPU_PROBE_TTL_MS - 1
    const recent = await workspaceCall('workspaces', { includeActivity: true })
    assert.deepEqual(recent.recentActivity, { [assignedHostId]: { checkedAt: sample.checkedAt, activity: sample.value } })
    Date.now = () => sample.checkedAt + GPU_PROBE_TTL_MS
    assert.deepEqual((await workspaceCall('workspaces', { includeActivity: true })).recentActivity, {})
    assert.equal(hostReads(), listCallsAfterSampling, 'reading or expiring probe results never refetches the inventory')
  } finally {
    Date.now = clock
  }
  probeResult = null
  assert.deepEqual((await workspaceCall('workspace-activity', { hostId: assignedHostId })).value, { status: 'unknown', usage: null })
  assert.equal((await workspaceCall('workspace-usage', { hostId: assignedHostId })).error.code, 'gpu-usage-unavailable')
  probeResult = { ...sleepingGpuUsage, cpuPercent: 70 }
  assert.deepEqual((await workspaceCall('workspace-activity', { hostId: assignedHostId })).value, { status: 'idle', usage: probeResult })
  assert.ok(!calls.some(({ url }) => url.includes('/gpu/hosts/') && url.endsWith('/activity')),
    'GPU workload status uses the client-side resource sample without a server activity query')
  probeResult = gpuUsage
  const connection = await workspaceCall('workspace-connection', { hostId: assignedHostId })
  assert.equal(connection.ok, true)
  const configuration = await readFile(connection.value.configPath, 'utf8')
  assert.match(configuration, /User research\n/)
  assert.match(configuration, /StrictHostKeyChecking yes\n/)
  assert.equal(connection.value.remoteWorkspace, '/workspace')
  const [ssh, ...sshArgs] = connection.value.sshArgv
  const effectiveConfig = () => execFileSync(ssh, ['-T', '-G', ...sshArgs], { encoding: 'utf8' })
  const ipv4Config = effectiveConfig()
  assert.match(ipv4Config, /^hostname 100\.80\.12\.34$/m)
  assert.match(ipv4Config, /^port 2333$/m)
  assert.ok(ipv4Config.split('\n').includes(`hostkeyalias ${connection.value.alias}`))

  gpuRows[0].tailscale_ip = 'fd7a:115c:a1e0::35'
  const refreshedConnection = await workspaceCall('workspace-connection', { hostId: assignedHostId })
  assert.equal(refreshedConnection.ok, true)
  assert.deepEqual(refreshedConnection.value.sshArgv, connection.value.sshArgv)
  assert.match(effectiveConfig(), /^hostname fd7a:115c:a1e0::35$/m)

  gpuRows[0].tailscale_ip = 'invalid-ip'
  assert.equal((await workspaceCall('workspace-connection', { hostId: assignedHostId })).error.code, 'gpu-workspace-invalid')
  assert.match(effectiveConfig(), /^hostname fd7a:115c:a1e0::35$/m)
  const [keyDirectory] = await readdir(gpuSshHome)
  assert.equal((await stat(join(gpuSshHome, keyDirectory, 'id_ed25519'))).mode & 0o777, 0o600)
  assert.ok(!JSON.stringify(connection).includes(gpuPublicKey))
  assert.equal(login.ok, true)
  assert.ok(!JSON.stringify(login).includes(key), 'account response must not disclose a credential')
  assert.ok((await readFile(join(home, 'config.json'), 'utf8')).includes(key))
  assert.equal((await stat(join(home, 'config.json'))).mode & 0o777, 0o600)
  const purchase = {
    gb: 3, bytesPerToken: gbBytes, intentKey: 'fixture-purchase',
    accountId: 'offline-account', serverUrl: login.value.serverUrl,
  }
  const buyStorage = (overrides = {}) => globalCall('account/storage-purchase', { ...purchase, ...overrides })
  const apiPurchases = () => calls.filter(({ url }) => url.endsWith('/tokens/storage/purchase')).length
  assert.equal((await buyStorage({ gb: 1.5 })).error.code, 'bad-request')
  assert.equal((await buyStorage({ accountId: 'another-account' })).error.code, 'storage-account-changed')
  assert.equal((await buyStorage({ serverUrl: 'https://wrong.example.com' })).error.code, 'storage-account-changed')
  bytesPerToken = gbBytes / 2
  assert.equal((await buyStorage()).error.code, 'storage-price-changed')
  assert.equal(apiPurchases(), 0, 'invalid or stale confirmations must not reach the purchase API')
  bytesPerToken = gbBytes
  assert.equal((await buyStorage({ gb: 101, intentKey: 'fixture-insufficient' })).error.code, 'insufficient-tokens')
  assert.equal((await buyStorage()).error.code, 'storage-purchase-unconfirmed')
  assert.deepEqual((await buyStorage()).value, { purchasedGb: 3, capacityBytes: 4 * gbBytes, cost: 3 })
  assert.equal((await globalCall('account/usage')).value.usage.storage.capacityBytes, 4 * gbBytes)
  assert.equal((await globalCall('account/tokens')).value.tokens.available, 97, 'retry must reuse the purchase key')
  assert.equal(purchases.size, 1)
  console.log('Storage purchase passed: stale account/server/price rejection, insufficient Tokens, lost acknowledgement recovery and refreshed usage/balance (offline fixtures).')

  const preferences = await globalCall('account/email-notifications')
  assert.deepEqual(preferences.value, { email_research_updates: true, email_new_work: false })
  const patch = { accountId: 'offline-account', preference: 'email_research_updates', enabled: false }
  assert.equal((await globalCall('account/email-notifications/save', { ...patch, enabled: 'false' })).ok, false)
  const savedPreferences = await globalCall('account/email-notifications/save', patch)
  assert.deepEqual(savedPreferences.value, { email_research_updates: false, email_new_work: false })
  assert.deepEqual((await globalCall('account/email-notifications')).value, savedPreferences.value)
  notificationsSupported = false
  assert.equal((await globalCall('account/email-notifications')).error.code, 'email-notifications-unavailable')
  notificationsSupported = true
  const retrieval = await host.dispatch(first, 'retrieval/saveKey', { apiKey: 'fixture-openalex-secret' })
  assert.equal(retrieval.ok, true)
  assert.ok(!JSON.stringify(retrieval).includes('fixture-openalex-secret'))
  assert.equal((await host.dispatch(first, 'state')).value.retrieval.configured, true)
  assert.equal((await host.dispatch(first, 'retrieval/clearKey')).value.retrieval.configured, false)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'openalexApiKey', value: 'unused' })).ok, false)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'customizationDir', value: '/outside' })).ok, false)
  assert.equal((await host.dispatch(first, 'codex/continuation')).value.enabled, true)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'autoContinue', value: false })).ok, true)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'autoContinueMaxRounds', value: 5 })).ok, true)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'autoContinueMaxRounds', value: -1 })).ok, false)
  assert.equal((await host.dispatch(first, 'codex/settings', { field: 'autoContinueMaxRounds', value: 1.5 })).ok, false)
  const projectPage = await host.open(first)
  savePath = join(exportDir, '项目窗口导出.md')
  assert.equal((await host.dispatchSession(projectPage.uiSession, first, 'codex/export-methods')).value.path, savePath)
  const projectExport = host.exportMethods(first)
  assert.equal(projectExport.skillCount, 57)
  assert.equal(projectExport.path, join(first, 'workspace', 'research', 'methods-export.md'))
  const recreated = createCodexUiHost({ home })
  assert.equal(recreated.getConfig().convfusionProdApiKey, key, 'account survives restart')
  assert.equal(recreated.getConfig().autoContinue, false)
  assert.equal(recreated.getConfig().autoContinueMaxRounds, 5)
  const resumed = await recreated.dispatchSession(global.uiSession, undefined, 'codex/bootstrap')
  assert.equal(resumed.ok, true, 'a replacement host must accept the existing page capability')
  assert.equal(resumed.value.workspaceRoot, null, 'replacement retains global scope')
  assert.equal(resumed.value.uiScope, 'global')
  assert.equal(resumed.value.uiSession, global.uiSession)
  assert.equal((await recreated.dispatchSession(anotherGlobal.uiSession, undefined, 'codex/bootstrap')).value.workspaceRoot, null, 'unselected pages remain independent after host replacement')
  assert.equal((await recreated.dispatchSession(global.uiSession, first, 'state')).ok, false, 'replacement must still reject an incorrect directory')
  assert.equal((await recreated.dispatchSession(global.uiSession, undefined, 'codex/select-workspace', { path: first })).ok, false)
  assert.equal((await host.dispatchSession(global.uiSession, undefined, 'codex/bootstrap')).value.workspaceRoot, null)
  const isolated = createCodexUiHost({ home: join(temp, 'other-home') })
  assert.equal((await isolated.dispatchSession(global.uiSession, undefined, 'state')).error.code, 'auth', 'capabilities do not cross private adapter homes')
  const sessionFiles = await readdir(join(home, 'ui-sessions'))
  assert.equal((await stat(join(home, 'ui-sessions'))).mode & 0o777, 0o700)
  for (const file of sessionFiles) {
    const saved = join(home, 'ui-sessions', file)
    assert.equal((await stat(saved)).mode & 0o777, 0o600)
    assert.ok(!file.includes(global.uiSession))
    assert.ok(!(await readFile(saved, 'utf8')).includes(global.uiSession), 'do not persist bearer tokens')
  }
  const digest = createHash('sha256').update(global.uiSession).digest('hex')
  assert.equal((await recreated.dispatchSession(digest, undefined, 'state')).error.code, 'auth', 'a stored capability digest cannot be used as a bearer token')
  const corrupt = await host.open()
  const corruptPath = join(home, 'ui-sessions', `${createHash('sha256').update(corrupt.uiSession).digest('hex')}.json`)
  await writeFile(corruptPath, '{')
  assert.equal((await host.dispatchSession(corrupt.uiSession, undefined, 'state')).error.code, 'auth', 'unreadable session state fails closed without an in-memory fallback')
  const opened = await host.open(first)
  const openedSecond = await host.open(second)
  assert.equal(opened.uiScope, 'workspace')
  assert.equal((await recreated.dispatchSession(opened.uiSession, first, 'codex/bootstrap')).value.uiScope, 'workspace')
  assert.equal((await recreated.dispatchSession(opened.uiSession, first, 'codex/select-workspace', { path: second })).ok, false, 'replacement cannot broaden a task-bound capability')
  assert.equal((await host.dispatchSession(opened.uiSession, first, 'codex/select-workspace', { path: second })).ok, false, 'task-bound page cannot switch directories')
  assert.equal((await host.dispatchSession('invalid-session', undefined, 'state')).ok, false)
  const url = new URL(opened.url)
  const base = url.origin
  const auth = { Authorization: `Bearer ${url.hash.slice(1)}`, 'Content-Type': 'application/json' }
  const rpc = (body, headers = {}) => fetch(`${base}/rpc`, { method: 'POST', headers: { ...auth, ...headers }, body: JSON.stringify(body) })
  assert.equal((await fetch(base)).status, 200)
  assert.ok((await (await fetch(base)).text()).includes('<title>ConvFusion</title>'))
  assert.equal((await fetch(`${base}/rpc`, { method: 'POST', body: '{}' })).status, 403)
  assert.equal((await rpc({ endpoint: 'codex/bootstrap' }, { Origin: 'https://untrusted.example' })).status, 403)
  assert.equal((await rpc({ endpoint: 'codex/bootstrap', workspaceRoot: second })).status, 403, 'a page capability cannot change its task root')
  const own = await (await rpc({ endpoint: 'codex/bootstrap' })).json()
  assert.equal(own.value.workspaceRoot, first, 'a second page must not switch the first page to another task')
  assert.notEqual(opened.url, openedSecond.url)
  const settings = await (await rpc({ endpoint: 'state' })).json()
  assert.equal(settings.ok, true)
  assert.ok(!JSON.stringify(settings).includes(key))
  assert.equal((await host.dispatch(first, 'account/logout', {})).ok, true)
  assert.equal(host.getConfig().convfusionProdApiKey, '')
  await verifyResearchSwap(temp)
  console.log('Codex workbench transport passed: host replacement, private capabilities, credentials, task isolation, shared retrieval RPC, research swaps, identity-keyed publication records, workspace write headers and server/local list merging. Network responses were offline fixtures.')
} finally {
  await host.close()
  await rm(temp, { recursive: true, force: true })
}

async function verifyResearchSwap(temp) {
  const home = join(temp, 'swap-home')
  const root = join(temp, 'swap-task')
  const live = join(root, 'workspace')
  const stashA = join(root, 'research-a')
  const stashB = join(root, 'research-b')
  const stashC = join(root, 'research-c')
  await mkdir(live, { recursive: true })
  await mkdir(stashB)
  await mkdir(stashC)
  for (const [dir, title, date] of [[live, 'Research A', '2026-01-01'], [stashB, 'Research B', '2026-01-01'], [stashC, 'Research C', '2026-02-01']]) {
    await writeFile(join(dir, 'project.md'), `---\ncreated_at: ${date}\ntopic: ${title}\n---\n\n# ${title}\n`)
    await writeFile(join(dir, 'research-state.md'), `# ${title}\n\n- Version: v1\n`)
  }
  const projects = new Map()
  const creations = new Map()
  const catalogues = new Map()
  const writes = []
  let failPublish = false
  let listAvailable = true
  const swapHost = createCodexUiHost({ home, env: { CONVFUSION_ENV: 'production', CONVFUSION_ENV_FILE: '-' }, fetchImpl: async (url, init) => {
    const path = new URL(url).pathname.replace('/api/v1', '')
    const method = init?.method ?? 'GET'
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
    if (path === '/auth/me') return json({ id: 'swap-owner', email: 'swap@example.com', status: 'ACTIVE', roles: ['RESEARCHER'] })
    if (path === '/tokens') return json({ available_balance: 100, frozen_balance: 0, total_balance: 100 })
    if (path === '/usage' || path === '/mentorship/price-guide') return json({}, 404)
    if (path === '/projects' && method === 'GET') {
      if (!listAvailable) throw new Error('offline fixture')
      return json([...projects.values()])
    }
    if (path === '/projects' && method === 'POST') {
      const { creation_id, workspace_id, title } = JSON.parse(init.body)
      assert.ok(creation_id, 'Codex publishes through the background upload API')
      if (creations.has(creation_id)) return json(creations.get(creation_id), 201)
      const n = projects.size + 1
      const project = { id: `project-${n}`, workspace_id: workspace_id ?? `ws_${String(n).repeat(32)}`, title, direction: 'SEEK_MENTOR', visibility: 'PRIVATE', status: 'ACTIVE', updated_at: '2026-10-20' }
      projects.set(project.id, project)
      creations.set(creation_id, project)
      return json(project, 201)
    }
    const [, id, action] = /^\/projects\/([^/]+)(?:\/(.*))?$/.exec(path) ?? []
    const project = projects.get(id)
    assert.ok(project, `unexpected fixture request ${method} ${path}`)
    if (!action && method === 'GET') return json(project)
    if (!action && method === 'PUT') return json(project)
    if (action === 'files' && method === 'GET') {
      return json({ workspace_id: project.workspace_id, items: catalogues.get(id) ?? [] })
    }
    if (method === 'POST') {
      assert.equal(init.headers['X-Workspace-Id'] ?? init.headers['x-workspace-id'], project.workspace_id, `${action} must carry the current research identity`)
      writes.push({ id, action })
    }
    if (action === 'state' && method === 'GET') return json({ version: project.version ?? 0 })
    if (action === 'uploads' && method === 'POST') {
      const body = JSON.parse(init.body)
      assert.equal(body.files.length, 2)
      catalogues.set(id, body.files.map((file, index) => ({
        id: `file-${index}`, relative_path: file.path, sha256: file.sha256, size: file.size,
      })))
      project.version = (project.version ?? 0) + 1
      return json({ id: body.id, status: 'completed', needed: [], received: [], receipt: {
        version: project.version, content_hash: 'sha256:fixture', uploaded: 2, uploaded_bytes: 32, skipped_existing: 0,
      } })
    }
    if (action === 'publish') {
      if (failPublish) { failPublish = false; return json({}, 500) }
      project.visibility = 'PUBLISHED'
      return json({ project_id: id, visibility: 'PUBLISHED', charged_tokens: 1 })
    }
    throw new Error(`unexpected fixture request ${method} ${path}`)
  } })
  const call = (endpoint, payload = {}) => swapHost.dispatch(root, endpoint, payload)
  const mine = async () => { const result = await call('work/mine'); assert.equal(result.ok, true); return result.value.items }
  const plan = async (id) => {
    const response = await call('work/uploadPlan', { id })
    assert.equal(response.ok, true, JSON.stringify(response))
    return response.value
  }
  let intent = 0
  const publish = async (id, data, publishAsNew = false) => {
    const task = { kind: 'publish', id, intent: `swap-${++intent}` }
    const payload = { ...task, publicationTarget: data.publicationTarget, publishAsNew }
    assert.equal((await call('upload/start', payload)).ok, true)
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await call('upload/status', task)
      if (response.value?.result) return response.value.result
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    throw new Error('publication did not finish')
  }
  try {
    assert.equal((await call('account/login', { apiKey: 'cf_live_swap_fixture', serverUrl: 'https://fixture.example.com' })).ok, true)
    const rowA = (await mine()).find((item) => !item.detached)
    const publishedA = await publish(rowA.id, await plan(rowA.id)); assert.equal(publishedA.ok, true, JSON.stringify(publishedA))
    const publishedPath = join(home, 'published.json')
    const stored = JSON.parse(await readFile(publishedPath, 'utf8'))
    assert.ok(Object.keys(stored).some((key) => key.includes('ws_11111111111111111111111111111111')), 'adapter must wire identity-keyed file storage')
    const markerPath = join(live, '.convfusion', 'work.json')
    const marker = await readFile(markerPath, 'utf8')
    const copiedMarker = JSON.parse(marker)
    delete copiedMarker.root_fingerprint
    await writeFile(markerPath, JSON.stringify(copiedMarker))
    assert.equal((await mine()).find((item) => !item.detached).workId, projects.get('project-1').workspace_id,
      'a registry entry for this directory can verify a marker without a fingerprint')
    await rm(markerPath)
    assert.equal((await mine()).find((item) => !item.detached).workId, projects.get('project-1').workspace_id, 'the on-disk registry can recover a missing marker in the same directory')
    const oldPlan = await plan(rowA.id)
    assert.equal(oldPlan.canPublishAsNew, true)
    await rename(live, stashA); await rename(stashB, live)
    const afterSwap = await mine()
    const rowB = afterSwap.find((item) => !item.detached)
    assert.equal(rowB.workId, null)
    assert.deepEqual(rowB.published, [])
    assert.ok(afterSwap.some((item) => item.detached && item.published.some((record) => record.projectId === 'project-1')))
    assert.equal((await publish(rowB.id, oldPlan)).error.code, 'publication-target-changed')
    assert.equal(projects.size, 1)
    assert.equal(writes.length, 2)
    const publishedB = await publish(rowB.id, await plan(rowB.id)); assert.equal(publishedB.ok, true, JSON.stringify(publishedB))
    assert.equal(projects.size, 2, 'new research must create a different server project')
    assert.notEqual(projects.get('project-1').workspace_id, projects.get('project-2').workspace_id, 'equal created_at values must not share an identity')
    assert.ok(writes.some((write) => write.id === 'project-2' && write.action === 'uploads'))
    await mkdir(join(stashC, '.convfusion'))
    await writeFile(join(stashC, '.convfusion', 'work.json'), JSON.stringify(copiedMarker))
    await rename(live, stashB); await rename(stashC, live)
    const savedWithB = await readFile(publishedPath, 'utf8')
    await writeFile(publishedPath, '{}\n')
    const rowsWithEmptyCache = await mine()
    const rowC = rowsWithEmptyCache.find((item) => !item.detached)
    assert.equal(rowC.workId, null)
    assert.deepEqual(rowC.published, [])
    assert.ok(rowsWithEmptyCache.some((item) => item.detached && item.published.some((record) => record.projectId === 'project-1')))
    const conflictPlan = await plan(rowC.id)
    assert.equal(conflictPlan.identityConflict, true)
    assert.equal((await publish(rowC.id, conflictPlan)).error.code, 'work-identity-conflict')
    assert.equal(writes.length, 4, 'conflicting marker must not write to the original project')
    await writeFile(publishedPath, savedWithB)
    failPublish = true
    assert.equal((await publish(rowC.id, conflictPlan, true)).ok, false)
    const publishedC = await publish(rowC.id, conflictPlan, true)
    assert.equal(publishedC.ok, true, JSON.stringify(publishedC))
    assert.equal(projects.size, 3, 'retry after failed publication must reuse the new project')
    assert.equal(projects.get('project-3').workspace_id, 'ws_33333333333333333333333333333333')
    await writeFile(join(stashA, '.convfusion', 'work.json'), marker)
    await rename(live, stashC); await rename(stashA, live)
    const restored = await mine()
    assert.equal(restored.find((item) => !item.detached).workId, 'ws_11111111111111111111111111111111')
    assert.equal(restored.filter((item) => item.published.some((record) => record.projectId === 'project-1')).length, 1)

    const registryPath = join(home, 'work-identities.json')
    const resetToLegacy = async () => {
      await writeFile(publishedPath, '{}\n')
      await writeFile(markerPath, JSON.stringify(copiedMarker))
      await writeFile(registryPath, JSON.stringify({ [live]: {
        workspaceId: copiedMarker.workspace_id, role: 'owner',
      } }))
    }
    await resetToLegacy()
    listAvailable = false
    const offline = (await mine()).find((item) => !item.detached)
    assert.equal(offline.workId, null)
    assert.deepEqual(JSON.parse(await readFile(markerPath, 'utf8')), copiedMarker)
    listAvailable = true
    const recovered = await mine()
    assert.equal(recovered.find((item) => !item.detached).workId, copiedMarker.workspace_id)
    assert.equal(recovered.filter((item) => item.published.some((record) => record.projectId === 'project-1')).length, 1)
    assert.equal(JSON.parse(await readFile(markerPath, 'utf8')).root_fingerprint, '2026-01-01')
    assert.ok(JSON.parse(await readFile(registryPath, 'utf8'))[live].directoryIdentity)
    assert.equal(Object.values(JSON.parse(await readFile(publishedPath, 'utf8')))[0].projectId, 'project-1')
    await resetToLegacy()
    const recoveredPlan = await plan(rowA.id)
    assert.equal(recoveredPlan.identityConflict, false)
    assert.equal(recoveredPlan.unchangedCount, 2)
    await resetToLegacy()
    const recoveredUpdate = await publish(rowA.id, recoveredPlan)
    assert.equal(recoveredUpdate.ok, true, JSON.stringify(recoveredUpdate))
    assert.equal(recoveredUpdate.value.published.projectId, 'project-1')
    assert.equal(projects.size, 3, 'recovering an old publication must not create another project')

    await writeFile(join(live, 'project.md'), '---\ncreated_at: 2026-01-01\ntopic: Renamed Research A\n---\n')
    const updated = await publish(rowA.id, await plan(rowA.id))
    assert.equal(updated.ok, true, JSON.stringify(updated))
    assert.equal(updated.value.published.projectId, 'project-1')
    assert.equal(updated.value.published.version, 3)
    listAvailable = false
    assert.equal((await mine()).find((item) => !item.detached).published[0].projectId, 'project-1', 'local records remain usable when server listing fails')
    listAvailable = true
    await rename(live, stashA)
    await mkdir(live)
    await writeFile(join(live, 'project.md'), '---\ntopic: Research without created_at\n---\n')
    await writeFile(join(live, 'research-state.md'), '# Research without created_at\n\n- Version: v1\n')
    const undated = (await mine()).find((item) => !item.detached)
    const firstUndated = await publish(undated.id, await plan(undated.id))
    assert.equal(firstUndated.ok, true, JSON.stringify(firstUndated))
    await rm(markerPath)
    const updatedUndated = await publish(undated.id, await plan(undated.id))
    assert.equal(updatedUndated.ok, true, JSON.stringify(updatedUndated))
    assert.equal(updatedUndated.value.published.projectId, firstUndated.value.published.projectId,
      'a verified directory can reuse its project even without a marker or created_at')
  } finally { await swapHost.close() }
}
