// Loops, branches and the product: what the generated code must contain (stub runs check the wiring, not the commands).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nextflow } from '../src/generator/spec/nextflow.ts'
import { plan } from '../src/generator/spec/plan.ts'
import { snakemake } from '../src/generator/spec/snakemake.ts'
import { loadTools } from '../src/load-tools.ts'
import type { Graph } from '../src/generator/types.ts'

const tools = loadTools()
const graph = (name: string) => JSON.parse(readFileSync(new URL(`graphs/${name}.json`, import.meta.url), 'utf8')) as Graph

test('a step in a FOR box is restricted to its item, also with default settings', () => {
  const p = plan(graph('flow_chromosomes'), tools)
  const config = nextflow(p)['conf/modules.config']
  assert.match(config, /withName: 'GATK4_HAPLOTYPECALLER' \{\n        ext\.args = \{ " --intervals \$\{meta\.chrom\}"\.trim\(\) \}/)
  assert.match(snakemake(p).Snakefile, /args = lambda w: "--intervals " \+ w\.chrom,/)
})

test('results of a FOR box must be collected', () => {
  const broken = graph('flow_chromosomes')
  broken.nodes.push({ id: 'again', type: 'module', module: 'samtools_index' })
  broken.edges.push({ from: 'call.vcf', to: 'again.bam' })
  assert.throws(() => plan(broken, tools), /again\.bam/)
})

test('different things are combined only through a product', () => {
  const direct = graph('flow_product')
  direct.edges = direct.edges.filter((e) => !e.from.startsWith('every.') && !e.to.startsWith('every.'))
  direct.nodes = direct.nodes.filter((n) => n.id !== 'every')
  direct.edges.push({ from: 'align.bam', to: 'depth.bam' }, { from: 'panels.file', to: 'depth.bed' })
  assert.throws(() => plan(direct, tools), /connect them through a ×/)
})

test('a file that only decides a branch may be left out', () => {
  const p = plan(graph('flow_if'), tools)
  assert.deepEqual(p.optional, ['adapters'])
})

test('no input is named like a Nextflow (Groovy) keyword, which would break the generated module', () => {
  const reserved = 'abstract as assert boolean break byte case catch char class const continue def default do double else enum extends final finally float for goto if implements import in instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws trait transient try var void volatile while'.split(' ')
  for (const { spec } of Object.values(tools)) for (const i of spec.inputs) assert.ok(!reserved.includes(i.id), `${spec.id}: ${i.id}`)
})
