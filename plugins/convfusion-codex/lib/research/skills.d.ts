import type { SkillOrigin } from './taxonomy.js';
export type SkillType = SkillOrigin | 'derived';
export type SkillStatus = 'active' | 'draft' | 'archived';
export interface SkillDocument {
    id: string;
    name: string;
    category?: string;
    code?: string;
    label?: string;
    type: SkillType;
    kind: SkillKind;
    status: SkillStatus;
    version: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    body: string;
    path: string;
    relPath: string;
    editable: boolean;
}
export declare const SKILLS_DIR = "skills";
export type SkillKind = 'method' | 'operation';
export declare function isMethodSkill(doc: Pick<SkillDocument, 'kind'>): boolean;
export declare function skillPurpose(doc: SkillDocument): string;
export declare function skillWhenToUse(doc: SkillDocument): string;
export declare function skillMethod(doc: SkillDocument): string;
export declare function skillExpectedOutput(doc: SkillDocument): string;
export declare function parseSkillFrontmatter(source: string): Record<string, string>;
export declare function stripSkillFrontmatter(source: string): string;
export declare function parseSkillDocument(absPath: string, relPath: string, typeDefault?: SkillType): SkillDocument | null;
export declare function serializeSkillDocument(input: {
    name: string;
    category?: string;
    type?: SkillType;
    kind?: SkillKind;
    status?: SkillStatus;
    version?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
}): string;
export declare function systemSkillRoot(): string;
export declare function listSystemSkills(root?: string): SkillDocument[];
export declare function listSkillDocuments(_workspace: string, options?: {
    types?: readonly SkillType[];
}): SkillDocument[];
export declare function readSkill(_workspace: string, id: string): SkillDocument | undefined;
export interface SkillQuery {
    search?: string;
    category?: string;
    types?: readonly SkillType[];
    status?: readonly SkillStatus[];
    ids?: readonly string[];
}
export declare function filterSkills(docs: readonly SkillDocument[], query: SkillQuery): SkillDocument[];
//# sourceMappingURL=skills.d.ts.map