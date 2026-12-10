import { type LayoutResult } from './layout.js';
import type { NormalizedDiagram } from './normalize.js';
import type { RenderOptions } from './layout.js';
export interface SequenceMessage {
    id: string;
    fromId: string;
    toId: string;
    y: number;
    label?: string;
    selfMessage: boolean;
}
export interface Lifeline {
    nodeId: string;
    x: number;
    y0: number;
    y1: number;
}
export declare function layoutSequence(diagram: NormalizedDiagram, options?: RenderOptions): LayoutResult;
//# sourceMappingURL=sequence.d.ts.map