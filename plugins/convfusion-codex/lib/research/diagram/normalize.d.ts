import { type Diagnostic, type DiagramEdge, type DiagramEdgeType, type DiagramEvidence, type DiagramGroup, type DiagramIR, type DiagramLabel, type DiagramNode, type DiagramNodeType, type DiagramStyleDefaults, type DiagramType, type LayoutAlgorithm, type LayoutDirection, type StyleToken } from './types.js';
export interface NormalizedNode {
    id: string;
    type: DiagramNodeType;
    label: string;
    description?: string;
    style: StyleToken;
    group?: string;
    order: number;
    evidence: DiagramEvidence[];
    refs?: string[];
}
export interface NormalizedGroup {
    id: string;
    label: string;
    style: StyleToken;
    members: string[];
    order: number;
    parent?: string;
    depth: number;
    refs?: string[];
}
export interface NormalizedEdge {
    id: string;
    source: string;
    target: string;
    type: DiagramEdgeType;
    label?: string;
    refs?: string[];
    order: number;
}
export interface NormalizedCard {
    id: string;
    title: string;
    body?: string;
    refs?: string[];
    order: number;
}
export interface NormalizedLabel {
    id: string;
    text: string;
    anchor: string;
}
export declare const LAYER_GAP_MIN = 12;
export declare const LAYER_GAP_MAX = 120;
export declare const GROUP_GAP_MIN = 24;
export declare const GROUP_GAP_MAX = 240;
export declare const EDGE_GAP_MIN = 0;
export declare const EDGE_GAP_MAX = 24;
export interface NormalizedDiagram {
    version: string;
    type: DiagramType;
    title?: string;
    direction: LayoutDirection;
    algorithm: LayoutAlgorithm;
    layerGap?: number;
    arrange?: 'auto' | 'lanes';
    groupGap?: number;
    edgeGap?: number;
    showDescriptions?: boolean;
    canvas: {
        width?: number;
        height?: number;
    };
    nodes: NormalizedNode[];
    groups: NormalizedGroup[];
    edges: NormalizedEdge[];
    cards: NormalizedCard[];
    labels: NormalizedLabel[];
    styleDefaults: DiagramStyleDefaults;
}
export interface NormalizeResult {
    diagram: NormalizedDiagram | null;
    diagnostics: Diagnostic[];
    fatal: boolean;
}
export declare function normalizeIr(raw: unknown): NormalizeResult;
export declare function leafNodesOf(diagram: NormalizedDiagram, groupId: string): NormalizedNode[];
export declare function groupsDeepestFirst(diagram: NormalizedDiagram): NormalizedGroup[];
export declare function groupsShallowestFirst(diagram: NormalizedDiagram): NormalizedGroup[];
export type { DiagramGroup, DiagramIR, DiagramLabel, DiagramNode, DiagramEdge };
//# sourceMappingURL=normalize.d.ts.map