export function mountEventBridge(ctx, options = {}) {
    const capacity = options.capacity && options.capacity > 0 ? options.capacity : 200;
    const buffer = [];
    const counts = {};
    const push = (a) => {
        counts[a.kind] = (counts[a.kind] ?? 0) + 1;
        buffer.push(a);
        if (buffer.length > capacity)
            buffer.splice(0, buffer.length - capacity);
    };
    const now = () => new Date().toISOString();
    const sid = (p) => {
        const id = p.agent?.session?.id;
        return id == null ? undefined : String(id);
    };
    const disposers = [];
    disposers.push(ctx.on('agent/pre-step', (payload, next) => {
        const p = payload;
        const isTurnStart = p.step === 1 || p.step === undefined;
        push({
            kind: isTurnStart ? 'turn-started' : 'step-started',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
            ...(typeof p.step === 'number' ? { step: p.step } : {}),
            detail: `turn ${String(p.turn ?? '?')} step ${String(p.step ?? '?')}`,
        });
        return next();
    }));
    disposers.push(ctx.on('agent/request', (payload, next) => {
        const p = payload;
        push({
            kind: 'model-request',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
            ...(typeof p.step === 'number' ? { step: p.step } : {}),
        });
        return next();
    }));
    disposers.push(ctx.on('agent/assistant-stream', (payload) => {
        const p = payload;
        if (options.recordStreamFrames === true) {
            push({
                kind: 'model-stream',
                at: now(),
                ...(sid(p) ? { sessionId: sid(p) } : {}),
                detail: String(p.frame?.kind ?? 'frame'),
            });
        }
        else {
            counts['model-stream'] = (counts['model-stream'] ?? 0) + 1;
        }
    }));
    disposers.push(ctx.on('agent/request-error', (payload, next) => {
        const p = payload;
        push({
            kind: 'model-error',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
            ...(typeof p.step === 'number' ? { step: p.step } : {}),
            detail: [p.failure?.kind, p.failure?.message].filter(Boolean).join(': ') || 'model request failed',
        });
        return next();
    }));
    disposers.push(ctx.on('agent/turn-stopping', (payload) => {
        const p = payload;
        push({
            kind: 'turn-stopping',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            ...(typeof p.turn === 'number' ? { turn: p.turn } : {}),
        });
    }));
    disposers.push(ctx.on('agent/status', (payload) => {
        const p = payload;
        push({
            kind: 'agent-status',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            detail: String(p.status ?? ''),
        });
    }));
    disposers.push(ctx.on('agent/error', (payload) => {
        const p = payload;
        push({
            kind: 'agent-error',
            at: now(),
            ...(sid(p) ? { sessionId: sid(p) } : {}),
            detail: String(p.error ?? 'agent error'),
        });
    }));
    const bridge = {
        recent(limit) {
            const n = limit && limit > 0 ? limit : buffer.length;
            return buffer.slice(Math.max(0, buffer.length - n));
        },
        forSession(sessionId, limit) {
            const filtered = buffer.filter((a) => a.sessionId === sessionId);
            const n = limit && limit > 0 ? limit : filtered.length;
            return filtered.slice(Math.max(0, filtered.length - n));
        },
        counts() {
            return { ...counts };
        },
        clear() {
            buffer.length = 0;
            for (const k of Object.keys(counts))
                delete counts[k];
        },
    };
    return {
        bridge,
        dispose: () => {
            for (const d of disposers) {
                try {
                    d();
                }
                catch {
                }
            }
            disposers.length = 0;
        },
    };
}
//# sourceMappingURL=runtime-events.js.map