import { type OutputArtifact, type OutputDependency, type OutputProfile, type OutputQualityResult, type OutputReviewRecord, type OutputSource, type OutputStatus, type OutputType, type OutputVersionEntry } from './output-data.js';
export declare function outputDir(workspace: string, type: OutputType, id: string): string;
export declare function outputRelDir(type: OutputType, id: string): string;
export declare function outputTypeDir(workspace: string, type: OutputType): string;
export declare function outputTypeRelDir(type: OutputType): string;
export declare function parseOutputArtifact(absPath: string, relPath: string, typeHint?: OutputType): OutputArtifact | null;
export declare function serializeOutputArtifact(input: {
    id?: string;
    title: string;
    type: OutputType;
    status: OutputStatus;
    version: string;
    goal?: string;
    source: OutputSource;
    skill?: string;
    plan?: string;
    harnessSession?: string;
    createdAt?: string;
    updatedAt?: string;
    sections: Array<{
        title: string;
        body: string;
    }>;
}): string;
export declare function listOutputs(workspace: string, type: OutputType): OutputArtifact[];
export declare function listAllOutputs(workspace: string): OutputArtifact[];
export declare function readOutput(workspace: string, id: string): OutputArtifact | undefined;
export declare function nextOutputId(workspace: string, type: OutputType): string;
export interface OutputWriteError {
    error: string;
}
export declare function isOutputWriteError(v: unknown): v is OutputWriteError;
export declare function outputSectionsTemplate(profile: OutputProfile, context?: {
    goal?: string;
}): Array<{
    title: string;
    body: string;
}>;
export declare function createOutput(workspace: string, input: {
    id?: string;
    type: OutputType;
    title: string;
    goal?: string;
    source?: Partial<OutputSource>;
    skill?: string;
    plan?: string;
    harnessSession?: string;
    sections?: Array<{
        title: string;
        body: string;
    }>;
}): OutputArtifact | OutputWriteError;
export declare function writeOutputMetadata(workspace: string, id: string): string | undefined;
export declare function writePatentClaimsFile(workspace: string, id: string): string | undefined;
export declare function saveOutputBody(workspace: string, id: string, body: string): OutputArtifact | OutputWriteError;
export declare function updateOutputSection(workspace: string, id: string, section: string, body: string): OutputArtifact | OutputWriteError;
export declare function bumpOutputVersion(version: string, kind?: 'minor' | 'major'): string;
export declare function archiveOutputVersion(workspace: string, id: string, options?: {
    reason?: string;
    version?: string;
}): OutputVersionEntry | undefined;
export declare function listOutputVersions(workspace: string, id: string): OutputVersionEntry[];
export declare function readOutputVersion(workspace: string, id: string, version: string): string | undefined;
export declare function readOutputReviews(workspace: string, id: string): OutputReviewRecord[];
export interface OutputReviewOutcome {
    output: OutputArtifact;
    fromVersion: string;
    toVersion: string;
    action: OutputReviewRecord['action'];
}
export declare function reviewOutput(workspace: string, id: string, action: 'reviewed' | 'approved' | 'rejected' | 'edited' | 'archived', options?: {
    note?: string;
    finalText?: string;
    by?: 'user' | 'agent';
}): OutputReviewOutcome | OutputWriteError;
export declare function archiveOutput(workspace: string, id: string, note?: string): OutputReviewOutcome | OutputWriteError;
export declare function deleteOutput(workspace: string, id: string, options?: {
    confirm?: boolean;
}): {
    ok: true;
    id: string;
} | OutputWriteError;
export declare function checkOutputQuality(workspace: string, id: string): OutputQualityResult | OutputWriteError;
export interface OutputProvenance {
    output: string;
    hops: Array<{
        kind: 'output' | 'skill' | 'plan' | 'session' | 'source' | 'evidence' | 'claim';
        ref: string;
        relation: string;
    }>;
    reachesEvidence: boolean;
}
export declare function traceOutputProvenance(workspace: string, id: string): OutputProvenance | undefined;
export declare function writeOutputProvenance(workspace: string, id: string): string | undefined;
export declare function buildOutputDependencyMap(workspace: string): OutputDependency[];
export interface OutputImpact {
    changed: string;
    kind: OutputDependency['kind'];
    affected: Array<{
        id: string;
        type: OutputType;
        version: string;
        relPath: string;
        recommendation: string;
    }>;
}
export declare function analyzeOutputImpact(workspace: string, changed: string, kind?: OutputDependency['kind']): OutputImpact[];
export declare function outputImpactSummary(workspace: string): {
    totalOutputs: number;
    byType: Record<OutputType, number>;
    pendingReview: number;
    dependencies: number;
};
export declare function outputProfileFor(doc: OutputArtifact): OutputProfile;
export declare function missingStructure(workspace: string, id: string): string[];
export declare function outputSection(doc: OutputArtifact, ...names: string[]): string;
//# sourceMappingURL=output.d.ts.map