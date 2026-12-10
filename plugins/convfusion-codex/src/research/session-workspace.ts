
import { isAbsolute, resolve } from 'node:path'
import { researchWorkspaceOf } from './workspace.js'

export interface SessionStoreLike {
  get(id: string): { header?: { cwd?: string } } | undefined
}

export interface ServiceLookupLike {
  get(name: string): unknown
}

export function sessionStoreOf(ctx: ServiceLookupLike): SessionStoreLike | undefined {
  try {
    const store = ctx.get('sessions')
    if (store && typeof (store as SessionStoreLike).get === 'function') return store as SessionStoreLike
  } catch {
  }
  return undefined
}

export function resolveSessionWorkspace(ctx: ServiceLookupLike, sessionId: string | undefined): string | undefined {
  const id = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!id) return undefined
  try {
    const cwd = sessionStoreOf(ctx)?.get(id)?.header?.cwd
    if (typeof cwd === 'string' && cwd.trim()) return isAbsolute(cwd) ? resolve(cwd) : resolve(process.cwd(), cwd)
  } catch {
  }
  return undefined
}

export function researchTargetsForSession(
  ctx: ServiceLookupLike,
  sessionId: string | undefined,
): { session: string; root: string } | undefined {
  const session = resolveSessionWorkspace(ctx, sessionId)
  if (!session) return undefined
  return { session, root: researchWorkspaceOf(session) }
}
