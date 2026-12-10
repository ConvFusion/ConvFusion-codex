export declare const COMPILE_TIMEOUT_MS = 300000;
export declare const TECTONIC_ENV = "CONVFUSION_TECTONIC";
export declare function findTectonic(env?: NodeJS.ProcessEnv): string | undefined;
export declare function tectonicVersion(bin: string): string | undefined;
export interface CompileError {
    line: number;
    message: string;
    severity: 'error' | 'warning';
}
export declare function parseCompileErrors(raw: string): CompileError[];
export interface CompileResult {
    success: boolean;
    pdfPath: string;
    logs: string;
    errors: CompileError[];
    reason?: string;
}
export interface CompileOptions {
    timeoutMs?: number;
    cacheDir?: string;
    env?: NodeJS.ProcessEnv;
}
export declare function compileLatex(texPath: string, opts?: CompileOptions): CompileResult;
export declare function escapePercentOutsideMath(latex: string): string;
export declare function extractErrorContext(latex: string, lineNum: number, contextSize?: number): {
    startLine: number;
    endLine: number;
    text: string;
};
export interface RepairResult {
    latex: string;
    fixedCount: number;
    remaining: CompileError[];
}
export declare function repairLatex(latex: string, errors: readonly CompileError[]): RepairResult;
export interface GrammarScan {
    unknownCommands: string[];
    unknownEnvs: string[];
    allKnown: boolean;
}
export declare function scanUnsafeTokens(latex: string): GrammarScan;
//# sourceMappingURL=latex-compile.d.ts.map