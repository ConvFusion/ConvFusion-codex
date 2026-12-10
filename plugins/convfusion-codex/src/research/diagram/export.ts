
import { execFileSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveDevTooling } from '../../server-env.js'

export const SVG2PDF_SCRIPT = join('assets', 'diagram', 'svg2pdf.py')

export const PYTHON_ENV = 'CONVFUSION_PYTHON'

const EXPORT_TIMEOUT_MS = 30_000

const RESULT_PREFIX = '@@SVG2PDF@@ '

export const COLUMN_WIDTH_PT = 252
export const FULL_WIDTH_PT = 516

export const MIN_LEGIBLE_PT = 7


export function findSvg2PdfScript(): string | null {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    join(here, '..', '..', '..', SVG2PDF_SCRIPT),
    join(here, '..', '..', SVG2PDF_SCRIPT),
    join(process.cwd(), SVG2PDF_SCRIPT),
  ]
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  return null
}


export interface PythonProbeFailure {
  ok: false
  tried: Array<{ candidate: string; reason: string }>
  error: string
}

export interface PythonProbeSuccess {
  ok: true
  python: string
  version: string
  pymupdf: string
}

export type PythonProbe = PythonProbeSuccess | PythonProbeFailure

function pythonCandidates(): string[] {
  const out: string[] = []
  try {
    const resolved = resolveDevTooling().python
    if (resolved && resolved.trim()) out.push(resolved.trim())
  } catch {
  }
  const explicit = process.env[PYTHON_ENV]
  if (explicit && explicit.trim()) out.push(explicit.trim())
  out.push('python3', 'python')
  return [...new Set(out)]
}

function runProbe(python: string, code: string): { ok: true; stdout: string } | { ok: false; reason: string } {
  try {
    const stdout = execFileSync(python, ['-c', code], {
      encoding: 'utf8',
      timeout: 10_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, stdout }
  } catch (e) {
    const err = e as { code?: string | number; stderr?: Buffer | string; message?: string }
    if (err.code === 'ENOENT') return { ok: false, reason: 'not found on PATH' }
    const stderr = typeof err.stderr === 'string' ? err.stderr : err.stderr?.toString('utf8') ?? ''
    return { ok: false, reason: `exit ${String(err.code)}${stderr.trim() ? `: ${stderr.trim().split('\n')[0]}` : ''}` }
  }
}

export function findDiagramPython(): PythonProbe {
  const tried: Array<{ candidate: string; reason: string }> = []
  for (const candidate of pythonCandidates()) {
    const selfCheck = runProbe(candidate, 'print(1)')
    if (!selfCheck.ok) {
      tried.push({ candidate, reason: selfCheck.reason })
      continue
    }
    if (selfCheck.stdout.trim() !== '1') {
      tried.push({ candidate, reason: `self-check did not echo 1 (got ${JSON.stringify(selfCheck.stdout.slice(0, 40))})` })
      continue
    }
    const probe = runProbe(
      candidate,
      'import fitz,sys;sys.stdout.write(fitz.__version__ if hasattr(fitz,"__version__") else "?")',
    )
    if (!probe.ok) {
      tried.push({ candidate, reason: probe.reason })
      continue
    }
    if (probe.stdout.trim() === '') {
      tried.push({ candidate, reason: 'PyMuPDF not importable' })
      continue
    }
    const version = runProbe(candidate, 'import sys;sys.stdout.write(sys.version.split()[0])')
    return {
      ok: true,
      python: candidate,
      version: version.ok ? version.stdout.trim() : '?',
      pymupdf: probe.stdout.trim(),
    }
  }
  return {
    ok: false,
    tried,
    error:
      `No usable Python interpreter found (tried ${tried.map((t) => t.candidate).join(', ')}). ` +
      `PDF export needs an interpreter with PyMuPDF installed (\`python -m pip install pymupdf\`). ` +
      `Point the plugin at one via ${PYTHON_ENV}, or via \`dev.python\` in convfusion.env.json. ` +
      `SVG output does not need Python at all.`,
  }
}


export interface ExportPdfOptions {
  svgPath: string
  pdfPath: string
  targetWidthPt?: number
  nodeFontPt?: number
}

export interface ExportPdfResult {
  ok: boolean
  error?: string
  svgPath: string
  pdfPath: string
  bytes?: number
  widthPt?: number
  heightPt?: number
  textChars?: number
  vectorDrawings?: number
  allFontsEmbedded?: boolean
  seconds?: number
  targetWidthPt?: number
  scale?: number
  effectiveNodePt?: number
  legible?: boolean
  maxCanvasUnitsFor7pt?: number
  python?: string
  pymupdf?: string
}

export function exportDiagramPdf(options: ExportPdfOptions): ExportPdfResult {
  const base: Pick<ExportPdfResult, 'svgPath' | 'pdfPath'> = { svgPath: options.svgPath, pdfPath: options.pdfPath }
  const script = findSvg2PdfScript()
  if (script === null) {
    return { ok: false, error: `Bundled converter not found (expected ${SVG2PDF_SCRIPT}).`, ...base }
  }
  if (!existsSync(options.svgPath)) {
    return { ok: false, error: `SVG not found: ${options.svgPath}. Render the diagram first.`, ...base }
  }

  const probe = findDiagramPython()
  if (!probe.ok) return { ok: false, error: probe.error, ...base }

  const targetWidthPt = options.targetWidthPt ?? COLUMN_WIDTH_PT
  const nodeFontPt = options.nodeFontPt ?? 13
  let stdout = ''
  try {
    stdout = execFileSync(
      probe.python,
      [script, options.svgPath, options.pdfPath, '--target-width-pt', String(targetWidthPt), '--node-font-pt', String(nodeFontPt), '--quiet'],
      { encoding: 'utf8', timeout: EXPORT_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch (e) {
    const err = e as { stderr?: Buffer | string; message?: string }
    const stderr = typeof err.stderr === 'string' ? err.stderr : err.stderr?.toString('utf8') ?? ''
    const parsed = parseResultLine(stderr) ?? parseResultLine(String(err.message ?? ''))
    return { ok: false, error: parsed?.error ?? `converter failed: ${stderr.trim() || (err.message ?? 'unknown')}`, ...base }
  }

  const parsed = parseResultLine(stdout)
  if (parsed === null) {
    return { ok: false, error: `converter produced no result line: ${stdout.slice(0, 200)}`, ...base }
  }
  if (parsed.ok !== true) {
    return { ok: false, error: parsed.error ?? 'converter reported failure', ...base }
  }

  if (!existsSync(options.pdfPath)) {
    return { ok: false, error: `converter reported success but ${options.pdfPath} does not exist.`, ...base }
  }
  const size = statSync(options.pdfPath).size
  if (size <= 0) {
    return { ok: false, error: `converter wrote an empty ${options.pdfPath}.`, ...base }
  }

  return {
    ok: true,
    ...base,
    bytes: size,
    widthPt: parsed.widthPt,
    heightPt: parsed.heightPt,
    textChars: parsed.textChars,
    vectorDrawings: parsed.vectorDrawings,
    allFontsEmbedded: parsed.allFontsEmbedded,
    seconds: parsed.seconds,
    targetWidthPt: parsed.targetWidthPt,
    scale: parsed.scale,
    effectiveNodePt: parsed.effectiveNodePt,
    legible: parsed.legible,
    maxCanvasUnitsFor7pt: parsed.maxCanvasUnitsFor7pt,
    python: probe.python,
    pymupdf: probe.pymupdf,
  }
}

interface ConverterPayload {
  ok?: boolean
  error?: string
  widthPt?: number
  heightPt?: number
  bytes?: number
  textChars?: number
  vectorDrawings?: number
  allFontsEmbedded?: boolean
  seconds?: number
  targetWidthPt?: number
  scale?: number
  effectiveNodePt?: number
  legible?: boolean
  maxCanvasUnitsFor7pt?: number
}

function parseResultLine(text: string): ConverterPayload | null {
  const idx = text.lastIndexOf(RESULT_PREFIX)
  if (idx < 0) return null
  const line = text.slice(idx + RESULT_PREFIX.length).split('\n')[0]?.trim()
  if (!line) return null
  try {
    return JSON.parse(line) as ConverterPayload
  } catch {
    return null
  }
}


export function effectiveNodeFontPt(canvasUnits: number, targetWidthPt: number, nodeFontPt = 13): number {
  if (canvasUnits <= 0) return 0
  return Math.round(((nodeFontPt * targetWidthPt) / canvasUnits) * 100) / 100
}

export function maxCanvasUnitsFor(minPt: number, targetWidthPt: number, nodeFontPt = 13): number {
  if (minPt <= 0) return Number.POSITIVE_INFINITY
  return Math.round(((nodeFontPt * targetWidthPt) / minPt) * 10) / 10
}
