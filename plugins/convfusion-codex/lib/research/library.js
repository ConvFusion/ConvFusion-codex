import { dirname } from 'node:path';
import { SYSTEM_CATEGORIES, categoryGroup, categoryName, systemGroups } from './taxonomy.js';
import { composeSkillContent, createMemoryCustomizationStore } from './skill-customization.js';
import { filterSkills, isMethodSkill, listSystemSkills, skillMethod, skillPurpose, skillWhenToUse } from './skills.js';
export function effectiveSkillContentById(id, store) {
    const doc = listSystemSkills().find((d) => d.id === id);
    if (!doc)
        return undefined;
    return effectiveSkillContent(doc, store?.load() ?? {});
}
export function effectiveSkillContent(doc, customizations) {
    return composeSkillContent(doc.body, customizations[doc.id]);
}
export function loadSkillLibrary(workspace, store) {
    const customizations = store?.load() ?? {};
    const docs = listSystemSkills().filter(isMethodSkill);
    const entries = docs.map((document) => {
        const overrides = customizations[document.id] ?? {};
        return {
            document,
            purpose: skillPurpose(document),
            whenToUse: skillWhenToUse(document),
            categoryName: categoryName(document.category, []),
            ...(categoryGroup(document.category) ? { group: categoryGroup(document.category) } : {}),
            customizedSections: Object.values(overrides).filter((t) => t.trim()).length,
            effectiveContent: effectiveSkillContent(document, customizations),
        };
    });
    const count = (t) => entries.filter((e) => e.document.type === t).length;
    return {
        workspace,
        entries,
        categories: [...SYSTEM_CATEGORIES],
        groups: [...systemGroups()],
        counts: {
            system: count('system'),
            user: count('user'),
            derived: count('derived'),
            total: entries.length,
            customized: entries.filter((e) => e.customizedSections > 0).length,
        },
    };
}
export function discoverSkills(workspace, request = {}, store) {
    const view = loadSkillLibrary(workspace, store);
    let entries = view.entries;
    const docs = filterSkills(entries.map((e) => e.document), {
        ...(request.search ? { search: request.search } : {}),
        ...(request.category ? { category: request.category } : {}),
        ...(request.types ? { types: request.types } : {}),
    });
    const keep = new Set(docs.map((d) => d.id));
    entries = entries.filter((e) => keep.has(e.document.id));
    if (request.limit && request.limit > 0)
        entries = entries.slice(0, request.limit);
    return entries;
}
export function recommendSkills(workspace, context, store) {
    const view = loadSkillLibrary(workspace, store);
    const terms = [context.topic ?? '', ...(context.keywords ?? [])]
        .join(' ')
        .toLowerCase()
        .split(/[^a-z0-9\u4e00-\u9fff]+/)
        .filter((t) => t.length >= 3);
    if (terms.length === 0)
        return [];
    return view.entries
        .map((e) => {
        const hay = `${e.document.name} ${e.document.id} ${e.purpose} ${e.whenToUse} ${e.document.category ?? ''}`.toLowerCase();
        const score = terms.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0);
        return { e, score };
    })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map((x) => x.e);
}
export function skillSummaries(_workspace) {
    return listSystemSkills()
        .filter((d) => d.status === 'active')
        .map((d) => ({
        id: d.id,
        name: d.name,
        purpose: skillPurpose(d),
        whenToUse: skillWhenToUse(d),
        ...(d.category ? { category: d.category } : {}),
        type: d.type,
        path: d.relPath,
    }));
}
export function skillMethodBody(_workspace, id) {
    const doc = listSystemSkills().find((d) => d.id === id);
    return doc ? skillMethod(doc) : undefined;
}
export const SKILL_PROVIDER_NAME = 'convfusion';
export const CONVFUSION_SKILL_RANK = 500;
export function createConvFusionSkillProvider(store) {
    return (control) => {
        void control;
        return {
            name: SKILL_PROVIDER_NAME,
            async list(options) {
                if (options.signal?.aborted)
                    return [];
                return listSystemSkills()
                    .filter((d) => d.status === 'active')
                    .map((d) => ({
                    name: d.id,
                    description: skillPurpose(d).split('\n')[0] || d.name,
                    ...(skillWhenToUse(d).split('\n')[0] ? { whenToUse: skillWhenToUse(d).split('\n')[0] } : {}),
                    invocation: { modelInvocable: true, userInvocable: false },
                    source: 'bundled',
                    provider: SKILL_PROVIDER_NAME,
                    rank: CONVFUSION_SKILL_RANK,
                    locator: { id: d.id },
                    path: d.path,
                }));
            },
            async get(candidate, options) {
                if (options.signal?.aborted)
                    return undefined;
                const doc = listSystemSkills().find((d) => d.id === candidate.name);
                if (!doc)
                    return undefined;
                const customizations = store?.load() ?? {};
                const overrides = customizations[doc.id] ?? {};
                return {
                    name: candidate.name,
                    description: candidate.description,
                    ...(candidate.whenToUse ? { whenToUse: candidate.whenToUse } : {}),
                    invocation: candidate.invocation,
                    source: candidate.source,
                    provider: SKILL_PROVIDER_NAME,
                    resourceBase: { kind: 'directory', path: dirname(doc.path) },
                    content: effectiveSkillContent(doc, customizations),
                    path: doc.path,
                    metadata: {
                        type: doc.type,
                        ...(doc.category ? { category: doc.category } : {}),
                        version: doc.version,
                        customizedSections: Object.values(overrides).filter((t) => t.trim()).length,
                    },
                };
            },
        };
    };
}
export function mountSkillProvider(ctx, store) {
    const skills = ctx.skills;
    return skills.registerProvider(createConvFusionSkillProvider(store));
}
export function orEmptyStore(store) {
    return store ?? createMemoryCustomizationStore();
}
export function skillCounts() {
    return { total: listSystemSkills().length };
}
export function skillCategoryName(doc) {
    return categoryName(doc.category, []);
}
//# sourceMappingURL=library.js.map