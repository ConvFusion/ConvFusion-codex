
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { hasProjectDefinition, loadProjectFile } from './project.js'
import { researchWorkspaceOf } from './workspace.js'
import { judgeWorkspace, readLocalIdentity, type WorkIdentityStore, type WorkspaceStatus } from './work-identity.js'
import type { SyncNoteStore } from './sync-note.js'

const SYNC_ARG_RE = /^(?:sync|同步)(?:[\s,:：]|$)/i

export function isSyncArg(arg: string): boolean {
  return SYNC_ARG_RE.test(arg.trim())
}

export function zipRefOf(arg: string): string {
  return arg.trim().replace(SYNC_ARG_RE, '').trim()
}

export function normalizeZipRef(ref: string, sessionWorkspace: string): string {
  let s = ref.trim()
  if (s.startsWith('@"') && s.endsWith('"') && s.length > 2) s = s.slice(2, -1)
  else if (s.startsWith('@')) s = s.slice(1)
  if (s.length >= 2 && /^['"]/.test(s) && /['"]$/.test(s)) s = s.slice(1, -1)
  s = s.trim()
  return isAbsolute(s) ? resolve(s) : resolve(sessionWorkspace, s)
}

export interface ZipRefResolution {
  ok: boolean
  path: string
  error?: string
  candidates: string[]
}

export function resolveZipReference(ref: string, sessionWorkspace: string): ZipRefResolution {
  const path = normalizeZipRef(ref, sessionWorkspace)
  if (!ref.trim()) {
    return { ok: false, path, error: '没有给出压缩包', candidates: [] }
  }
  if (existsSync(path)) {
    try {
      if (!statSync(path).isFile()) {
        return { ok: false, path, error: `${path} 不是文件`, candidates: [] }
      }
    } catch {
    }
    return { ok: true, path, candidates: [] }
  }
  return { ok: false, path, error: `找不到这个文件：${path}`, candidates: siblingCandidates(path) }
}

export function siblingCandidates(path: string): string[] {
  const dir = dirname(path)
  const base = basename(path).replace(/\.zip$/i, '')
  try {
    return readdirSync(dir)
      .filter((name) => new RegExp(`^${escapeRe(base)}(?:-\\d+)?\\.zip$`, 'i').test(name))
      .filter((name) => name !== basename(path))
      .sort()
      .map((name) => join(dir, name))
  } catch {
    return []
  }
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04])

export interface ZipInspection {
  ok: boolean
  bytes: number
  error?: string
  notice?: string
}

export function inspectZip(path: string): ZipInspection {
  let bytes = 0
  try {
    bytes = statSync(path).size
  } catch {
    return { ok: false, bytes: 0, error: `读不到这个文件：${path}` }
  }
  if (bytes === 0) return { ok: false, bytes, error: `${basename(path)} 是空文件` }
  let head: Buffer
  try {
    head = readHead(path, ZIP_MAGIC.length)
  } catch {
    return { ok: false, bytes, error: `读不到 ${basename(path)} 的开头` }
  }
  if (!head.equals(ZIP_MAGIC)) {
    return {
      ok: false,
      bytes,
      error: `${basename(path)} 不是 ZIP 文件（开头不是 PK\\x03\\x04）—— 可能还没下完，或者选错了文件`,
    }
  }
  const part = newestPart(dirname(path))
  const notice = part ? `${basename(path)} 旁边还有没写完的下载片段 ${basename(part)}，确认这次下载已完成` : undefined
  return notice ? { ok: true, bytes, notice } : { ok: true, bytes }
}

function readHead(path: string, length: number): Buffer {
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    readSync(fd, buf, 0, length, 0)
    return buf
  } finally {
    closeSync(fd)
  }
}

function newestPart(dir: string): string | null {
  try {
    const parts = readdirSync(dir)
      .filter((name) => name.startsWith('.convfusion-') && name.endsWith('.part'))
      .map((name) => join(dir, name))
    if (parts.length === 0) return null
    return parts.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null
  } catch {
    return null
  }
}


export type SyncStatus = 'new' | 'same' | 'other' | 'unknown' | 'unverifiable'

export interface SyncFacts {
  zip: string
  bytes: number
  zipOk: boolean
  zipError?: string
  workspace: string
  researchRoot: string
  status: SyncStatus
  localWorkspaceId: string | null
  localConflict: boolean
  localTopic: string | null
  remoteWorkspaceId: string | null
  projectId: string | null
  projectTitle: string | null
  serverUrl: string | null
  notice?: string
}

export function syncStatusOf(raw: WorkspaceStatus): SyncStatus {
  return raw === 'missing' ? 'new' : raw
}

export interface CollectSyncFactsInput {
  zip: string
  sessionWorkspace: string
  researchRoot: string
  noteStore?: Pick<SyncNoteStore, 'get'> | undefined
  identityStore?: Pick<WorkIdentityStore, 'get'> | undefined
}

export function collectSyncFacts(input: CollectSyncFactsInput): SyncFacts {
  const root = input.researchRoot
  const note = input.noteStore?.get(input.zip)
  const local = readLocalIdentity(root, input.identityStore)
  const hasResearch = hasProjectDefinition(root) || existsSync(join(root, 'research-state.md'))
  const status = syncStatusOf(
    judgeWorkspace({
      exists: existsSync(root),
      hasResearch,
      localWorkspaceId: local.workspaceId,
      remoteWorkspaceId: note?.remoteWorkspaceId ?? null,
    }),
  )
  const project = loadProjectFile(root)
  const inspected = inspectZip(input.zip)
  return {
    zip: input.zip,
    bytes: inspected.bytes,
    zipOk: inspected.ok,
    ...(inspected.error ? { zipError: inspected.error } : {}),
    workspace: input.sessionWorkspace,
    researchRoot: root,
    status,
    localWorkspaceId: local.workspaceId,
    localConflict: local.conflict,
    localTopic: project?.topic ?? null,
    remoteWorkspaceId: note?.remoteWorkspaceId ?? null,
    projectId: note?.projectId ?? null,
    projectTitle: note?.projectTitle ?? null,
    serverUrl: note?.serverUrl ?? null,
    ...(inspected.notice ? { notice: inspected.notice } : {}),
  }
}

export function syncStatusText(status: SyncStatus): string {
  switch (status) {
    case 'new':
      return '本工作区里还没有研究根 → 解压成新的研究根'
    case 'same':
      return '本工作区里已经是同一项研究 → 就地融合（不是覆盖）'
    case 'other':
      return '本工作区里是另一项研究 → 先整体备份现有研究根，再解压成新的'
    case 'unknown':
      return '有研究但读不到它的标识 → 先盘查、给判断、等确认'
    default:
      return '拿不到服务器标识 → 先盘查、给判断、等确认'
  }
}

export function buildSyncText(facts: SyncFacts, rootPrefix: string): string {
  const mb = (facts.bytes / 1024 / 1024).toFixed(1)
  const lines: string[] = [
    `同步一份下载下来的研究工作区快照：\`${facts.zip}\``,
    '',
    '请**先加载 `sync` 技能**，按它的流程执行 —— 第 1 步只读盘查并报告，**停下等我确认**，',
    '确认后才动文件。',
    '',
    '本次参数（缺的以你现场看到的为准）：',
    '',
    `- 压缩包：\`${facts.zip}\`（已校验：完整 ZIP，${mb} MB）`,
    `- 本工作区：\`${facts.workspace}\``,
    `- 研究根：\`${facts.researchRoot}\`（相对会话工作区是 \`${rootPrefix || '.'}\`）`,
    `- 现场判定：**${facts.status}** —— ${syncStatusText(facts.status)}`,
  ]
  if (facts.localTopic) lines.push(`- 本机研究的主题：${facts.localTopic}`)
  if (facts.localWorkspaceId) {
    lines.push(
      `- 本机标识：\`${join(facts.researchRoot, '.convfusion', 'work.json')}\` → \`${facts.localWorkspaceId}\``,
    )
  } else {
    lines.push('- 本机标识：读不到（没有 `.convfusion/work.json`）')
  }
  if (facts.localConflict) lines.push('- ⚠️ 本机标识**自相矛盾**（标记与注册表不一致）—— 以盘查结果为准')
  if (facts.projectTitle) lines.push(`- 项目：${facts.projectTitle}`)
  if (facts.remoteWorkspaceId) {
    const extra = [
      facts.projectId ? `项目 \`${facts.projectId}\`` : '',
      facts.serverUrl ? `服务器 \`${facts.serverUrl}\`` : '',
    ].filter(Boolean)
    lines.push(`- 服务器标识：\`${facts.remoteWorkspaceId}\`${extra.length ? `（${extra.join('，')}）` : ''}`)
  } else {
    lines.push('- 服务器标识：这次下载**没有记录**（插件没写过便签）—— 不要凭它下结论')
  }
  if (facts.notice) lines.push(`- ⚠️ ${facts.notice}`)
  lines.push(
    '',
    `备份目录名由你取（前缀固定 \`workspace_\`，接研究缩写与日期，同名加 \`-2\`），` +
      '并在报告里给出最终名字 —— 规则见技能。',
  )
  return lines.join('\n')
}

export function syncReceipt(facts: SyncFacts): string {
  const mb = (facts.bytes / 1024 / 1024).toFixed(1)
  return [
    `已把同步任务交给 Agent（判定：${facts.status}）`,
    `- 快照：\`${basename(facts.zip)}\`（${mb} MB）`,
    `- 目标：\`${facts.researchRoot}\``,
    `- ${syncStatusText(facts.status)}`,
    '',
    '第 1 步只读盘查，报告完会**停下等你确认**再动文件。',
  ].join('\n')
}
