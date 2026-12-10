export declare function r3(n: number): number;
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface Point {
    x: number;
    y: number;
}
export declare function rectRight(r: Rect): number;
export declare function rectBottom(r: Rect): number;
export declare function rectCenter(r: Rect): Point;
export declare function rectsOverlap(a: Rect, b: Rect, slack?: number): boolean;
export declare function rectContainsPoint(r: Rect, p: Point, slack?: number): boolean;
export declare function unionRects(rects: readonly Rect[]): Rect | null;
export declare function segmentIntersectsRect(a: Point, b: Point, r: Rect, slack?: number): boolean;
export declare function polylineIntersectsRect(points: readonly Point[], r: Rect, slack?: number): boolean;
export declare function polylineLength(points: readonly Point[]): number;
export declare function longestSegment(points: readonly Point[]): {
    mid: Point;
    horizontal: boolean;
    length: number;
};
export declare function charWidthEm(ch: string): number;
export interface TextRun {
    kind: 'text' | 'math' | 'sub' | 'sup';
    text: string;
}
export declare const SUB_SUP_SCALE = 0.72;
export declare function parseLabelRuns(line: string): TextRun[];
export declare function measureRuns(runs: readonly TextRun[], fontSize: number): number;
export declare function measureTextPlain(text: string, fontSize: number): number;
export declare function measureText(text: string, fontSize: number): number;
export declare function wrapText(text: string, maxWidth: number, fontSize: number): string[];
export declare function textBlockHeight(lineCount: number, fontSize: number, lineHeightRatio: number): number;
export declare function visualLength(text: string): number;
export declare function escapeXml(text: string): string;
export declare function polylineToPath(points: readonly Point[]): string;
export declare function simplifyPolyline(points: readonly Point[]): Point[];
export declare function collinearOverlap(a1: Point, a2: Point, b1: Point, b2: Point): number;
export declare function pointSegmentDistance(p: Point, a: Point, b: Point): number;
export declare function segmentDistance(a1: Point, a2: Point, b1: Point, b2: Point): number;
export declare function segmentsIntersect(a1: Point, a2: Point, b1: Point, b2: Point): boolean;
//# sourceMappingURL=geometry.d.ts.map