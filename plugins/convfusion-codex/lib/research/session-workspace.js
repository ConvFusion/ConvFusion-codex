import { isAbsolute, resolve } from 'node:path';
import { researchWorkspaceOf } from './workspace.js';
export function sessionStoreOf(ctx) {
    try {
        const store = ctx.get('sessions');
        if (store && typeof store.get === 'function')
            return store;
    }
    catch {
    }
    return undefined;
}
export function resolveSessionWorkspace(ctx, sessionId) {
    const id = typeof sessionId === 'string' ? sessionId.trim() : '';
    if (!id)
        return undefined;
    try {
        const cwd = sessionStoreOf(ctx)?.get(id)?.header?.cwd;
        if (typeof cwd === 'string' && cwd.trim())
            return isAbsolute(cwd) ? resolve(cwd) : resolve(process.cwd(), cwd);
    }
    catch {
    }
    return undefined;
}
export function researchTargetsForSession(ctx, sessionId) {
    const session = resolveSessionWorkspace(ctx, sessionId);
    if (!session)
        return undefined;
    return { session, root: researchWorkspaceOf(session) };
}
//# sourceMappingURL=session-workspace.js.map