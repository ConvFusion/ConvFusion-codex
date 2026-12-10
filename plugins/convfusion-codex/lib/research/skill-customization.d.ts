import type { SkillDocument } from './skills.js';
export interface CustomizationPoint {
    skillId: string;
    skillName: string;
    skillCode?: string;
    skillLabel?: string;
    category: string;
    section: string;
    base: string;
    overridden: boolean;
    userText?: string;
}
export declare const CUSTOMIZABLE_SECTIONS: readonly string[];
export declare const GLOBAL_CATEGORY_ID = "global-capabilities";
export declare const GLOBAL_CUSTOMIZABLE_SECTIONS: readonly string[];
export declare function sectionOrderIndex(section: string): number;
export type SkillCustomizations = Record<string, Record<string, string>>;
export interface SkillCustomizationStore {
    load(): SkillCustomizations;
    set(skillId: string, section: string, text: string): void;
    readonly description: string;
}
export declare function normalizeCustomizationKey(rawKey: string): string | undefined;
export declare function sortCustomizations(c: SkillCustomizations): SkillCustomizations;
export declare function parseCustomizations(raw: string | undefined): SkillCustomizations;
export declare function serializeCustomizations(c: SkillCustomizations): string;
export declare function createFileCustomizationStore(resolvePath: () => string): SkillCustomizationStore;
export declare function clearAllCustomizations(store: SkillCustomizationStore, skillId?: string): void;
export declare function createMemoryCustomizationStore(initial?: SkillCustomizations): SkillCustomizationStore & {
    current(): SkillCustomizations;
};
export declare const USER_SECTION_HEADER = "=== \u7528\u6237\u989D\u5916\u8981\u6C42\uFF08User additions\uFF09===";
export declare const BASE_SECTION_HEADER = "=== \u539F\u6709\u65B9\u6CD5\uFF08Original method\uFF09===";
export declare function composeSkillContent(baseContent: string, overrides: Record<string, string> | undefined): string;
export declare function sectionBase(doc: SkillDocument, section: string): string;
export interface CategoryCustomization {
    categoryId: string;
    categoryName: string;
    categoryCode?: string;
    categoryLabel?: string;
    points: CustomizationPoint[];
    overriddenCount: number;
}
export declare function listCustomizationPoints(workspace: string, customizations: SkillCustomizations): CategoryCustomization[];
export declare function systemSkillRoot(): string;
export declare function systemLibraryStatus(): {
    root: string;
    skillCount: number;
};
export declare function readBaseSkillContent(workspace: string, skillId: string): string | undefined;
export declare function skillBrief(doc: SkillDocument): {
    id: string;
    name: string;
    purpose: string;
    whenToUse: string;
};
export declare function skillMethodBody(workspace: string, skillId: string): string | undefined;
export declare function skillSectionBody(workspace: string, skillId: string, section: string): string | undefined;
export declare function readSkillDocument(workspace: string, skillId: string): SkillDocument | undefined;
export declare function tryRead(path: string): string | undefined;
//# sourceMappingURL=skill-customization.d.ts.map