export declare function resetProgressCardState(active?: string): void;
export declare function selectResearchTurn(): {
    sessionId: string;
} | null;
interface WarmProps {
    sessionId?: string;
}
export declare function ResearchProgressWarmer({ sessionId }: WarmProps): null;
interface CardProps {
    sessionId?: string;
    turn?: {
        turn?: number;
    };
    seq?: number;
}
export declare function ResearchProgressCard({ sessionId, turn, seq }: CardProps): JSX.Element | null;
export {};
