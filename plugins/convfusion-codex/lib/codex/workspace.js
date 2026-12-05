import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT_FILE, RESEARCH_STATE_FILE } from '../research/research-data.js';
import { RESEARCH_ROOT_DIR, parseFrontmatter } from '../research/workspace.js';
const MARKER = '.convfusion/workspace.json';
const FORMAT = 'convfusion-workspace';
function isFile(path) {
    try {
        return statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
    }
    catch {
        return false;
    }
}
function readWorkspaceFile(path) {
    try {
        if (isFile(path))
            return readFileSync(path, 'utf8');
    }
    catch { /* A file may become unreadable after checking it. */ }
    return undefined;
}
function isCodexResearchWorkspace(root) {
    const projectPath = join(root, PROJECT_FILE);
    const statePath = join(root, RESEARCH_STATE_FILE);
    if (!isFile(projectPath) && !isFile(statePath))
        return false;
    const marker = readWorkspaceFile(join(root, MARKER));
    if (marker) {
        try {
            const data = JSON.parse(marker);
            if (data?.format === FORMAT && data.version === 1)
                return true;
        }
        catch { /* Older projects can still be recognized by their research files. */ }
    }
    const project = readWorkspaceFile(projectPath) ?? '';
    const projectData = parseFrontmatter(project);
    // Preserve typed projects and older workspaces saved before both documents had type fields.
    if (projectData.type === 'research-project' ||
        (/^# Research Project\s*$/m.test(project) && /^## Research Statement\s*$/m.test(project)))
        return true;
    const state = readWorkspaceFile(statePath) ?? '';
    return parseFrontmatter(state).type === 'research-state' ||
        Boolean(projectData.topic && /^# Research State\s*$/m.test(state));
}
export function codexResearchWorkspace(taskRoot) {
    const nested = join(taskRoot, RESEARCH_ROOT_DIR);
    if (isCodexResearchWorkspace(nested))
        return nested;
    if (isCodexResearchWorkspace(taskRoot))
        return taskRoot;
    return undefined;
}
export function codexResearchTarget(taskRoot) {
    return codexResearchWorkspace(taskRoot) ?? join(taskRoot, RESEARCH_ROOT_DIR);
}
export function writeCodexWorkspaceMarker(root) {
    const path = join(root, MARKER);
    if (existsSync(path))
        return;
    mkdirSync(dirname(path), { recursive: true });
    try {
        writeFileSync(path, JSON.stringify({ format: FORMAT, version: 1 }, null, 2) + '\n', { flag: 'wx' });
    }
    catch (error) {
        if (error.code !== 'EEXIST')
            throw error;
    }
}
//# sourceMappingURL=workspace.js.map