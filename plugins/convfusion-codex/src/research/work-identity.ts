
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const WORK_META_DIR = '.convfusion'

export const WORK_MARKER_REL = `${WORK_META_DIR}/work.json`

export interface WorkIdentity {
  workspaceId: string
  projectId: string
  serverUrl: string
  accountId: string
  role: 'owner' | 'mentor'
  updatedAt: string
  /** 项目创建时间用于区分先后占用同一路径的不同研究。 */
  rootFingerprint?: string
  directoryIdentity?: string
}

export interface WorkIdentityStore {
  get(researchRoot: string): WorkIdentity | undefined
  set(researchRoot: string, record: WorkIdentity): void
  remove(researchRoot: string): void
  all(): Record<string, WorkIdentity>
  readonly path: string
}

export function isWorkspaceId(value: unknown): value is string {
  return typeof value === 'string' && /^ws_[0-9a-f]{16,}$/i.test(value.trim())
}

export function researchRootFingerprint(researchRoot: string): string | null {
  try {
    const text = readFileSync(join(researchRoot, 'project.md'), 'utf8')
    const m = /^created_at:[ \t]*(.+)$/m.exec(text)
    const value = m?.[1]?.trim()
    return value ? value : null
  } catch {
    return null
  }
}

export function researchDirectoryIdentity(researchRoot: string): string | null {
  try {
    const stat = statSync(researchRoot, { bigint: true })
    return stat.isDirectory() ? `${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : null
  } catch {
    return null
  }
}

export function normalizeWorkspaceId(value: unknown): string | null {
  if (!isWorkspaceId(value)) return null
  return value.trim().toLowerCase()
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function asRole(v: unknown): 'owner' | 'mentor' {
  return v === 'owner' ? 'owner' : 'mentor'
}


export interface WorkMarker {
  workspaceId: string
  rootFingerprint?: string
  projectId?: string
  serverUrl?: string
  role?: 'owner' | 'mentor'
  syncedAt?: string
}

export function workMarkerPath(researchRoot: string): string {
  return join(researchRoot, WORK_META_DIR, 'work.json')
}

export function readWorkMarker(researchRoot: string): WorkMarker | undefined {
  let raw: unknown
  try {
    const path = workMarkerPath(researchRoot)
    if (!existsSync(path)) return undefined
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
  if (!isRecord(raw)) return undefined
  const id = normalizeWorkspaceId(raw.workspace_id ?? raw.workspaceId)
  if (!id) return undefined
  const pick = (a: unknown, b: unknown): string | undefined => {
    const v = typeof a === 'string' && a.trim() ? a.trim() : typeof b === 'string' && b.trim() ? b.trim() : ''
    return v || undefined
  }
  return {
    workspaceId: id,
    ...(pick(raw.root_fingerprint, raw.rootFingerprint) ? { rootFingerprint: pick(raw.root_fingerprint, raw.rootFingerprint) } : {}),
    ...(pick(raw.project_id, raw.projectId) ? { projectId: pick(raw.project_id, raw.projectId) } : {}),
    ...(pick(raw.server_url, raw.serverUrl) ? { serverUrl: pick(raw.server_url, raw.serverUrl) } : {}),
    ...(typeof raw.role === 'string' && raw.role.trim() ? { role: asRole(raw.role) } : {}),
    ...(pick(raw.synced_at, raw.updatedAt) ? { syncedAt: pick(raw.synced_at, raw.updatedAt) } : {}),
  }
}

export function writeWorkMarker(
  researchRoot: string,
  identity: Pick<WorkIdentity, 'workspaceId'> & Partial<WorkIdentity>,
): boolean {
  try {
    const path = workMarkerPath(researchRoot)
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.tmp-${process.pid.toString(36)}`
    writeFileSync(tmp, markerJson(identity), 'utf8')
    renameSync(tmp, path)
    return true
  } catch {
    return false
  }
}

export function markerJson(
  identity: Pick<WorkIdentity, 'workspaceId'> & Partial<Omit<WorkIdentity, 'workspaceId'>>,
): string {
  const payload: Record<string, string> = { workspace_id: identity.workspaceId }
  if (identity.projectId) payload.project_id = identity.projectId
  if (identity.serverUrl) payload.server_url = identity.serverUrl
  if (identity.role) payload.role = identity.role
  if (identity.rootFingerprint) payload.root_fingerprint = identity.rootFingerprint
  payload.synced_at = identity.updatedAt || new Date().toISOString()
  return `${JSON.stringify(payload, null, 2)}\n`
}


function parseIdentity(raw: unknown): WorkIdentity | undefined {
  if (!isRecord(raw)) return undefined
  const workspaceId = normalizeWorkspaceId(raw.workspaceId ?? raw.workspace_id)
  if (!workspaceId) return undefined
  return {
    workspaceId,
    projectId: typeof raw.projectId === 'string' ? raw.projectId.trim() : '',
    serverUrl: typeof raw.serverUrl === 'string' ? raw.serverUrl.trim() : '',
    accountId: typeof raw.accountId === 'string' ? raw.accountId.trim() : '',
    role: asRole(raw.role),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    ...(typeof raw.rootFingerprint === 'string' && raw.rootFingerprint ? { rootFingerprint: raw.rootFingerprint } : {}),
    ...(typeof raw.directoryIdentity === 'string' && raw.directoryIdentity ? { directoryIdentity: raw.directoryIdentity } : {}),
  }
}

function parseTable(text: string): Record<string, WorkIdentity> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return {}
  }
  if (!isRecord(data)) return {}
  const out: Record<string, WorkIdentity> = {}
  for (const [root, value] of Object.entries(data)) {
    const record = parseIdentity(value)
    if (record) out[root] = record
  }
  return out
}

export function createFileWorkIdentityStore(resolvePath: () => string): WorkIdentityStore {
  const load = (): Record<string, WorkIdentity> => {
    try {
      const path = resolvePath()
      if (!existsSync(path)) return {}
      return parseTable(readFileSync(path, 'utf8'))
    } catch {
      return {}
    }
  }
  const save = (table: Record<string, WorkIdentity>): void => {
    const path = resolvePath()
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.tmp-${process.pid.toString(36)}`
    writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8')
    renameSync(tmp, path)
  }
  return {
    get: (researchRoot) => load()[researchRoot],
    set: (researchRoot, record) => {
      const table = load()
      const directoryIdentity = researchDirectoryIdentity(researchRoot)
      table[researchRoot] = { ...record, directoryIdentity: directoryIdentity ?? undefined }
      save(table)
    },
    remove: (researchRoot) => {
      const table = load()
      if (!(researchRoot in table)) return
      delete table[researchRoot]
      save(table)
    },
    all: () => load(),
    get path() {
      return resolvePath()
    },
  }
}

export function createMemoryWorkIdentityStore(
  seed: Record<string, WorkIdentity> = {},
): WorkIdentityStore {
  let table: Record<string, WorkIdentity> = { ...seed }
  return {
    get: (root) => table[root],
    set: (root, record) => {
      table[root] = { ...record, directoryIdentity: researchDirectoryIdentity(root) ?? undefined }
    },
    remove: (root) => {
      delete table[root]
    },
    all: () => ({ ...table }),
    path: '(memory)',
  }
}


export interface LocalIdentity {
  workspaceId: string | null
  source: 'marker' | 'registry' | 'both' | null
  conflict: boolean
}

export function readLocalIdentity(
  researchRoot: string,
  store?: Pick<WorkIdentityStore, 'get'> | undefined,
  { requireVerifiedMarker = false } = {},
): LocalIdentity {
  const marker = readWorkMarker(researchRoot)
  const fingerprint = researchRootFingerprint(researchRoot)
  const entry = store?.get(researchRoot)
  if (marker?.rootFingerprint && fingerprint && marker.rootFingerprint !== fingerprint) {
    return { workspaceId: null, source: 'marker', conflict: true }
  }
  const registryFingerprintMatches = entry?.rootFingerprint
    ? entry.rootFingerprint === fingerprint
    : requireVerifiedMarker && fingerprint === null
  const registryTrusted = Boolean(
    registryFingerprintMatches && entry?.directoryIdentity &&
      entry.directoryIdentity === researchDirectoryIdentity(researchRoot),
  )
  const registry = registryTrusted ? normalizeWorkspaceId(entry?.workspaceId) : null
  if (marker && registry) {
    if (marker.workspaceId === registry) {
      return { workspaceId: marker.workspaceId, source: 'both', conflict: false }
    }
    return { workspaceId: null, source: 'both', conflict: true }
  }
  if (marker) {
    if (requireVerifiedMarker && (!fingerprint || marker.rootFingerprint !== fingerprint)) {
      return { workspaceId: null, source: 'marker', conflict: true }
    }
    return { workspaceId: marker.workspaceId, source: 'marker', conflict: false }
  }
  if (registry) return { workspaceId: registry, source: 'registry', conflict: false }
  return { workspaceId: null, source: null, conflict: false }
}

export type WorkspaceStatus =
  | 'new'
  | 'same'
  | 'other'
  | 'unknown'
  | 'unverifiable'
  | 'missing'

export function judgeWorkspace(input: {
  exists: boolean
  hasResearch: boolean
  localWorkspaceId: string | null
  remoteWorkspaceId: string | null
}): WorkspaceStatus {
  if (!input.exists) return 'missing'
  if (!input.hasResearch) return 'new'
  const remote = normalizeWorkspaceId(input.remoteWorkspaceId)
  const local = normalizeWorkspaceId(input.localWorkspaceId)
  if (!remote) return 'unverifiable'
  if (!local) return 'unknown'
  return local === remote ? 'same' : 'other'
}

export function isDirectlySelectable(status: WorkspaceStatus): boolean {
  return status === 'new' || status === 'same' || status === 'unverifiable' || status === 'missing'
}

export function makeWorkIdentity(input: {
  workspaceId: string
  projectId: string
  serverUrl: string
  accountId: string
  role: 'owner' | 'mentor'
  updatedAt?: string
  rootFingerprint?: string
}): WorkIdentity {
  return {
    workspaceId: normalizeWorkspaceId(input.workspaceId) ?? input.workspaceId,
    projectId: input.projectId,
    serverUrl: input.serverUrl,
    accountId: input.accountId,
    role: input.role,
    updatedAt: input.updatedAt || new Date().toISOString(),
    ...(input.rootFingerprint ? { rootFingerprint: input.rootFingerprint } : {}),
  }
}
