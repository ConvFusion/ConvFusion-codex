import { type SkillCustomizationStore } from './skill-customization.js';
export declare const METHODS_EXPORT_FILE = "research/methods-export.md";
export interface MethodsExportOptions {
    full?: boolean;
    store?: SkillCustomizationStore;
    now?: Date;
}
export interface MethodsExportResult {
    markdown: string;
    skillCount: number;
    categoryCount: number;
    bytes: number;
    full: boolean;
}
export declare function buildMethodsExport(opts?: MethodsExportOptions): MethodsExportResult;
export declare function writeMethodsExport(workspace: string, opts?: MethodsExportOptions & {
    path?: string;
}): MethodsExportResult & {
    path: string;
};
export declare function categoryCodeTable(): Array<{
    code: string;
    label: string;
    labelEn: string;
}>;
//# sourceMappingURL=methods-export.d.ts.map