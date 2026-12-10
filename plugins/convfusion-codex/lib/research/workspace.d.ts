export { loadProjectFile as loadProject } from './project.js';
export declare const PLANS_DIR = "plans";
export declare function firstHeading(source: string): string | null;
export declare function stripFrontmatter(source: string): string;
export declare function parseFrontmatter(source: string): Record<string, string>;
export declare function isResearchWorkspace(dir: string): boolean;
export declare function resolveWorkspace(cwd: string | undefined | null, configured?: string): string;
export declare const RESEARCH_ROOT_DIR = "workspace";
export declare function researchWorkspaceOf(sessionWorkspace: string): string;
export declare function loadPaper(workspace: string, paperId?: string, excerptChars?: number): {
    title: string | null;
    excerpt: string | null;
};
//# sourceMappingURL=workspace.d.ts.map