import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fetchGpuActivity, requestGpuWorkspace, type ServerRequestOptions } from '../server-client.js'
import type { AssignedGpuHost, GpuWorkspaceSummary } from '../client/gpu-host-types.js'
import { probeGpuUsage } from './gpu-usage.js'
import { stateKey, withPrivateLock } from './storage.js'

type Action = 'request' | 'connection' | 'activity' | 'usage'
type AccessOptions = ServerRequestOptions & {
  probeUsage?: typeof probeGpuUsage
  loadHosts: () => Promise<AssignedGpuHost[]>
  resolveAccountId: () => Promise<string>
}
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const ed25519 = /^ssh-ed25519 [A-Za-z0-9+/]{68}$/

export function summarizeGpuWorkspaces(hosts: AssignedGpuHost[], base: string, env: NodeJS.ProcessEnv, accountId?: string): GpuWorkspaceSummary[] {
  const identity = accountId && hosts.some((host) => host.workspace)
    ? readIdentity(identityDirectory(env, base, accountId)) : null
  return hosts.map(({ workspace, ...host }) => ({
    ...host,
    workspaceStatus: workspace === undefined ? 'unsupported' : workspace?.status ?? 'unrequested',
    localIdentity: workspace && !accountId ? null : Boolean(workspace && identity?.fingerprint === workspace.keyFingerprint),
  }))
}

export async function gpuWorkspaceAccess(
  base: string, apiKey: string, env: NodeJS.ProcessEnv, options: AccessOptions, action: Action, hostId?: string,
) {
  const failure = (code: string, message: string) => ({ ok: false as const, error: { code, message } })
  if (typeof hostId !== 'string' || !uuid.test(hostId)) return failure('gpu-host-missing', '当前账号没有这台 GPU 主机。')
  const hosts = await options.loadHosts()
  const host = hosts.find((item) => item.id === hostId)
  if (!host) return failure('gpu-host-missing', '当前账号没有这台 GPU 主机。')
  if (host.workspace === undefined) return failure('gpu-workspace-unsupported', '当前服务端暂不支持 Docker 实验环境。')
  const workspace = host.workspace
  const loadIdentity = async () => {
    const accountId = await options.resolveAccountId()
    const directory = identityDirectory(env, base, accountId)
    return { directory, identity: readIdentity(directory) }
  }
  if (action === 'request') {
    const { directory, identity } = await loadIdentity()
    if (workspace) {
      if (identity?.fingerprint !== workspace.keyFingerprint) {
        return failure('gpu-key-mismatch', '当前设备没有这套实验环境已登记的密钥。')
      }
      return { ok: true as const, value: { requested: true }, inventory: hosts }
    }
    const key = ensureIdentity(directory)
    const requested = await requestGpuWorkspace(base, apiKey, host.id, key.publicKey, options)
    const inventory = requested ? hosts.map((item) => item.id === host.id ? { ...item, workspace: requested } : item) : undefined
    return { ok: true as const, value: { requested: true }, inventory }
  }
  if (host.networkAccess !== 'existing' && host.networkAccess !== 'accepted') {
    return failure('gpu-network-pending', '请先完成 Tailscale 设备共享。')
  }
  if (workspace?.status !== 'ready' || !workspace.sshPort || !workspace.hostPublicKey) {
    return failure('gpu-workspace-pending', 'Docker 实验环境尚未开通。')
  }
  const { directory, identity } = await loadIdentity()
  if (identity?.fingerprint !== workspace.keyFingerprint) {
    return failure('gpu-key-mismatch', '当前设备没有这套实验环境已登记的密钥。')
  }
  const activity = action === 'activity' ? fetchGpuActivity(base, apiKey, host.id, { ...options, timeoutMs: 10_000 }) : null
  const address = host.tailscaleIp
  const port = workspace.sshPort
  if (!uuid.test(workspace.id) || !ed25519.test(workspace.hostPublicKey) || !Number.isInteger(port) || port < 1024 || port > 65535
      || !isIP(address)) {
    if (activity) return { ok: true as const, value: { status: await activity, usage: null } }
    return failure('gpu-workspace-invalid', 'Docker 实验环境的 SSH 信息无效。')
  }
  const alias = `convfusion-gpu-${workspace.id}`
  const connection = join(directory, 'workspaces', workspace.id)
  const configPath = join(connection, 'ssh-config')
  const knownHosts = join(connection, 'known_hosts')
  const privateKey = join(directory, 'id_ed25519')
  try {
    withPrivateLock(configPath, () => {
      writeFileSync(knownHosts, `${alias} ${workspace.hostPublicKey}\n`, { mode: 0o600 })
      writeFileSync(configPath, [
        `Host ${alias}`, `  HostName ${address}`, `  Port ${port}`, '  User research',
        `  IdentityFile ${sshPath(privateKey)}`, '  IdentitiesOnly yes', '  IdentityAgent none',
        `  UserKnownHostsFile ${sshPath(knownHosts)}`, '  GlobalKnownHostsFile none', `  HostKeyAlias ${alias}`,
        '  StrictHostKeyChecking yes', '  HostKeyAlgorithms ssh-ed25519', '  UpdateHostKeys no',
        '  BatchMode yes', '  PasswordAuthentication no', '  KbdInteractiveAuthentication no', '  ConnectTimeout 10', '',
      ].join('\n'), { mode: 0o600 })
    })
  } catch (error) {
    if (activity) return { ok: true as const, value: { status: await activity, usage: null } }
    throw error
  }
  const probeUsage = options.probeUsage ?? probeGpuUsage
  if (activity) {
    const [status, usage] = await Promise.all([activity, probeUsage(configPath, alias)])
    return { ok: true as const, value: { status, usage } }
  }
  if (action === 'usage') {
    const usage = await probeUsage(configPath, alias)
    return usage ? { ok: true as const, value: usage }
      : failure('gpu-usage-unavailable', '无法读取资源用量，请检查 Tailscale 连接后重试。')
  }
  const quotedPath = process.platform === 'win32'
    ? `'${configPath.replaceAll("'", "''")}'`
    : `'${configPath.replaceAll("'", "'\\''")}'`
  return { ok: true as const, value: {
    hostId: host.id, hostName: host.name, alias, configPath, remoteWorkspace: '/workspace',
    sshArgv: ['ssh', '-F', configPath, alias] as const,
    command: `ssh -F ${quotedPath} ${alias}`,
  } }
}

// Shared by Codex and future DSH clients. Account/API-key rotation must not change the path.
function identityDirectory(env: NodeJS.ProcessEnv, base: string, accountId: string): string {
  const root = resolve(env.CONVFUSION_GPU_SSH_HOME || join(homedir(), '.convfusion', 'gpu-ssh'))
  const server = new URL(base).href.replace(/\/+$/, '')
  return join(root, stateKey(JSON.stringify([server, accountId])))
}

function readIdentity(directory: string) {
  const path = join(directory, 'id_ed25519')
  if (!existsSync(path) || !existsSync(`${path}.pub`)) return null
  const file = lstatSync(path)
  if (!lstatSync(directory).isDirectory() || !file.isFile() || !lstatSync(`${path}.pub`).isFile()
      || (process.platform !== 'win32' && (file.mode & 0o077) !== 0)) return null
  const publicKey = readFileSync(`${path}.pub`, 'utf8').trim().split(/\s+/).slice(0, 2).join(' ')
  if (!ed25519.test(publicKey)) return null
  const fingerprint = createHash('sha256').update(Buffer.from(publicKey.split(' ')[1], 'base64')).digest('base64').replace(/=+$/, '')
  return { publicKey, fingerprint: `SHA256:${fingerprint}` }
}

function ensureIdentity(directory: string) {
  return withPrivateLock(directory, () => {
    const existing = readIdentity(directory)
    if (existing) return existing
    if (existsSync(directory)) throw new Error('现有 ConvFusion SSH 密钥不完整或权限不正确。')
    const temp = mkdtempSync(join(dirname(directory), 'gpu-key-'))
    try {
      const generated = spawnSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'ConvFusion GPU workspace', '-f', join(temp, 'id_ed25519')], {
        stdio: 'ignore', timeout: 5000, windowsHide: true,
      })
      const key = generated.status === 0 ? readIdentity(temp) : null
      if (!key) throw new Error('无法创建 GPU SSH 密钥，请确认系统已安装 OpenSSH。')
      renameSync(temp, directory)
      return key
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
}

function sshPath(path: string): string {
  if (/[\r\n]/.test(path)) throw new Error('SSH file path contains a line break.')
  return `"${path.replaceAll('\\', '/').replaceAll('"', '\\"').replaceAll('%', '%%')}"`
}
