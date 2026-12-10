export interface CategoryCode {
    categoryId: string;
    code: string;
    order: number;
    label: string;
    labelEn: string;
}
export declare const CATEGORY_CODES: readonly CategoryCode[];
export interface SkillCodeEntry {
    code: string;
    label: string;
}
export declare const SKILL_CODES: Readonly<Record<string, SkillCodeEntry>>;
export declare function skillCode(skillId: string): string | undefined;
export declare function skillLabel(skillId: string): string | undefined;
export declare function skillIdByCode(code: string): string | undefined;
export declare function looksLikeSkillCode(key: string): boolean;
export declare function categoryCodeInfo(categoryId: string | undefined): CategoryCode | undefined;
export declare function categoryCode(categoryId: string | undefined): string | undefined;
export declare function skillSortKey(skillId: string): string;
export declare function sortByCode<T>(items: readonly T[], idOf: (item: T) => string): T[];
export interface CodeValidation {
    mapped: number;
    unmapped: string[];
    orphans: string[];
    duplicates: Array<{
        code: string;
        skillIds: string[];
    }>;
    malformed: Array<{
        skillId: string;
        code: string;
    }>;
    missingLabels: string[];
    ok: boolean;
}
export declare function validateSkillCodes(skillIds: readonly string[]): CodeValidation;
//# sourceMappingURL=skill-codes.d.ts.map