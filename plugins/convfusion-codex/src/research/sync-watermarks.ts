
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export interface SyncWatermark {
  updatedAt: string
  fileCount: number | null
  downloadedAt: string
}

export type SideSyncCheck =
  | { neverDownloaded: true }
  | { changed: true; reason: 'uploaded' | 'deleted' }
  | { changed: false; reason: null }

export interface SyncWatermarkStore {
  get(serverUrl: string, projectId: string, side?: SyncSide): SyncWatermark | undefined
  set(serverUrl: string, projectId: string, side: SyncSide, watermark: SyncWatermark): void
  all(): Record<string, SyncWatermark>
  readonly path: string
}

export type SyncSide = 'owner' | 'mentor'

export function syncWatermarkKey(
  serverUrl: string,
  projectId: string,
  side: SyncSide = 'owner',
): string {
  return `${serverUrl.trim()}|${projectId.trim()}|${side}`
}

/** 无侧别的旧水位归入 owner，当时只有 owner 侧可下载。 */
export function parseSyncWatermarkKey(key: string): { serverUrl: string; projectId: string; side: SyncSide } {
  const parts = key.split('|')
  const side = parts.length >= 3 && parts[parts.length - 1] === 'mentor' ? 'mentor' : 'owner'
  return {
    serverUrl: parts[0] ?? '',
    projectId: parts.length >= 3 ? parts.slice(1, -1).join('|') : (parts[1] ?? ''),
    side,
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function parseRecord(raw: unknown): SyncWatermark | undefined {
  if (!isRecord(raw)) return undefined
  const updatedAt = typeof raw.updatedAt === 'string' ? raw.updatedAt.trim() : ''
  if (!updatedAt) return undefined
  const fileCount =
    typeof raw.fileCount === 'number' && Number.isFinite(raw.fileCount) && raw.fileCount >= 0
      ? Math.trunc(raw.fileCount)
      : raw.fileCount === null
        ? null
        : undefined
  if (fileCount === undefined) return undefined
  return {
    updatedAt,
    fileCount,
    downloadedAt: typeof raw.downloadedAt === 'string' ? raw.downloadedAt : '',
  }
}

function parseTable(text: string): Record<string, SyncWatermark> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return {}
  }
  if (!isRecord(data)) return {}
  const out: Record<string, SyncWatermark> = {}
  for (const [key, value] of Object.entries(data)) {
    const record = parseRecord(value)
    if (record) {
      const { serverUrl, projectId, side } = parseSyncWatermarkKey(key)
      out[syncWatermarkKey(serverUrl, projectId, side)] = record
    }
  }
  return out
}

export function createFileSyncWatermarkStore(resolvePath: () => string): SyncWatermarkStore {
  const load = (): Record<string, SyncWatermark> => {
    try {
      const path = resolvePath()
      if (!existsSync(path)) return {}
      return parseTable(readFileSync(path, 'utf8'))
    } catch {
      return {}
    }
  }
  const save = (table: Record<string, SyncWatermark>): void => {
    const path = resolvePath()
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.tmp`
    writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8')
    renameSync(tmp, path)
  }
  return {
    get: (serverUrl, projectId, side = 'owner') =>
      load()[syncWatermarkKey(serverUrl, projectId, side)],
    set: (serverUrl, projectId, side, watermark) => {
      const table = load()
      table[syncWatermarkKey(serverUrl, projectId, side)] = watermark
      save(table)
    },
    all: () => load(),
    get path() {
      return resolvePath()
    },
  }
}

export function createMemorySyncWatermarkStore(
  seed: Record<string, SyncWatermark> = {},
): SyncWatermarkStore {
  const table: Record<string, SyncWatermark> = {}
  for (const [key, watermark] of Object.entries(seed)) {
    const { serverUrl, projectId, side } = parseSyncWatermarkKey(key)
    table[syncWatermarkKey(serverUrl, projectId, side)] = watermark
  }
  return {
    get: (serverUrl, projectId, side = 'owner') => table[syncWatermarkKey(serverUrl, projectId, side)],
    set: (serverUrl, projectId, side, watermark) => {
      table[syncWatermarkKey(serverUrl, projectId, side)] = watermark
    },
    all: () => ({ ...table }),
    path: '(memory)',
  }
}

/** 本地水位和服务端字段必须取同一侧，避免将两份交付的变化混在一起。 */
export function checkSideChange(
  watermark: SyncWatermark | undefined,
  serverUpdatedAt: string | null | undefined,
  serverFiles: number | null | undefined,
): SideSyncCheck | null {
  if (!watermark) return { neverDownloaded: true }

  let uploaded = false
  let uploadedKnown = false
  if (typeof serverUpdatedAt === 'string' && serverUpdatedAt.trim()) {
    const now = Date.parse(serverUpdatedAt)
    const then = Date.parse(watermark.updatedAt)
    if (Number.isFinite(now) && Number.isFinite(then)) {
      uploadedKnown = true
      uploaded = now > then
    }
  }

  let deleted = false
  let deletedKnown = false
  if (typeof serverFiles === 'number' && Number.isFinite(serverFiles)) {
    if (watermark.fileCount !== null) {
      deletedKnown = true
      deleted = Math.trunc(serverFiles) !== watermark.fileCount
    }
  }

  if (uploadedKnown && uploaded) return { changed: true, reason: 'uploaded' }
  if (deletedKnown && deleted) return { changed: true, reason: 'deleted' }
  // 两个判据都可用且都表明未变时，才能断言没有变化。
  if (uploadedKnown && deletedKnown) return { changed: false, reason: null }
  return null
}
