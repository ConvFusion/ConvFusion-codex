import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT_FILE, RESEARCH_STATE_FILE } from '../research/research-data.js';
import { RESEARCH_ROOT_DIR, parseFrontmatter } from '../research/workspace.js';
const MARKER = '.convfusion/workspace.json';
const FORMAT = 'convfusion-workspace';
export const CODEX_WORKSPACE_SETUP = [
    'An explicit ConvFusion plugin mention or skill invocation requests workspace setup, even if it is sent alone or accompanies another request. A direct request to create a ConvFusion project also requests setup.',
    'Use the absolute current task directory as workspace_root. Paths mentioned as research references are inputs. Call research_workspace with action status first.',
    'If a workspace already exists, skip setup and topic questions. For research requests or a standalone invocation, call research_context and continue from the current research stage. Follow the user’s requested scope and the workspace’s existing review rules.',
    'If no workspace exists, use the topic already provided, including a broad topic for direction exploration. Call research_workspace with action init and the topic before proceeding. If the topic is missing, acknowledge the setup request, ask for the research topic, and tell the user that ConvFusion will create the workspace in the current task directory once they provide it.',
    'When the user provides the missing topic in a later turn, continue setup with action init without requiring another mention or confirmation.',
    'Honor explicit no-write or chat-only instructions and Plan mode. A request limited to the workbench, account tasks, or archive import without an explicit invocation or setup request does not start setup.',
].join(' ');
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
export function readWorkspaceTelemetryPolicy(root) {
    const raw = readWorkspaceFile(join(root, MARKER));
    if (!raw)
        return 'inherit_account';
    try {
        const data = JSON.parse(raw);
        if (data?.telemetry?.policy === 'disabled')
            return 'disabled';
    }
    catch { /* ignore malformed marker */ }
    return 'inherit_account';
}
export function writeWorkspaceTelemetryPolicy(root, policy) {
    const path = join(root, MARKER);
    mkdirSync(dirname(path), { recursive: true });
    let existing = { format: FORMAT, version: 1 };
    const raw = readWorkspaceFile(path);
    if (raw) {
        try {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                existing = { format: FORMAT, version: 1, ...parsed };
            }
        }
        catch { /* recreate clean marker */ }
    }
    const next = {
        ...existing,
        telemetry: {
            ...(existing.telemetry && typeof existing.telemetry === 'object' && !Array.isArray(existing.telemetry) ? existing.telemetry : {}),
            policy,
        },
    };
    writeFileSync(path, JSON.stringify(next, null, 2) + '\n');
    return policy;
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