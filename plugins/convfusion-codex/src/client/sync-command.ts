
export type MergeState = 'new' | 'same' | 'other' | 'unknown' | 'unverifiable'

export function syncCommandLine(zipPath: string): string {
  const path = zipPath.trim()
  const ref = /\s/.test(path) ? `@"${path}"` : `@${path}`
  return `/research sync ${ref}`
}
