import type { Context } from '@deepseek-ai/cordis';
import type { SkillCustomizationStore } from './skill-customization.js';
import type { SyncNoteStore } from './sync-note.js';
import type { WorkIdentityStore } from './work-identity.js';
export declare const RESEARCH_LABEL = "/research";
export declare function actionConstructionStatus(workspace: string): string[];
export declare function defineResearchCommand(ctx: Context, resolveCurrentWorkspace: () => string, customizationStore?: SkillCustomizationStore, syncNoteStore?: SyncNoteStore, workIdentity?: WorkIdentityStore): (() => void)[] | null;
//# sourceMappingURL=commands.d.ts.map