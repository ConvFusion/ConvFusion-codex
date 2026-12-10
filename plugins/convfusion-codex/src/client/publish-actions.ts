
/** 客户端的 rootDir 限定为 src/client，导入宿主模块会破坏客户端构建。 */
export type PublishDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT'

export type PublishActionKind = 'publish' | 'update'

export interface PublishActionItem {
  direction: PublishDirection
  kind: PublishActionKind
}

export interface PublishActionPlan {
  primary: PublishActionItem
  more: PublishActionItem[]
}

export function publishButtonOrder(canMentor: boolean): [PublishDirection, PublishDirection] {
  return canMentor
    ? ['SEEK_STUDENT', 'SEEK_MENTOR']
    : ['SEEK_MENTOR', 'SEEK_STUDENT']
}

export function publishActionPlan(
  canMentor: boolean,
  published: readonly PublishDirection[],
): PublishActionPlan {
  const order = publishButtonOrder(canMentor)

  if (published.length > 0) {
    const mine = order.filter((d) => published.includes(d))
    const [first, ...rest] = mine.length > 0 ? mine : [order[0]]
    return {
      primary: { direction: first, kind: 'update' },
      more: rest.map((direction) => ({ direction, kind: 'update' as const })),
    }
  }

  if (!canMentor) {
    return { primary: { direction: 'SEEK_MENTOR', kind: 'publish' }, more: [] }
  }

  return {
    primary: { direction: 'SEEK_STUDENT', kind: 'publish' },
    more: [{ direction: 'SEEK_MENTOR', kind: 'publish' }],
  }
}
