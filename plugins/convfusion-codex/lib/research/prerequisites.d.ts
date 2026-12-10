import { type SignalContext, type StageSignal } from './stage-signals.js';
export interface PrerequisiteLine {
    signals: string[];
    note: string;
}
export type Prerequisites = PrerequisiteLine[];
export declare function parsePrerequisites(content: string | undefined): Prerequisites | undefined;
export interface SkillPrerequisiteStatus {
    skillId: string;
    prerequisites: Prerequisites;
    unmet: Array<{
        signals: string[];
        note: string;
        missingSignals: string[];
    }>;
    satisfied: boolean;
}
export declare function isKnownSignal(signal: string): signal is StageSignal;
export declare function assessPrerequisites(skills: ReadonlyArray<{
    id: string;
    content: string | undefined;
}>, ctx: SignalContext): SkillPrerequisiteStatus[];
export declare function assessPrerequisitesForSkill(workspace: string, skill: {
    id: string;
    content: string | undefined;
}): SkillPrerequisiteStatus;
export declare function renderUnmetPrerequisites(status: SkillPrerequisiteStatus): string;
//# sourceMappingURL=prerequisites.d.ts.map