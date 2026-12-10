import { layoutDiagram, type LayoutResult, type RenderOptions } from './layout.js'
import { layoutSequence } from './sequence.js'
import type { NormalizedDiagram } from './normalize.js'

export function usesSequenceEngine(diagram: NormalizedDiagram): boolean {
  return diagram.type === 'sequence'
}

export function layoutAny(diagram: NormalizedDiagram, options: RenderOptions = {}): LayoutResult {
  return usesSequenceEngine(diagram) ? layoutSequence(diagram, options) : layoutDiagram(diagram, options)
}
