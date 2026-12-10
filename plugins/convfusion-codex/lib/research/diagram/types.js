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
];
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
];
export const EDGE_TYPES = ['data-flow', 'control-flow', 'dependency', 'association', 'residual', 'feedback'];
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
];
export const LAYOUT_DIRECTIONS = ['LR', 'RL', 'TB', 'BT'];
export const LAYOUT_ALGORITHMS = ['hierarchical', 'grid'];
export const IR_VERSION = '1.0';
export const MAX_REPAIR_ROUNDS = 3;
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
];
export function error(code, message, element, hint, measured) {
    return {
        code,
        severity: 'error',
        message,
        ...(element !== undefined ? { element } : {}),
        ...(hint !== undefined ? { hint } : {}),
        ...(measured !== undefined ? { measured } : {}),
    };
}
export function warning(code, message, element, hint, measured) {
    return {
        code,
        severity: 'warning',
        message,
        ...(element !== undefined ? { element } : {}),
        ...(hint !== undefined ? { hint } : {}),
        ...(measured !== undefined ? { measured } : {}),
    };
}
//# sourceMappingURL=types.js.map