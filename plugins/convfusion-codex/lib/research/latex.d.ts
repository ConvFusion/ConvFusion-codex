export declare const LATEX_SUBDIR = "latex";
export declare const MAIN_TEX = "main.tex";
export declare const INTERMEDIATE_TEX = "main_intermediate.tex";
export type PaperTemplate = 'conference' | 'journal';
export declare function normalizeTemplate(raw?: string): PaperTemplate;
export declare function sanitizeUnicodeChars(text: string): string;
export declare function safeText(text: string | undefined): string;
export declare function convertInlineEmphasis(text: string): string;
export declare function detectComposeLoss(oldTex: string, newTex: string): string[];
export declare function stripMarkdownHeaders(text: string | undefined): string;
export declare function sanitizeLatexMath(text: string): string;
export interface BibEntry {
    key: string;
    text: string;
}
export declare function buildThebibliography(entries: readonly BibEntry[]): string;
export declare function injectCitations(text: string, opts?: {
    knownKeys?: readonly string[];
    numberToKey?: Record<string, string>;
}): string;
export interface FigureSpec {
    name: string;
    caption: string;
}
export declare function convertMarkdownTables(text: string, tables?: string[]): string;
export declare function restoreMarkdownTables(text: string, tables: readonly string[]): string;
export declare function figureLabel(name: string): string;
export declare function embedFiguresInText(text: string, figures: readonly FigureSpec[]): string;
export declare function injectFigureCode(text: string, figures: readonly FigureSpec[]): string;
export declare const EQUATION_TYPES: readonly string[];
export interface EquationSpec {
    equationId: string;
    equationType: string;
    description?: string;
    label?: string;
    structure?: {
        latex?: string;
        components?: Array<Record<string, unknown>>;
    };
}
export declare function normalizeEquationType(raw: string | undefined): string;
export declare function renderEquationBody(eq: EquationSpec): string;
export declare function renderEquation(eq: EquationSpec, withLabel?: boolean): string;
export declare function injectEquationCode(text: string, equations: readonly EquationSpec[]): string;
export interface ComposeInput {
    template?: PaperTemplate | string;
    title?: string;
    authors?: string;
    affiliation?: string;
    keywords?: string[];
    abstract?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
    bibliography?: readonly BibEntry[];
    knownKeys?: readonly string[];
    numberToKey?: Record<string, string>;
    equations?: readonly EquationSpec[];
    figures?: readonly FigureSpec[];
    tablesLatex?: string;
    figuresLatex?: string;
}
export interface ComposeResult {
    latex: string;
    latexIntermediate: string;
    warnings: string[];
}
export declare function composeDocument(input: ComposeInput): ComposeResult;
export declare function escapeSectionTitle(title: string): string;
//# sourceMappingURL=latex.d.ts.map