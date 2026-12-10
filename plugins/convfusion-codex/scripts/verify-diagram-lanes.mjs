import { readFileSync } from 'node:fs'
import { normalizeIr, inspectNormalized } from '../lib/research/diagram/index.js'

const LAYOUT_DIR = 'layout'
const GROUP_GAP = 110
const EDGE_GAP = 8

const FIXTURE_IR = {
  version: '1.0',
  type: 'method-overview',
  title: 'Lane fixture: two parallel lanes and a shared tail',
  layout: { direction: 'LR', algorithm: 'hierarchical' },
  nodes: [
    { id: 'q', type: 'input', label: 'Research question' },
    { id: 'h_a', type: 'process', label: 'Hypothesis A' },
    { id: 'e_a', type: 'result', label: 'Evidence A' },
    { id: 'h_b', type: 'process', label: 'Hypothesis B' },
    { id: 'e_b', type: 'result', label: 'Evidence B' },
    { id: 'tail', type: 'output', label: 'Paper draft' },
  ],
  groups: [
    { id: 'lane_a', label: 'Lane A', children: ['h_a', 'e_a'] },
    { id: 'lane_b', label: 'Lane B', children: ['h_b', 'e_b'] },
  ],
  edges: [
    { id: 'e1', source: 'q', target: 'h_a' },
    { id: 'e2', source: 'q', target: 'h_b' },
    { id: 'e3', source: 'h_a', target: 'e_a' },
    { id: 'e4', source: 'h_b', target: 'e_b' },
    { id: 'e5', source: 'e_a', target: 'tail' },
    { id: 'e6', source: 'e_b', target: 'tail' },
  ],
}

const irPath = process.argv[2]
const base = irPath ? JSON.parse(readFileSync(irPath, 'utf8')) : FIXTURE_IR
const clone = (o) => JSON.parse(JSON.stringify(o))

function run(ir) {
  const norm = normalizeIr(ir)
  if (norm.diagram === null) {
    console.log('  normalize errors:', norm.diagnostics.map((d) => `${d.code}: ${d.message}`).join(' | '))
    return null
  }
  const insp = inspectNormalized(norm.diagram)
  return { norm, insp }
}

function geom(res) {
  const lay = res.insp.layout
  const groupOf = new Map(res.insp.diagram.nodes.map((n) => [n.id, n.group]))
  const groups = lay.groups.map((g) => ({ id: g.id, label: g.label, rect: g.rect }))
  const nodes = lay.nodes.map((n) => ({ id: n.id, group: groupOf.get(n.id), rect: n.rect }))
  return { groups, nodes, width: lay.width, height: lay.height }
}

function codesOf(res) {
  return [...res.insp.report.errors, ...res.insp.report.warnings].map((d) => d.code)
}

let failures = 0
const check = (name, ok, detail) => {
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) failures += 1
}

console.log('\n[A] arrange = "lanes"')
const lanesIr = clone(base)
lanesIr[LAYOUT_DIR] = { ...(base[LAYOUT_DIR] ?? {}), arrange: 'lanes', group_gap: GROUP_GAP, edge_gap: EDGE_GAP }
const lanes = run(lanesIr)
if (lanes === null) {
  failures += 1
} else {
  const { groups, nodes } = geom(lanes)
  const codes = codesOf(lanes)
  const plot = (d) => d.filter((g) => g.rect !== undefined)
  const laneA = plot(groups)[0]
  const laneB = plot(groups)[1]
  if (laneA === undefined || laneB === undefined) {
    check('two group boxes present', false, `found ${plot(groups).length}`)
  } else {
    const [l, r] = laneA.rect.x <= laneB.rect.x ? [laneA, laneB] : [laneB, laneA]
    check('lanes top-aligned (|Δy| ≤ 4)', Math.abs(l.rect.y - r.rect.y) <= 4, `Δy = ${(r.rect.y - l.rect.y).toFixed(2)}`)
    const gap = r.rect.x - (l.rect.x + l.rect.w)
    check(`horizontal gap ≈ group_gap (${GROUP_GAP} ±10%)`, Math.abs(gap - GROUP_GAP) <= GROUP_GAP * 0.1, `gap = ${gap.toFixed(1)}`)
    const laneBottom = Math.max(l.rect.y + l.rect.h, r.rect.y + r.rect.h)
    const inLane = new Set(nodes.filter((n) => n.group !== undefined).map((n) => n.id))
    const loose = nodes.filter((n) => !inLane.has(n.id))
    const looseTop = Math.min(...loose.map((n) => n.rect.y))
    check('non-group nodes below both lanes', looseTop >= laneBottom - 1, `lane bottom ${laneBottom.toFixed(1)} vs loose top ${looseTop.toFixed(1)} (${loose.map((n) => n.id).join(', ')})`)
  }
  check('no EDGE_OVERLAP', !codes.includes('EDGE_OVERLAP'))
  check('no EDGE_TOO_CLOSE', !codes.includes('EDGE_TOO_CLOSE'))
  check('no LABEL_OVERLAP', !codes.includes('LABEL_OVERLAP'))
  const { width, height } = geom(lanes)
  console.log(`  info: canvas ${width.toFixed(1)}×${height.toFixed(1)} → node text ≈ ${(516 / width * 14).toFixed(2)} pt @516pt (approx)`)
  console.log(`  info: diagnostics ${JSON.stringify(codes)}`)
}

console.log('\n[B] edge_gap 越界与触发')
const clampIr = clone(base)
clampIr[LAYOUT_DIR] = { ...(base[LAYOUT_DIR] ?? {}), edge_gap: 999 }
const clamped = normalizeIr(clampIr)
const clampWarn = clamped.diagnostics.filter((d) => /edge_gap/.test(d.message))
check('edge_gap 越界被 clamp 并 warning', clampWarn.length > 0, clampWarn[0]?.message?.slice(0, 80))

console.log('\n[C] 缺省不改变既有几何')
const plain = run(clone(base))
if (plain === null) {
  failures += 1
} else {
  const codes = codesOf(plain)
  check('默认不产生 EDGE_TOO_CLOSE', !codes.includes('EDGE_TOO_CLOSE'))
  check('默认无 UNSUPPORTED_IN_MODE(arrange)', !codes.includes('UNSUPPORTED_IN_MODE'))
  const pg = geom(plain)
  console.log(`  info: 缺省 canvas ${pg.width.toFixed(1)}×${pg.height.toFixed(1)}`)
}

console.log(failures === 0 ? '\nALL PASS ✅' : `\n${failures} FAILURE(S) ❌`)
process.exit(failures === 0 ? 0 : 1)
