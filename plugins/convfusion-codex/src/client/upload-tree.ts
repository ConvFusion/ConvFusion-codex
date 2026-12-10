
export interface UploadPlanEntry {
  relPath: string
  size: number
}

export interface UploadTreeNode {
  kind: 'dir' | 'file'
  name: string
  path: string
  count: number
  bytes: number
  placeholder: boolean
  children: UploadTreeNode[]
}

function compareName(a: string, b: string): number {
  return a.toLowerCase().localeCompare(b.toLowerCase(), 'en')
}

export function treeFilePaths(nodes: readonly UploadTreeNode[]): string[] {
  const out: string[] = []
  const walk = (list: readonly UploadTreeNode[]): void => {
    for (const n of list) {
      if (n.kind === 'file') out.push(n.path)
      else walk(n.children)
    }
  }
  walk(nodes)
  return out
}

export function nodeFilePaths(node: UploadTreeNode): string[] {
  if (node.kind === 'file') return [node.path]
  return treeFilePaths(node.children)
}

export function folderState(
  node: UploadTreeNode,
  selection: ReadonlySet<string>,
): 'all' | 'some' | 'none' {
  const files = nodeFilePaths(node)
  if (files.length === 0) return 'none'
  let hit = 0
  for (const f of files) if (selection.has(f)) hit += 1
  if (hit === 0) return 'none'
  return hit === files.length ? 'all' : 'some'
}

function sortNodes(nodes: UploadTreeNode[]): UploadTreeNode[] {
  nodes.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
    return compareName(a.name, b.name)
  })
  for (const n of nodes) if (n.kind === 'dir') sortNodes(n.children)
  return nodes
}

export function flattenSingleRoot(nodes: readonly UploadTreeNode[]): {
  nodes: UploadTreeNode[]
  prefix: string
} {
  let current: readonly UploadTreeNode[] = nodes
  let prefix = ''
  while (current.length === 1) {
    const only = current[0]
    if (only === undefined || only.kind !== 'dir' || only.placeholder) break
    if (only.children.length === 0) break
    prefix = only.path
    current = only.children
  }
  return { nodes: current as UploadTreeNode[], prefix }
}

export function buildUploadTree(files: readonly UploadPlanEntry[]): UploadTreeNode[] {
  const roots: UploadTreeNode[] = []
  const dirs = new Map<string, UploadTreeNode>()

  const dirOf = (path: string, placeholder = false): UploadTreeNode => {
    const existing = dirs.get(path)
    if (existing) {
      if (placeholder) existing.placeholder = true
      return existing
    }
    const cut = path.lastIndexOf('/')
    const name = cut < 0 ? path : path.slice(cut + 1)
    const node: UploadTreeNode = {
      kind: 'dir',
      name,
      path,
      count: 0,
      bytes: 0,
      placeholder,
      children: [],
    }
    dirs.set(path, node)
    if (cut < 0) roots.push(node)
    else dirOf(path.slice(0, cut)).children.push(node)
    return node
  }

  for (const f of files) {
    const raw = String(f.relPath ?? '')
    if (raw === '') continue
    const isPlaceholder = raw.endsWith('/')
    const path = isPlaceholder ? raw.replace(/\/+$/, '') : raw
    if (path === '') continue
    if (isPlaceholder) {
      dirOf(path, true)
      continue
    }
    const cut = path.lastIndexOf('/')
    const name = cut < 0 ? path : path.slice(cut + 1)
    const parent = cut < 0 ? undefined : dirOf(path.slice(0, cut))
    const node: UploadTreeNode = {
      kind: 'file',
      name,
      path,
      count: 1,
      bytes: Number(f.size) || 0,
      placeholder: false,
      children: [],
    }
    if (parent === undefined) roots.push(node)
    else parent.children.push(node)
  }

  const accumulate = (node: UploadTreeNode): void => {
    if (node.kind === 'file') return
    let count = 0
    let bytes = 0
    for (const child of node.children) {
      accumulate(child)
      count += child.count
      bytes += child.bytes
    }
    node.count = count
    node.bytes = bytes
  }
  for (const node of roots) accumulate(node)

  const clearPlaceholder = (node: UploadTreeNode): void => {
    if (node.kind !== 'dir') return
    if (node.count > 0) node.placeholder = false
    for (const child of node.children) clearPlaceholder(child)
  }
  for (const node of roots) clearPlaceholder(node)

  return sortNodes(roots)
}
