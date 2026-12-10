

export const DECISION_TYPES = [
  'research_direction',
  'hypothesis_revision',
  'hypothesis_discrimination',
  'experiment_design',
  'experiment_revision',
  'baseline_selection',
  'method_selection',
  'compare_methods',
  'evidence_sufficiency',
  'claim_update',
  'risk_management',
  'stop_path',
] as const

export type DecisionType = (typeof DECISION_TYPES)[number]


export type DecisionConstraint =
  | 'alternatives_required'
  | 'at_least_one_baseline'
  | 'measurable_outcome_required'
  | 'evidence_requirement_required'
  | 'observable_outcome_required'
  | 'evidence_required_before_claim_update'

export interface DecisionPolicy {
  type: DecisionType
  label: string
  question: string
  required: ReadonlyArray<keyof import('./types.js').DecisionIR | 'alternatives' | 'rationale'>
  constraints: readonly DecisionConstraint[]
}

const BASE_REQUIRED = ['objective', 'selected', 'rationale'] as const

export const DECISION_POLICIES: Readonly<Record<DecisionType, DecisionPolicy>> = {
  research_direction: {
    type: 'research_direction',
    label: '研究方向',
    question: '当前应该往哪个方向推进？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required'],
  },
  hypothesis_revision: {
    type: 'hypothesis_revision',
    label: '假设修订',
    question: '是否应该修改假设？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'observable_outcome_required'],
  },
  hypothesis_discrimination: {
    type: 'hypothesis_discrimination',
    label: '假设判别',
    question: '怎样区分当前的几个假设？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'measurable_outcome_required', 'observable_outcome_required'],
  },
  experiment_design: {
    type: 'experiment_design',
    label: '实验设计',
    question: '新实验怎么设计？',
    required: [...BASE_REQUIRED],
    constraints: [
      'alternatives_required',
      'at_least_one_baseline',
      'measurable_outcome_required',
      'evidence_requirement_required',
    ],
  },
  experiment_revision: {
    type: 'experiment_revision',
    label: '实验修订',
    question: '已有实验要怎么改？',
    required: ['objective', 'alternatives', 'selected', 'rationale'],
    constraints: ['alternatives_required', 'measurable_outcome_required', 'evidence_requirement_required'],
  },
  baseline_selection: {
    type: 'baseline_selection',
    label: '基线选择',
    question: '应该与哪些 baseline 比较？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'at_least_one_baseline'],
  },
  method_selection: {
    type: 'method_selection',
    label: '方法选择',
    question: '应该采用哪种方法/模型？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'measurable_outcome_required'],
  },
  compare_methods: {
    type: 'compare_methods',
    label: '方法比较',
    question: '这些方法孰优孰劣、在什么指标上？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'at_least_one_baseline', 'measurable_outcome_required'],
  },
  evidence_sufficiency: {
    type: 'evidence_sufficiency',
    label: '证据充分性',
    question: '当前证据是否足以支持主张？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'evidence_requirement_required'],
  },
  claim_update: {
    type: 'claim_update',
    label: '主张更新',
    question: '是否应该更新科学主张？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required', 'evidence_required_before_claim_update'],
  },
  risk_management: {
    type: 'risk_management',
    label: '风险处置',
    question: '当前风险如何处置？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required'],
  },
  stop_path: {
    type: 'stop_path',
    label: '路径停止',
    question: '是否应该停止当前研究路径？',
    required: [...BASE_REQUIRED],
    constraints: ['alternatives_required'],
  },
}

export function decisionPolicy(type: string): DecisionPolicy | undefined {
  return (DECISION_POLICIES as Record<string, DecisionPolicy>)[type]
}
