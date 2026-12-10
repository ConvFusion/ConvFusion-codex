
import { conditionOk, specFor, trueH } from './environment.js'
import type { Design, Env, Quantification } from './types.js'

function sortedUnique(values: readonly number[]): number[] {
  return [...new Set(values.map((v) => Math.trunc(v)))].sort((a, b) => a - b)
}

function armsForFocus(env: Env, focus: readonly number[], maxArms: number): number[] {
  const th = trueH(env)
  const scores: Array<{ arm: number; score: number }> = []
  for (let arm = 0; arm < env.m; arm++) {
    let score = 0
    for (let h = 0; h < env.k; h++) if (th[h] === arm) score += focus[h]
    scores.push({ arm, score })
  }
  scores.sort((a, b) => b.score - a.score || a.arm - b.arm)
  return sortedUnique(scores.slice(0, maxArms).map((s) => s.arm))
}

function targetFocus(env: Env, target: number, spec: { resolution_pressure: number }): number[] {
  const uniform = 1 / env.k
  const w = new Array<number>(env.k).fill(0.2 / Math.max(1, env.k - 1))
  w[target] = 0.8
  const sum = w.reduce((a, b) => a + b, 0)
  for (let i = 0; i < w.length; i++) w[i] /= sum
  const sharp = 0.5 + 0.5 * spec.resolution_pressure
  return w.map((x) => sharp * x + (1 - sharp) * uniform)
}

export function readingSet(action: Design, env: Env): Quantification[] {
  const spec = specFor(action)
  const hasTarget = action.target !== null && action.target !== undefined
  const hasArms = action.arms !== null && action.arms !== undefined
  const hasN = action.n !== null && action.n !== undefined

  if (hasArms && hasN) {
    return [{ arms: sortedUnique(action.arms as number[]), n: Math.trunc(action.n as number) }]
  }

  const nOptions = hasN
    ? [Math.trunc(action.n as number)]
    : [spec.n_default, spec.n_generous]

  let candidates: Quantification[]
  if (hasArms) {
    const arms = sortedUnique(action.arms as number[])
    candidates = nOptions.map((n) => ({ arms, n }))
  } else if (hasTarget) {
    const arms = armsForFocus(
      env,
      targetFocus(env, action.target as number, spec),
      spec.max_arms_default,
    )
    candidates = nOptions.map((n) => ({ arms, n }))
  } else {
    const generic = [0]
    const broad = [0, 1]
    const scan = [0, 1, 2, 3]
    candidates = [
      { arms: generic, n: spec.n_default },
      { arms: broad, n: spec.n_default },
      { arms: scan, n: spec.n_default },
      { arms: generic, n: Math.min(spec.n_generous, 4) },
    ]
  }

  const seen = new Set<string>()
  const out: Quantification[] = []
  for (const candidate of candidates) {
    const key = `${candidate.arms.join(',')}|${candidate.n}`
    if (seen.has(key)) continue
    if (!conditionOk(env, candidate.arms)) continue
    seen.add(key)
    out.push(candidate)
  }
  return out.length > 0 ? out : [{ arms: [0], n: 2 }]
}

export function guessRate(quantifications: readonly Quantification[]): number {
  if (quantifications.length === 0) return 1
  return 1 - 1 / quantifications.length
}
