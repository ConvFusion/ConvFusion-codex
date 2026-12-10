import { type Translate } from './i18n/index.js';
export declare const PROGRESS_VIEW_ID = "convfusion-progress";
export declare const PROGRESS_VIEW_ORDER = 19;
export declare const COMMUNITY_VIEW_ID = "convfusion-community";
export declare const COMMUNITY_VIEW_ORDER = 20;
export declare const CONVFUSION_VIEW_SLOT = "conversation.view";
interface SessionRowLike {
    id?: string;
    retainedBy?: Record<string, number> | undefined;
}
export interface SessionsLike {
    list: {
        getSnapshot(): {
            byId?: Record<string, SessionRowLike> | undefined;
        };
        subscribe(listener: () => void): () => void;
    };
}
export interface ConvFusionViewRegistration {
    name: string;
    id: string;
    order: number;
    label: () => string;
    locale: string;
}
export interface ConvFusionTabSpec {
    id: string;
    order: number;
    /** 宿主只在槽位变更或语言切换时重读标签，百分比变化后需重新注册。 */
    label: (percent: string | undefined) => string;
    component: unknown;
}
export interface GateAnswer {
    research: boolean;
    percent?: string | undefined;
}
interface SlotsLike {
    inject(key: string, fn: () => void | (() => void)): unknown;
    register(options: ConvFusionViewRegistration, component: unknown): () => void;
}
export interface ConvFusionHost {
    slots: SlotsLike;
    get?(name: string): unknown;
    inject?(deps: string[], callback: (scope: ConvFusionHost) => void): unknown;
    logger?: {
        warn?(message: unknown): void;
    } | undefined;
}
export declare function currentMainSessionId(list: {
    byId?: Record<string, SessionRowLike> | undefined;
} | undefined): string | undefined;
export interface ConvFusionGateOptions {
    t: Translate;
    sessions?: SessionsLike | undefined;
    probe?: ((sessionId: string) => Promise<GateAnswer>) | undefined;
    tabs?: readonly ConvFusionTabSpec[] | undefined;
}
export declare function percentText(overall: number | undefined): string | undefined;
export declare function convfusionTabSpecs(t: Translate): readonly ConvFusionTabSpec[];
export declare function installConvFusionTabs(host: ConvFusionHost, options: ConvFusionGateOptions): void;
export {};
