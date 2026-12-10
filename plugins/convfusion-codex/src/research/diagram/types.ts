

export const DIAGRAM_TYPES = [
  'method-overview',
  'architecture',
  'module-structure',
  'workflow',
  'system-architecture',
  'data-flow',
  'component-relationship',
  'sequence',
  'lifecycle',
] as const
export type DiagramType = (typeof DIAGRAM_TYPES)[number]

export const NODE_TYPES = [
  'module',
  'input',
  'output',
  'data',
  'process',
  'decision',
  'model',
  'loss',
  'result',
  'external',
] as const
export type DiagramNodeType = (typeof NODE_TYPES)[number]

export const EDGE_TYPES = ['data-flow', 'control-flow', 'dependency', 'association', 'residual', 'feedback'] as const
export type DiagramEdgeType = (typeof EDGE_TYPES)[number]

export const STYLE_TOKENS = [
  'default',
  'module',
  'input',
  'output',
  'data',
  'model',
  'process',
  'decision',
  'loss',
  'container',
  'highlight',
] as const
export type StyleToken = (typeof STYLE_TOKENS)[number]

export const LAYOUT_DIRECTIONS = ['LR', 'RL', 'TB', 'BT'] as const
export type LayoutDirection = (typeof LAYOUT_DIRECTIONS)[number]

export const LAYOUT_ALGORITHMS = ['hierarchical', 'grid'] as const
export type LayoutAlgorithm = (typeof LAYOUT_ALGORITHMS)[number]

export const IR_VERSION = '1.0'

export const MAX_REPAIR_ROUNDS = 3


export interface DiagramEvidence {
  source: string
  note?: string
}

export interface DiagramNode {
  id: string
  type: DiagramNodeType
  label: string
  description?: string
  group?: string
  style?: StyleToken
  evidence?: DiagramEvidence[]
  refs?: string[]
}

export interface DiagramCard {
  id?: string
  title: string
  body?: string
  refs?: string[]
}

export interface DiagramGroup {
  id: string
  label: string
  children: string[]
  style?: StyleToken
  refs?: string[]
}

export interface DiagramEdge {
  id?: string
  source: string
  target: string
  type?: DiagramEdgeType
  label?: string
  style?: StyleToken
  refs?: string[]
}

export interface DiagramLabel {
  id: string
  text: string
  anchor: string
}

export interface DiagramStyleDefaults {
  node?: StyleToken
  edge?: DiagramEdgeType
  group?: StyleToken
}

export interface DiagramLayoutSpec {
  direction?: LayoutDirection
  algorithm?: LayoutAlgorithm
  layer_gap?: number
  arrange?: 'auto' | 'lanes'
  group_gap?: number
  edge_gap?: number
}

export interface DiagramCanvasSpec {
  width?: number
  height?: number
}

export interface DiagramIR {
  version?: string
  type: DiagramType
  title?: string
  show_descriptions?: boolean
  canvas?: DiagramCanvasSpec
  layout?: DiagramLayoutSpec
  nodes: DiagramNode[]
  groups?: DiagramGroup[]
  edges?: DiagramEdge[]
  cards?: DiagramCard[]
  labels?: DiagramLabel[]
  styles?: DiagramStyleDefaults
}


export type DiagnosticSeverity = 'error' | 'warning'

export const DIAGNOSTIC_CODES = [
  'NOT_AN_OBJECT',
  'MISSING_FIELD',
  'BAD_FIELD_TYPE',
  'EMPTY_DIAGRAM',
  'UNKNOWN_DIAGRAM_TYPE',
  'UNKNOWN_NODE_TYPE',
  'UNKNOWN_EDGE_TYPE',
  'UNKNOWN_STYLE_TOKEN',
  'DUPLICATE_ID',
  'INVALID_ID',
  'MISSING_SOURCE',
  'MISSING_TARGET',
  'UNKNOWN_GROUP_MEMBER',
  'GROUP_MEMBERSHIP_CONFLICT',
  'GROUP_CYCLE',
  'GROUP_NESTING_TOO_DEEP',
  'NODE_IN_MULTIPLE_GROUPS',
  'UNKNOWN_LABEL_ANCHOR',
  'UNKNOWN_LAYOUT_ALGORITHM',
  'UNKNOWN_LAYOUT_DIRECTION',
  'UNKNOWN_VERSION',
  'ISOLATED_NODE',
  'CYCLE_DETECTED',
  'UNLAYERABLE_STRUCTURE',
  'NODE_OVERLAP',
  'EDGE_CROSSES_NODE',
  'EDGE_ENDPOINT_PILED',
  'EDGE_CROSSES_CONTAINER',
  'EDGE_OVERLAP',
  'EDGE_TOO_CLOSE',
  'UNKNOWN_REF',
  'BAD_REF_SHAPE',
  'CARD_EMPTY',
  'LABEL_OVERLAP',
  'UNSUPPORTED_IN_MODE',
  'TEXT_OVERFLOW',
  'GROUP_OVERLAPS_FOREIGN_NODE',
  'CANVAS_TOO_SMALL',
  'LONG_LABEL',
  'VAGUE_NODE_LABEL',
  'DUPLICATE_NODE_LABEL',
  'UNTRACED_NODE',
] as const
export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[number]

export interface Diagnostic {
  code: DiagnosticCode
  severity: DiagnosticSeverity
  element?: string
  message: string
  hint?: string
  measured?: string
}

export interface ValidationReport {
  valid: boolean
  errors: Diagnostic[]
  warnings: Diagnostic[]
}

export function error(code: DiagnosticCode, message: string, element?: string, hint?: string, measured?: string): Diagnostic {
  return {
    code,
    severity: 'error',
    message,
    ...(element !== undefined ? { element } : {}),
    ...(hint !== undefined ? { hint } : {}),
    ...(measured !== undefined ? { measured } : {}),
  }
}

export function warning(code: DiagnosticCode, message: string, element?: string, hint?: string, measured?: string): Diagnostic {
  return {
    code,
    severity: 'warning',
    message,
    ...(element !== undefined ? { element } : {}),
    ...(hint !== undefined ? { hint } : {}),
    ...(measured !== undefined ? { measured } : {}),
  }
}
