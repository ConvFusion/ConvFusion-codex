import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { appendTrace, isIRWriteError, latestState, nextStateId, readIR, saveIR, writeState, } from './store.js';
import { listEvidence } from '../evidence.js';
import { readClaim } from '../claims.js';
function err(code, field, message, repair) {
    return { code, layer: 'transition', field, message, repair };
}
/** 转移验证只检查引用、产物和证据能否支持执行，科学判断由研究者负责。 */
export function validateTransition(workspace, input) {
    const errors = [];
    const ir = readIR(workspace, input.irId);
    if (!ir) {
        return {
            status: 'failed',
            errors: [err('R204', 'irId', `Unknown IR "${input.irId}".`, 'fix_ir_reference')],
            warnings: [],
        };
    }
    if (typeof input.revision === 'number' && input.revision !== ir.revision) {
        errors.push(err('R205', 'revision', `Stale IR revision: transition targets r${input.revision}, current is r${ir.revision}.`, 'reload_current_revision'));
    }
    const knownEvidence = new Set(listEvidence(workspace).map((e) => e.id));
    const reqIds = new Set(ir.evidenceRequirements.map((r) => r.id));
    const stepIds = new Set(ir.plan.steps.map((s) => s.id));
    for (const s of input.satisfies ?? []) {
        if (!reqIds.has(s.requirement)) {
            errors.push(err('R204', 'satisfies', `Unknown evidence requirement "${s.requirement}".`, 'fix_requirement_reference'));
        }
        if (!knownEvidence.has(s.evidence)) {
            errors.push(err('R202', 'satisfies', `Evidence "${s.evidence}" does not exist — a requirement cannot be satisfied by unknown evidence.`, 'record_evidence_first'));
        }
    }
    for (const c of input.completed ?? []) {
        const step = ir.plan.steps.find((s) => s.id === c.step);
        if (!step) {
            errors.push(err('R204', 'completed', `Unknown plan step "${c.step}".`, 'fix_step_reference'));
            continue;
        }
        const artifact = (c.artifact ?? step.artifactPath ?? '').trim();
        if (step.artifact && !artifact) {
            errors.push(err('R203', `plan.steps.${step.id}`, `Completed action "${step.id}" has no recorded artifact (expected: ${step.artifact}).`, 'record_artifact_path'));
            continue;
        }
        if (artifact) {
            const abs = isAbsolute(artifact) ? artifact : join(workspace, artifact);
            if (!existsSync(abs)) {
                errors.push(err('R203', `plan.steps.${step.id}`, `Recorded artifact "${artifact}" does not exist on disk.`, 'fix_artifact_path'));
            }
        }
    }
    for (const c of input.claims ?? []) {
        const claim = readClaim(workspace, c.claim);
        if (!claim) {
            errors.push(err('R204', 'claims', `Unknown claim "${c.claim}".`, 'fix_claim_reference'));
            continue;
        }
        if (c.status === 'supported' || c.status === 'verified') {
            const backing = listEvidence(workspace).filter((e) => e.supports.includes(claim.id) && e.status !== 'superseded' && e.status !== 'rejected');
            if (!backing.length) {
                errors.push(err('R201', `claims.${claim.id}`, `Claim ${claim.id} cannot be marked ${c.status}: no recorded evidence supports it.`, 'record_supporting_evidence'));
            }
        }
    }
    return { status: errors.length ? 'failed' : 'valid', errors, warnings: [] };
}
export function applyTransition(workspace, input) {
    const report = validateTransition(workspace, input);
    if (report.status === 'failed')
        return { ok: false, errors: report.errors };
    const ir = readIR(workspace, input.irId);
    const next = JSON.parse(JSON.stringify(ir));
    for (const s of input.satisfies ?? []) {
        const req = next.evidenceRequirements.find((r) => r.id === s.requirement);
        if (!req)
            continue;
        const set = new Set(req.satisfiedBy ?? []);
        set.add(s.evidence);
        req.satisfiedBy = [...set].sort();
    }
    for (const c of input.completed ?? []) {
        const step = next.plan.steps.find((st) => st.id === c.step);
        if (!step)
            continue;
        step.status = 'completed';
        if (c.artifact)
            step.artifactPath = c.artifact;
        else if (!step.artifactPath && step.artifact)
            step.artifactPath = step.artifact;
    }
    next.revision = ir.revision + 1;
    const saved = saveIR(workspace, next);
    if (isIRWriteError(saved))
        return { ok: false, errors: [err('R204', 'ir', saved.error, 'retry_transition')] };
    const parent = latestState(workspace);
    const completedActions = (input.completed ?? []).map((c) => c.step);
    const pendingActions = next.plan.steps.filter((s) => s.status !== 'completed').map((s) => s.id);
    const evidence = [...new Set((input.satisfies ?? []).map((s) => s.evidence))].sort();
    const state = {
        stateId: nextStateId(workspace),
        ...(parent ? { parentStateId: parent.stateId } : {}),
        createdAt: new Date().toISOString(),
        irId: saved.id,
        irRevision: saved.revision,
        ...(input.decisionId ? { decisionId: input.decisionId } : {}),
        completedActions,
        pendingActions,
        evidence,
        requirementsSatisfied: (input.satisfies ?? []).map((s) => ({ requirement: s.requirement, evidence: s.evidence })),
        claimsUpdated: (input.claims ?? []).map((c) => ({ claim: c.claim, status: c.status })),
        provenance: {
            ...(input.agent ? { agent: input.agent } : {}),
            ...(input.note ? { note: input.note } : {}),
        },
    };
    const written = writeState(workspace, state);
    if (isIRWriteError(written))
        return { ok: false, errors: [err('R204', 'state', written.error, 'retry_transition')] };
    const trace = {
        at: state.createdAt,
        stateId: state.stateId,
        ...(state.parentStateId ? { parentStateId: state.parentStateId } : {}),
        irId: saved.id,
        irRevision: saved.revision,
        ...(input.decisionId ? { decisionId: input.decisionId } : {}),
        evidence,
        summary: `${state.stateId} ← ${state.parentStateId ?? '∅'} · ${saved.id} r${saved.revision}` +
            `${input.decisionId ? ` · ${input.decisionId}` : ''}` +
            ` · completed[${completedActions.join(',') || '—'}] · evidence[${evidence.join(',') || '—'}]`,
    };
    appendTrace(workspace, trace);
    return { ok: true, state: written, ir: saved, trace };
}
export function evidenceCoverage(workspace, irId) {
    const ir = readIR(workspace, irId);
    if (!ir)
        return { ok: false, error: `找不到 IR \`${irId}\`。` };
    const known = new Set(listEvidence(workspace).map((e) => e.id));
    const items = ir.evidenceRequirements.map((r) => {
        const claimed = r.satisfiedBy ?? [];
        const inStore = claimed.filter((e) => known.has(e));
        return { requirement: r.id, type: r.type, claimed, inStore, satisfied: inStore.length > 0 };
    });
    const satisfied = items.filter((i) => i.satisfied).length;
    return {
        ok: true,
        irId: ir.id,
        revision: ir.revision,
        required: items.length,
        satisfied,
        coverage: items.length ? Number((satisfied / items.length).toFixed(3)) : 0,
        items,
    };
}
//# sourceMappingURL=transition.js.map