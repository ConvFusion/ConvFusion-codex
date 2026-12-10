import { COLUMN_WIDTH_PT, FULL_WIDTH_PT, MIN_LEGIBLE_PT, type PythonProbe } from '../diagram/export.js';
export declare const SCHEMATIC_SCRIPT: string;
export { COLUMN_WIDTH_PT, FULL_WIDTH_PT, MIN_LEGIBLE_PT };
export type { PythonProbe };
export declare function findSchematicScript(): string | null;
export interface SchematicRenderResult {
    ok: boolean;
    name?: string;
    pdf?: string;
    copies?: string[];
    sizeIn?: [number, number];
    aspect?: number;
    effectiveNodePt?: [number, number];
    legible?: boolean;
    stats?: {
        boxes: number;
        texts: number;
        edges: number;
        lanes: number;
    };
    error?: string;
    tried?: Array<{
        candidate: string;
        reason: string;
    }>;
}
export interface RenderSchematicOptions {
    spec: Record<string, unknown>;
    targetWidthPt?: number;
}
export declare function renderSchematic(options: RenderSchematicOptions): SchematicRenderResult;
export declare function listSchematics(papersRoot: string, paperId: string): string[];
//# sourceMappingURL=index.d.ts.map