// Makes a graph that the live builder can show: tools that are not released yet are added as draft tools (ports only).
// Usage: node scripts/view.ts <graph.json> <output.json> [git ref of the released tools, default origin/main]
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { shareLink } from '../src/editor/share.ts'
import { validate } from '../src/generator/validate.ts'
import type { DraftTool, Graph } from '../src/generator/types.ts'
import { asCatalogue } from '../src/generator/catalogue.ts'
import { loadTools } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const [input, output, ref = 'origin/main'] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: node scripts/view.ts <graph.json> <output.json> [ref]')
  process.exit(2)
}
const released = execFileSync('git', ['-C', root, 'ls-tree', '--name-only', ref, 'spec/tools/'], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((p) => p.split('/').pop()!)
if (!released.length) throw new Error(`no tools found at ${ref}`)
const tools = loadTools()
const graph = JSON.parse(readFileSync(input, 'utf8')) as Graph
const drafts: DraftTool[] = [...new Set(graph.nodes.flatMap((n) => (n.type === 'module' && !released.includes(n.module) ? [n.module] : [])))].map((id) => {
  const spec = tools[id]?.spec
  if (!spec) throw new Error(`"${id}" is neither released nor in spec/tools`)
  return {
    id, label: spec.label, category: spec.category, summary: spec.summary,
    inputs: spec.inputs.map(({ id, accepts, files, optional }) => ({ id, accepts, files, ...(optional ? { optional } : {}) })),
    outputs: spec.outputs.map(({ id, type }) => ({ id, type })),
  }
})
// a draft has no settings on the site
const drafted = new Set(drafts.map((d) => d.id))
const view: Graph = {
  ...graph,
  nodes: graph.nodes.map((n) => (n.type === 'module' && drafted.has(n.module) ? { id: n.id, type: n.type, module: n.module } : n)),
  ...(drafts.length ? { drafts } : {}),
}
const onSite = asCatalogue(Object.fromEntries(Object.entries(tools).filter(([id]) => released.includes(id))))
const { errors } = validate(view, onSite)
if (errors.length) throw new Error(`the builder would refuse this graph:\n  ${errors.join('\n  ')}`)
writeFileSync(output, JSON.stringify(view, null, 2) + '\n')
console.log(`wrote ${output}${drafts.length ? ` (draft tools: ${drafts.map((d) => d.id).join(', ')})` : ''}`)
console.log(`Open it at https://builder.biodatum.io, or with this link:\n${shareLink(view, 'https://builder.biodatum.io/')}`)
