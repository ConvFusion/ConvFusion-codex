
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export function paidBriefKey(serverUrl: string, accountId: string, projectId: string): string {
  return `${serverUrl.trim()}|${accountId.trim()}|${projectId.trim()}`
}

export interface PaidBriefStore {
  has(serverUrl: string, accountId: string, projectId: string): boolean
  mark(serverUrl: string, accountId: string, projectId: string): boolean
}

function parseTable(text: string): Record<string, string> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return {}
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value
  }
  return out
}

export function createFilePaidBriefStore(resolvePath: () => string): PaidBriefStore {
  const load = (): Record<string, string> => {
    try {
      const path = resolvePath()
      if (!existsSync(path)) return {}
      return parseTable(readFileSync(path, 'utf8'))
    } catch {
      return {}
    }
  }
  const save = (table: Record<string, string>): void => {
    const path = resolvePath()
    mkdirSync(dirname(path), { recursive: true })
    const tmp = `${path}.tmp`
    writeFileSync(tmp, `${JSON.stringify(table, null, 2)}\n`, 'utf8')
    renameSync(tmp, path)
  }
  return {
    has: (serverUrl, accountId, projectId) => Boolean(load()[paidBriefKey(serverUrl, accountId, projectId)]),
    mark: (serverUrl, accountId, projectId) => {
      const key = paidBriefKey(serverUrl, accountId, projectId)
      const table = load()
      if (table[key]) return false
      table[key] = new Date().toISOString()
      save(table)
      return true
    },
  }
}

export function createMemoryPaidBriefStore(seed: Record<string, string> = {}): PaidBriefStore {
  const table: Record<string, string> = { ...seed }
  return {
    has: (serverUrl, accountId, projectId) => Boolean(table[paidBriefKey(serverUrl, accountId, projectId)]),
    mark: (serverUrl, accountId, projectId) => {
      const key = paidBriefKey(serverUrl, accountId, projectId)
      if (table[key]) return false
      table[key] = new Date().toISOString()
      return true
    },
  }
}
