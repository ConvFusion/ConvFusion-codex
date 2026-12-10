import { type NormalizedDiagram } from './normalize.js';
import { type LayoutResult, type RenderOptions } from './layout.js';
import type { DiagramIR, ValidationReport } from './types.js';
export * from './types.js';
export { normalizeIr, leafNodesOf, groupsDeepestFirst, groupsShallowestFirst } from './normalize.js';
export type { NormalizedDiagram, NormalizedNode, NormalizedGroup, NormalizedEdge, NormalizeResult } from './normalize.js';
export { layoutDiagram, clipAtRect } from './layout.js';
export { layoutSequence } from './sequence.js';
export { layoutAny, usesSequenceEngine } from './engine.js';
export type { LayoutResult, PlacedNode, PlacedGroup, RoutedEdge, PlacedLabel, RenderOptions } from './layout.js';
export { inspectDiagram, inspectNormalized } from './validate.js';
export type { DiagramInspection } from './validate.js';
export { renderSvg } from './render.js';
export type { RenderResult } from './render.js';
export { FONT_FAMILY, FONT_SIZE, LAYOUT, NODE_STYLE_BY_TYPE, NODE_STYLES, edgeStyle, nodeStyle } from './styles.js';
export { collinearOverlap, measureText, polylineIntersectsRect, r3, rectsOverlap, segmentIntersectsRect, simplifyPolyline, visualLength, wrapText, } from './geometry.js';
export type { Point, Rect } from './geometry.js';
export { FIGURES_SUBDIR, LAST_GOOD_SUBDIR, diagramPaths, figuresDir, listDiagramArtifacts, readDiagramIr, sanitizeDiagramName, saveLastGood, writeDiagramIr, writeDiagramSvg, } from './store.js';
export type { DiagramArtifactEntry, DiagramPaths } from './store.js';
export { COLUMN_WIDTH_PT, FULL_WIDTH_PT, MIN_LEGIBLE_PT, PYTHON_ENV, SVG2PDF_SCRIPT, effectiveNodeFontPt, exportDiagramPdf, findDiagramPython, findSvg2PdfScript, maxCanvasUnitsFor, } from './export.js';
export type { ExportPdfOptions, ExportPdfResult, PythonProbe } from './export.js';
export interface DiagramBuild {
    report: ValidationReport;
    svg: string | null;
    diagram: NormalizedDiagram | null;
    layout: LayoutResult | null;
}
export declare function buildDiagram(raw: unknown, options?: RenderOptions): DiagramBuild;
export declare function buildFromNormalized(diagram: NormalizedDiagram, options?: RenderOptions): DiagramBuild;
export declare function toCanonicalIr(diagram: NormalizedDiagram): DiagramIR;
export declare function formatDiagnostics(report: ValidationReport, limit?: number): string;
export declare function diagnosticCounts(report: ValidationReport): Record<string, number>;
//# sourceMappingURL=index.d.ts.map