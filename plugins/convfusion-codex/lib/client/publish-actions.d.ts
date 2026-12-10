/** 客户端的 rootDir 限定为 src/client，导入宿主模块会破坏客户端构建。 */
export type PublishDirection = 'SEEK_MENTOR' | 'SEEK_STUDENT';
export type PublishActionKind = 'publish' | 'update';
export interface PublishActionItem {
    direction: PublishDirection;
    kind: PublishActionKind;
}
export interface PublishActionPlan {
    primary: PublishActionItem;
    more: PublishActionItem[];
}
export declare function publishButtonOrder(canMentor: boolean): [PublishDirection, PublishDirection];
export declare function publishActionPlan(canMentor: boolean, published: readonly PublishDirection[]): PublishActionPlan;
