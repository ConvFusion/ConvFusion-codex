import type { Context } from '@deepseek-ai/cordis';
import { Config, type Config as ConfigShape, type LiveConfig } from './config.js';
import { ResearchContextService } from './research/context.js';
import { type ResearchEventBridge } from './research/runtime-events.js';
export declare const name = "dsh-convfusion";
export { Config };
export declare const inject: string[];
export interface ConvFusionRuntime {
    research: ResearchContextService;
    events: ResearchEventBridge;
    config: ConfigShape;
    customizationPath: string;
    customizationStore: import('./research/skill-customization.js').SkillCustomizationStore;
    systemLibrary: {
        root: string;
        skillCount: number;
    };
}
declare module '@deepseek-ai/cordis' {
    interface Context {
        convfusion: ConvFusionRuntime;
    }
}
export declare function apply(ctx: Context, liveConfig?: Partial<LiveConfig>): void;
//# sourceMappingURL=index.d.ts.map