
import {
  DIAGRAM_TYPES,
  EDGE_TYPES,
  IR_VERSION,
  LAYOUT_ALGORITHMS,
  LAYOUT_DIRECTIONS,
  NODE_TYPES,
  STYLE_TOKENS,
  error,
  warning,
  type Diagnostic,
  type DiagramEdge,
  type DiagramEdgeType,
  type DiagramEvidence,
  type DiagramGroup,
  type DiagramIR,
  type DiagramLabel,
  type DiagramNode,
  type DiagramNodeType,
  type DiagramStyleDefaults,
  type DiagramType,
  type LayoutAlgorithm,
  type LayoutDirection,
  type StyleToken,
} from './types.js'
import { NODE_STYLE_BY_TYPE } from './styles.js'


export interface NormalizedNode {
  id: string
  type: DiagramNodeType
  label: string
  description?: string
  style: StyleToken
  group?: string
  order: number
  evidence: DiagramEvidence[]
  refs?: string[]
}

export interface NormalizedGroup {
  id: string
  label: string
  style: StyleToken
  members: string[]
  order: number
  parent?: string
  depth: number
  refs?: string[]
}

export interface NormalizedEdge {
  id: string
  source: string
  target: string
  type: DiagramEdgeType
  label?: string
  refs?: string[]
  order: number
}

export interface NormalizedCard {
  id: string
  title: string
  body?: string
  refs?: string[]
  order: number
}

export interface NormalizedLabel {
  id: string
  text: string
  anchor: string
}

export const LAYER_GAP_MIN = 12
export const LAYER_GAP_MAX = 120

export const GROUP_GAP_MIN = 24
export const GROUP_GAP_MAX = 240

export const EDGE_GAP_MIN = 0
export const EDGE_GAP_MAX = 24

export interface NormalizedDiagram {
  version: string
  type: DiagramType
  title?: string
  direction: LayoutDirection
  algorithm: LayoutAlgorithm
  layerGap?: number
  arrange?: 'auto' | 'lanes'
  groupGap?: number
  edgeGap?: number
  showDescriptions?: boolean
  canvas: { width?: number; height?: number }
  nodes: NormalizedNode[]
  groups: NormalizedGroup[]
  edges: NormalizedEdge[]
  cards: NormalizedCard[]
  labels: NormalizedLabel[]
  styleDefaults: DiagramStyleDefaults
}

export interface NormalizeResult {
  diagram: NormalizedDiagram | null
  diagnostics: Diagnostic[]
  fatal: boolean
}


const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function pickEnum<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  const s = asString(v)
  return s !== undefined && (allowed as readonly string[]).includes(s) ? (s as T) : undefined
}


export function normalizeIr(raw: unknown): NormalizeResult {
  const diagnostics: Diagnostic[] = []
  if (!isObject(raw)) {
    diagnostics.push(error('NOT_AN_OBJECT', 'Diagram IR must be a JSON object.', undefined, 'Pass an object like {"type":"method-overview","nodes":[...]}.'))
    return { diagram: null, diagnostics, fatal: true }
  }
  const src = raw as Partial<DiagramIR>

  const type = pickEnum(src.type, DIAGRAM_TYPES)
  if (type === undefined) {
    diagnostics.push(
      error('UNKNOWN_DIAGRAM_TYPE', `Unknown or missing diagram type: ${JSON.stringify(src.type ?? null)}`, undefined, `Use one of: ${DIAGRAM_TYPES.join(', ')}.`),
    )
  }
  const version = asString(src.version) ?? IR_VERSION
  if (asString(src.version) !== undefined && version !== IR_VERSION) {
    diagnostics.push(warning('UNKNOWN_VERSION', `IR version "${version}" is not "${IR_VERSION}".`, undefined, `Omit version or use "${IR_VERSION}".`))
  }

  const layoutRaw = isObject(src.layout) ? src.layout : {}
  const direction = pickEnum(layoutRaw.direction, LAYOUT_DIRECTIONS) ?? 'LR'
  if (layoutRaw.direction !== undefined && pickEnum(layoutRaw.direction, LAYOUT_DIRECTIONS) === undefined) {
    diagnostics.push(
      error('UNKNOWN_LAYOUT_DIRECTION', `Unknown layout.direction: ${JSON.stringify(layoutRaw.direction)}`, undefined, `Use one of: ${LAYOUT_DIRECTIONS.join(', ')}.`),
    )
  }
  const algorithm = pickEnum(layoutRaw.algorithm, LAYOUT_ALGORITHMS) ?? 'hierarchical'
  let layerGap: number | undefined
  if (layoutRaw.layer_gap !== undefined) {
    const v = layoutRaw.layer_gap
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      diagnostics.push(
        error('BAD_FIELD_TYPE', `layout.layer_gap must be a number, got ${JSON.stringify(v)}.`, undefined, 'Omit it to use the default spacing.'),
      )
    } else {
      const clamped = Math.min(LAYER_GAP_MAX, Math.max(LAYER_GAP_MIN, v))
      if (clamped !== v) {
        diagnostics.push(
          warning('BAD_FIELD_TYPE', `layout.layer_gap ${v} is outside [${LAYER_GAP_MIN}, ${LAYER_GAP_MAX}] and was clamped to ${clamped}.`, undefined, 'Smaller than 12 makes edges and labels collide; larger than 120 wastes the canvas.'),
        )
      }
      layerGap = clamped
    }
  }
  const pickNumber = (raw: unknown, field: string, min: number, max: number, hint: string): number | undefined => {
    if (raw === undefined) return undefined
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      diagnostics.push(error('BAD_FIELD_TYPE', `layout.${field} must be a number, got ${JSON.stringify(raw)}.`, undefined, hint))
      return undefined
    }
    const clamped = Math.min(max, Math.max(min, raw))
    if (clamped !== raw) {
      diagnostics.push(warning('BAD_FIELD_TYPE', `layout.${field} ${raw} is outside [${min}, ${max}] and was clamped to ${clamped}.`, undefined, hint))
    }
    return clamped
  }
  let arrange: 'auto' | 'lanes' | undefined
  if (layoutRaw.arrange !== undefined) {
    if (layoutRaw.arrange === 'auto' || layoutRaw.arrange === 'lanes') arrange = layoutRaw.arrange
    else {
      diagnostics.push(
        warning('BAD_FIELD_TYPE', `layout.arrange must be "auto" or "lanes", got ${JSON.stringify(layoutRaw.arrange)}; falling back to "auto".`, undefined, 'Use "lanes" to place top-level groups side by side.'),
      )
    }
  }
  const groupGap = pickNumber(layoutRaw.group_gap, 'group_gap', GROUP_GAP_MIN, GROUP_GAP_MAX, 'A gap of 100-140 units reads as "two separate lanes" at page width.')
  const edgeGap = pickNumber(layoutRaw.edge_gap, 'edge_gap', EDGE_GAP_MIN, EDGE_GAP_MAX, '0 disables the minimum-separation rule; 6-12 is a visible separation in print.')
  if (layoutRaw.algorithm !== undefined && pickEnum(layoutRaw.algorithm, LAYOUT_ALGORITHMS) === undefined) {
    diagnostics.push(
      error('UNKNOWN_LAYOUT_ALGORITHM', `Unknown layout.algorithm: ${JSON.stringify(layoutRaw.algorithm)}`, undefined, `Use one of: ${LAYOUT_ALGORITHMS.join(', ')}.`),
    )
  }

  const styleDefaults: DiagramStyleDefaults = {}
  if (src.styles !== undefined && !isObject(src.styles)) {
    diagnostics.push(error('BAD_FIELD_TYPE', '`styles` must be an object.', undefined, 'Omit it, or use {"node":"module","edge":"data-flow","group":"container"}.'))
  } else if (isObject(src.styles)) {
    for (const key of ['node', 'edge', 'group'] as const) {
      const v = src.styles[key]
      if (v === undefined) continue
      const allowed: readonly string[] = key === 'edge' ? EDGE_TYPES : STYLE_TOKENS
      const token = pickEnum(v, allowed)
      if (token === undefined) {
        diagnostics.push(
          error('UNKNOWN_STYLE_TOKEN', `styles.${key} is not a built-in token: ${JSON.stringify(v)}.`, undefined, `Use one of: ${allowed.join(', ')}.`),
        )
        continue
      }
      if (key === 'edge') styleDefaults.edge = token as DiagramEdgeType
      else styleDefaults[key] = token as StyleToken
    }
  }

  if (!Array.isArray(src.nodes) || src.nodes.length === 0) {
    diagnostics.push(
      error('EMPTY_DIAGRAM', '`nodes` must be a non-empty array.', undefined, 'A diagram needs at least one node; add the entities the figure must show.'),
    )
    return { diagram: null, diagnostics, fatal: true }
  }

  const nodes: NormalizedNode[] = []
  const seenIds = new Map<string, string>()
  const claimId = (id: string, kind: string, label: string): void => {
    const prev = seenIds.get(id)
    if (prev !== undefined) {
      diagnostics.push(error('DUPLICATE_ID', `Id "${id}" is used by more than one element (${prev} and ${kind}).`, id, 'Ids must be unique across nodes, groups, edges and labels.'))
      return
    }
    seenIds.set(id, kind)
    if (!ID_PATTERN.test(id)) {
      diagnostics.push(error('INVALID_ID', `${kind} id "${id}" has an unsupported character.`, id, 'Use letters, digits, dot, dash, underscore or colon (e.g. "feature-fusion").'))
    }
    if (!label.trim()) {
      diagnostics.push(error('MISSING_FIELD', `${kind} "${id}" has an empty label.`, id, 'Every visible element needs a label — it is the text the reader sees.'))
    }
  }

  for (let i = 0; i < src.nodes.length; i++) {
    const rawNode = src.nodes[i]
    if (!isObject(rawNode)) {
      diagnostics.push(error('BAD_FIELD_TYPE', `nodes[${i}] is not an object.`, undefined, 'Each node is an object: {"id","type","label"}.'))
      continue
    }
    const id = asString(rawNode.id)
    if (id === undefined || !id.trim()) {
      diagnostics.push(error('MISSING_FIELD', `nodes[${i}] has no string "id".`, undefined, 'Give every node a stable id.'))
      continue
    }
    const label = asString(rawNode.label) ?? ''
    claimId(id, 'node', label)

    let nodeType = pickEnum(rawNode.type, NODE_TYPES)
    if (nodeType === undefined) {
      diagnostics.push(
        error('UNKNOWN_NODE_TYPE', `Node "${id}" has unknown type ${JSON.stringify(rawNode.type ?? null)}.`, id, `Use one of: ${NODE_TYPES.join(', ')}.`),
      )
      nodeType = 'module'
    }
    let style = pickEnum(rawNode.style, STYLE_TOKENS)
    if (rawNode.style !== undefined && style === undefined) {
      diagnostics.push(
        error('UNKNOWN_STYLE_TOKEN', `Node "${id}" has unknown style ${JSON.stringify(rawNode.style)}.`, id, `Use one of: ${STYLE_TOKENS.join(', ')}.`),
      )
    }
    const group = asString(rawNode.group)
    const description = asString(rawNode.description)
    const evidence = normalizeEvidence(rawNode.evidence)
    const nodeRefs = normalizeRefs(rawNode.refs, id)
    diagnostics.push(...nodeRefs.diags)

    nodes.push({
      id,
      type: nodeType,
      label,
      ...(description !== undefined ? { description } : {}),
      ...(nodeRefs.refs !== undefined ? { refs: nodeRefs.refs } : {}),
      style: style ?? styleDefaults.node ?? NODE_STYLE_BY_TYPE[nodeType],
      ...(group !== undefined ? { group } : {}),
      order: nodes.length,
      evidence,
    })
  }

  if (nodes.length === 0) {
    diagnostics.push(error('EMPTY_DIAGRAM', 'No usable node found in `nodes`.', undefined, 'Each node needs at least a string "id" and "label".'))
    return { diagram: null, diagnostics, fatal: true }
  }

  const groups: NormalizedGroup[] = []
  const groupById = new Map<string, NormalizedGroup>()
  if (src.groups !== undefined) {
    if (!Array.isArray(src.groups)) {
      diagnostics.push(error('BAD_FIELD_TYPE', '`groups` must be an array.', undefined, 'Use [] or omit it.'))
    } else {
      for (let i = 0; i < src.groups.length; i++) {
        const rawGroup = src.groups[i]
        if (!isObject(rawGroup)) {
          diagnostics.push(error('BAD_FIELD_TYPE', `groups[${i}] is not an object.`))
          continue
        }
        const id = asString(rawGroup.id)
        if (id === undefined || !id.trim()) {
          diagnostics.push(error('MISSING_FIELD', `groups[${i}] has no string "id".`))
          continue
        }
        const label = asString(rawGroup.label) ?? ''
        claimId(id, 'group', label)
        let style = pickEnum(rawGroup.style, STYLE_TOKENS)
        if (rawGroup.style !== undefined && style === undefined) {
          diagnostics.push(
            error('UNKNOWN_STYLE_TOKEN', `Group "${id}" has unknown style ${JSON.stringify(rawGroup.style)}.`, id, `Use one of: ${STYLE_TOKENS.join(', ')}.`),
          )
        }
        const rawChildren = Array.isArray(rawGroup.children) ? rawGroup.children : []
        if (!Array.isArray(rawGroup.children)) {
          diagnostics.push(error('BAD_FIELD_TYPE', `Group "${id}" has no \`children\` array.`, id, 'A group without children encloses nothing.'))
        }
        const members: string[] = []
        for (const c of rawChildren) {
          const cid = asString(c)
          if (cid === undefined) {
            diagnostics.push(error('BAD_FIELD_TYPE', `Group "${id}" has a non-string child entry.`, id))
            continue
          }
          if (members.includes(cid)) {
            diagnostics.push(warning('DUPLICATE_ID', `Group "${id}" lists child "${cid}" twice.`, id, 'Remove the duplicate entry.'))
            continue
          }
          members.push(cid)
        }
        const groupRefs = normalizeRefs(rawGroup.refs, id)
        diagnostics.push(...groupRefs.diags)
        const g: NormalizedGroup = {
          id,
          label,
          style: style ?? styleDefaults.group ?? 'container',
          members,
          order: groups.length,
          depth: 1,
          ...(groupRefs.refs !== undefined ? { refs: groupRefs.refs } : {}),
        }
        groups.push(g)
        groupById.set(id, g)
      }
    }
  }

  for (const g of groups) {
    for (const m of g.members) {
      if (!groupById.has(m) && !nodes.some((n) => n.id === m)) {
        diagnostics.push(
          error('UNKNOWN_GROUP_MEMBER', `Group "${g.id}" lists unknown child "${m}".`, g.id, 'children must reference an existing node id or group id.'),
        )
      }
      if (groupById.has(m)) {
        const child = groupById.get(m) as NormalizedGroup
        if (child.parent !== undefined && child.parent !== g.id) {
          diagnostics.push(
            error('GROUP_CYCLE', `Group "${m}" is a child of both "${child.parent}" and "${g.id}".`, m, 'A group may belong to at most one parent group.'),
          )
        } else {
          child.parent = g.id
        }
        if (m === g.id) {
          diagnostics.push(error('GROUP_CYCLE', `Group "${g.id}" contains itself.`, g.id, 'Remove the self-reference.'))
        }
      }
    }
  }

  const groupOfNode = new Map<string, string>()
  for (const n of nodes) {
    if (n.group === undefined) continue
    if (!groupById.has(n.group)) {
      diagnostics.push(
        error('UNKNOWN_GROUP_MEMBER', `Node "${n.id}" declares group "${n.group}", which does not exist.`, n.id, 'Declare the group in `groups`, or drop the `group` field.'),
      )
      delete n.group
      continue
    }
    groupOfNode.set(n.id, n.group)
    const g = groupById.get(n.group) as NormalizedGroup
    if (!g.members.includes(n.id)) g.members.push(n.id)
  }

  for (const g of groups) {
    for (const m of g.members) {
      const node = nodes.find((n) => n.id === m)
      if (node === undefined) continue
      const existing = groupOfNode.get(m)
      if (existing !== undefined && existing !== g.id) {
        diagnostics.push(
          error('NODE_IN_MULTIPLE_GROUPS', `Node "${m}" is claimed by groups "${existing}" and "${g.id}".`, m, 'A node belongs to exactly one group.'),
        )
        continue
      }
      groupOfNode.set(m, g.id)
      if (node.group !== undefined && node.group !== g.id) {
        diagnostics.push(
          error('GROUP_MEMBERSHIP_CONFLICT', `Node "${m}" says group="${node.group}" but is listed under "${g.id}".`, m, 'Keep one of the two ways of declaring membership, and make them agree.'),
        )
      }
      node.group = g.id
    }
  }

  for (const g of groups) {
    let depth = 1
    let cursor: NormalizedGroup | undefined = g
    const seen = new Set<string>([g.id])
    while (cursor?.parent !== undefined) {
      const parentId: string = cursor.parent
      if (seen.has(parentId)) {
        diagnostics.push(error('GROUP_CYCLE', `Group nesting cycle through "${parentId}".`, g.id, 'Group membership must form a tree.'))
        break
      }
      seen.add(parentId)
      depth += 1
      cursor = groupById.get(parentId)
    }
    g.depth = depth
    if (depth > 2) {
      diagnostics.push(
        error('GROUP_NESTING_TOO_DEEP', `Group "${g.id}" is nested ${depth} levels deep.`, g.id, 'Phase 1 supports at most two levels of nesting.'),
      )
    }
  }

  const knownEndpoint = (id: string): boolean => nodes.some((n) => n.id === id) || groupById.has(id)
  const edges: NormalizedEdge[] = []
  const rawEdges = Array.isArray(src.edges) ? src.edges : []
  if (src.edges !== undefined && !Array.isArray(src.edges)) {
    diagnostics.push(error('BAD_FIELD_TYPE', '`edges` must be an array.', undefined, 'Use [] or omit it.'))
  }
  for (let i = 0; i < rawEdges.length; i++) {
    const rawEdge = rawEdges[i]
    if (!isObject(rawEdge)) {
      diagnostics.push(error('BAD_FIELD_TYPE', `edges[${i}] is not an object.`))
      continue
    }
    const id = asString(rawEdge.id) ?? `e${i + 1}`
    claimId(id, 'edge', asString(rawEdge.label) ?? id)
    const source = asString(rawEdge.source)
    const target = asString(rawEdge.target)
    if (source === undefined || !source.trim()) {
      diagnostics.push(error('MISSING_SOURCE', `Edge "${id}" has no string "source".`, id, 'Every edge needs a source node id.'))
      continue
    }
    if (target === undefined || !target.trim()) {
      diagnostics.push(error('MISSING_TARGET', `Edge "${id}" has no string "target".`, id, 'Every edge needs a target node id.'))
      continue
    }
    if (!knownEndpoint(source)) {
      diagnostics.push(error('MISSING_SOURCE', `Edge "${id}" starts at unknown id "${source}".`, id, `Declare a node or group with id "${source}", or fix the typo.`))
      continue
    }
    if (!knownEndpoint(target)) {
      diagnostics.push(error('MISSING_TARGET', `Edge "${id}" points at unknown id "${target}".`, id, `Declare a node or group with id "${target}", or fix the typo.`))
      continue
    }
    let edgeType = pickEnum(rawEdge.type, EDGE_TYPES)
    if (rawEdge.type !== undefined && edgeType === undefined) {
      diagnostics.push(
        error('UNKNOWN_EDGE_TYPE', `Edge "${id}" has unknown type ${JSON.stringify(rawEdge.type)}.`, id, `Use one of: ${EDGE_TYPES.join(', ')}.`),
      )
    }
    if (rawEdge.style !== undefined && pickEnum(rawEdge.style, STYLE_TOKENS) === undefined) {
      diagnostics.push(
        error('UNKNOWN_STYLE_TOKEN', `Edge "${id}" has unknown style ${JSON.stringify(rawEdge.style)}.`, id, `Edge appearance follows \`type\`; use one of: ${EDGE_TYPES.join(', ')}.`),
      )
    }
    const label = asString(rawEdge.label)
    const edgeRefs = normalizeRefs(rawEdge.refs, id)
    diagnostics.push(...edgeRefs.diags)
    edges.push({
      id,
      source,
      target,
      type: edgeType ?? styleDefaults.edge ?? 'data-flow',
      ...(label !== undefined ? { label } : {}),
      ...(edgeRefs.refs !== undefined ? { refs: edgeRefs.refs } : {}),
      order: edges.length,
    })
  }

  const cards: NormalizedCard[] = []
  const rawCards = Array.isArray(src.cards) ? src.cards : []
  for (let i = 0; i < rawCards.length; i++) {
    const rawCard = rawCards[i]
    if (!isObject(rawCard)) {
      diagnostics.push(error('BAD_FIELD_TYPE', `cards[${i}] is not an object.`, undefined, 'Each card is {"title","body?"}.'))
      continue
    }
    const title = asString(rawCard.title)?.trim() ?? ''
    const body = asString(rawCard.body)?.trim()
    if (!title && (body === undefined || body === '')) {
      diagnostics.push(
        error('CARD_EMPTY', `cards[${i}] has neither title nor body, so it would render as an empty box.`, undefined, 'Give the card a title, a body, or delete it.'),
      )
      continue
    }
    const cardRefs = normalizeRefs(rawCard.refs, title || `cards[${i}]`)
    diagnostics.push(...cardRefs.diags)
    cards.push({
      id: asString(rawCard.id) ?? `card${cards.length + 1}`,
      title: title || (body as string),
      ...(title && body !== undefined ? { body } : {}),
      ...(cardRefs.refs !== undefined ? { refs: cardRefs.refs } : {}),
      order: cards.length,
    })
  }

  const labels: NormalizedLabel[] = []
  const rawLabels = Array.isArray(src.labels) ? src.labels : []
  if (src.labels !== undefined && !Array.isArray(src.labels)) {
    diagnostics.push(error('BAD_FIELD_TYPE', '`labels` must be an array.', undefined, 'Use [] or omit it.'))
  }
  for (let i = 0; i < rawLabels.length; i++) {
    const rawLabel = rawLabels[i]
    if (!isObject(rawLabel)) {
      diagnostics.push(error('BAD_FIELD_TYPE', `labels[${i}] is not an object.`))
      continue
    }
    const id = asString(rawLabel.id) ?? `label${i + 1}`
    claimId(id, 'label', asString(rawLabel.text) ?? id)
    const text = asString(rawLabel.text)
    if (text === undefined || !text.trim()) {
      diagnostics.push(error('MISSING_FIELD', `Label "${id}" has no text.`, id))
      continue
    }
    const anchor = asString(rawLabel.anchor)
    if (anchor === undefined || !knownEndpoint(anchor)) {
      diagnostics.push(
        error('UNKNOWN_LABEL_ANCHOR', `Label "${id}" is anchored to unknown id ${JSON.stringify(anchor ?? null)}.`, id, 'anchor must be an existing node, group or edge id.'),
      )
      continue
    }
    labels.push({ id, text, anchor })
  }

  const canvasRaw = isObject(src.canvas) ? src.canvas : {}
  const canvas: { width?: number; height?: number } = {}
  for (const key of ['width', 'height'] as const) {
    const v = canvasRaw[key]
    if (v === undefined) continue
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) {
      diagnostics.push(error('BAD_FIELD_TYPE', `canvas.${key} must be a positive number, got ${JSON.stringify(v)}.`, undefined, 'Omit it to let the renderer size the canvas.'))
      continue
    }
    canvas[key] = v
  }

  return {
    diagram: {
      version,
      type: type ?? 'method-overview',
      ...(asString(src.title) !== undefined ? { title: asString(src.title) as string } : {}),
      direction,
      algorithm,
      ...(layerGap !== undefined ? { layerGap } : {}),
      ...(arrange !== undefined ? { arrange } : {}),
      ...(groupGap !== undefined ? { groupGap } : {}),
      ...(edgeGap !== undefined ? { edgeGap } : {}),
      ...(src.show_descriptions === true ? { showDescriptions: true } : {}),
      canvas,
      nodes,
      groups,
      edges,
      cards,
      labels,
      styleDefaults,
    },
    diagnostics,
    fatal: false,
  }
}

const REF_PATTERN = /^[A-Za-z]{1,3}\d{1,4}$/
function normalizeRefs(value: unknown, owner: string): { refs?: string[]; diags: Diagnostic[] } {
  const diags: Diagnostic[] = []
  if (value === undefined) return { diags }
  if (!Array.isArray(value)) {
    diags.push(error('BAD_FIELD_TYPE', `\`refs\` of "${owner}" is not an array.`, owner, 'Use an array of ids, e.g. ["C1","E008"].'))
    return { diags }
  }
  const out: string[] = []
  for (const item of value) {
    const id = asString(item)
    if (id === undefined || !id.trim()) {
      diags.push(error('BAD_FIELD_TYPE', `\`refs\` of "${owner}" has a non-string entry.`, owner, 'Every ref is a string id.'))
      continue
    }
    if (!REF_PATTERN.test(id)) {
      diags.push(
        warning(
          'BAD_REF_SHAPE',
          `Ref "${id}" on "${owner}" does not look like a claim / evidence id.`,
          owner,
          'Ids look like "C1" (claim) or "E008" (evidence); a ref that never matches an id is silently dead.',
        ),
      )
    }
    if (!out.includes(id)) out.push(id)
  }
  return out.length > 0 ? { refs: out, diags } : { diags }
}

function normalizeEvidence(raw: unknown): DiagramEvidence[] {
  if (raw === undefined) return []
  const list = Array.isArray(raw) ? raw : [raw]
  const out: DiagramEvidence[] = []
  for (const item of list) {
    if (typeof item === 'string') {
      if (item.trim()) out.push({ source: item })
      continue
    }
    if (isObject(item)) {
      const source = asString(item.source)
      if (source !== undefined && source.trim()) {
        const note = asString(item.note)
        out.push({ source, ...(note !== undefined ? { note } : {}) })
      }
    }
  }
  return out
}


export function leafNodesOf(diagram: NormalizedDiagram, groupId: string): NormalizedNode[] {
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]))
  const groups = new Map(diagram.groups.map((g) => [g.id, g]))
  const out: NormalizedNode[] = []
  const seen = new Set<string>()
  const walk = (gid: string): void => {
    if (seen.has(gid)) return
    seen.add(gid)
    const g = groups.get(gid)
    if (g === undefined) return
    for (const m of g.members) {
      const node = byId.get(m)
      if (node !== undefined) out.push(node)
      else walk(m)
    }
  }
  walk(groupId)
  return out
}

export function groupsDeepestFirst(diagram: NormalizedDiagram): NormalizedGroup[] {
  return [...diagram.groups].sort((a, b) => b.depth - a.depth || a.order - b.order)
}

export function groupsShallowestFirst(diagram: NormalizedDiagram): NormalizedGroup[] {
  return [...diagram.groups].sort((a, b) => a.depth - b.depth || a.order - b.order)
}

export type { DiagramGroup, DiagramIR, DiagramLabel, DiagramNode, DiagramEdge }
