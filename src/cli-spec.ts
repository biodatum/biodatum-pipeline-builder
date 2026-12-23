// Usage: node src/cli-spec.ts <nextflow|snakemake> <graph.json> <output directory (must not exist or be empty)>
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { addDisclaimer } from './generator/disclaimer.ts'
import { nextflow } from './generator/spec/nextflow.ts'
import { plan } from './generator/spec/plan.ts'
import { snakemake } from './generator/spec/snakemake.ts'
import { toSpecGraph } from './generator/spec/convert.ts'
import { specProject, type Manager } from './generator/spec/project.ts'
import { testSet } from './generator/spec/test.ts'
import type { Graph } from './generator/types.ts'
import { loadResources } from './load-tools.ts'
import { revision } from './revision.ts'

const [manager, graphFile, outDir] = process.argv.slice(2)
if ((manager !== 'nextflow' && manager !== 'snakemake') || !graphFile || !outDir) {
  console.error('usage: node src/cli-spec.ts <nextflow|snakemake> <graph.json> <output directory>')
  process.exit(2)
}
if (existsSync(outDir) && readdirSync(outDir).length) {
  console.error(`${outDir} exists and is not empty`)
  process.exit(1)
}
const graph = JSON.parse(readFileSync(graphFile, 'utf8')) as Graph
const resources = loadResources()
// editor workflows are converted as in the editor; graphs that already name the tools of spec/tools are used as they are
const files = 'graph' in toSpecGraph(graph)
  ? specProject(manager as Manager, graph, resources, revision())
  : addDisclaimer(manager === 'nextflow'
    ? nextflow(plan(graph, resources.tools), testSet(plan(graph, resources.tools), resources.testData))
    : snakemake(plan(graph, resources.tools), testSet(plan(graph, resources.tools), resources.testData), resources.fetchEnvironment))
for (const [path, content] of Object.entries(files)) {
  const target = join(outDir, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  if (path.endsWith('.sh')) chmodSync(target, 0o755)
}
console.log(`wrote ${outDir}`)
