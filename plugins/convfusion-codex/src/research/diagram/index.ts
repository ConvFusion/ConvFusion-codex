
import { type NormalizedDiagram } from './normalize.js'
import { type LayoutResult, type RenderOptions } from './layout.js'
import { inspectDiagram, inspectNormalized } from './validate.js'
import { renderSvg } from './render.js'
import type { DiagramIR, DiagramStyleDefaults, ValidationReport } from './types.js'
import { NODE_STYLE_BY_TYPE } from './styles.js'

export * from './types.js'
export { normalizeIr, leafNodesOf, groupsDeepestFirst, groupsShallowestFirst } from './normalize.js'
export type { NormalizedDiagram, NormalizedNode, NormalizedGroup, NormalizedEdge, NormalizeResult } from './normalize.js'
export { layoutDiagram, clipAtRect } from './layout.js'
export { layoutSequence } from './sequence.js'
export { layoutAny, usesSequenceEngine } from './engine.js'
export type { LayoutResult, PlacedNode, PlacedGroup, RoutedEdge, PlacedLabel, RenderOptions } from './layout.js'
export { inspectDiagram, inspectNormalized } from './validate.js'
export type { DiagramInspection } from './validate.js'
export { renderSvg } from './render.js'
export type { RenderResult } from './render.js'
export { FONT_FAMILY, FONT_SIZE, LAYOUT, NODE_STYLE_BY_TYPE, NODE_STYLES, edgeStyle, nodeStyle } from './styles.js'
export {
  collinearOverlap,
  measureText,
  polylineIntersectsRect,
  r3,
  rectsOverlap,
  segmentIntersectsRect,
  simplifyPolyline,
  visualLength,
  wrapText,
} from './geometry.js'
export type { Point, Rect } from './geometry.js'
export {
  FIGURES_SUBDIR,
  LAST_GOOD_SUBDIR,
  diagramPaths,
  figuresDir,
  listDiagramArtifacts,
  readDiagramIr,
  sanitizeDiagramName,
  saveLastGood,
  writeDiagramIr,
  writeDiagramSvg,
} from './store.js'
export type { DiagramArtifactEntry, DiagramPaths } from './store.js'
export {
  COLUMN_WIDTH_PT,
  FULL_WIDTH_PT,
  MIN_LEGIBLE_PT,
  PYTHON_ENV,
  SVG2PDF_SCRIPT,
  effectiveNodeFontPt,
  exportDiagramPdf,
  findDiagramPython,
  findSvg2PdfScript,
  maxCanvasUnitsFor,
} from './export.js'
export type { ExportPdfOptions, ExportPdfResult, PythonProbe } from './export.js'


export interface DiagramBuild {
  report: ValidationReport
  svg: string | null
  diagram: NormalizedDiagram | null
  layout: LayoutResult | null
}

export function buildDiagram(raw: unknown, options: RenderOptions = {}): DiagramBuild {
  const inspection = inspectDiagram(raw, options)
  if (!inspection.report.valid || inspection.diagram === null || inspection.layout === null) {
    return { report: inspection.report, svg: null, diagram: inspection.diagram, layout: inspection.layout }
  }
  return {
    report: inspection.report,
    svg: renderSvg(inspection.diagram, inspection.layout),
    diagram: inspection.diagram,
    layout: inspection.layout,
  }
}

export function buildFromNormalized(diagram: NormalizedDiagram, options: RenderOptions = {}): DiagramBuild {
  const inspection = inspectNormalized(diagram, options)
  if (!inspection.report.valid || inspection.layout === null) {
    return { report: inspection.report, svg: null, diagram, layout: inspection.layout }
  }
  return { report: inspection.report, svg: renderSvg(diagram, inspection.layout), diagram, layout: inspection.layout }
}


export function toCanonicalIr(diagram: NormalizedDiagram): DiagramIR {
  const styleDefaults: DiagramStyleDefaults = {}
  if (diagram.styleDefaults.node !== undefined) styleDefaults.node = diagram.styleDefaults.node
  if (diagram.styleDefaults.edge !== undefined) styleDefaults.edge = diagram.styleDefaults.edge
  if (diagram.styleDefaults.group !== undefined) styleDefaults.group = diagram.styleDefaults.group

  const ir: DiagramIR = {
    version: diagram.version,
    type: diagram.type,
    ...(diagram.title !== undefined ? { title: diagram.title } : {}),
    ...(diagram.showDescriptions === true ? { show_descriptions: true } : {}),
    ...(diagram.canvas.width !== undefined || diagram.canvas.height !== undefined
      ? { canvas: { ...(diagram.canvas.width !== undefined ? { width: diagram.canvas.width } : {}), ...(diagram.canvas.height !== undefined ? { height: diagram.canvas.height } : {}) } }
      : {}),
    layout: {
      direction: diagram.direction,
      algorithm: diagram.algorithm,
      ...(diagram.layerGap !== undefined ? { layer_gap: diagram.layerGap } : {}),
    },
    nodes: diagram.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      label: n.label,
      ...(n.description !== undefined ? { description: n.description } : {}),
      ...(n.group !== undefined ? { group: n.group } : {}),
      ...(n.style !== NODE_STYLE_BY_TYPE[n.type] ? { style: n.style } : {}),
      ...(n.evidence.length > 0 ? { evidence: n.evidence } : {}),
      ...(n.refs !== undefined && n.refs.length > 0 ? { refs: [...n.refs] } : {}),
    })),
  }
  if (diagram.groups.length > 0) {
    ir.groups = diagram.groups.map((g) => ({
      id: g.id,
      label: g.label,
      children: [...g.members],
      ...(g.style !== 'container' ? { style: g.style } : {}),
      ...(g.refs !== undefined && g.refs.length > 0 ? { refs: [...g.refs] } : {}),
    }))
  }
  if (diagram.edges.length > 0) {
    ir.edges = diagram.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      type: e.type,
      ...(e.label !== undefined ? { label: e.label } : {}),
      ...(e.refs !== undefined && e.refs.length > 0 ? { refs: [...e.refs] } : {}),
    }))
  }
  if (diagram.cards.length > 0) {
    ir.cards = diagram.cards.map((c) => ({
      id: c.id,
      title: c.title,
      ...(c.body !== undefined ? { body: c.body } : {}),
      ...(c.refs !== undefined && c.refs.length > 0 ? { refs: [...c.refs] } : {}),
    }))
  }
  if (diagram.labels.length > 0) {
    ir.labels = diagram.labels.map((l) => ({ id: l.id, text: l.text, anchor: l.anchor }))
  }
  if (Object.keys(styleDefaults).length > 0) ir.styles = styleDefaults
  return ir
}


export function formatDiagnostics(report: ValidationReport, limit = 12): string {
  const lines: string[] = []
  lines.push(report.valid ? 'valid ✅' : `invalid ❌ (${report.errors.length} error(s), ${report.warnings.length} warning(s))`)
  for (const d of report.errors.slice(0, limit)) {
    lines.push(`  [error] ${d.code}${d.element !== undefined ? ` @${d.element}` : ''}: ${d.message}${d.hint !== undefined ? `\n          → ${d.hint}` : ''}`)
  }
  if (report.errors.length > limit) lines.push(`  … ${report.errors.length - limit} more error(s)`)
  for (const d of report.warnings.slice(0, limit)) {
    lines.push(`  [warn ] ${d.code}${d.element !== undefined ? ` @${d.element}` : ''}: ${d.message}`)
  }
  if (report.warnings.length > limit) lines.push(`  … ${report.warnings.length - limit} more warning(s)`)
  return lines.join('\n')
}

export function diagnosticCounts(report: ValidationReport): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const d of [...report.errors, ...report.warnings]) {
    counts[d.code] = (counts[d.code] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)))
}
