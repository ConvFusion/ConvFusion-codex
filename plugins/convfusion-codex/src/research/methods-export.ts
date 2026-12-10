
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isMethodSkill, listSystemSkills, type SkillDocument } from './skills.js'
import { CATEGORY_CODES, categoryCodeInfo } from './skill-codes.js'
import {
  CUSTOMIZABLE_SECTIONS,
  composeSkillContent,
  sectionBase,
  type SkillCustomizationStore,
} from './skill-customization.js'

export const METHODS_EXPORT_FILE = 'research/methods-export.md'

export interface MethodsExportOptions {
  full?: boolean
  store?: SkillCustomizationStore
  now?: Date
}

export interface MethodsExportResult {
  markdown: string
  skillCount: number
  categoryCount: number
  bytes: number
  full: boolean
}

interface CategoryGroup {
  code: string
  label: string
  labelEn: string
  skills: SkillDocument[]
}

function groupByCategory(docs: readonly SkillDocument[]): CategoryGroup[] {
  const groups = new Map<string, CategoryGroup>()
  for (const doc of docs) {
    const groupId = doc.category?.includes('/') ? doc.category.split('/')[0] : (doc.category ?? '')
    const info = categoryCodeInfo(groupId)
    const key = info?.code ?? 'C99'
    if (!groups.has(key)) {
      groups.set(key, {
        code: key,
        label: info?.label ?? '未分类',
        labelEn: info?.labelEn ?? 'Uncategorized',
        skills: [],
      })
    }
    groups.get(key)!.skills.push(doc)
  }
  return [...groups.values()].sort((a, b) => a.code.localeCompare(b.code))
}

function skillHeading(doc: SkillDocument, categoryLabel: string): string {
  const code = doc.code ?? doc.id
  const parts = [code, categoryLabel, doc.label ?? doc.name].filter(Boolean)
  return `### ${parts.join(' · ')}`
}

function renderSkillBody(
  doc: SkillDocument,
  opts: { full: boolean; customizations: Record<string, Record<string, string>> },
): string {
  if (opts.full) {
    const body = composeSkillContent(doc.body, opts.customizations[doc.id])
    return `${body.trim()}\n`
  }

  const parts: string[] = []
  for (const section of CUSTOMIZABLE_SECTIONS) {
    const base = sectionBase(doc, section).trim()
    const userText = (opts.customizations[doc.id]?.[section] ?? '').trim()
    if (!base && !userText) continue
    parts.push(`#### ${section}`, '')
    if (base) parts.push(base, '')
    if (userText) parts.push('> **用户补充**', '>', ...userText.split('\n').map((l) => `> ${l}`), '')
  }
  return parts.length > 0 ? `${parts.join('\n').trim()}\n` : ''
}

export function buildMethodsExport(opts: MethodsExportOptions = {}): MethodsExportResult {
  const full = opts.full === true
  const docs = listSystemSkills().filter(isMethodSkill)
  const customizations = opts.store?.load() ?? {}
  const groups = groupByCategory(docs)
  const now = opts.now ?? new Date()

  const customizedCount = Object.values(customizations).reduce(
    (n, sections) => n + Object.values(sections).filter((t) => t.trim()).length,
    0,
  )

  const head: string[] = [
    '# ConvFusion 研究方法导出',
    '',
    `> 编号规则：\`CxxPyy\` —— 类别 \`C01\`–\`C09\` 按研究过程排序（理解输入 → 文献调研 → 创新假设 → 研究计划 → 资源估计 → 研究决策 → 实验验证 → 论文写作 → 工作评阅），类别内 \`P01\`–\`Pnn\`。`,
    `> 导出时间：${now.toISOString()}`,
    `> 技能：${docs.length} · 类别：${groups.length} · 用户定制：${customizedCount} 处`,
    full
      ? '> 内容：**完整正文**（含 `Source Prompts` 逐字历史提示词）。'
      : '> 内容：7 个可定制章节的生效版本（Purpose / When to Use / Prerequisites / Research Method / Reasoning Guidance / Evidence Requirements / Expected Output）。如需完整正文，用 `/research 导出研究方法 --full`。',
    '>',
    '> 导入/合并时以 `### CxxPyy` 为锚点按编号对齐。',
    '',
    '---',
    '',
  ]

  const body: string[] = []
  for (const group of groups) {
    body.push(`## ${group.code} · ${group.label}（${group.labelEn}）`, '')
    for (const doc of group.skills) {
      body.push(skillHeading(doc, group.label), '')
      if (!full) {
        const meta = [`技能 id：\`${doc.id}\``]
        if (doc.code) meta.push(`编号 \`${doc.code}\``)
        if (doc.label && doc.label !== doc.name) meta.push(`英文名 ${doc.name}`)
        body.push(`> ${meta.join(' · ')}`, '')
      }
      const rendered = renderSkillBody(doc, { full, customizations })
      if (rendered) body.push(rendered)
      else body.push('_（该技能没有可导出的章节）_', '')
    }
  }

  const markdown = `${[...head, ...body].join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
  return {
    markdown,
    skillCount: docs.length,
    categoryCount: groups.length,
    bytes: markdown.length,
    full,
  }
}

export function writeMethodsExport(
  workspace: string,
  opts: MethodsExportOptions & { path?: string } = {},
): MethodsExportResult & { path: string } {
  const result = buildMethodsExport(opts)
  const rel = opts.path?.trim() || METHODS_EXPORT_FILE
  const abs = join(workspace, rel)
  const dir = abs.slice(0, abs.lastIndexOf('/'))
  if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true })
  writeFileSync(abs, result.markdown, 'utf8')
  return { ...result, path: rel }
}

export function categoryCodeTable(): Array<{ code: string; label: string; labelEn: string }> {
  return CATEGORY_CODES.map((c) => ({ code: c.code, label: c.label, labelEn: c.labelEn }))
}
