
import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { PROJECT_FILE, RESEARCH_STATE_FILE } from './research-data.js'
import { parseSections } from './markdown.js'
import { DEFAULT_PAPER_ID } from './paper-data.js'
import type { ResearchProject } from './data.js'

export { loadProjectFile as loadProject } from './project.js'

export const PLANS_DIR = 'plans'


function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

export function firstHeading(source: string): string | null {
  return parseSections(stripFrontmatter(source)).title
}

export function stripFrontmatter(source: string): string {
  return source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
}

export function parseFrontmatter(source: string): Record<string, string> {
  const m = source.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!m) return {}
  const out: Record<string, string> = {}
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const idx = line.indexOf(':')
    if (idx <= 0) continue
    const key = line.slice(0, idx).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key)) continue
    out[key] = line
      .slice(idx + 1)
      .trim()
      .replace(/^["']|["']$/g, '')
  }
  return out
}


export function isResearchWorkspace(dir: string): boolean {
  try {
    if (!statSync(dir).isDirectory()) return false
  } catch {
    return false
  }
  return existsSync(join(dir, PROJECT_FILE)) || existsSync(join(dir, RESEARCH_STATE_FILE))
}

export function resolveWorkspace(cwd: string | undefined | null, configured?: string): string {
  if (configured && configured.trim()) {
    const p = configured.trim()
    return isAbsolute(p) ? p : resolve(process.cwd(), p)
  }
  return cwd && cwd.trim() ? resolve(cwd) : process.cwd()
}


export const RESEARCH_ROOT_DIR = 'workspace'

export function researchWorkspaceOf(sessionWorkspace: string): string {
  const base = resolve(sessionWorkspace)
  const nested = join(base, RESEARCH_ROOT_DIR)
  if (isResearchWorkspace(nested)) return nested
  if (isResearchWorkspace(base)) return base
  return nested
}


export function loadPaper(
  workspace: string,
  paperId: string = DEFAULT_PAPER_ID,
  excerptChars = 4000,
): { title: string | null; excerpt: string | null } {
  const source = readText(join(workspace, 'papers', paperId, 'paper.md'))
  if (source === null) return { title: null, excerpt: null }
  const body = stripFrontmatter(source)
  return {
    title: firstHeading(source),
    excerpt: body.length > excerptChars ? body.slice(0, excerptChars) + '\n\n…（已截断）' : body,
  }
}
