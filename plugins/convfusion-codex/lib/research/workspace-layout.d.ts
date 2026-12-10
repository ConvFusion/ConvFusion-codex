export interface LayoutEntry {
    path: string;
    category: 'definition' | 'inputs' | 'assets' | 'outputs' | 'runtime';
    kind: 'core' | 'optional';
    duty: string;
}
export declare const REVIEW_DIR = "review";
export declare const WORKSPACE_LAYOUT: readonly LayoutEntry[];
export declare function layoutByCategory(): Record<LayoutEntry['category'], LayoutEntry[]>;
export declare function coreDirs(): string[];
export declare function ensureWorkspaceLayout(workspace: string): string[];
export declare function ensureWorkspaceSubdir(workspace: string, relPath: string): string;
export declare const EXPERIMENT_SUBDIRS: readonly string[];
export declare function ensureExperimentLayout(workspace: string, name: string): string[];
export declare const PAPER_SUBDIRS: readonly string[];
export declare function ensurePaperLayout(workspace: string, paperId: string): string[];
export interface LayoutStatus extends LayoutEntry {
    present: boolean;
    empty: boolean;
}
export interface WorkspaceInspection {
    workspace: string;
    isResearch: boolean;
    entries: LayoutStatus[];
    unexpectedTopLevel: string[];
    unexpectedOutputDirs: string[];
}
export declare function inspectWorkspace(workspace: string): WorkspaceInspection;
//# sourceMappingURL=workspace-layout.d.ts.map