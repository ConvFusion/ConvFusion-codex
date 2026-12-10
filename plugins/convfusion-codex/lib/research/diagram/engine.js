import { layoutDiagram } from './layout.js';
import { layoutSequence } from './sequence.js';
export function usesSequenceEngine(diagram) {
    return diagram.type === 'sequence';
}
export function layoutAny(diagram, options = {}) {
    return usesSequenceEngine(diagram) ? layoutSequence(diagram, options) : layoutDiagram(diagram, options);
}
//# sourceMappingURL=engine.js.map