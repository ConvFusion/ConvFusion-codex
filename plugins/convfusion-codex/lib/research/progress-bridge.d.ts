import type { Context } from '@deepseek-ai/cordis';
import { type TurnProgressReport } from './progress.js';
import { type AutoContinuePolicy } from './advance.js';
export declare const PROGRESS_PLUGIN = "convfusion";
export declare function rememberTurnReport(sessionId: string | undefined, report: TurnProgressReport): void;
export declare function latestTurnReport(sessionId: string | undefined): TurnProgressReport | undefined;
export declare function mountProgressBridge(ctx: Context, resolveWorkspace: () => string, skillContent?: (id: string) => string | undefined, policy?: AutoContinuePolicy): () => void;
//# sourceMappingURL=progress-bridge.d.ts.map