import type { Level, ResearchState } from './types.js';
export declare const FORMATS: Record<string, string>;
export declare const FORMATS_EXT: Record<Level, string>;
export declare const LENGTH_PADDED_L1: string;
export declare const LENGTH_MATCHED_L3: string;
export declare function statePrompt(state: ResearchState): string;
export declare function buildPrompt(state: ResearchState, level?: Level, control?: 'length' | ''): string;
export declare function levelSummary(level: Level): string;
//# sourceMappingURL=prompts.d.ts.map