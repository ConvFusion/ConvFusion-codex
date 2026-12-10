
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { RESEARCH_DIR, RESEARCH_STATE_FILE, PROJECT_FILE } from './research-data.js'
import { OUTPUTS_DIR } from './output-data.js'


export interface LayoutEntry {
  path: string
  category: 'definition' | 'inputs' | 'assets' | 'outputs' | 'runtime'
  kind: 'core' | 'optional'
  duty: string
}

export const REVIEW_DIR = 'review'

export const WORKSPACE_LAYOUT: readonly LayoutEntry[] = [
  { path: PROJECT_FILE, category: 'definition', kind: 'core', duty: '定义研究是什么' },
  { path: RESEARCH_STATE_FILE, category: 'definition', kind: 'core', duty: '描述当前研究状态' },

  { path: 'attachments', category: 'inputs', kind: 'optional', duty: '原始输入材料' },
  { path: 'attachments/papers', category: 'inputs', kind: 'optional', duty: '论文/文献原件' },
  { path: 'attachments/datasets', category: 'inputs', kind: 'optional', duty: '数据集原件' },
  { path: 'attachments/figures', category: 'inputs', kind: 'optional', duty: '图片原件' },
  { path: 'attachments/reference', category: 'inputs', kind: 'optional', duty: '参考资料原件' },

  { path: 'plans', category: 'assets', kind: 'core', duty: '针对当前研究的具体研究计划' },
  { path: 'experiments', category: 'assets', kind: 'optional', duty: '实验代码/配置/数据/结果' },
  { path: REVIEW_DIR, category: 'assets', kind: 'optional', duty: '评阅记录：诊断、发现与指导' },
  { path: RESEARCH_DIR, category: 'assets', kind: 'core', duty: '结构化研究资产根' },
  { path: `${RESEARCH_DIR}/evidence`, category: 'assets', kind: 'core', duty: '经过确认的科学证据' },
  { path: `${RESEARCH_DIR}/claims`, category: 'assets', kind: 'core', duty: '科学主张' },
  { path: `${RESEARCH_DIR}/decisions`, category: 'assets', kind: 'core', duty: '研究决策及其依据' },
  { path: `${RESEARCH_DIR}/state-history`, category: 'assets', kind: 'core', duty: 'Research State 历史版本' },
  { path: `${RESEARCH_DIR}/ir`, category: 'assets', kind: 'optional', duty: 'Typed Research IR（IR###.json / states / trace）' },

  { path: 'harness', category: 'runtime', kind: 'optional', duty: 'Harness 执行过程与原始产物根' },
  { path: 'harness/sessions', category: 'runtime', kind: 'optional', duty: '会话记录' },
  { path: 'harness/events', category: 'runtime', kind: 'optional', duty: '运行事件' },
  { path: 'harness/artifacts', category: 'runtime', kind: 'optional', duty: '原始运行产物' },

  { path: 'papers', category: 'outputs', kind: 'optional', duty: 'Paper 及其演化' },
  { path: OUTPUTS_DIR, category: 'outputs', kind: 'optional', duty: '其他成果根' },
  { path: `${OUTPUTS_DIR}/patents`, category: 'outputs', kind: 'optional', duty: 'Patent' },
  { path: `${OUTPUTS_DIR}/reports`, category: 'outputs', kind: 'optional', duty: 'Technical Report' },
  { path: `${OUTPUTS_DIR}/slides`, category: 'outputs', kind: 'optional', duty: 'Presentation' },
]

export function layoutByCategory(): Record<LayoutEntry['category'], LayoutEntry[]> {
  const out = { definition: [], inputs: [], assets: [], outputs: [], runtime: [] } as Record<
    LayoutEntry['category'],
    LayoutEntry[]
  >
  for (const e of WORKSPACE_LAYOUT) out[e.category].push(e)
  return out
}


export function coreDirs(): string[] {
  return WORKSPACE_LAYOUT.filter((e) => e.kind === 'core' && !e.path.endsWith('.md')).map((e) => e.path)
}

export function ensureWorkspaceLayout(workspace: string): string[] {
  const created: string[] = []
  for (const rel of coreDirs()) {
    const abs = join(workspace, rel)
    if (!existsSync(abs)) {
      mkdirSync(abs, { recursive: true })
      created.push(rel)
    }
  }
  return created
}

export function ensureWorkspaceSubdir(workspace: string, relPath: string): string {
  const abs = join(workspace, relPath)
  if (!existsSync(abs)) mkdirSync(abs, { recursive: true })
  return relPath
}

export const EXPERIMENT_SUBDIRS: readonly string[] = ['data', 'src', 'scripts', 'results', 'figures']

export function ensureExperimentLayout(workspace: string, name: string): string[] {
  const created: string[] = []
  const base = `experiments/${name}`
  for (const sub of ['', ...EXPERIMENT_SUBDIRS]) {
    const rel = sub ? `${base}/${sub}` : base
    const abs = join(workspace, rel)
    if (!existsSync(abs)) {
      mkdirSync(abs, { recursive: true })
      created.push(rel)
    }
  }
  return created
}

export const PAPER_SUBDIRS: readonly string[] = ['history', 'latex', 'figures']

export function ensurePaperLayout(workspace: string, paperId: string): string[] {
  const created: string[] = []
  for (const sub of PAPER_SUBDIRS) {
    const rel = `papers/${paperId}/${sub}`
    const abs = join(workspace, rel)
    if (!existsSync(abs)) {
      mkdirSync(abs, { recursive: true })
      created.push(rel)
    }
  }
  return created
}


export interface LayoutStatus extends LayoutEntry {
  present: boolean
  empty: boolean
}

export interface WorkspaceInspection {
  workspace: string
  isResearch: boolean
  entries: LayoutStatus[]
  unexpectedTopLevel: string[]
  unexpectedOutputDirs: string[]
}

const ALLOWED_TOP_LEVEL = new Set([
  PROJECT_FILE,
  RESEARCH_STATE_FILE,
  'workspace',
  'attachments',
  'plans',
  'experiments',
  RESEARCH_DIR,
  'harness',
  'papers',
  OUTPUTS_DIR,
  'skills',
  '.git',
  '.DS_Store',
  'AGENTS.md',
  'AGENTS.local.md',
  'CLAUDE.md',
  'README.md',
])

export function inspectWorkspace(workspace: string): WorkspaceInspection {
  let topLevel: string[] = []
  try {
    topLevel = readdirSync(workspace)
  } catch {
    topLevel = []
  }

  const present = new Set(topLevel)
  const entries: LayoutStatus[] = WORKSPACE_LAYOUT.filter((e) => !e.path.includes('/')).map((e) => {
    const abs = join(workspace, e.path)
    const exists = existsSync(abs)
    let empty = false
    if (exists) {
      try {
        empty = statSync(abs).isDirectory() && readdirSync(abs).length === 0
      } catch {
        empty = false
      }
    }
    return { ...e, present: exists, empty }
  })

  const unexpectedTopLevel = topLevel.filter((t) => !ALLOWED_TOP_LEVEL.has(t) && !t.startsWith('.'))

  let unexpectedOutputDirs: string[] = []
  const outputsPath = join(workspace, OUTPUTS_DIR)
  if (existsSync(outputsPath)) {
    try {
      unexpectedOutputDirs = readdirSync(outputsPath, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .filter((n) => !['patents', 'reports', 'slides'].includes(n))
    } catch {
      unexpectedOutputDirs = []
    }
  }

  return {
    workspace,
    isResearch: present.has(PROJECT_FILE) || present.has(RESEARCH_STATE_FILE),
    entries,
    unexpectedTopLevel,
    unexpectedOutputDirs,
  }
}
