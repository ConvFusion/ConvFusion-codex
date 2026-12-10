import {
  rectBottom,
  rectRight,
  r3,
  textBlockHeight,
  unionRects,
  wrapText,
  type Point,
  type Rect,
} from './geometry.js'
import { FONT_SIZE, LAYOUT } from './styles.js'
import {
  buildCardRow,
  measureNodeBox,
  type LayoutResult,
  type PlacedCard,
  type PlacedNode,
  type RoutedEdge,
} from './layout.js'
import type { NormalizedDiagram, NormalizedNode } from './normalize.js'
import { warning, type Diagnostic } from './types.js'
import type { RenderOptions } from './layout.js'

export interface SequenceMessage {
  id: string
  fromId: string
  toId: string
  y: number
  label?: string
  selfMessage: boolean
}

export interface Lifeline {
  nodeId: string
  x: number
  y0: number
  y1: number
}

export function layoutSequence(diagram: NormalizedDiagram, options: RenderOptions = {}): LayoutResult {
  const diagnostics: Diagnostic[] = []
  const showDescriptions = options.showDescriptions ?? diagram.showDescriptions === true
  const title = diagram.title
  const titleBand = title !== undefined ? LAYOUT.titleBand : 0

  if (diagram.groups.length > 0) {
    diagnostics.push(
      warning(
        'UNSUPPORTED_IN_MODE',
        `This is a sequence diagram; ${diagram.groups.length} declared group(s) are ignored.`,
        undefined,
        'Sequence diagrams have no containers — participants are columns. Drop the groups, or use `method-overview` / `architecture` if the grouping matters.',
      ),
    )
  }

  const participants: NormalizedNode[] = diagram.nodes
  const boxes = new Map<string, ReturnType<typeof measureNodeBox>>()
  for (const node of participants) boxes.set(node.id, measureNodeBox(node, showDescriptions))
  const headerH = Math.max(...participants.map((n) => (boxes.get(n.id) as { h: number }).h))

  const colX = new Map<string, number>()
  const headerRects = new Map<string, Rect>()
  let cursorX = LAYOUT.canvasMargin
  for (const node of participants) {
    const box = boxes.get(node.id) as { w: number; h: number }
    const w = box.w
    headerRects.set(node.id, { x: r3(cursorX), y: r3(LAYOUT.canvasMargin + titleBand), w, h: r3(headerH) })
    colX.set(node.id, r3(cursorX + w / 2))
    cursorX += w + LAYOUT.sequenceColumnGap
  }
  const columnsRight = cursorX - LAYOUT.sequenceColumnGap

  const liftTop = r3(LAYOUT.canvasMargin + titleBand + headerH + LAYOUT.sequenceHeaderGap)
  const messages: SequenceMessage[] = []
  const edges: RoutedEdge[] = []
  let rowY = liftTop + LAYOUT.sequenceRowGap
  for (const edge of diagram.edges) {
    const fromId = edge.source
    const toId = edge.target
    const fromX = colX.get(fromId)
    const toX = colX.get(toId)
    if (fromX === undefined || toX === undefined) continue
    const selfMessage = fromId === toId
    const label = edge.refs !== undefined && edge.refs.length > 0
      ? `${edge.label ?? ''}${edge.label !== undefined ? ' ' : ''}[${edge.refs.join(' · ')}]`
      : edge.label
    const y = r3(rowY)
    const points: Point[] = selfMessage
      ? [
          { x: fromX, y },
          { x: r3(fromX + LAYOUT.sequenceSelfLoopW), y },
          { x: r3(fromX + LAYOUT.sequenceSelfLoopW), y: r3(y + LAYOUT.sequenceSelfLoopH) },
          { x: fromX, y: r3(y + LAYOUT.sequenceSelfLoopH) },
        ]
      : [
          { x: fromX, y },
          { x: toX, y },
        ]
    messages.push({
      id: edge.id,
      fromId,
      toId,
      y,
      ...(label !== undefined ? { label } : {}),
      selfMessage,
    })
    edges.push({
      id: edge.id,
      source: fromId,
      target: toId,
      declaredSource: edge.source,
      declaredTarget: edge.target,
      type: edge.type,
      ...(label !== undefined ? { label } : {}),
      points,
      ...(label !== undefined ? { labelPos: { x: r3((fromX + toX) / 2), y: r3(y - 6) } } : {}),
      labelAnchor: 'middle' as const,
      crossesNode: false,
      detoured: false,
    })
    rowY += LAYOUT.sequenceRowGap
  }

  const liftBottom = r3(messages.length > 0 ? rowY - LAYOUT.sequenceRowGap + LAYOUT.sequenceLifelineTail : liftTop + LAYOUT.sequenceLifelineTail)
  const lifelines: Lifeline[] = participants.map((n) => ({
    nodeId: n.id,
    x: colX.get(n.id) as number,
    y0: liftTop,
    y1: liftBottom,
  }))

  const flowBounds: Rect = unionRects([
    ...headerRects.values(),
    { x: LAYOUT.canvasMargin, y: liftTop, w: Math.max(1, columnsRight - LAYOUT.canvasMargin), h: Math.max(1, liftBottom - liftTop) },
  ]) ?? { x: 0, y: 0, w: 0, h: 0 }
  const cards: PlacedCard[] = buildCardRow(diagram.cards, flowBounds)

  const nodes: PlacedNode[] = participants.map((node) => {
    const box = boxes.get(node.id) as ReturnType<typeof measureNodeBox>
    const rect = headerRects.get(node.id) as Rect
    return {
      id: node.id,
      type: node.type,
      style: node.style,
      label: node.label,
      labelLines: box.labelLines,
      descriptionLines: box.descriptionLines,
      ...(box.refText !== undefined ? { refText: box.refText } : {}),
      refLines: box.refLines,
      rect,
      layer: 0,
      traced: node.evidence.length > 0 || (node.refs ?? []).length > 0,
    }
  })

  const contentW = Math.max(columnsRight, ...cards.map((c) => rectRight(c.rect)), LAYOUT.canvasMargin) + LAYOUT.canvasMargin
  const contentH = Math.max(liftBottom, ...cards.map((c) => rectBottom(c.rect)), LAYOUT.canvasMargin) + LAYOUT.canvasMargin
  const requestedW = diagram.canvas.width ?? 0
  const requestedH = diagram.canvas.height ?? 0
  if (requestedW > 0 && requestedW + 0.5 < contentW) {
    diagnostics.push(
      warning('CANVAS_TOO_SMALL', `Requested canvas width ${requestedW} is smaller than the content (${r3(contentW)}).`, undefined, 'Omit canvas to let the renderer size it, or raise the value.'),
    )
  }
  if (requestedH > 0 && requestedH + 0.5 < contentH) {
    diagnostics.push(
      warning('CANVAS_TOO_SMALL', `Requested canvas height ${requestedH} is smaller than the content (${r3(contentH)}).`, undefined, 'Omit canvas to let the renderer size it, or raise the value.'),
    )
  }

  return {
    width: r3(Math.max(requestedW, contentW)),
    height: r3(Math.max(requestedH, contentH)),
    ...(title !== undefined ? { title } : {}),
    titleX: LAYOUT.canvasMargin,
    titleY: LAYOUT.canvasMargin + FONT_SIZE.title,
    nodes,
    nodeById: new Map(nodes.map((n) => [n.id, n])),
    groups: [],
    groupById: new Map(),
    edges,
    labels: diagram.labels
      .filter((l) => colX.has(l.anchor))
      .map((l) => ({ id: l.id, text: l.text, x: colX.get(l.anchor) as number, y: r3(liftBottom + 16), anchor: 'middle' as const })),
    cards,
    lifelines,
    messages,
    layerBands: [],
    diagnostics,
  }
}
