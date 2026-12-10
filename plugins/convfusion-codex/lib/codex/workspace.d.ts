export declare const CODEX_WORKSPACE_SETUP: string;
export declare function codexResearchWorkspace(taskRoot: string): string | undefined;
export declare function codexResearchTarget(taskRoot: string): string;
export type WorkspaceTelemetryPolicy = 'inherit_account' | 'disabled';
export declare function readWorkspaceTelemetryPolicy(root: string): WorkspaceTelemetryPolicy;
export declare function writeWorkspaceTelemetryPolicy(root: string, policy: WorkspaceTelemetryPolicy): WorkspaceTelemetryPolicy;
export declare function writeCodexWorkspaceMarker(root: string): void;
//# sourceMappingURL=workspace.d.ts.map