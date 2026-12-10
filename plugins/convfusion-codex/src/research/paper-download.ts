
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'


export const FULLTEXT_DIR = 'research/literature/fulltext'

export const FULLTEXT_MANIFEST = `${FULLTEXT_DIR}/manifest.json`

export const DOWNLOAD_TIMEOUT_MS = 120000

export const DOWNLOAD_MAX_BYTES = 50 * 1024 * 1024

const PDF_MAGIC = '%PDF-'


export interface PaperLinks {
  id?: string
  doi?: string
  openAccessUrl?: string
  landingPageUrl?: string
  pdfUrl?: string
}

export interface DownloadCandidate {
  url: string
  source: string
}

const ARXIV_RE = /arxiv\.org\/(?:abs|pdf)\/([0-9]{4}\.[0-9]{4,5}(?:v[0-9]+)?|[a-z\-]+\/[0-9]{7}(?:v[0-9]+)?)/i

export function extractArxivId(url: string | undefined): string | undefined {
  if (!url) return undefined
  const m = url.match(ARXIV_RE)
  return m ? m[1] : undefined
}

export function extractDoi(doi: string | undefined): string | undefined {
  if (!doi) return undefined
  const trimmed = doi.trim()
  if (!trimmed) return undefined
  const m = trimmed.match(/doi\.org\/(10\..+)$/i)
  if (m) return m[1]
  if (/^10\./.test(trimmed)) return trimmed
  return undefined
}

function aclToPdf(url: string): string | undefined {
  const m = url.match(/aclanthology\.org\/([0-9]{4}\.[a-z\-]+\.[0-9]+)\/?/i)
  if (!m) return undefined
  return `https://aclanthology.org/${m[1]}.pdf`
}

export function resolveDownloadCandidates(links: PaperLinks): DownloadCandidate[] {
  const out: DownloadCandidate[] = []
  const seen = new Set<string>()

  const push = (url: string | undefined, source: string): void => {
    if (!url) return
    const u = url.trim()
    if (!u || seen.has(u)) return
    seen.add(u)
    out.push({ url: u, source })
  }

  push(links.pdfUrl, 'pdf_direct')
  push(links.openAccessUrl, 'oa_url')

  const fields = [links.id, links.doi, links.openAccessUrl, links.landingPageUrl, links.pdfUrl]
  for (const f of fields) {
    const aid = extractArxivId(f)
    if (aid) {
      push(`https://arxiv.org/pdf/${aid}`, 'arxiv_derived')
      break
    }
  }

  if (links.landingPageUrl) {
    const aclPdf = aclToPdf(links.landingPageUrl)
    push(aclPdf, 'acl_derived')
  }

  push(links.landingPageUrl, 'landing')
  const doi = extractDoi(links.doi)
  if (doi) push(`https://doi.org/${doi}`, 'doi')

  return out
}


export function slugifyTitle(title: string | undefined): string {
  const raw = (title ?? '').trim() || 'untitled'
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > 80 ? `${cleaned.slice(0, 80)}…` : cleaned
}

export function buildFilename(seq: number, slug: string, ext: 'pdf' | 'html' | 'txt'): string {
  return `${String(seq).padStart(3, '0')}_${slug}.${ext}`
}

export function buildPlaceholderContent(meta: {
  title: string | undefined
  seq: number
  candidates: DownloadCandidate[]
  reason: string
}): string {
  const lines = [
    '# 论文全文未自动下载（占位文件）',
    '',
    `序号：${meta.seq}`,
    `标题：${meta.title ?? '(未知)'}`,
    `原因：${meta.reason}`,
    '',
    '## 候选下载链接（请手动下载全文，下载后用同名的 PDF / HTML 替换本文件）',
    '',
  ]
  for (const c of meta.candidates) {
    lines.push(`- [${c.source}] ${c.url}`)
  }
  lines.push('', '## 替换说明', '', '将本 .txt 删除，把下载到的全文命名为同名 .pdf（或 .html）放进本目录，', '后续论文要素抽取流程会自动识别。')
  return `${lines.join('\n')}\n`
}


export interface FulltextManifestEntry {
  seq: number
  title?: string
  openalexId?: string
  doi?: string
  filename: string
  path: string
  kind: 'pdf' | 'html' | 'txt'
  placeholder: boolean
  downloadedFrom?: string
  source?: string
  candidates?: DownloadCandidate[]
  createdAt: string
  bytes?: number
  reason?: string
}

export interface FulltextManifest {
  version: number
  nextSeq: number
  entries: FulltextManifestEntry[]
}

const MANIFEST_VERSION = 1

export function readManifest(workspace: string): FulltextManifest {
  const abs = join(workspace, FULLTEXT_MANIFEST)
  try {
    const raw = readFileSync(abs, 'utf8')
    const parsed = JSON.parse(raw) as Partial<FulltextManifest>
    return {
      version: typeof parsed.version === 'number' ? parsed.version : MANIFEST_VERSION,
      nextSeq: typeof parsed.nextSeq === 'number' && parsed.nextSeq > 0 ? parsed.nextSeq : 1,
      entries: Array.isArray(parsed.entries) ? (parsed.entries as FulltextManifestEntry[]) : [],
    }
  } catch {
    return { version: MANIFEST_VERSION, nextSeq: 1, entries: [] }
  }
}

export function writeManifest(workspace: string, manifest: FulltextManifest): void {
  const abs = join(workspace, FULLTEXT_DIR)
  if (!existsSync(abs)) mkdirSync(abs, { recursive: true })
  writeFileSync(join(workspace, FULLTEXT_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
}

export function appendManifestEntry(
  workspace: string,
  entry: Omit<FulltextManifestEntry, 'seq'>,
): { entry: FulltextManifestEntry; manifest: FulltextManifest } {
  const manifest = readManifest(workspace)
  const seq = manifest.nextSeq
  const full: FulltextManifestEntry = { ...entry, seq }
  manifest.entries.push(full)
  manifest.nextSeq = seq + 1
  writeManifest(workspace, manifest)
  return { entry: full, manifest }
}

export function writeManifestEntry(
  workspace: string,
  manifest: FulltextManifest,
  entry: FulltextManifestEntry,
): FulltextManifest {
  manifest.entries.push(entry)
  manifest.nextSeq = Math.max(manifest.nextSeq, entry.seq + 1)
  writeManifest(workspace, manifest)
  return manifest
}


export type DownloadFetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal; redirect?: string },
) => Promise<{ ok: boolean; status: number; arrayBuffer: () => Promise<ArrayBuffer>; text?: () => Promise<string> }>

export interface PaperDownloadDeps {
  fetchImpl?: DownloadFetchLike
  timeoutMs?: number
}

export interface DownloadOutcome {
  ok: boolean
  kind: 'pdf' | 'html' | 'txt'
  bytes?: Uint8Array
  downloadedFrom?: string
  source?: string
  reason?: string
}

export function isPdf(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  )
}

export function looksLikeHtml(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false
  const head = Buffer.from(bytes.slice(0, 2048)).toString('utf8').toLowerCase()
  return head.includes('<!doctype html') || head.includes('<html')
}

export async function downloadFromCandidates(
  candidates: DownloadCandidate[],
  deps: PaperDownloadDeps,
): Promise<DownloadOutcome> {
  const doFetch = deps.fetchImpl ?? (globalThis.fetch as unknown as DownloadFetchLike)
  const timeoutMs = deps.timeoutMs ?? DOWNLOAD_TIMEOUT_MS

  if (candidates.length === 0) {
    return { ok: false, kind: 'txt', reason: '没有可用的候选下载链接（该论文可能无开放获取全文）。' }
  }

  const failures: string[] = []

  for (const c of candidates) {
    const ac = new AbortController()
    let timedOut = false
    let timer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
      timedOut = true
      ac.abort()
    }, timeoutMs)

    try {
      const res = await doFetch(c.url, {
        headers: {
          accept: 'application/pdf,text/html,*/*;q=0.8',
          'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        signal: ac.signal,
        redirect: 'follow',
      })

      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }

      if (!res.ok) {
        failures.push(`${c.source}: HTTP ${res.status}`)
        continue
      }

      const buf = await res.arrayBuffer()
      const bytes = new Uint8Array(buf)

      if (bytes.length > DOWNLOAD_MAX_BYTES) {
        failures.push(`${c.source}: 文件过大 (${bytes.length} bytes > ${DOWNLOAD_MAX_BYTES})`)
        continue
      }

      if (bytes.length === 0) {
        failures.push(`${c.source}: 空响应`)
        continue
      }

      if (isPdf(bytes)) {
        return { ok: true, kind: 'pdf', bytes, downloadedFrom: c.url, source: c.source }
      }
      if (looksLikeHtml(bytes)) {
        return { ok: true, kind: 'html', bytes, downloadedFrom: c.url, source: c.source }
      }

      failures.push(`${c.source}: 非 PDF/HTML 内容`)
    } catch (e) {
      failures.push(
        timedOut
          ? `${c.source}: 连接超时（${Math.round(timeoutMs / 1000)}s 无响应头）`
          : `${c.source}: ${e instanceof Error ? e.message : String(e)}`,
      )
    } finally {
      if (timer) clearTimeout(timer)
    }
  }

  return {
    ok: false,
    kind: 'txt',
    reason: `全部候选源下载失败 —— ${failures.join('；')}。该论文可能无开放获取全文，或需机构权限。`,
  }
}


export interface DownloadPaperInput {
  title?: string
  links: PaperLinks
}

export interface DownloadPaperResult {
  seq: number
  filename: string
  path: string
  kind: 'pdf' | 'html' | 'txt'
  placeholder: boolean
  downloadedFrom?: string
  reason?: string
}

export async function downloadPaper(
  workspace: string,
  input: DownloadPaperInput,
  deps: PaperDownloadDeps,
): Promise<DownloadPaperResult> {
  const candidates = resolveDownloadCandidates(input.links)
  const slug = slugifyTitle(input.title)
  const dirAbs = join(workspace, FULLTEXT_DIR)
  if (!existsSync(dirAbs)) mkdirSync(dirAbs, { recursive: true })

  const outcome = await downloadFromCandidates(candidates, deps)
  const createdAt = new Date().toISOString()

  const manifest = readManifest(workspace)
  const seq = manifest.nextSeq

  if (outcome.ok && outcome.bytes) {
    const ext = outcome.kind
    const filename = buildFilename(seq, slug, ext)
    writeFileSync(join(dirAbs, filename), outcome.bytes)
    writeManifestEntry(workspace, manifest, {
      seq,
      title: input.title,
      ...(input.links.id ? { openalexId: input.links.id } : {}),
      ...(input.links.doi ? { doi: input.links.doi } : {}),
      filename,
      path: `${FULLTEXT_DIR}/${filename}`,
      kind: ext,
      placeholder: false,
      ...(outcome.downloadedFrom ? { downloadedFrom: outcome.downloadedFrom } : {}),
      ...(outcome.source ? { source: outcome.source } : {}),
      createdAt,
      bytes: outcome.bytes.length,
    })
    return {
      seq,
      filename,
      path: `${FULLTEXT_DIR}/${filename}`,
      kind: ext,
      placeholder: false,
      ...(outcome.downloadedFrom ? { downloadedFrom: outcome.downloadedFrom } : {}),
    }
  }

  const placeholderName = buildFilename(seq, slug, 'txt')
  const placeholderContent = buildPlaceholderContent({
    title: input.title,
    seq,
    candidates,
    reason: outcome.reason ?? '未知原因',
  })
  writeFileSync(join(dirAbs, placeholderName), placeholderContent, 'utf8')
  writeManifestEntry(workspace, manifest, {
    seq,
    title: input.title,
    ...(input.links.id ? { openalexId: input.links.id } : {}),
    ...(input.links.doi ? { doi: input.links.doi } : {}),
    filename: placeholderName,
    path: `${FULLTEXT_DIR}/${placeholderName}`,
    kind: 'txt',
    placeholder: true,
    candidates,
    createdAt,
    reason: outcome.reason,
  })
  return {
    seq,
    filename: placeholderName,
    path: `${FULLTEXT_DIR}/${placeholderName}`,
    kind: 'txt',
    placeholder: true,
    reason: outcome.reason,
  }
}
