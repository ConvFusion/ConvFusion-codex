import { collectResearchContext, renderResearchContext, RESEARCH_GUIDE_TEXT } from '../research/context.js';
import { effectiveSkillContentById } from '../research/library.js';
import { codexResearchWorkspace } from './workspace.js';
import { decisionAssistGuidance } from './decision-assist-display.js';
/** One context path for native hooks and explicit MCP refreshes, including effective methods. */
export function codexResearchContext(root, input, store, config = {}) {
    const workspace = codexResearchWorkspace(root);
    if (!workspace)
        return '';
    const context = renderResearchContext(collectResearchContext({
        workspace, sessionWorkspace: root, userInput: input,
        skillContent: (id) => effectiveSkillContentById(id, store),
    }), input);
    if (!context)
        return '';
    const guide = RESEARCH_GUIDE_TEXT.replace('read that skill file', 'load its effective content with `research_methods`');
    return `${guide}\n\n${context.replace('the native skill list', '`research_methods` (list or read an id; user customizations are included)')}\n\n${decisionAssistGuidance(config.decisionAssistEnabled !== false)}`;
}
//# sourceMappingURL=context.js.map