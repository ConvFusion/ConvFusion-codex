import type { ResearchProject } from './data.js';
export declare const PROJECT_SECTIONS: readonly string[];
export declare function projectPath(workspace: string): string;
export declare function loadProjectFile(workspace: string): ResearchProject | null;
export declare function serializeProject(input: {
    topic: string;
    initialTopic?: string;
    domain?: string;
    goal?: string;
    questions?: readonly string[];
    scope?: string;
    createdAt?: string;
    updatedAt?: string;
}): string;
export declare function saveProjectFile(workspace: string, input: {
    topic: string;
    domain?: string;
    goal?: string;
    questions?: readonly string[];
}): ResearchProject;
export interface TopicChange {
    field?: 'topic' | 'statement' | 'questions' | 'scope' | 'domain' | 'motivation';
    from: string;
    to: string;
    at: string;
    reason?: string;
    evidence?: string[];
    by: 'agent' | 'user';
}
export declare const TOPIC_HISTORY_FILE = "research/topic-history.json";
export declare function listTopicChanges(workspace: string): TopicChange[];
export type TopicUpdateResult = {
    changed: true;
    previous: string;
    current: string;
    initial: string;
} | {
    changed: false;
    previous: string;
    current: string;
} | {
    changed: false;
    error: string;
};
export declare function updateProjectTopic(workspace: string, input: {
    topic: string;
    reason?: string;
    evidence?: readonly string[];
    by?: 'agent' | 'user';
}): TopicUpdateResult;
export declare function hasProjectDefinition(workspace: string): boolean;
export declare function projectTopic(workspace: string): string | undefined;
export declare function readProjectSection(workspace: string, section: string): string | null;
export declare function isPlaceholderSection(workspace: string, section: string): boolean;
export type DefinitionField = Exclude<NonNullable<TopicChange['field']>, 'topic'>;
export type DefinitionUpdateResult = {
    changed: true;
    field: DefinitionField;
    previous: string;
    current: string;
} | {
    changed: false;
    field: DefinitionField;
    current: string;
} | {
    changed: false;
    field: DefinitionField;
    error: string;
};
export declare function updateProjectDefinition(workspace: string, input: {
    field: DefinitionField;
    value: string | readonly string[];
    reason?: string;
    force?: boolean;
}): DefinitionUpdateResult;
//# sourceMappingURL=project.d.ts.map