
import type { DiagramEdgeType, DiagramNodeType, StyleToken } from './types.js'

export const FONT_FAMILY = "'Helvetica Neue', Helvetica, Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif"
export const MONO_FAMILY = "'SFMono-Regular', Consolas, 'Liberation Mono', monospace"

export const FONT_SIZE = {
  title: 16,
  groupLabel: 12,
  nodeLabel: 13,
  nodeDescription: 11,
  nodeRef: 9,
  cardTitle: 12,
  cardBody: 10,
  edgeLabel: 11,
  freeLabel: 12,
} as const

export interface NodeStyle {
  fill: string
  stroke: string
  text: string
  strokeWidth: number
  dash?: string
  rx: number
}

export const NODE_STYLES: Record<StyleToken, NodeStyle> = {
  default: { fill: '#F5F7FA', stroke: '#4A5568', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  module: { fill: '#EDF2F7', stroke: '#4A5568', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  input: { fill: '#E8F1FB', stroke: '#2B6CB0', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  output: { fill: '#E9F7EF', stroke: '#276749', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  data: { fill: '#FDF6E3', stroke: '#B7791F', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  model: { fill: '#EDE9FE', stroke: '#6B46C1', text: '#1A202C', strokeWidth: 1.4, rx: 8 },
  process: { fill: '#FFF5F5', stroke: '#C53030', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  decision: { fill: '#FFFAF0', stroke: '#B7791F', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  loss: { fill: '#FED7D7', stroke: '#9B2C2C', text: '#1A202C', strokeWidth: 1.4, rx: 6 },
  container: { fill: 'none', stroke: '#718096', text: '#2D3748', strokeWidth: 1.2, dash: '6 4', rx: 8 },
  highlight: { fill: '#FEFCBF', stroke: '#B7791F', text: '#1A202C', strokeWidth: 1.8, rx: 6 },
}

export const NODE_STYLE_BY_TYPE: Record<DiagramNodeType, StyleToken> = {
  module: 'module',
  input: 'input',
  output: 'output',
  data: 'data',
  process: 'process',
  decision: 'decision',
  model: 'model',
  loss: 'loss',
  result: 'output',
  external: 'default',
}

export interface EdgeStyle {
  stroke: string
  strokeWidth: number
  dash?: string
  arrow: number
}

export const EDGE_STYLES: Record<DiagramEdgeType, EdgeStyle> = {
  'data-flow': { stroke: '#2D3748', strokeWidth: 1.6, arrow: 8 },
  'control-flow': { stroke: '#4A5568', strokeWidth: 1.6, dash: '7 4', arrow: 8 },
  dependency: { stroke: '#718096', strokeWidth: 1.3, dash: '3 3', arrow: 7 },
  association: { stroke: '#718096', strokeWidth: 1.3, arrow: 0 },
  residual: { stroke: '#2B6CB0', strokeWidth: 1.6, dash: '7 4', arrow: 8 },
  feedback: { stroke: '#C53030', strokeWidth: 1.6, dash: '2 4', arrow: 8 },
}

export function nodeStyle(token: StyleToken | undefined): NodeStyle {
  return NODE_STYLES[token ?? 'default'] ?? NODE_STYLES.default
}

export function edgeStyle(type: DiagramEdgeType | undefined): EdgeStyle {
  return EDGE_STYLES[type ?? 'data-flow'] ?? EDGE_STYLES['data-flow']
}


export const LAYOUT = {
  canvasMargin: 24,
  titleBand: 34,
  nodeGap: 22,
  layerGap: 64,
  groupPadding: 16,
  groupLabelBand: 20,
  nodePaddingX: 12,
  nodePaddingY: 10,
  cardWidth: 250,
  cardPaddingX: 12,
  cardPaddingY: 10,
  cardGap: 14,
  cardPanelGap: 28,
  selfLoopW: 26,
  selfLoopH: 22,
  sequenceColumnGap: 44,
  sequenceHeaderGap: 16,
  sequenceRowGap: 34,
  sequenceLifelineTail: 18,
  sequenceSelfLoopW: 30,
  sequenceSelfLoopH: 18,
  nodeMaxLabelWidth: 168,
  nodeMinWidth: 84,
  lineHeightRatio: 1.32,
  detourGap: 16,
} as const
