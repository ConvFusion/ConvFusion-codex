
import { readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

export const UPLOAD_LIMITS = {
  maxFileBytes: 100 * 1024 * 1024,
  maxFilesPerRequest: 20,
  maxRequestBytes: 200 * 1024 * 1024,
} as const

export const LARGE_FILE_BYTES = 10 * 1024 * 1024

export type UploadDecision = 'recommended' | 'optional' | 'excluded'

export type UploadPurpose = 'publish' | 'mentor'

export interface UploadCategory {
  id: string
  decision: UploadDecision
  files: Array<{ relPath: string; size: number }>
  bytes: number
}

export interface OversizeFile {
  relPath: string
  size: number
}

export interface UploadPlan {
  root: string
  categories: UploadCategory[]
  totals: {
    allBytes: number
    allFiles: number
    recommendedBytes: number
    recommendedFiles: number
    optionalBytes: number
    optionalFiles: number
    excludedBytes: number
    excludedFiles: number
  }
  limits: typeof UPLOAD_LIMITS
  defaultSelection: string[]
  oversize: OversizeFile[]
  requestCount: number
}


function norm(relPath: string): string {
  return relPath.split(sep).join('/')
}

function under(relPath: string, dir: string): boolean {
  return relPath === dir || relPath.startsWith(`${dir}/`)
}

function ext(relPath: string): string {
  const base = relPath.slice(relPath.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  return dot > 0 ? base.slice(dot).toLowerCase() : ''
}

const WEIGHT_EXTS = new Set([
  '.safetensors', '.bin', '.pt', '.pth', '.ckpt', '.gguf', '.onnx', '.h5', '.pb', '.mlmodel',
  '.npy', '.npz', '.parquet', '.feather', '.arrow', '.pkl', '.joblib', '.zip', '.tar', '.gz',
])
const BUILD_EXTS = new Set(['.fmt', '.index', '.tfm', '.pfb', '.afm', '.otf', '.ttf', '.map', '.pat'])
const JUNK_DIRS = new Set([
  '.git', 'node_modules', '__pycache__', '.tectonic-cache', '.venv', 'venv',
  '.convfusion',
  '.mypy_cache', '.pytest_cache', '.ruff_cache', '.ipynb_checkpoints',
  '.npmcache', '_cacache', '.cache', '.parcel-cache', '.turbo', '.eslintcache',
  '.pnpm-store', '.yarn', '.next', '.nuxt', '.svelte-kit', '.output',
])
const JUNK_NAME = /^(\.DS_Store|Thumbs\.db|\.gitignore|\.gitattributes)$/i

const BACKUP_NAME = /(^|[._-])bak([._-]|$)|\.(orig|rej|swp|swo|tmp|temp)$|~$|^#.*#$/i

function assetCategory(relPath: string): string | null {
  if (relPath === 'project.md' || relPath === 'research-state.md') return 'state'
  if (under(relPath, 'review')) return 'review'
  if (under(relPath, 'plans')) return 'plans'
  if (under(relPath, 'papers')) return 'papers'
  if (under(relPath, 'experiments')) return 'experiments'
  if (under(relPath, 'outputs')) return 'outputs'
  if (under(relPath, 'research')) return 'research-assets'
  return null
}

export function classify(
  relPath: string,
  size: number,
  purpose: UploadPurpose = 'publish',
): { categoryId: string; decision: UploadDecision } {
  const p = norm(relPath)
  const parts = p.split('/')

  if (parts.some((seg) => JUNK_DIRS.has(seg))) return { categoryId: 'build-artifacts', decision: 'excluded' }
  if (JUNK_NAME.test(parts[parts.length - 1] ?? '')) return { categoryId: 'build-artifacts', decision: 'excluded' }
  if (BACKUP_NAME.test(parts[parts.length - 1] ?? '')) return { categoryId: 'build-artifacts', decision: 'excluded' }
  if (BUILD_EXTS.has(ext(p))) return { categoryId: 'build-artifacts', decision: 'excluded' }
  if (WEIGHT_EXTS.has(ext(p))) return { categoryId: 'models-data', decision: 'excluded' }
  if (under(p, 'harness')) return { categoryId: 'runtime-artifacts', decision: 'excluded' }

  if (under(p, 'research/literature/fulltext')) return { categoryId: 'literature-fulltext', decision: 'optional' }
  if (under(p, 'research/literature') && ['.pdf', '.ps', '.djvu', '.epub'].includes(ext(p))) {
    return { categoryId: 'literature-fulltext', decision: 'optional' }
  }
  if (under(p, 'research/literature') && ['.txt', '.json', '.html', '.xml'].includes(ext(p))) {
    return { categoryId: 'literature-raw', decision: 'optional' }
  }

  if (purpose === 'mentor') {
    const asset = assetCategory(p)
    if (asset) return { categoryId: asset, decision: 'recommended' }
    if (size >= LARGE_FILE_BYTES) return { categoryId: 'large-files', decision: 'optional' }
    return { categoryId: 'others', decision: 'optional' }
  }

  if (size >= LARGE_FILE_BYTES) return { categoryId: 'large-files', decision: 'optional' }

  const asset = assetCategory(p)
  if (asset) {
    if (asset === 'review') return { categoryId: 'review', decision: 'excluded' }
    return { categoryId: asset, decision: 'recommended' }
  }

  return { categoryId: 'others', decision: 'optional' }
}

export const CATEGORY_ORDER = [
  'state',
  'plans',
  'papers',
  'experiments',
  'research-assets',
  'review',
  'outputs',
  'literature-raw',
  'literature-fulltext',
  'large-files',
  'others',
  'runtime-artifacts',
  'build-artifacts',
  'models-data',
] as const

export function isSelectable(decision: UploadDecision): boolean {
  return decision !== 'excluded'
}


function measureDir(dir: string, budget = 20000): { bytes: number; files: number } {
  let bytes = 0
  let files = 0
  const walk = (d: string): void => {
    let entries
    try {
      entries = readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (files >= budget) return
      const abs = join(d, e.name)
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        walk(abs)
        continue
      }
      if (!e.isFile()) continue
      try {
        bytes += statSync(abs).size
        files += 1
      } catch {
      }
    }
  }
  walk(dir)
  return { bytes, files }
}

export const SCAN_MAX_FILES = 20000

export function buildUploadPlan(root: string, purpose: UploadPurpose = 'publish'): UploadPlan {
  const files: Array<{ relPath: string; size: number; categoryId: string; decision: UploadDecision }> = []
  const skipped = new Map<string, { bytes: number; files: number }>()

  const walk = (dir: string): void => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (files.length >= SCAN_MAX_FILES) return
      const abs = join(dir, entry.name)
      const relPath = norm(relative(root, abs))
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (JUNK_DIRS.has(entry.name) || relPath === 'harness') {
          const stat = measureDir(abs)
          const { categoryId, decision } = classify(relPath, 0, purpose)
          files.push({ relPath: `${relPath}/`, size: 0, categoryId, decision })
          skipped.set(categoryId, {
            bytes: (skipped.get(categoryId)?.bytes ?? 0) + stat.bytes,
            files: (skipped.get(categoryId)?.files ?? 0) + stat.files,
          })
          continue
        }
        walk(abs)
        continue
      }
      if (!entry.isFile()) continue
      let size = 0
      try {
        size = statSync(abs).size
      } catch {
        continue
      }
      const { categoryId, decision } = classify(relPath, size, purpose)
      files.push({ relPath, size, categoryId, decision })
    }
  }
  walk(root)

  const byCategory = new Map<string, UploadCategory>()
  for (const f of files) {
    const isPlaceholder = f.relPath.endsWith('/')
    const cat = byCategory.get(f.categoryId) ?? {
      id: f.categoryId,
      decision: f.decision,
      files: [],
      bytes: 0,
    }
    if (!isPlaceholder) {
      cat.files.push({ relPath: f.relPath, size: f.size })
      cat.bytes += f.size
    } else {
      cat.files.push({ relPath: f.relPath, size: 0 })
      const extra = skipped.get(f.categoryId)
      if (extra) cat.bytes += extra.bytes
    }
    byCategory.set(f.categoryId, cat)
  }

  const categories = [...byCategory.values()].sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.id as never) - CATEGORY_ORDER.indexOf(b.id as never),
  )
  for (const c of categories) c.files.sort((a, b) => a.relPath.localeCompare(b.relPath))

  const sum = (d: UploadDecision): { bytes: number; files: number } => {
    let bytes = 0
    let files = 0
    for (const c of categories) {
      if (c.decision !== d) continue
      bytes += c.bytes
      files += c.files.filter((f) => !f.relPath.endsWith('/')).length
      files += skipped.get(c.id)?.files ?? 0
    }
    return { bytes, files }
  }
  const all = sum('recommended')
  const optional = sum('optional')
  const excluded = sum('excluded')

  const defaultSelection: string[] = []
  const oversize: OversizeFile[] = []
  for (const c of categories) {
    if (c.decision !== 'recommended') continue
    for (const f of c.files) {
      if (f.relPath.endsWith('/')) continue
      if (f.size > UPLOAD_LIMITS.maxFileBytes) {
        oversize.push({ relPath: f.relPath, size: f.size })
        continue
      }
      defaultSelection.push(f.relPath)
    }
  }

  return {
    root,
    categories,
    totals: {
      allBytes: all.bytes + optional.bytes + excluded.bytes,
      allFiles: all.files + optional.files + excluded.files,
      recommendedBytes: all.bytes,
      recommendedFiles: all.files,
      optionalBytes: optional.bytes,
      optionalFiles: optional.files,
      excludedBytes: excluded.bytes,
      excludedFiles: excluded.files,
    },
    limits: UPLOAD_LIMITS,
    defaultSelection,
    oversize,
    requestCount: Math.max(1, Math.ceil(defaultSelection.length / UPLOAD_LIMITS.maxFilesPerRequest)),
  }
}

export function planUploadBatches(
  root: string,
  selection: readonly string[],
): { batches: string[][]; skipped: OversizeFile[]; bytes: number } {
  const skipped: OversizeFile[] = []
  const batches: string[][] = []
  let current: string[] = []
  let currentBytes = 0
  let total = 0
  for (const relPath of [...selection].sort()) {
    const abs = join(root, relPath)
    let size = 0
    try {
      size = statSync(abs).size
    } catch {
      continue
    }
    total += size
    if (size > UPLOAD_LIMITS.maxFileBytes) {
      skipped.push({ relPath, size })
      continue
    }
    if (
      current.length >= UPLOAD_LIMITS.maxFilesPerRequest ||
      currentBytes + size > UPLOAD_LIMITS.maxRequestBytes
    ) {
      if (current.length) batches.push(current)
      current = []
      currentBytes = 0
    }
    current.push(relPath)
    currentBytes += size
  }
  if (current.length) batches.push(current)
  return { batches, skipped, bytes: total }
}
