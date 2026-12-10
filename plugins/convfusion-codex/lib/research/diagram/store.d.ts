export declare const FIGURES_SUBDIR = "figures";
export declare const LAST_GOOD_SUBDIR = ".last-good";
export interface DiagramPaths {
    dir: string;
    irPath: string;
    svgPath: string;
    lastGoodIrPath: string;
    lastGoodSvgPath: string;
    relIr: string;
    relSvg: string;
}
export declare function sanitizeDiagramName(raw: unknown): {
    ok: true;
    name: string;
} | {
    ok: false;
    error: string;
};
export declare function figuresDir(paperDir: string): string;
export declare function diagramPaths(ws: string, paperId: string, name: string): DiagramPaths;
export declare function readDiagramIr(paths: DiagramPaths): {
    ok: true;
    raw: unknown;
    text: string;
} | {
    ok: false;
    error: string;
};
export declare function writeDiagramIr(paths: DiagramPaths, raw: unknown): void;
export declare function writeDiagramSvg(paths: DiagramPaths, svg: string): void;
export declare function saveLastGood(paths: DiagramPaths, raw: unknown, svg: string): void;
export interface DiagramArtifactEntry {
    name: string;
    ir: {
        path: string;
        bytes: number;
        mtimeMs: number;
    } | null;
    svg: {
        path: string;
        bytes: number;
        mtimeMs: number;
    } | null;
    complete: boolean;
    type: string | null;
}
export declare function listDiagramArtifacts(ws: string, paperId: string): DiagramArtifactEntry[];
//# sourceMappingURL=store.d.ts.map