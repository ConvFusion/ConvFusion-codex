import type { IRTraceEntry, IRStateObject, ResearchIR } from './types.js';
export declare const IR_DIR = "research/ir";
export declare const IR_HISTORY_DIR = "research/ir/.history";
export declare const IR_STATES_DIR = "research/ir/states";
export declare const IR_TRACE_FILE = "research/ir/trace.jsonl";
export declare function makeIrId(n: number): string;
export declare function parseIrId(id: string): number | undefined;
export declare function makeStateId(n: number): string;
export declare function parseStateId(id: string): number | undefined;
export interface IRWriteError {
    error: string;
}
export declare function isIRWriteError(v: unknown): v is IRWriteError;
export declare function listIRs(workspace: string): Array<{
    id: string;
    revision: number;
    decisionType: string;
    title: string;
    requirements: number;
    satisfied: number;
}>;
export declare function readIR(workspace: string, id: string): ResearchIR | undefined;
export declare function readIRRevision(workspace: string, id: string, revision: number): ResearchIR | undefined;
export declare function listIRRevisions(workspace: string, id: string): number[];
export declare function saveIR(workspace: string, ir: ResearchIR): ResearchIR | IRWriteError;
export declare function nextIrId(workspace: string): string;
export declare function writeState(workspace: string, state: IRStateObject): IRStateObject | IRWriteError;
export declare function listStates(workspace: string): IRStateObject[];
export declare function latestState(workspace: string): IRStateObject | undefined;
export declare function nextStateId(workspace: string): string;
export declare function appendTrace(workspace: string, entry: IRTraceEntry): void;
export declare function readTrace(workspace: string): IRTraceEntry[];
//# sourceMappingURL=store.d.ts.map