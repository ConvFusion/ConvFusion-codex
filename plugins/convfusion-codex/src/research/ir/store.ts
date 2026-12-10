
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { RESEARCH_DIR } from '../research-data.js'
import type { IRTraceEntry, IRStateObject, ResearchIR } from './types.js'


export const IR_DIR = `${RESEARCH_DIR}/ir`
export const IR_HISTORY_DIR = `${IR_DIR}/.history`
export const IR_STATES_DIR = `${IR_DIR}/states`
export const IR_TRACE_FILE = `${IR_DIR}/trace.jsonl`

export function makeIrId(n: number): string {
  return `IR${String(n).padStart(3, '0')}`
}

export function parseIrId(id: string): number | undefined {
  const m = id.trim().match(/^IR(\d{1,4})$/i)
  return m ? Number(m[1]) : undefined
}

export function makeStateId(n: number): string {
  return `S${String(n).padStart(3, '0')}`
}

export function parseStateId(id: string): number | undefined {
  const m = id.trim().match(/^S(\d{1,4})$/i)
  return m ? Number(m[1]) : undefined
}

export interface IRWriteError {
  error: string
}

export function isIRWriteError(v: unknown): v is IRWriteError {
  return Boolean(v) && typeof v === 'object' && typeof (v as IRWriteError).error === 'string'
}

function irFile(workspace: string, id: string): string {
  return join(workspace, IR_DIR, `${id.toUpperCase()}.json`)
}

function historyFile(workspace: string, id: string, revision: number): string {
  return join(workspace, IR_HISTORY_DIR, `${id.toUpperCase()}.rev-${String(revision).padStart(3, '0')}.json`)
}

function stateFile(workspace: string, stateId: string): string {
  return join(workspace, IR_STATES_DIR, `${stateId.toUpperCase()}.json`)
}

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return undefined
  }
}

function listJson(dir: string, pattern: RegExp): string[] {
  try {
    return readdirSync(dir)
      .filter((f) => pattern.test(f))
      .sort()
  } catch {
    return []
  }
}


export function listIRs(workspace: string): Array<{
  id: string
  revision: number
  decisionType: string
  title: string
  requirements: number
  satisfied: number
}> {
  const dir = join(workspace, IR_DIR)
  return listJson(dir, /^IR\d{3,4}\.json$/i).flatMap((f) => {
    const ir = readJson<ResearchIR>(join(dir, f))
    if (!ir?.id) return []
    const satisfied = ir.evidenceRequirements.filter((r) => (r.satisfiedBy ?? []).length > 0).length
    return [
      {
        id: ir.id,
        revision: ir.revision,
        decisionType: ir.decision?.type ?? '',
        title: ir.research?.title ?? '',
        requirements: ir.evidenceRequirements.length,
        satisfied,
      },
    ]
  })
}

export function readIR(workspace: string, id: string): ResearchIR | undefined {
  const norm = id.trim().toUpperCase()
  if (!parseIrId(norm)) return undefined
  return readJson<ResearchIR>(irFile(workspace, norm))
}

export function readIRRevision(workspace: string, id: string, revision: number): ResearchIR | undefined {
  return readJson<ResearchIR>(historyFile(workspace, id, revision))
}

export function listIRRevisions(workspace: string, id: string): number[] {
  const norm = id.trim().toUpperCase()
  return listJson(join(workspace, IR_HISTORY_DIR), new RegExp(`^${norm}\\.rev-\\d{3,4}\\.json$`, 'i')).flatMap((f) => {
    const m = f.match(/\.rev-(\d{3,4})\.json$/i)
    return m ? [Number(m[1])] : []
  })
}

export function saveIR(
  workspace: string,
  ir: ResearchIR,
): ResearchIR | IRWriteError {
  const dir = join(workspace, IR_DIR)
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(workspace, IR_HISTORY_DIR), { recursive: true })

  const existing = ir.id ? readIR(workspace, ir.id) : undefined
  const id = ir.id?.trim().toUpperCase() || nextIrId(workspace)
  if (!parseIrId(id)) return { error: `非法 IR id：${ir.id}（应为 IR001 形式）` }

  if (existing) {
    writeFileSync(historyFile(workspace, id, existing.revision), `${JSON.stringify(existing, null, 2)}\n`, 'utf8')
  }
  const saved: ResearchIR = { ...ir, id }
  writeFileSync(irFile(workspace, id), `${JSON.stringify(saved, null, 2)}\n`, 'utf8')
  return saved
}

export function nextIrId(workspace: string): string {
  const nums = listJson(join(workspace, IR_DIR), /^IR\d{3,4}\.json$/i).map((f) => {
    const m = f.match(/^IR(\d{3,4})\.json$/i)
    return m ? Number(m[1]) : 0
  })
  return makeIrId(Math.max(0, ...nums) + 1)
}


export function writeState(workspace: string, state: IRStateObject): IRStateObject | IRWriteError {
  const dir = join(workspace, IR_STATES_DIR)
  mkdirSync(dir, { recursive: true })
  const norm = state.stateId.trim().toUpperCase()
  if (!parseStateId(norm)) return { error: `非法 State id：${state.stateId}（应为 S001 形式）` }
  const file = stateFile(workspace, norm)
  if (existsSync(file)) return { error: `State \`${norm}\` 已存在（状态不可覆盖）。` }
  writeFileSync(file, `${JSON.stringify({ ...state, stateId: norm }, null, 2)}\n`, 'utf8')
  return { ...state, stateId: norm }
}

export function listStates(workspace: string): IRStateObject[] {
  const dir = join(workspace, IR_STATES_DIR)
  return listJson(dir, /^S\d{3,4}\.json$/i)
    .flatMap((f) => {
      const s = readJson<IRStateObject>(join(dir, f))
      return s?.stateId ? [s] : []
    })
    .sort((a, b) => (parseStateId(a.stateId) ?? 0) - (parseStateId(b.stateId) ?? 0))
}

export function latestState(workspace: string): IRStateObject | undefined {
  const all = listStates(workspace)
  return all[all.length - 1]
}

export function nextStateId(workspace: string): string {
  const nums = listStates(workspace).map((s) => parseStateId(s.stateId) ?? 0)
  return makeStateId(Math.max(0, ...nums) + 1)
}


export function appendTrace(workspace: string, entry: IRTraceEntry): void {
  const dir = join(workspace, IR_DIR)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(workspace, IR_TRACE_FILE), `${JSON.stringify(entry)}\n`, { encoding: 'utf8', flag: 'a' })
}

export function readTrace(workspace: string): IRTraceEntry[] {
  try {
    return readFileSync(join(workspace, IR_TRACE_FILE), 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .flatMap((l) => {
        try {
          return [JSON.parse(l) as IRTraceEntry]
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}
