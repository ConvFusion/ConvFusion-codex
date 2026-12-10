
export interface CategoryCode {
  categoryId: string
  code: string
  order: number
  label: string
  labelEn: string
}

export const CATEGORY_CODES: readonly CategoryCode[] = [
  { categoryId: 'global-capabilities', code: 'C00', order: 0, label: '全局能力', labelEn: 'Global Capabilities' },
  { categoryId: 'research-understanding', code: 'C01', order: 1, label: '理解输入', labelEn: 'Research Understanding' },
  { categoryId: 'literature', code: 'C02', order: 2, label: '文献调研', labelEn: 'Literature' },
  { categoryId: 'innovation', code: 'C03', order: 3, label: '创新假设', labelEn: 'Innovation' },
  { categoryId: 'research-planning', code: 'C04', order: 4, label: '研究计划', labelEn: 'Research Planning' },
  { categoryId: 'resource-estimation', code: 'C05', order: 5, label: '资源估计', labelEn: 'Resource Estimation' },
  { categoryId: 'research-decision', code: 'C06', order: 6, label: '研究决策', labelEn: 'Research Decision' },
  { categoryId: 'experiment', code: 'C07', order: 7, label: '实验验证', labelEn: 'Experiment' },
  { categoryId: 'academic-writing', code: 'C08', order: 8, label: '论文写作', labelEn: 'Academic Writing' },
  { categoryId: 'review', code: 'C09', order: 9, label: '工作评阅', labelEn: 'Review' },
]

export interface SkillCodeEntry {
  code: string
  label: string
}

export const SKILL_CODES: Readonly<Record<string, SkillCodeEntry>> = {
  'research-process': { code: 'C00P01', label: '研究过程定义' },

  'input-understanding': { code: 'C01P01', label: '输入理解' },
  'research-intent-assessment': { code: 'C01P02', label: '研究意图判断' },
  'research-topic-proposal': { code: 'C01P03', label: '提出研究话题' },
  'research-domain-profiling': { code: 'C01P04', label: '研究领域画像' },
  'research-foundation-assessment': { code: 'C01P05', label: '研究基础评估' },
  'research-direction-steering': { code: 'C01P06', label: '研究方向引导' },

  'literature-search': { code: 'C02P01', label: '文献检索' },
  'literature-screening': { code: 'C02P02', label: '文献筛选' },
  'paper-fulltext-download': { code: 'C02P03', label: '论文全文下载' },
  'literature-review': { code: 'C02P04', label: '文献综述' },
  'research-landscape': { code: 'C02P05', label: '研究全景' },

  'research-theme-generation': { code: 'C03P01', label: '生成研究主题' },
  'innovation-gap-analysis': { code: 'C03P02', label: '创新缺口分析' },
  'idea-novelty-assessment': { code: 'C03P03', label: '新颖性评估' },
  'hypothesis-formulation': { code: 'C03P04', label: '假设形式化' },
  'contribution-design': { code: 'C03P05', label: '贡献设计' },

  'research-strategy-portfolio': { code: 'C04P01', label: '研究策略组合' },
  'research-method-design': { code: 'C04P02', label: '研究方法设计' },
  'experiment-pipeline-design': { code: 'C04P03', label: '实验流水线设计' },
  'plan-risk-assessment': { code: 'C04P04', label: '计划风险评估' },
  'research-risk-assessment': { code: 'C04P05', label: '研究风险评估' },

  'resource-requirement-estimation': { code: 'C05P01', label: '资源需求估算' },
  'infrastructure-cost-selection': { code: 'C05P02', label: '基础设施选型' },
  'feasibility-cost-and-resource-plan': { code: 'C05P03', label: '可行性与资源规划' },

  'research-topic-ranking': { code: 'C06P01', label: '研究主题排序' },
  'research-direction': { code: 'C06P02', label: '研究方向收敛' },
  'research-direction-selection': { code: 'C06P03', label: '研究方向选择' },
  'go-no-go-decision': { code: 'C06P04', label: '继续/放弃决策' },

  'experiment-design': { code: 'C07P01', label: '实验设计' },
  'simulation-baseline': { code: 'C07P02', label: '仿真实验' },
  'dataset-selection': { code: 'C07P03', label: '数据集选择' },
  'baseline-selection': { code: 'C07P04', label: '基线选择' },
  'evaluation-protocol': { code: 'C07P05', label: '评测协议' },
  'ablation-design': { code: 'C07P06', label: '消融设计' },
  'reproducible-implementation-spec': { code: 'C07P07', label: '可复现实现规范' },
  'method-implementation-spec': { code: 'C07P11', label: '方法实现规格' },
  'result-analysis': { code: 'C07P08', label: '结果分析' },
  'comparative-analysis': { code: 'C07P09', label: '对比分析' },
  'evidence-assessment': { code: 'C07P10', label: '证据评估' },

  'venue-fit-decision': { code: 'C08P01', label: '投稿渠道决策' },
  'paper-architecture': { code: 'C08P02', label: '论文架构' },
  'research-narrative': { code: 'C08P03', label: '研究叙事' },
  'section-drafting': { code: 'C08P04', label: '章节起草' },
  'equation-formalization': { code: 'C08P05', label: '公式形式化' },
  'visual-evidence-selection': { code: 'C08P06', label: '图表证据选择' },
  'paper-diagrams': { code: 'C08P07', label: '论文配图' },
  'manuscript-revision': { code: 'C08P08', label: '手稿修订' },
  'submission-compile-and-format': { code: 'C08P09', label: '投稿编译与格式化' },
  'technical-report-writing': { code: 'C08P10', label: '技术报告写作' },
  'patent-drafting': { code: 'C08P11', label: '专利撰写' },
  'presentation-design': { code: 'C08P12', label: '演讲设计' },

  'research-direction-review': { code: 'C09P01', label: '选题方向评阅' },
  'research-quality-review': { code: 'C09P02', label: '研究工作质量评阅' },
  'experimental-evidence-review': { code: 'C09P03', label: '实验与证据评阅' },
  'paper-claim-review': { code: 'C09P04', label: '论文与主张评阅' },
  'pre-submission-review': { code: 'C09P05', label: '投稿前评阅' },
}


export function skillCode(skillId: string): string | undefined {
  return SKILL_CODES[skillId]?.code
}

export function skillLabel(skillId: string): string | undefined {
  return SKILL_CODES[skillId]?.label
}

export function skillIdByCode(code: string): string | undefined {
  const key = code.trim().toUpperCase()
  if (!key) return undefined
  for (const [skillId, entry] of Object.entries(SKILL_CODES)) {
    if (entry.code === key) return skillId
  }
  return undefined
}

export function looksLikeSkillCode(key: string): boolean {
  return /^C\d{2}P\d{2}$/i.test(key.trim())
}

export function categoryCodeInfo(categoryId: string | undefined): CategoryCode | undefined {
  if (!categoryId) return undefined
  const group = categoryId.includes('/') ? categoryId.split('/')[0] : categoryId
  return CATEGORY_CODES.find((c) => c.categoryId === group)
}

export function categoryCode(categoryId: string | undefined): string | undefined {
  return categoryCodeInfo(categoryId)?.code
}

export function skillSortKey(skillId: string): string {
  const code = SKILL_CODES[skillId]?.code
  if (code) return code
  return `Z${skillId}`
}

export function sortByCode<T>(items: readonly T[], idOf: (item: T) => string): T[] {
  return [...items].sort((a, b) => skillSortKey(idOf(a)).localeCompare(skillSortKey(idOf(b))))
}


export interface CodeValidation {
  mapped: number
  unmapped: string[]
  orphans: string[]
  duplicates: Array<{ code: string; skillIds: string[] }>
  malformed: Array<{ skillId: string; code: string }>
  missingLabels: string[]
  ok: boolean
}

export function validateSkillCodes(skillIds: readonly string[]): CodeValidation {
  const present = new Set(skillIds)
  const unmapped = skillIds.filter((id) => !SKILL_CODES[id]).sort()
  const orphans = Object.keys(SKILL_CODES)
    .filter((id) => !present.has(id))
    .sort()

  const byCode = new Map<string, string[]>()
  const malformed: Array<{ skillId: string; code: string }> = []
  const missingLabels: string[] = []
  for (const [skillId, entry] of Object.entries(SKILL_CODES)) {
    if (!/^C\d{2}P\d{2}$/.test(entry.code)) malformed.push({ skillId, code: entry.code })
    if (!entry.label.trim()) missingLabels.push(skillId)
    const list = byCode.get(entry.code) ?? []
    list.push(skillId)
    byCode.set(entry.code, list)
  }
  const duplicates = [...byCode.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([code, skillIds]) => ({ code, skillIds: skillIds.sort() }))

  return {
    mapped: skillIds.filter((id) => SKILL_CODES[id]).length,
    unmapped,
    orphans,
    duplicates,
    malformed,
    missingLabels: missingLabels.sort(),
    ok:
      unmapped.length === 0 &&
      orphans.length === 0 &&
      duplicates.length === 0 &&
      malformed.length === 0 &&
      missingLabels.length === 0,
  }
}
