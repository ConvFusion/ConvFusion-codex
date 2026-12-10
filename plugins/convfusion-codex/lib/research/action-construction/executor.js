import { conditionOk, specFor, trueH } from './environment.js';
function sortedUnique(values) {
    return [...new Set(values.map((v) => Math.trunc(v)))].sort((a, b) => a - b);
}
function armsForFocus(env, focus, maxArms) {
    const th = trueH(env);
    const scores = [];
    for (let arm = 0; arm < env.m; arm++) {
        let score = 0;
        for (let h = 0; h < env.k; h++)
            if (th[h] === arm)
                score += focus[h];
        scores.push({ arm, score });
    }
    scores.sort((a, b) => b.score - a.score || a.arm - b.arm);
    return sortedUnique(scores.slice(0, maxArms).map((s) => s.arm));
}
function targetFocus(env, target, spec) {
    const uniform = 1 / env.k;
    const w = new Array(env.k).fill(0.2 / Math.max(1, env.k - 1));
    w[target] = 0.8;
    const sum = w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < w.length; i++)
        w[i] /= sum;
    const sharp = 0.5 + 0.5 * spec.resolution_pressure;
    return w.map((x) => sharp * x + (1 - sharp) * uniform);
}
export function readingSet(action, env) {
    const spec = specFor(action);
    const hasTarget = action.target !== null && action.target !== undefined;
    const hasArms = action.arms !== null && action.arms !== undefined;
    const hasN = action.n !== null && action.n !== undefined;
    if (hasArms && hasN) {
        return [{ arms: sortedUnique(action.arms), n: Math.trunc(action.n) }];
    }
    const nOptions = hasN
        ? [Math.trunc(action.n)]
        : [spec.n_default, spec.n_generous];
    let candidates;
    if (hasArms) {
        const arms = sortedUnique(action.arms);
        candidates = nOptions.map((n) => ({ arms, n }));
    }
    else if (hasTarget) {
        const arms = armsForFocus(env, targetFocus(env, action.target, spec), spec.max_arms_default);
        candidates = nOptions.map((n) => ({ arms, n }));
    }
    else {
        const generic = [0];
        const broad = [0, 1];
        const scan = [0, 1, 2, 3];
        candidates = [
            { arms: generic, n: spec.n_default },
            { arms: broad, n: spec.n_default },
            { arms: scan, n: spec.n_default },
            { arms: generic, n: Math.min(spec.n_generous, 4) },
        ];
    }
    const seen = new Set();
    const out = [];
    for (const candidate of candidates) {
        const key = `${candidate.arms.join(',')}|${candidate.n}`;
        if (seen.has(key))
            continue;
        if (!conditionOk(env, candidate.arms))
            continue;
        seen.add(key);
        out.push(candidate);
    }
    return out.length > 0 ? out : [{ arms: [0], n: 2 }];
}
export function guessRate(quantifications) {
    if (quantifications.length === 0)
        return 1;
    return 1 - 1 / quantifications.length;
}
//# sourceMappingURL=executor.js.map