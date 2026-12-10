
export type MdInline =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string }

export type MdBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'quote'; text: string }
  | { kind: 'code'; lang: string; text: string }
  | { kind: 'table'; head: string[]; rows: string[][] }
  | { kind: 'hr' }

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(~~[^~]+~~)|(\*[^*\n]+\*)|(_[^_\n]+_)|(\[[^\]\n]+\]\([^)\s]+\))/

const TABLE_SEP = /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/

const LIST_ITEM = /^\s*([-*+]|\d+[.)])\s+(.*)$/

const HEADING = /^(#{1,6})\s+(.*)$/

const HR = /^\s*(-{3,}|\*{3,}|_{3,})\s*$/

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
  return trimmed.split('|').map((cell) => cell.trim())
}

export function parseMarkdownBlocks(src: string): MdBlock[] {
  const lines = (src ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: MdBlock[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] as string

    if (line.trim() === '') {
      i += 1
      continue
    }

    const fence = /^\s*(```+|~~~+)\s*(\S*)\s*$/.exec(line)
    if (fence) {
      const marker = fence[1] as string
      const lang = fence[2] ?? ''
      const body: string[] = []
      i += 1
      while (i < lines.length && !new RegExp(`^\\s*${marker[0]}{${marker.length},}\\s*$`).test(lines[i] as string)) {
        body.push(lines[i] as string)
        i += 1
      }
      i += 1
      blocks.push({ kind: 'code', lang, text: body.join('\n') })
      continue
    }

    if (HR.test(line)) {
      blocks.push({ kind: 'hr' })
      i += 1
      continue
    }

    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', level: (heading[1] as string).length, text: (heading[2] as string).trim() })
      i += 1
      continue
    }

    if (/^\s*>/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i] as string)) {
        quote.push((lines[i] as string).replace(/^\s*>\s?/, ''))
        i += 1
      }
      blocks.push({ kind: 'quote', text: quote.join('\n') })
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1] as string)) {
      const head = splitRow(line)
      const rows: string[][] = []
      i += 2
      while (i < lines.length && (lines[i] as string).includes('|') && (lines[i] as string).trim() !== '') {
        rows.push(splitRow(lines[i] as string))
        i += 1
      }
      blocks.push({ kind: 'table', head, rows })
      continue
    }

    const item = LIST_ITEM.exec(line)
    if (item) {
      const ordered = /^\d/.test(item[1] as string)
      const items: string[] = []
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i] as string)
        if (!m || /^\d/.test(m[1] as string) !== ordered) break
        items.push(m[2] as string)
        i += 1
      }
      blocks.push({ kind: 'list', ordered, items })
      continue
    }

    const para: string[] = []
    while (i < lines.length) {
      const l = lines[i] as string
      if (
        l.trim() === '' ||
        HEADING.test(l) ||
        HR.test(l) ||
        LIST_ITEM.test(l) ||
        /^\s*>/.test(l) ||
        /^\s*(```+|~~~+)/.test(l)
      ) {
        break
      }
      para.push(l)
      i += 1
    }
    blocks.push({ kind: 'paragraph', text: para.join('\n') })
  }
  return blocks
}

export function parseInline(src: string): MdInline[] {
  const out: MdInline[] = []
  let rest = src ?? ''
  while (rest.length > 0) {
    const m = INLINE.exec(rest)
    if (!m || m.index === undefined) {
      out.push({ kind: 'text', text: rest })
      break
    }
    if (m.index > 0) out.push({ kind: 'text', text: rest.slice(0, m.index) })
    const token = m[0]
    if (token.startsWith('`')) {
      out.push({ kind: 'code', text: token.slice(1, -1) })
    } else if (token.startsWith('**') || token.startsWith('__')) {
      out.push({ kind: 'bold', text: token.slice(2, -2) })
    } else if (token.startsWith('~~')) {
      out.push({ kind: 'strike', text: token.slice(2, -2) })
    } else if (token.startsWith('[')) {
      const at = token.indexOf('](')
      out.push({ kind: 'link', text: token.slice(1, at), href: token.slice(at + 2, -1) })
    } else {
      out.push({ kind: 'italic', text: token.slice(1, -1) })
    }
    rest = rest.slice(m.index + token.length)
  }
  return out
}
