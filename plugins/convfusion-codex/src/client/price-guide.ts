
export interface PriceGuideLike {
  minAllowed: number
  recommendedMin: number
  recommendedMax: number
  tokenValueFen: number
  tiers: Array<{ jcrLevel: number; ccfLevel: string | null; label: string; tokens: number }>
}

export interface PriceOption {
  tokens: number
  label: string
}

export const MAX_ASKING_FEE = 1_000_000

export function priceOptionsOf(guide: PriceGuideLike | null | undefined): PriceOption[] {
  if (!guide || !Array.isArray(guide.tiers)) return []
  const seen = new Set<number>()
  const out: PriceOption[] = []
  for (const tier of [...guide.tiers].sort((a, b) => a.tokens - b.tokens)) {
    const tokens = Number(tier.tokens)
    if (!Number.isSafeInteger(tokens) || tokens < 1 || tokens > MAX_ASKING_FEE || seen.has(tokens)) continue
    seen.add(tokens)
    out.push({ tokens, label: String(tier.label ?? '') })
  }
  return out
}

export function defaultPriceOf(guide: PriceGuideLike | null | undefined): number | undefined {
  return priceOptionsOf(guide)[0]?.tokens
}

export function normalizePrice(input: string | number | null | undefined): number | null {
  if (typeof input === 'number') {
    return Number.isInteger(input) && input > 0 ? input : null
  }
  const text = String(input ?? '').trim()
  if (!text) return null
  if (!/^\d+$/.test(text)) return null
  const n = Number(text)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

export function validatePrice(
  tokens: number | null,
  guide: PriceGuideLike | null | undefined,
): 'empty' | 'tooHigh' | null {
  if (tokens === null || !Number.isSafeInteger(tokens) || tokens < 1) return 'empty'
  if (tokens > MAX_ASKING_FEE) return 'tooHigh'
  const min = guide && Number.isFinite(guide.minAllowed) ? Math.trunc(guide.minAllowed) : 1
  if (tokens < Math.max(1, min)) return 'empty'
  return null
}

export function formatTokenYuan(
  tokens: number | null,
  tokenValueFen: number | null | undefined,
): string | null {
  if (tokens === null || typeof tokenValueFen !== 'number' || !Number.isFinite(tokenValueFen)) return null
  const fen = tokens * tokenValueFen
  const yuan = fen / 100
  const text = Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
  const grouped = text.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `¥${grouped}`
}
