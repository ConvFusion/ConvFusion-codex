import type { Volatile } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
import { type ConvFusionEnvironment } from './server-env.js';
export { serverUrlPresets, serverSlotOf, serverAddressKey } from './server-env.js';
export declare const OPENALEX_API_KEY_ENV = "OPENALEX_API_KEY";
export declare const CONVFUSION_API_KEY_ENV = "CONVFUSION_API_KEY";
export declare const CONVFUSION_SERVER_URL_ENV = "CONVFUSION_SERVER_URL";
export declare const DEFAULT_SERVER_URL: string;
export declare function dshHome(): string;
export interface Config {
    customizationFile: string;
    customizationDir: string;
    openalexApiKey: string;
    serverUrl: string;
    convfusionDevApiKey: string;
    convfusionProdApiKey: string;
    /** 旧版单值凭据仅归入开发槽。 */
    convfusionApiKey: string;
    autoContinue: boolean;
    autoContinueMaxRounds: number;
    decisionAssistEnabled?: boolean;
}
/** 宿主原地更新 Volatile 引用，配置变化不会重挂插件。 */
export type LiveConfig = {
    [K in keyof Config]: Volatile<Config[K]>;
};
export declare const Config: Schema<Schemastery.ObjectS<NoInfer<{
    decisionAssistEnabled: Schema<boolean, boolean, "volatile-defined">;
    customizationFile: Schema<string, string, "volatile-defined">;
    customizationDir: Schema<string, string, "volatile-defined">;
    openalexApiKey: Schema<string, string, "volatile-defined">;
    serverUrl: Schema<string, string, "volatile-defined">;
    convfusionDevApiKey: Schema<string, string, "volatile-defined">;
    convfusionProdApiKey: Schema<string, string, "volatile-defined">;
    convfusionApiKey: Schema<string, string, "volatile-defined">;
    autoContinue: Schema<boolean, boolean, "volatile-defined">;
    autoContinueMaxRounds: Schema<number, number, "volatile-defined">;
}>>, Schemastery.ObjectT<NoInfer<{
    decisionAssistEnabled: Schema<boolean, boolean, "volatile-defined">;
    customizationFile: Schema<string, string, "volatile-defined">;
    customizationDir: Schema<string, string, "volatile-defined">;
    openalexApiKey: Schema<string, string, "volatile-defined">;
    serverUrl: Schema<string, string, "volatile-defined">;
    convfusionDevApiKey: Schema<string, string, "volatile-defined">;
    convfusionProdApiKey: Schema<string, string, "volatile-defined">;
    convfusionApiKey: Schema<string, string, "volatile-defined">;
    autoContinue: Schema<boolean, boolean, "volatile-defined">;
    autoContinueMaxRounds: Schema<number, number, "volatile-defined">;
}>>, "plain">;
export declare function unwrapLiveConfig(live: Partial<LiveConfig> | undefined): Partial<Config>;
export declare function resolveCustomizationPath(config: Partial<Config>): string;
export declare function resolveConfig(input: Partial<Config> | undefined): Config;
/** 自有 RPC 不经过 DSH 的 secret 脱敏，配置发给浏览器前必须显式剔除密钥。 */
export declare function redactConfig(config: Config): Omit<Config, SecretField>;
export type SecretField = 'openalexApiKey' | 'convfusionApiKey' | 'convfusionDevApiKey' | 'convfusionProdApiKey';
export declare function resolveServerUrl(config: Partial<Config>, env?: NodeJS.ProcessEnv, options?: {
    fresh?: boolean;
}): {
    url: string;
    source: 'settings' | 'env' | 'config' | 'default';
    environment: ConvFusionEnvironment;
    mismatched: boolean;
    envFile?: string;
};
export declare function defaultServerUrl(env?: NodeJS.ProcessEnv): string;
export declare function describeConvFusionKey(config: Partial<Config>, env?: NodeJS.ProcessEnv): {
    configured: boolean;
    source: 'settings' | 'env' | 'none';
};
/** 明文 API Key 仅限宿主请求使用，禁止进入 RPC 返回值、日志和错误信息。 */
export declare function resolveConvFusionApiKey(config: Partial<Config>, env?: NodeJS.ProcessEnv): string;
export declare function describeOpenAlexKey(config: Partial<Config>, env?: NodeJS.ProcessEnv): {
    configured: boolean;
    source: 'settings' | 'env' | 'none';
};
//# sourceMappingURL=config.d.ts.map