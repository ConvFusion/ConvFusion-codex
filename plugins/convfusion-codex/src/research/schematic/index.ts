
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COLUMN_WIDTH_PT,
  FULL_WIDTH_PT,
  MIN_LEGIBLE_PT,
  findDiagramPython,
  type PythonProbe,
} from '../diagram/export.js'

export const SCHEMATIC_SCRIPT = join('assets', 'figures_kit', 'render_schematic.py')

const RENDER_TIMEOUT_MS = 60_000

const RESULT_PREFIX = '@@SCHEMATIC@@ '

export { COLUMN_WIDTH_PT, FULL_WIDTH_PT, MIN_LEGIBLE_PT }
export type { PythonProbe }

export function findSchematicScript(): string | null {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(here, '..', '..', '..', SCHEMATIC_SCRIPT),
    join(here, '..', '..', SCHEMATIC_SCRIPT),
    join(process.cwd(), SCHEMATIC_SCRIPT),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}

export interface SchematicRenderResult {
  ok: boolean
  name?: string
  pdf?: string
  copies?: string[]
  sizeIn?: [number, number]
  aspect?: number
  effectiveNodePt?: [number, number]
  legible?: boolean
  stats?: { boxes: number; texts: number; edges: number; lanes: number }
  error?: string
  tried?: Array<{ candidate: string; reason: string }>
}

export interface RenderSchematicOptions {
  spec: Record<string, unknown>
  targetWidthPt?: number
}

export function renderSchematic(options: RenderSchematicOptions): SchematicRenderResult {
  const script = findSchematicScript()
  if (!script) {
    return {
      ok: false,
      error:
        `schematic renderer not found (looked for ${SCHEMATIC_SCRIPT}). ` +
        'The packaged assets are missing — reinstall the plugin, or run from the repository root.',
    }
  }
  const probe = findDiagramPython()
  if (!probe.ok) {
    return { ok: false, error: probe.error, tried: probe.tried }
  }

  const spec = { ...options.spec }
  if (spec.columnWidthPt === undefined) {
    spec.columnWidthPt = options.targetWidthPt ?? COLUMN_WIDTH_PT
  }
  const payload = JSON.stringify(spec)

  let stdout = ''
  try {
    stdout = execFileSync(probe.python, ['-B', script], {
      input: payload,
      encoding: 'utf8',
      timeout: RENDER_TIMEOUT_MS,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
  } catch (e) {
    const err = e as { code?: string | number; stdout?: string; stderr?: string; message?: string }
    stdout = typeof err.stdout === 'string' ? err.stdout : ''
    if (!stdout.includes(RESULT_PREFIX)) {
      const stderr = typeof err.stderr === 'string' ? err.stderr.trim().split('\n').slice(-3).join(' / ') : ''
      return {
        ok: false,
        error: `schematic renderer exited ${String(err.code)}${stderr ? `: ${stderr}` : ''}`,
      }
    }
  }

  const line = stdout.split('\n').find((l) => l.startsWith(RESULT_PREFIX))
  if (!line) {
    return { ok: false, error: 'schematic renderer produced no result line' }
  }
  try {
    return JSON.parse(line.slice(RESULT_PREFIX.length)) as SchematicRenderResult
  } catch (e) {
    return { ok: false, error: `could not parse renderer output: ${String(e)}` }
  }
}

export function listSchematics(papersRoot: string, paperId: string): string[] {
  const dir = join(papersRoot, paperId, 'figures')
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return []
  const { readdirSync } = require('node:fs') as typeof import('node:fs')
  return readdirSync(dir)
    .filter((f) => f.endsWith('.pdf') || f.endsWith('.png') || f.endsWith('.svg'))
    .sort()
}
