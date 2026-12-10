import type { Context } from '@deepseek-ai/cordis';
import type { SkillCategory } from './taxonomy.js';
import type { SkillCustomizationStore, SkillCustomizations } from './skill-customization.js';
import type { SkillDocument, SkillType } from './skills.js';
export interface SkillEntry {
    document: SkillDocument;
    purpose: string;
    whenToUse: string;
    categoryName: string;
    group?: string;
    customizedSections: number;
    effectiveContent: string;
}
export interface SkillLibraryView {
    workspace: string;
    entries: SkillEntry[];
    categories: SkillCategory[];
    groups: SkillCategory[];
    counts: {
        system: number;
        user: number;
        derived: number;
        total: number;
        customized: number;
    };
}
export declare function effectiveSkillContentById(id: string, store?: SkillCustomizationStore): string | undefined;
export declare function effectiveSkillContent(doc: SkillDocument, customizations: SkillCustomizations): string;
export declare function loadSkillLibrary(workspace: string, store?: SkillCustomizationStore): SkillLibraryView;
export interface DiscoverRequest {
    search?: string;
    category?: string;
    types?: readonly SkillType[];
    limit?: number;
}
export declare function discoverSkills(workspace: string, request?: DiscoverRequest, store?: SkillCustomizationStore): SkillEntry[];
export declare function recommendSkills(workspace: string, context: {
    topic?: string;
    keywords?: readonly string[];
}, store?: SkillCustomizationStore): SkillEntry[];
export interface SkillSummary {
    id: string;
    name: string;
    purpose: string;
    whenToUse: string;
    category?: string;
    type: SkillType;
    path: string;
}
export declare function skillSummaries(_workspace: string): SkillSummary[];
export declare function skillMethodBody(_workspace: string, id: string): string | undefined;
export declare const SKILL_PROVIDER_NAME = "convfusion";
export declare const CONVFUSION_SKILL_RANK = 500;
interface SkillInvocationPolicy {
    readonly modelInvocable: boolean;
    readonly userInvocable: boolean;
}
interface SkillCandidate {
    readonly name: string;
    readonly description: string;
    readonly whenToUse?: string;
    readonly invocation: SkillInvocationPolicy;
    readonly source: string;
    readonly provider: string;
    readonly rank: number;
    readonly locator: unknown;
    readonly path?: string;
}
interface SkillDefinition extends Omit<SkillCandidate, 'rank' | 'locator'> {
    readonly content: string;
    readonly resourceBase?: {
        readonly kind: 'directory';
        readonly path: string;
    };
    readonly metadata?: Readonly<Record<string, unknown>>;
}
interface SkillLookupOptions {
    readonly cwd?: string | undefined;
    readonly signal?: AbortSignal | undefined;
}
export interface ConvFusionSkillProvider {
    readonly name: string;
    readonly list: (options: SkillLookupOptions) => Promise<readonly SkillCandidate[]>;
    readonly get: (candidate: SkillCandidate, options: SkillLookupOptions) => Promise<SkillDefinition | undefined>;
}
export declare function createConvFusionSkillProvider(store?: SkillCustomizationStore): (control: {
    signal: AbortSignal;
    invalidate: () => void;
}) => ConvFusionSkillProvider;
export declare function mountSkillProvider(ctx: Context, store?: SkillCustomizationStore): () => void;
export declare function orEmptyStore(store?: SkillCustomizationStore): SkillCustomizationStore;
export declare function skillCounts(): {
    total: number;
};
export declare function skillCategoryName(doc: SkillDocument): string;
export {};
//# sourceMappingURL=library.d.ts.map