import { STAGE_SIGNALS, buildSignalContext, judgeSignal } from './stage-signals.js';
export function parsePrerequisites(content) {
    if (!content)
        return undefined;
    const out = [];
    for (const raw of content.split(/\r?\n/)) {
        const line = raw.trim();
        const m = /^requires:\s*(.+)$/i.exec(line);
        if (!m) {
            if (out.length > 0 && (line.startsWith('```') || line !== ''))
                break;
            continue;
        }
        const body = m[1];
        const idx = body.indexOf('|');
        let req = body;
        let note = '';
        if (idx >= 0) {
            req = body.slice(0, idx).trim();
            note = body.slice(idx + 1).trim();
        }
        else {
            req = body.trim();
        }
        const signals = req.split('/').map((s) => s.trim()).filter(Boolean);
        if (signals.length === 0)
            continue;
        out.push({ signals, note });
    }
    return out.length > 0 ? out : undefined;
}
export function isKnownSignal(signal) {
    return STAGE_SIGNALS.includes(signal);
}
export function assessPrerequisites(skills, ctx) {
    const out = [];
    for (const { id, content } of skills) {
        const prerequisites = parsePrerequisites(content) ?? [];
        const unmet = [];
        for (const line of prerequisites) {
            let lineSatisfied = false;
            const missingSignals = [];
            for (const signal of line.signals) {
                if (!isKnownSignal(signal)) {
                    lineSatisfied = true;
                    continue;
                }
                const j = judgeSignal(ctx, signal);
                if (j.satisfied)
                    lineSatisfied = true;
                else
                    missingSignals.push(signal);
            }
            if (!lineSatisfied)
                unmet.push({ signals: line.signals, note: line.note, missingSignals });
        }
        out.push({ skillId: id, prerequisites, unmet, satisfied: unmet.length === 0 });
    }
    return out;
}
export function assessPrerequisitesForSkill(workspace, skill) {
    const ctx = buildSignalContext(workspace);
    return assessPrerequisites([skill], ctx)[0];
}
export function renderUnmetPrerequisites(status) {
    return status.unmet
        .map((u) => (u.note ? `${u.signals.join(' / ')}（${u.note}）` : u.signals.join(' / ')))
        .join('；');
}
//# sourceMappingURL=prerequisites.js.map