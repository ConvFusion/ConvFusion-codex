import type { LayoutResult, RoutedEdge } from './layout.js';
import type { NormalizedDiagram } from './normalize.js';
export interface RenderResult {
    svg: string;
    layout: LayoutResult;
}
export declare function renderSvg(diagram: NormalizedDiagram, layout: LayoutResult): string;
export declare function edgePathBounds(edge: RoutedEdge): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
//# sourceMappingURL=render.d.ts.map