import { type Point, type Rect } from './geometry.js';
import type { Lifeline, SequenceMessage } from './sequence.js';
import { type NormalizedCard, type NormalizedDiagram, type NormalizedEdge, type NormalizedGroup, type NormalizedNode } from './normalize.js';
import { type Diagnostic } from './types.js';
export interface PlacedNode {
    id: string;
    type: NormalizedNode['type'];
    style: NormalizedNode['style'];
    label: string;
    labelLines: string[];
    descriptionLines: string[];
    rect: Rect;
    layer: number;
    traced: boolean;
    refText?: string;
    refLines: string[];
}
export interface PlacedCard {
    id: string;
    titleLines: string[];
    bodyLines: string[];
    refText?: string;
    rect: Rect;
}
export interface PlacedGroup {
    id: string;
    label: string;
    style: NormalizedGroup['style'];
    rect: Rect;
    depth: number;
    members: string[];
    refText?: string;
}
export interface RoutedEdge {
    id: string;
    source: string;
    target: string;
    declaredSource: string;
    declaredTarget: string;
    type: NormalizedEdge['type'];
    label?: string;
    points: Point[];
    labelPos?: Point;
    labelAnchor: 'middle' | 'start';
    crossesNode: boolean;
    detoured: boolean;
}
export interface PlacedLabel {
    id: string;
    text: string;
    x: number;
    y: number;
    anchor: 'middle' | 'start' | 'end';
}
export interface LayoutResult {
    width: number;
    height: number;
    title?: string;
    titleX: number;
    titleY: number;
    nodes: PlacedNode[];
    nodeById: Map<string, PlacedNode>;
    groups: PlacedGroup[];
    groupById: Map<string, PlacedGroup>;
    edges: RoutedEdge[];
    labels: PlacedLabel[];
    cards: PlacedCard[];
    lifelines?: Lifeline[];
    messages?: SequenceMessage[];
    layerBands: Array<{
        start: number;
        end: number;
    }>;
    diagnostics: Diagnostic[];
}
export interface RenderOptions {
    showDescriptions?: boolean;
    knownRefs?: ReadonlySet<string>;
}
export interface NodeBox {
    w: number;
    h: number;
    labelLines: string[];
    descriptionLines: string[];
    refText?: string;
    refLines: string[];
}
export declare function measureNodeBox(node: NormalizedNode, showDescriptions: boolean, maxTextWidth?: 168): NodeBox;
export declare function buildCardRow(cards: readonly NormalizedCard[], flowBounds: Rect): PlacedCard[];
export declare function buildCardPanel(cards: readonly NormalizedCard[], flowBounds: Rect): PlacedCard[];
export declare function layoutDiagram(diagram: NormalizedDiagram, options?: RenderOptions): LayoutResult;
export declare function clipAtRect(points: readonly Point[], rect: Rect, side: 'start' | 'end'): Point[];
//# sourceMappingURL=layout.d.ts.map