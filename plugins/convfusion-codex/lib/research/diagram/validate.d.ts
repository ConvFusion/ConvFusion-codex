import type { LayoutResult, RenderOptions } from './layout.js';
import { type NormalizedDiagram } from './normalize.js';
import { type ValidationReport } from './types.js';
export interface DiagramInspection {
    report: ValidationReport;
    diagram: NormalizedDiagram | null;
    layout: LayoutResult | null;
}
export declare function inspectDiagram(raw: unknown, options?: RenderOptions): DiagramInspection;
export declare function inspectNormalized(diagram: NormalizedDiagram, options?: RenderOptions): DiagramInspection;
//# sourceMappingURL=validate.d.ts.map