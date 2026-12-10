export type SkillOrigin = 'system' | 'user';
export type CategoryOrigin = SkillOrigin;
export interface SkillCategory {
    id: string;
    name: string;
    description?: string;
    parent?: string;
    origin: CategoryOrigin;
}
export declare const SYSTEM_CATEGORIES: readonly SkillCategory[];
export declare function systemGroups(): SkillCategory[];
export declare function normalizeCategoryId(input: string | undefined): string | undefined;
export declare function categoryName(id: string | undefined, userCategories?: readonly SkillCategory[]): string;
export declare function categoryGroup(id: string | undefined): string | undefined;
//# sourceMappingURL=taxonomy.d.ts.map