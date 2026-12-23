// Generators that read spec/tools (checks of the generated text; real runs are not covered here).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nextflow } from '../src/generator/spec/nextflow.ts'
import { plan } from '../src/generator/spec/plan.ts'
import { snakemake } from '../src/generator/spec/snakemake.ts'
import { loadTools } from '../src/load-tools.ts'
import type { Graph } from '../src/generator/types.ts'

const tools = loadTools()
const example = (name: string) => JSON.parse(readFileSync(new URL(`../spec/examples/${name}.json`, import.meta.url), 'utf8')) as Graph
const graphs = ['align', 'single_end_retrim']

test('both managers get the tool script and environment unchanged', () => {
  for (const name of graphs) {
    const nf = nextflow(plan(example(name), tools))
    const smk = snakemake(plan(example(name), tools))
    for (const [id, tool] of Object.entries(tools)) {
      assert.equal(nf[`modules/${id}/resources/usr/bin/${id}.sh`], tool.script)
      assert.equal(smk[`tools/${id}/run.sh`], tool.script)
      assert.equal(nf[`modules/${id}/environment.yml`], tool.environment)
      assert.equal(smk[`tools/${id}/environment.yml`], tool.environment)
    }
  }
})

test('both managers get the same settings and methods text', () => {
  const p = plan(example('align'), tools)
  const nf = nextflow(p)
  const smk = snakemake(p)
  for (const args of ['--length_required 50', '-k 21']) {
    assert.ok(nf['conf/modules.config'].includes(`ext.args = '${args}'`))
    assert.ok(smk.Snakefile.includes(`args = "${args}"`))
  }
  assert.match(p.methods, /fastp v1\.4\.0/)
  assert.match(p.methods, /BWA-MEM v0\.7\.19 .* samtools v1\.22\.1/)
  assert.equal(nf['README.md'].split('## Methods')[1], smk['README.md'].split('## Methods')[1].split('\n## Requirements')[0] + '\n')
})

test('every variable a script uses is set by both managers', () => {
  const p = plan(example('align'), tools)
  const nf = nextflow(p)
  const smk = snakemake(p)
  for (const [id, tool] of Object.entries(tools)) {
    const used = new Set(tool.script.match(/\b(IN_[A-Z0-9_]+|SAMPLE|PREFIX|THREADS|ARGS)\b/g))
    for (const variable of used) {
      assert.ok(nf[`modules/${id}/main.nf`].includes(`${variable}=`), `nextflow ${id}: ${variable}`)
      assert.ok(smk.Snakefile.includes(`${variable}=`), `snakemake ${id}: ${variable}`)
    }
  }
})

test('output names follow the read layout', () => {
  assert.match(snakemake(plan(example('align'), tools)).Snakefile, /\{sample\}_R2\.fastp\.fastq\.gz/)
  assert.doesNotMatch(snakemake(plan(example('single_end_retrim'), tools)).Snakefile, /_R2/)
})

test('a tool used twice keeps its files apart', () => {
  const p = plan(example('single_end_retrim'), tools)
  assert.match(snakemake(p).Snakefile, /results\/second\/\{sample\}-second\.fastp\.json/)
  assert.match(nextflow(p)['main.nf'], /FASTP as FASTP_SECOND/)
})

test('an invalid graph is refused', () => {
  const graph = example('align')
  graph.edges = graph.edges.filter((e) => e.to !== 'align.index')
  assert.throws(() => plan(graph, tools), /align\.index is not connected/)
})
