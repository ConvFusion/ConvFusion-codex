#!/usr/bin/env node

import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const AC = await import(join(ROOT, 'lib', 'research', 'action-construction', 'index.js'))
const TOOLS = await import(join(ROOT, 'lib', 'research', 'research-tools.js'))

function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : (process.argv[i + 1] ?? true)
}
function argAll(name) {
  const out = []
  process.argv.forEach((value, i) => {
    if (value === `--${name}` && process.argv[i + 1]) out.push(process.argv[i + 1])
  })
  return out
}

const workspaceArg = arg('workspace', null)
const planArg = arg('plan', null)
const actionsArg = argAll('actions')
const actionsFile = arg('actions-file', null)
const stateFixture = arg('state-fixture', null)
const record = process.argv.includes('--record')
const ids = arg('ids', null)

if (!planArg && actionsArg.length === 0 && !actionsFile) {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].split('/**')[1].trim())
  process.exit(0)
}


let workspace = workspaceArg ? resolve(workspaceArg) : join(ROOT, 'workspace')
let temp = null
if (!existsSync(join(workspace, 'research'))) {
  temp = mkdtempSync(join(tmpdir(), 'ac-extract-'))
  workspace = temp
}
if (stateFixture !== null) {
  const fixtures = JSON.parse(
    readFileSync(join(ROOT, 'src', 'research', 'action-construction', 'fixtures', 'python-parity.json'), 'utf8'),
  )
  const index = Number(stateFixture)
  AC.writeActionState(workspace, fixtures.states[index])
  console.log(`state: Python panel state #${index} (demo only — not the project's own state)\n`)
}


const markdownParts = []
if (planArg) {
  const path = isAbsolute(planArg) ? planArg : join(ROOT, planArg)
  if (!existsSync(path)) {
    console.error(`plan not found: ${path}`)
    process.exit(1)
  }
  markdownParts.push(readFileSync(path, 'utf8'))
  console.log(`plan: ${planArg}`)
}
if (actionsFile) {
  const path = isAbsolute(actionsFile) ? actionsFile : join(ROOT, actionsFile)
  markdownParts.push(
    readFileSync(path, 'utf8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => `- [ ] ${line.trim()}`)
      .join('\n'),
  )
  console.log(`actions file: ${actionsFile}`)
}
const markdown = markdownParts.join('\n')


const tool = TOOLS.defineResearchTools(() => workspace).find((t) => t.name === TOOLS.ACTION_CONSTRUCTION_TOOL)
const args = {
  action: 'extract',
  level: 'L3',
  ...(markdown.trim() ? { text: markdown } : {}),
  ...(actionsArg.length > 0 ? { actions: actionsArg } : {}),
  ...(record ? { record: true } : {}),
  ...(ids ? { ids: String(ids).split(',').map((s) => s.trim()) } : {}),
}
if (planArg) {
  const planPath = isAbsolute(planArg) ? planArg : join(ROOT, planArg)
  args.plan = planPath
  delete args.text
  args.plan = planPath
}

const cleanArgs = Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined))
let result
if (planArg) {
  const text = readFileSync(isAbsolute(planArg) ? planArg : join(ROOT, planArg), 'utf8')
  delete cleanArgs.plan
  result = await tool.execute({ ...cleanArgs, text }, {})
} else {
  result = await tool.execute(cleanArgs, {})
}

console.log()
console.log(tool.output.render(cleanArgs, result)[0].text)

if (temp) {
  rmSync(temp, { recursive: true, force: true })
  console.log(
    '\n(note: no research workspace was found, so this ran in a temporary one — nothing was written)',
  )
}
