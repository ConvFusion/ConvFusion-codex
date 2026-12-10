#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { SKILLS as CORE_SKILLS } from './lib/skill-migration-map.mjs'
import { SKILLS as INNOVATION_DECISION } from './lib/skill-migration-map-innovation-decision.mjs'
import { SKILLS as PLANNING_RESOURCE } from './lib/skill-migration-map-planning-resource.mjs'
import { SKILLS as EXPERIMENT_ANALYSIS } from './lib/skill-migration-map-experiment-analysis.mjs'
import { SKILLS as PAPER } from './lib/skill-migration-map-paper.mjs'
import { SKILLS as OUTPUT } from './lib/skill-migration-map-output.mjs'
import { SKILLS as PROCESS } from './lib/skill-migration-map-process.mjs'

const SEGMENTS = [CORE_SKILLS, INNOVATION_DECISION, PLANNING_RESOURCE, EXPERIMENT_ANALYSIS, PAPER, OUTPUT, PROCESS]
const SKILLS = SEGMENTS.flat()
{
  const seen = new Map()
  for (const s of SKILLS) {
    if (seen.has(s.id)) {
      console.error(`✗ duplicate skill id "${s.id}" defined in two segments`)
      process.exit(1)
    }
    seen.set(s.id, s)
  }
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PKG = ROOT
const SKILLS_DIR = join(PKG, 'skills', 'convfusion-research', 'references')
const SNAP_DIR = join(SKILLS_DIR, '.sources')
const CONVFUSION_DEV = process.env.CONVFUSION_DEV || ''

const args = process.argv.slice(2)
const REFRESH = args.includes('--refresh')
const CHECK = args.includes('--check')
const PRUNE = args.includes('--prune')


function extractPrompt(absPath) {
  let src
  try {
    src = readFileSync(absPath, 'utf8')
  } catch {
    return null
  }

  const named = []
  const namedRe = /^([A-Z][A-Z0-9_]*)\s*=\s*("""|\'\'\')([\s\S]*?)\2/gm
  let m
  while ((m = namedRe.exec(src))) {
    const body = m[3].trim()
    if (body.length >= 80) named.push({ name: m[1], body, embedded: false })
  }

  const any = []
  const anyRe = /("""|\'\'\')([\s\S]*?)\1/g
  while ((m = anyRe.exec(src))) {
    const body = m[2].trim()
    if (body.length >= 80) any.push({ name: 'PROMPT', body, embedded: true })
  }

  const pool = named.length > 0 ? named : any
  if (pool.length === 0) return null
  return pool.reduce((a, b) => (b.body.length > a.body.length ? b : a))
}

function collectSources(skill) {
  const out = []
  for (const s of skill.sources ?? []) {
    const abs = join(CONVFUSION_DEV, s.file)
    const prompt = extractPrompt(abs)
    if (!prompt) {
      out.push({ file: s.file, missing: true })
      continue
    }
    out.push({ file: s.file, const: s.const ?? (prompt.embedded ? `${prompt.name} (function-embedded)` : prompt.name), text: prompt.body })
  }
  return out
}


function snapshotPath(id) {
  return join(SNAP_DIR, `${id}.json`)
}

function loadSnapshot(id) {
  const p = snapshotPath(id)
  if (!existsSync(p)) return null
  try {
    return JSON.parse(readFileSync(p, 'utf8'))
  } catch {
    return null
  }
}

function writeSnapshot(id, data) {
  mkdirSync(SNAP_DIR, { recursive: true })
  writeFileSync(snapshotPath(id), JSON.stringify(data, null, 2) + '\n', 'utf8')
}


function bullets(items) {
  return items.map((s) => `- ${s}`).join('\n')
}

function buildSkillMarkdown(skill, sources) {
  const usable = sources.filter((s) => !s.missing && s.text)

  const parts = [
    '---',
    `name: ${skill.name}`,
    `category: ${skill.category}`,
    'type: system',
    'status: active',
    `version: 1.0`,
    ...(skill.origin ? [`origin: ${skill.origin}`] : []),
    '---',
    '',
    `# Skill: ${skill.name}`,
    '',
    '## Purpose',
    '',
    skill.purpose,
    '',
    '## When to Use',
    '',
    'Use this skill when:',
    '',
    bullets(skill.whenToUse),
    '',
    ...(skill.avoidWhen?.length ? ['Do **not** use it when:', '', bullets(skill.avoidWhen), ''] : []),
    ...(skill.prerequisites?.length
      ? [
          '## Prerequisites',
          '',
          'Each line is a precondition judged by an artifact signal — this skill is only advisable once the named signal has landed on disk. `/` = any-of; multiple lines = all-of.',
          '',
          '```text',
          ...skill.prerequisites.map((p) => `requires: ${p}`),
          '```',
          '',
        ]
      : []),
    '## Research Method',
    '',
    skill.method.join('\n'),
    '',
    ...(skill.extraSections ?? []).flatMap((s) => [`## ${s.title}`, '', s.body, '']),
    '## Reasoning Guidance',
    '',
    ...(skill.reasoning
      ? [`Focus on:`, '', bullets(skill.reasoning.focus), '', 'Avoid:', '', bullets(skill.reasoning.avoid), '']
      : ['<!-- 迁移自旧模块提示词；具体推理要点见下方逐字来源。 -->', '']),
    '## Evidence Requirements',
    '',
    skill.evidenceRequirements,
    '',
    '## Expected Output',
    '',
    'Produce:',
    '',
    bullets(skill.expectedOutput),
    '',
  ]

  if (usable.length > 0) {
    parts.push(
      '## Source Prompts (verbatim from ConvFusion)',
      '',
      'These are the original module prompts this skill was reorganised from — preserved as',
      'accumulated research intelligence, not as an execution contract. They reference state keys',
      '(`{research_topic}`, `{plans_json}`, …) that no longer exist in v2; read them for the method,',
      'not for a pipeline.',
      '',
    )
    for (const s of usable) {
      parts.push(`### \`${s.file}\` — ${s.const}`, '', '```text', s.text, '```', '')
    }
  }

  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}


const report = { written: [], skipped: [], missingSources: [] }

for (const skill of SKILLS) {
  let snap = loadSnapshot(skill.id)
  if (REFRESH || !snap) {
    if (!existsSync(CONVFUSION_DEV)) {
      if (!snap) {
        report.missingSources.push({ id: skill.id, reason: 'no snapshot and ConvFusion-dev absent' })
        continue
      }
    } else {
      const sources = collectSources(skill)
      const missing = sources.filter((s) => s.missing).map((s) => s.file)
      if (missing.length) report.missingSources.push({ id: skill.id, reason: `missing: ${missing.join(', ')}` })
      snap = { id: skill.id, generatedAt: new Date().toISOString(), sources: sources.filter((s) => !s.missing) }
      if (!CHECK) writeSnapshot(skill.id, snap)
    }
  }
  if (!snap) continue

  const md = buildSkillMarkdown(skill, snap.sources ?? [])
  const dir = join(SKILLS_DIR, skill.category.split('/')[0])
  const file = join(dir, `${skill.id}.md`)

  if (CHECK) {
    if (!existsSync(file)) report.written.push({ id: skill.id, action: 'would-create', file })
    else if (readFileSync(file, 'utf8') !== md) report.written.push({ id: skill.id, action: 'would-update', file })
    else report.skipped.push(skill.id)
    continue
  }

  mkdirSync(dir, { recursive: true })
  writeFileSync(file, md, 'utf8')
  report.written.push({ id: skill.id, action: existsSync(file) ? 'updated' : 'created', file })
}

if (PRUNE && !CHECK) {
  const expected = new Set(SKILLS.map((s) => `${s.category.split('/')[0]}/${s.id}.md`))
  const handwritten = new Set()
  try {
    for (const f of readdirSync(SNAP_DIR)) {
      if (!f.endsWith('.json')) continue
      try {
        const snap = JSON.parse(readFileSync(join(SNAP_DIR, f), 'utf8'))
        if (snap.origin === 'handwritten') handwritten.add(f)
      } catch {
      }
    }
  } catch {
  }
  let pruned = 0
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else if (
        e.name.endsWith('.md') &&
        !expected.has(p.slice(SKILLS_DIR.length + 1)) &&
        !handwritten.has(`${e.name.slice(0, -3)}.json`)
      ) {
        rmSync(p)
        pruned++
        console.log(`  · pruned orphan ${p.slice(SKILLS_DIR.length + 1)}`)
      }
    }
  }
  walk(SKILLS_DIR)
  if (pruned === 0) console.log('  no orphan skills to prune')
  if (handwritten.size) console.log(`  ${handwritten.size} handwritten skill(s) protected from prune`)
}

console.log(`Skill Library generation — ${SKILLS.length} definitions in the map`)
console.log(`  ${report.written.length} file(s) ${CHECK ? 'need changes' : 'written'}`)
for (const w of report.written) console.log(`    · ${w.action.padEnd(13)} ${w.id}`)
if (report.skipped.length) console.log(`  ${report.skipped.length} unchanged: ${report.skipped.join(', ')}`)
if (report.missingSources.length) {
  console.log(`  ⚠ ${report.missingSources.length} with missing sources:`)
  for (const m of report.missingSources) console.log(`    · ${m.id}: ${m.reason}`)
}
