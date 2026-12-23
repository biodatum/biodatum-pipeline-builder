// Usage: node src/cli-spec.ts <nextflow|snakemake> <graph.json> <output directory (must not exist or be empty)>
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { addDisclaimer } from './generator/disclaimer.ts'
import { nextflow } from './generator/spec/nextflow.ts'
import { plan } from './generator/spec/plan.ts'
import { snakemake } from './generator/spec/snakemake.ts'
import { loadTools } from './load-tools.ts'

const emitters = { nextflow, snakemake }
const [manager, graphFile, outDir] = process.argv.slice(2)
if (!Object.hasOwn(emitters, manager ?? '') || !graphFile || !outDir) {
  console.error('usage: node src/cli-spec.ts <nextflow|snakemake> <graph.json> <output directory>')
  process.exit(2)
}
if (existsSync(outDir) && readdirSync(outDir).length) {
  console.error(`${outDir} exists and is not empty`)
  process.exit(1)
}
const files = addDisclaimer(emitters[manager as keyof typeof emitters](plan(JSON.parse(readFileSync(graphFile, 'utf8')), loadTools())))
for (const [path, content] of Object.entries(files)) {
  const target = join(outDir, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  if (path.endsWith('.sh')) chmodSync(target, 0o755)
}
console.log(`wrote ${outDir}`)
