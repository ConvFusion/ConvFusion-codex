import type { DiagramEdgeType, DiagramNodeType, StyleToken } from './types.js';
export declare const FONT_FAMILY = "'Helvetica Neue', Helvetica, Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif";
export declare const MONO_FAMILY = "'SFMono-Regular', Consolas, 'Liberation Mono', monospace";
export declare const FONT_SIZE: {
    readonly title: 16;
    readonly groupLabel: 12;
    readonly nodeLabel: 13;
    readonly nodeDescription: 11;
    readonly nodeRef: 9;
    readonly cardTitle: 12;
    readonly cardBody: 10;
    readonly edgeLabel: 11;
    readonly freeLabel: 12;
};
export interface NodeStyle {
    fill: string;
    stroke: string;
    text: string;
    strokeWidth: number;
    dash?: string;
    rx: number;
}
export declare const NODE_STYLES: Record<StyleToken, NodeStyle>;
export declare const NODE_STYLE_BY_TYPE: Record<DiagramNodeType, StyleToken>;
export interface EdgeStyle {
    stroke: string;
    strokeWidth: number;
    dash?: string;
    arrow: number;
}
export declare const EDGE_STYLES: Record<DiagramEdgeType, EdgeStyle>;
export declare function nodeStyle(token: StyleToken | undefined): NodeStyle;
export declare function edgeStyle(type: DiagramEdgeType | undefined): EdgeStyle;
export declare const LAYOUT: {
    readonly canvasMargin: 24;
    readonly titleBand: 34;
    readonly nodeGap: 22;
    readonly layerGap: 64;
    readonly groupPadding: 16;
    readonly groupLabelBand: 20;
    readonly nodePaddingX: 12;
    readonly nodePaddingY: 10;
    readonly cardWidth: 250;
    readonly cardPaddingX: 12;
    readonly cardPaddingY: 10;
    readonly cardGap: 14;
    readonly cardPanelGap: 28;
    readonly selfLoopW: 26;
    readonly selfLoopH: 22;
    readonly sequenceColumnGap: 44;
    readonly sequenceHeaderGap: 16;
    readonly sequenceRowGap: 34;
    readonly sequenceLifelineTail: 18;
    readonly sequenceSelfLoopW: 30;
    readonly sequenceSelfLoopH: 18;
    readonly nodeMaxLabelWidth: 168;
    readonly nodeMinWidth: 84;
    readonly lineHeightRatio: 1.32;
    readonly detourGap: 16;
};
//# sourceMappingURL=styles.d.ts.map