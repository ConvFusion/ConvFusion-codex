export type ConvFusionEnvironment = 'development' | 'production';
export declare const SERVER_ENV_FILE_NAME = "convfusion.env.json";
export declare const SERVER_ENV_FILE_EXAMPLE = "convfusion.env.example.json";
export declare const SERVER_ENV_FILE_ENV = "CONVFUSION_ENV_FILE";
export declare const SERVER_ENV_ENV = "CONVFUSION_ENV";
export declare const BUILTIN_SERVER_URL: Record<ConvFusionEnvironment, string>;
export interface ServerEnvDev {
    serverDir?: string;
    python?: string;
    host?: string;
    port?: number;
}
export interface ServerEnvEntry {
    serverUrl?: string;
}
export interface ServerEnvConfig {
    environment: ConvFusionEnvironment;
    environments: Partial<Record<ConvFusionEnvironment, ServerEnvEntry>>;
    dev: ServerEnvDev;
    path?: string;
}
export declare function packageRoot(): string;
export declare function serverEnvFileCandidates(env?: NodeJS.ProcessEnv): string[];
export declare function resolveEnvironmentName(env?: NodeJS.ProcessEnv, fileEnvironment?: string): ConvFusionEnvironment;
export declare function loadServerEnv(env?: NodeJS.ProcessEnv, options?: {
    fresh?: boolean;
}): ServerEnvConfig;
export declare function resetServerEnvCache(): void;
export declare function environmentServerUrl(env?: NodeJS.ProcessEnv, options?: {
    fresh?: boolean;
}): {
    url: string;
    source: 'config' | 'builtin';
    environment: ConvFusionEnvironment;
    path?: string;
};
export declare function serverUrlPresets(env?: NodeJS.ProcessEnv, options?: {
    fresh?: boolean;
}): Record<ConvFusionEnvironment, string>;
export declare function serverAddressKey(raw: string): string;
export declare function serverSlotOf(url: string, env?: NodeJS.ProcessEnv, options?: {
    fresh?: boolean;
}): ConvFusionEnvironment;
export declare function resolveDevTooling(env?: NodeJS.ProcessEnv): {
    serverDir?: string;
    python: string;
    host: string;
    port: number;
};
export declare function isLocalServerUrl(url: string): boolean;
export declare function serverUrlMismatch(environment: ConvFusionEnvironment, url: string, env?: NodeJS.ProcessEnv): boolean;
//# sourceMappingURL=server-env.d.ts.map