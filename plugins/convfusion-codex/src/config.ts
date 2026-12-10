
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import type { Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import {
  BUILTIN_SERVER_URL,
  environmentServerUrl,
  serverSlotOf,
  serverUrlMismatch,
  type ConvFusionEnvironment,
} from './server-env.js'

export { serverUrlPresets, serverSlotOf, serverAddressKey } from './server-env.js'

export const OPENALEX_API_KEY_ENV = 'OPENALEX_API_KEY'

export const CONVFUSION_API_KEY_ENV = 'CONVFUSION_API_KEY'

export const CONVFUSION_SERVER_URL_ENV = 'CONVFUSION_SERVER_URL'

export const DEFAULT_SERVER_URL = BUILTIN_SERVER_URL.development

export function dshHome(): string {
  const env = process.env.DSH_HOME?.trim()
  return env ? env : join(homedir(), '.dsh')
}

export interface Config {
  customizationFile: string
  customizationDir: string
  openalexApiKey: string
  serverUrl: string
  convfusionDevApiKey: string
  convfusionProdApiKey: string
  /** 旧版单值凭据仅归入开发槽。 */
  convfusionApiKey: string
  autoContinue: boolean
  autoContinueMaxRounds: number
  decisionAssistEnabled?: boolean
}

/** 宿主原地更新 Volatile 引用，配置变化不会重挂插件。 */
export type LiveConfig = { [K in keyof Config]: Volatile<Config[K]> }

// 保留 schema 类型推断。Schema 的第一个泛型描述输入，LiveConfig 描述输出。
export const Config = Schema.object({
  decisionAssistEnabled: Schema.boolean().default(true).volatile()
    .description('启用决策辅助：将当前决策所需的研究状态发送到 ConvFusion 决策服务；关闭后沿用原有流程。'),
  customizationFile: Schema.string()
    .default('skill-customizations.json')
    .volatile()
    .description('用户定制 Skill 的文件名（内容存该文件，设置文件不会因此变大）。'),
  customizationDir: Schema.string()
    .default('')
    .volatile()
    .description('定制文件所在目录；留空 = $DSH_HOME/convfusion。'),
  openalexApiKey: Schema.string()
    .role('secret')
    .default('')
    .volatile()
    .description('OpenAlex API Key（免费申请：https://openalex.org/）。用于文献检索。'),
  serverUrl: Schema.string()
    .default('')
    .volatile()
    .description(
      'ConvFusion.com 服务器地址；留空 = 跟随环境配置（开发 localhost:8000 / 生产 convfusion.apibrowser.com:4747）。',
    ),
  convfusionDevApiKey: Schema.string()
    .role('secret')
    .default('')
    .volatile()
    .description('开发服务器（localhost）的 API Key（cf_live_…）。由【ConvFusion.com】页的登录流程写入。'),
  convfusionProdApiKey: Schema.string()
    .role('secret')
    .default('')
    .volatile()
    .description('互联网（生产）服务器的 API Key（cf_live_…）。由【ConvFusion.com】页的登录流程写入。'),
  convfusionApiKey: Schema.string()
    .role('secret')
    .default('')
    .volatile()
    .description('【已废弃】旧版单值 API Key；升级后会自动并入开发服务器槽，可留空。'),
  autoContinue: Schema.boolean()
    .default(true)
    .volatile()
    .description('方向明确时自动继续推进；遇到需要取舍的抉择会停下来问你。'),
  autoContinueMaxRounds: Schema.number()
    .default(3)
    .volatile()
    .description('单次会话内最多连续自动推进多少轮。'),
})

export function unwrapLiveConfig(live: Partial<LiveConfig> | undefined): Partial<Config> {
  if (live === undefined) return {}
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(live)) {
    const maybe = value as Partial<Volatile<unknown>> | undefined
    out[key] = typeof maybe?.get === 'function' ? maybe.get() : value
  }
  return out as Partial<Config>
}

export function resolveCustomizationPath(config: Partial<Config>): string {
  const file = (config.customizationFile ?? '').trim() || 'skill-customizations.json'
  if (isAbsolute(file)) return file
  const dir = (config.customizationDir ?? '').trim() || join(dshHome(), 'convfusion')
  return join(dir, file)
}

export function resolveConfig(input: Partial<Config> | undefined): Config {
  const c = input ?? {}
  return {
    customizationFile: (c.customizationFile ?? '').trim() || 'skill-customizations.json',
    customizationDir: (c.customizationDir ?? '').trim(),
    openalexApiKey: (c.openalexApiKey ?? '').trim(),
    // 空地址表示跟随环境配置，归一化时保留空串。
    serverUrl: (c.serverUrl ?? '').trim(),
    convfusionDevApiKey: (c.convfusionDevApiKey ?? '').trim(),
    convfusionProdApiKey: (c.convfusionProdApiKey ?? '').trim(),
    convfusionApiKey: (c.convfusionApiKey ?? '').trim(),
    autoContinue: c.autoContinue !== false,
    autoContinueMaxRounds:
      typeof c.autoContinueMaxRounds === 'number' && c.autoContinueMaxRounds >= 0
        ? Math.floor(c.autoContinueMaxRounds)
        : 3,
  }
}

/** 自有 RPC 不经过 DSH 的 secret 脱敏，配置发给浏览器前必须显式剔除密钥。 */
export function redactConfig(config: Config): Omit<Config, SecretField> {
  const {
    openalexApiKey: _a,
    convfusionApiKey: _b,
    convfusionDevApiKey: _c,
    convfusionProdApiKey: _d,
    ...rest
  } = config
  void _a
  void _b
  void _c
  void _d
  return rest
}

export type SecretField =
  | 'openalexApiKey'
  | 'convfusionApiKey'
  | 'convfusionDevApiKey'
  | 'convfusionProdApiKey'

export function resolveServerUrl(
  config: Partial<Config>,
  env: NodeJS.ProcessEnv = process.env,
  options: { fresh?: boolean } = {},
): {
  url: string
  source: 'settings' | 'env' | 'config' | 'default'
  environment: ConvFusionEnvironment
  mismatched: boolean
  envFile?: string
} {
  const fallback = environmentServerUrl(env, options)
  const fromSettings = (config.serverUrl ?? '').trim()
  const fromEnv = (env[CONVFUSION_SERVER_URL_ENV] ?? '').trim()
  const url = fromSettings || fromEnv || fallback.url
  const source: 'settings' | 'env' | 'config' | 'default' = fromSettings
    ? 'settings'
    : fromEnv
      ? 'env'
      : fallback.source === 'config'
        ? 'config'
        : 'default'
  return {
    url,
    source,
    environment: fallback.environment,
    mismatched: serverUrlMismatch(fallback.environment, url, env),
    ...(fallback.path ? { envFile: fallback.path } : {}),
  }
}

export function defaultServerUrl(env: NodeJS.ProcessEnv = process.env): string {
  return environmentServerUrl(env).url
}

export function describeConvFusionKey(
  config: Partial<Config>,
  env: NodeJS.ProcessEnv = process.env,
): { configured: boolean; source: 'settings' | 'env' | 'none' } {
  const slot = serverSlotOf(resolveServerUrl(config, env).url, env)
  if (((slot === 'development' ? config.convfusionDevApiKey : config.convfusionProdApiKey) ?? '').trim()) {
    return { configured: true, source: 'settings' }
  }
  if ((env[CONVFUSION_API_KEY_ENV] ?? '').trim()) return { configured: true, source: 'env' }
  if (slot === 'development' && (config.convfusionApiKey ?? '').trim()) {
    return { configured: true, source: 'settings' }
  }
  return { configured: false, source: 'none' }
}

/** 明文 API Key 仅限宿主请求使用，禁止进入 RPC 返回值、日志和错误信息。 */
export function resolveConvFusionApiKey(
  config: Partial<Config>,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const slot = serverSlotOf(resolveServerUrl(config, env).url, env)
  const scoped = ((slot === 'development' ? config.convfusionDevApiKey : config.convfusionProdApiKey) ?? '').trim()
  if (scoped) return scoped
  const fromEnv = (env[CONVFUSION_API_KEY_ENV] ?? '').trim()
  if (fromEnv) return fromEnv
  return slot === 'development' ? (config.convfusionApiKey ?? '').trim() : ''
}

export function describeOpenAlexKey(
  config: Partial<Config>,
  env: NodeJS.ProcessEnv = process.env,
): { configured: boolean; source: 'settings' | 'env' | 'none' } {
  if ((config.openalexApiKey ?? '').trim()) return { configured: true, source: 'settings' }
  if ((env[OPENALEX_API_KEY_ENV] ?? '').trim()) return { configured: true, source: 'env' }
  return { configured: false, source: 'none' }
}
