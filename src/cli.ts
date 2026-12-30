// Usage: node src/cli-spec.ts <nextflow|snakemake> <graph.json> <output directory (must not exist or be empty)>
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { specProject, type Manager } from './generator/spec/project.ts'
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
const files = specProject(manager as Manager, graph, resources, revision())
for (const [path, content] of Object.entries(files)) {
  const target = join(outDir, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  if (path.endsWith('.sh')) chmodSync(target, 0o755)
}
console.log(`wrote ${outDir}`)
