
export type PaperLevelSystem = 'JCR' | 'CCF'

export interface PaperLevel {
  system: PaperLevelSystem
  level: number | string
}

export const PAPER_CONDITION_TYPES = ['PAPER_ACCEPTED', 'PAPER_PUBLISHED'] as const

export function isPaperCondition(type: string | null | undefined): boolean {
  return (PAPER_CONDITION_TYPES as readonly string[]).includes(type ?? '')
}

export const JCR_LEVELS: readonly number[] = [1, 2, 3, 4]

export const CCF_LEVELS: readonly string[] = ['A', 'B', 'C']

export function levelOptions(system: PaperLevelSystem): readonly (number | string)[] {
  return system === 'CCF' ? CCF_LEVELS : JCR_LEVELS
}

export function asJcrLevel(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number.NaN
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : null
}

export function asCcfLevel(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toUpperCase()
  return (CCF_LEVELS as readonly string[]).includes(s) ? s : null
}

export function levelQuery(level: PaperLevel | null | undefined): {
  jcrLevel?: number
  ccfLevel?: string
} {
  if (!level) return {}
  if (level.system === 'JCR') {
    const n = asJcrLevel(level.level)
    return n === null ? {} : { jcrLevel: n }
  }
  const s = asCcfLevel(level.level)
  return s === null ? {} : { ccfLevel: s }
}

export function encodeLevel(level: PaperLevel | null | undefined): string {
  if (!level) return ''
  if (level.system === 'JCR') {
    const n = asJcrLevel(level.level)
    return n === null ? '' : `JCR:${n}`
  }
  const s = asCcfLevel(level.level)
  return s === null ? '' : `CCF:${s}`
}

export function decodeLevel(value: string | null | undefined): PaperLevel | null {
  const raw = (value ?? '').trim()
  const sep = raw.indexOf(':')
  if (sep <= 0) return null
  const system = raw.slice(0, sep).toUpperCase()
  const rest = raw.slice(sep + 1)
  if (system === 'JCR') {
    const n = asJcrLevel(Number(rest))
    return n === null ? null : { system: 'JCR', level: n }
  }
  if (system === 'CCF') {
    const s = asCcfLevel(rest)
    return s === null ? null : { system: 'CCF', level: s }
  }
  return null
}

export function paperLevelText(level: PaperLevel | null | undefined): {
  key: string
  params: { level: string }
} | null {
  if (!level) return null
  if (level.system === 'JCR') {
    const n = asJcrLevel(level.level)
    return n === null ? null : { key: 'community.mentor.level.JCR', params: { level: String(n) } }
  }
  const s = asCcfLevel(level.level)
  return s === null ? null : { key: 'community.mentor.level.CCF', params: { level: s } }
}

export function paperLevelOf(
  condition: { jcrLevel?: number | null; ccfLevel?: string | null } | null | undefined,
): PaperLevel | null {
  const jcr = asJcrLevel(condition?.jcrLevel)
  if (jcr !== null) return { system: 'JCR', level: jcr }
  const ccf = asCcfLevel(condition?.ccfLevel)
  if (ccf !== null) return { system: 'CCF', level: ccf }
  return null
}
