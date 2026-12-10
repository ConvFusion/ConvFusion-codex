
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { normaliseState } from './states.js'
import type { Design, Evaluation, ResearchState } from './types.js'

export const ACTION_STATE_FILE = 'research/action-state.json'
export const ACTION_LOG_FILE = 'research/action-construction.jsonl'

export interface ActionRecord {
  at: string
  level: string
  answer: string | null
  design: {
    action_type: string
    target: number | null
    arms: number[] | null
    n: number | null
  } | null
  ig_per_cost: number
  bound_share: number
  compliant: number
  feasible: boolean
  cost: number | null
  budget: number
  guess_rate: number
  pointer_gap: number
  resolution_gap: number
  note?: string
}

function ensureDir(path: string): void {
  const dir = dirname(path)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
}

export function actionStatePath(workspace: string): string {
  return join(workspace, ACTION_STATE_FILE)
}

export function actionLogPath(workspace: string): string {
  return join(workspace, ACTION_LOG_FILE)
}

export function readActionState(workspace: string): ResearchState | null {
  const path = actionStatePath(workspace)
  if (!existsSync(path)) return null
  try {
    return normaliseState(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function writeActionState(workspace: string, state: unknown): string {
  const normalised = normaliseState(state)
  const path = actionStatePath(workspace)
  ensureDir(path)
  writeFileSync(path, `${JSON.stringify(normalised, null, 2)}\n`, 'utf8')
  return ACTION_STATE_FILE
}

export function toRecord(
  evaluation: Evaluation,
  options: { level: string; answer?: string | null; design?: Design | null; note?: string },
): ActionRecord {
  const answer = options.answer ? options.answer.slice(0, 400) : null
  return {
    at: new Date().toISOString(),
    level: options.level,
    answer,
    design: options.design
      ? {
          action_type: options.design.action_type,
          target: options.design.target ?? null,
          arms: options.design.arms ?? null,
          n: options.design.n ?? null,
        }
      : null,
    ig_per_cost: evaluation.ig_per_cost,
    bound_share: evaluation.bound_share,
    compliant: evaluation.compliant,
    feasible: evaluation.feasible,
    cost: evaluation.cost,
    budget: evaluation.budget,
    guess_rate: evaluation.guess_rate,
    pointer_gap: evaluation.pointer_gap,
    resolution_gap: evaluation.resolution_gap,
    ...(options.note ? { note: options.note } : {}),
  }
}

export function appendActionRecord(workspace: string, record: ActionRecord): string {
  const path = actionLogPath(workspace)
  ensureDir(path)
  appendFileSync(path, `${JSON.stringify(record)}\n`, 'utf8')
  return ACTION_LOG_FILE
}

export function readActionRecords(workspace: string, limit = 5): ActionRecord[] {
  const path = actionLogPath(workspace)
  if (!existsSync(path)) return []
  const rows: ActionRecord[] = []
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      rows.push(JSON.parse(line) as ActionRecord)
    } catch {
    }
  }
  return rows.slice(-Math.max(1, limit))
}

export function summariseActionRecords(workspace: string): {
  count: number
  inBudget: number
  latest: ActionRecord | null
} {
  const path = actionLogPath(workspace)
  if (!existsSync(path)) return { count: 0, inBudget: 0, latest: null }
  let count = 0
  let inBudget = 0
  let latest: ActionRecord | null = null
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const record = JSON.parse(line) as ActionRecord
      count += 1
      if (record.feasible) inBudget += 1
      latest = record
    } catch {
    }
  }
  return { count, inBudget, latest }
}
