
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export type ConvFusionEnvironment = 'development' | 'production'

export const SERVER_ENV_FILE_NAME = 'convfusion.env.json'

export const SERVER_ENV_FILE_EXAMPLE = 'convfusion.env.example.json'

export const SERVER_ENV_FILE_ENV = 'CONVFUSION_ENV_FILE'

export const SERVER_ENV_ENV = 'CONVFUSION_ENV'

export const BUILTIN_SERVER_URL: Record<ConvFusionEnvironment, string> = {
  development: 'http://localhost:8000',
  production: 'https://convfusion.apibrowser.com:4747',
}

export interface ServerEnvDev {
  serverDir?: string
  python?: string
  host?: string
  port?: number
}

export interface ServerEnvEntry {
  serverUrl?: string
}

export interface ServerEnvConfig {
  environment: ConvFusionEnvironment
  environments: Partial<Record<ConvFusionEnvironment, ServerEnvEntry>>
  dev: ServerEnvDev
  path?: string
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'])

function dshHome(env: NodeJS.ProcessEnv): string {
  const custom = (env.DSH_HOME ?? '').trim()
  return custom || join(homedir(), '.dsh')
}

export function packageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), '..')
}

export function serverEnvFileCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const explicit = (env[SERVER_ENV_FILE_ENV] ?? '').trim()
  if (explicit === '-' || explicit.toLowerCase() === 'none') return []
  const root = packageRoot()
  return [
    ...(explicit ? [resolve(explicit)] : []),
    join(root, SERVER_ENV_FILE_NAME),
    join(dshHome(env), 'convfusion', 'server-env.json'),
    join(root, SERVER_ENV_FILE_EXAMPLE),
  ]
}

function normalizeEnvironment(raw: string): ConvFusionEnvironment | undefined {
  const v = raw.trim().toLowerCase()
  if (!v) return undefined
  if (v === 'production' || v === 'prod' || v === 'live') return 'production'
  if (v === 'development' || v === 'dev' || v === 'local' || v === 'test' || v === 'testing') {
    return 'development'
  }
  return undefined
}

export function resolveEnvironmentName(
  env: NodeJS.ProcessEnv = process.env,
  fileEnvironment?: string,
): ConvFusionEnvironment {
  return (
    normalizeEnvironment(env[SERVER_ENV_ENV] ?? '') ??
    normalizeEnvironment(env.NODE_ENV ?? '') ??
    normalizeEnvironment(env.APP_ENV ?? '') ??
    normalizeEnvironment(fileEnvironment ?? '') ??
    'development'
  )
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v.trim() : ''
}

function parseServerEnvFile(path: string): {
  environment?: string
  environments: Partial<Record<ConvFusionEnvironment, ServerEnvEntry>>
  dev: ServerEnvDev
} {
  const empty = { environments: {}, dev: {} } as {
    environment?: string
    environments: Partial<Record<ConvFusionEnvironment, ServerEnvEntry>>
    dev: ServerEnvDev
  }
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch {
    return empty
  }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return empty
  }
  const obj = asRecord(data)

  const environments: Partial<Record<ConvFusionEnvironment, ServerEnvEntry>> = {}
  for (const [key, value] of Object.entries(asRecord(obj.environments))) {
    const name = normalizeEnvironment(key)
    if (!name) continue
    const url = asString(asRecord(value).serverUrl)
    if (url) environments[name] = { serverUrl: url }
  }

  const devRaw = asRecord(obj.dev)
  const dev: ServerEnvDev = {}
  const base = dirname(path)
  const serverDir = asString(devRaw.serverDir)
  if (serverDir) dev.serverDir = isAbsolute(serverDir) ? serverDir : resolve(base, serverDir)
  const python = asString(devRaw.python)
  if (python) dev.python = python
  const host = asString(devRaw.host)
  if (host) dev.host = host
  if (typeof devRaw.port === 'number' && Number.isFinite(devRaw.port)) {
    dev.port = Math.floor(devRaw.port)
  }

  const environment = asString(obj.environment)
  return { ...(environment ? { environment } : {}), environments, dev }
}

export function loadServerEnv(
  env: NodeJS.ProcessEnv = process.env,
  options: { fresh?: boolean } = {},
): ServerEnvConfig {
  const candidates = serverEnvFileCandidates(env)
  // 缓存键包含环境选择，避免同一文件切换环境时复用旧配置。
  const key = [
    ...candidates,
    env[SERVER_ENV_ENV] ?? '',
    env.NODE_ENV ?? '',
    env.APP_ENV ?? '',
  ].join('|')
  if (!options.fresh && cache.key === key) return cache.value

  const found = candidates.find((p) => {
    try {
      return existsSync(p)
    } catch {
      return false
    }
  })
  const parsed = found ? parseServerEnvFile(found) : { environments: {}, dev: {} }
  const value: ServerEnvConfig = {
    environment: resolveEnvironmentName(env, parsed.environment),
    environments: parsed.environments,
    dev: parsed.dev,
    ...(found ? { path: found } : {}),
  }
  cache = { key, value }
  return value
}

let cache: { key: string; value: ServerEnvConfig } = { key: '', value: null as unknown as ServerEnvConfig }

export function resetServerEnvCache(): void {
  cache = { key: '', value: null as unknown as ServerEnvConfig }
}

export function environmentServerUrl(
  env: NodeJS.ProcessEnv = process.env,
  options: { fresh?: boolean } = {},
): { url: string; source: 'config' | 'builtin'; environment: ConvFusionEnvironment; path?: string } {
  const cfg = loadServerEnv(env, options)
  const fromFile = cfg.environments[cfg.environment]?.serverUrl
  return {
    url: fromFile || BUILTIN_SERVER_URL[cfg.environment],
    source: fromFile ? 'config' : 'builtin',
    environment: cfg.environment,
    ...(cfg.path ? { path: cfg.path } : {}),
  }
}

export function serverUrlPresets(
  env: NodeJS.ProcessEnv = process.env,
  options: { fresh?: boolean } = {},
): Record<ConvFusionEnvironment, string> {
  const cfg = loadServerEnv(env, options)
  return {
    development: cfg.environments.development?.serverUrl || BUILTIN_SERVER_URL.development,
    production: cfg.environments.production?.serverUrl || BUILTIN_SERVER_URL.production,
  }
}

export function serverAddressKey(raw: string): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    let path = url.pathname.replace(/\/+$/, '')
    path = path.replace(/\/api\/v1$/, '').replace(/\/api$/, '').replace(/\/docs$/, '')
    path = path.replace(/\/+$/, '')
    return `${url.origin.toLowerCase()}${path}`
  } catch {
    return trimmed.replace(/\/+$/, '').toLowerCase()
  }
}

export function serverSlotOf(
  url: string,
  env: NodeJS.ProcessEnv = process.env,
  options: { fresh?: boolean } = {},
): ConvFusionEnvironment {
  const target = serverAddressKey(url)
  const presets = serverUrlPresets(env, options)
  if (target === serverAddressKey(presets.development)) return 'development'
  if (target === serverAddressKey(presets.production)) return 'production'
  return isLocalServerUrl(url) ? 'development' : 'production'
}

export function resolveDevTooling(env: NodeJS.ProcessEnv = process.env): {
  serverDir?: string
  python: string
  host: string
  port: number
} {
  const cfg = loadServerEnv(env)
  const serverDir = (env.CONVFUSION_SERVER_DIR ?? '').trim() || cfg.dev.serverDir
  return {
    ...(serverDir ? { serverDir: resolve(serverDir) } : {}),
    python: (env.CONVFUSION_PYTHON ?? '').trim() || cfg.dev.python || 'python3',
    host: (env.CONVFUSION_HOST ?? '').trim() || cfg.dev.host || '127.0.0.1',
    port:
      Number(env.CONVFUSION_TEST_PORT ?? '') ||
      cfg.dev.port ||
      8123,
  }
}

export function isLocalServerUrl(url: string): boolean {
  try {
    return LOCAL_HOSTNAMES.has(new URL(url).hostname)
  } catch {
    return false
  }
}

export function serverUrlMismatch(
  environment: ConvFusionEnvironment,
  url: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const productionHost = new URL(BUILTIN_SERVER_URL.production).hostname
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    return false
  }
  if (environment === 'production') return isLocalServerUrl(url)
  return host === productionHost
}
