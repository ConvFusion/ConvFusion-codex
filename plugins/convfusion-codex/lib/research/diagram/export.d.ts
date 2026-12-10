export declare const SVG2PDF_SCRIPT: string;
export declare const PYTHON_ENV = "CONVFUSION_PYTHON";
export declare const COLUMN_WIDTH_PT = 252;
export declare const FULL_WIDTH_PT = 516;
export declare const MIN_LEGIBLE_PT = 7;
export declare function findSvg2PdfScript(): string | null;
export interface PythonProbeFailure {
    ok: false;
    tried: Array<{
        candidate: string;
        reason: string;
    }>;
    error: string;
}
export interface PythonProbeSuccess {
    ok: true;
    python: string;
    version: string;
    pymupdf: string;
}
export type PythonProbe = PythonProbeSuccess | PythonProbeFailure;
export declare function findDiagramPython(): PythonProbe;
export interface ExportPdfOptions {
    svgPath: string;
    pdfPath: string;
    targetWidthPt?: number;
    nodeFontPt?: number;
}
export interface ExportPdfResult {
    ok: boolean;
    error?: string;
    svgPath: string;
    pdfPath: string;
    bytes?: number;
    widthPt?: number;
    heightPt?: number;
    textChars?: number;
    vectorDrawings?: number;
    allFontsEmbedded?: boolean;
    seconds?: number;
    targetWidthPt?: number;
    scale?: number;
    effectiveNodePt?: number;
    legible?: boolean;
    maxCanvasUnitsFor7pt?: number;
    python?: string;
    pymupdf?: string;
}
export declare function exportDiagramPdf(options: ExportPdfOptions): ExportPdfResult;
export declare function effectiveNodeFontPt(canvasUnits: number, targetWidthPt: number, nodeFontPt?: number): number;
export declare function maxCanvasUnitsFor(minPt: number, targetWidthPt: number, nodeFontPt?: number): number;
//# sourceMappingURL=export.d.ts.map