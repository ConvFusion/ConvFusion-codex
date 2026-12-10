export declare function parseFrontmatter(source: string): Record<string, string>;
export declare function stripFrontmatter(source: string): string;
export declare function renderFrontmatter(fields: Record<string, string | number | undefined>): string;
export declare function parseSections(body: string): {
    title: string | null;
    sections: Array<{
        title: string;
        body: string;
    }>;
};
export declare function renderSections(title: string, sections: Array<{
    title: string;
    body: string;
}>): string;
export declare function findSection(sections: Array<{
    title: string;
    body: string;
}>, ...names: string[]): string;
export declare function withSection(sections: Array<{
    title: string;
    body: string;
}>, title: string, body: string): Array<{
    title: string;
    body: string;
}>;
export declare function parseIdList(raw: string | undefined): string[];
export declare function renderIdList(ids: readonly string[]): string;
export declare function stripArchiveHeader(source: string): string;
export declare function writeSnapshotIfChanged(file: string, content: string, note: string | undefined, readFile: (p: string) => string | undefined, writeFile: (p: string, c: string) => void, exists: (p: string) => boolean): boolean;
export declare function stripListMarker(line: string): string;
export declare function parseListItems(section: string): string[];
export declare function deriveShortName(text: string, max?: number): string;
//# sourceMappingURL=markdown.d.ts.map