import type { ActionType, Design, Evaluation, ResearchState } from './types.js';
export interface ActionCandidate {
    id: string;
    text: string;
    measurable: boolean;
    actionType: ActionType | null;
    confidence: 'structured' | 'keyword' | 'none';
    calls: number | null;
    source: string;
    reason?: string;
}
export interface ConstructedAction {
    candidate: ActionCandidate;
    asWritten: Evaluation;
    design: Design;
    constructed: Evaluation;
    materialisedFrom?: string;
}
export declare function extractCandidates(markdown: string, source?: string): ActionCandidate[];
export declare function materialiseDesign(candidate: ActionCandidate, state: ResearchState): Design & {
    materialisedFrom?: string;
};
export declare function constructFromCandidates(state: ResearchState, candidates: readonly ActionCandidate[]): ConstructedAction[];
export declare function explainConstruction(item: ConstructedAction): string;
export declare function designCost(design: Design, state: ResearchState): number;
export declare function designInformationGain(design: Design, state: ResearchState): number;
//# sourceMappingURL=extract.d.ts.map