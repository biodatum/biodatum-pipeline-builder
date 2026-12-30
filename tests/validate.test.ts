import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { specProject } from '../src/generator/spec/project.ts'
import type { Graph } from '../src/generator/types.ts'
import { validate } from '../src/generator/validate.ts'
import { loadResources } from '../src/load-tools.ts'
import { root } from '../src/load.ts'
import { loadCatalogue } from '../src/load-tools.ts'

const catalogue = loadCatalogue()
const resources = loadResources()
const build = (graph: Graph, manager: 'nextflow' | 'snakemake' = 'nextflow') => specProject(manager, graph, resources, { hash: '', date: '', modified: false })
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', `${name}.json`), 'utf8'))
const errorsAfter = (change: (g: Graph) => void) => {
  const graph = template('short_reads')
  change(graph)
  return validate(graph, catalogue).errors.join('\n')
}
const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id) as any

test('every template is valid and builds for both managers', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const graph = template(file.replace('.json', ''))
    assert.deepEqual(validate(graph, catalogue).errors, [], file)
    assert.ok(build(graph)['main.nf'].includes('workflow {'), file)
    assert.ok(build(graph, 'snakemake').Snakefile.includes('rule all:'), file)
  }
})

test('mismatched types are refused', () => {
  assert.match(errorsAfter((g) => g.edges.push({ from: 'samples.reads', to: 'markdup.bam' })), /cannot connect/)
})

test('missing required inputs are reported', () => {
  assert.match(errorsAfter((g) => { g.edges = g.edges.filter((e) => e.to !== 'call.dict') }), /call\.dict is not connected/)
})

test('cycles are refused', () => {
  const errors = errorsAfter((g) => {
    g.edges = g.edges.filter((e) => e.to !== 'trim.reads')
    g.nodes.push({ id: 'again', type: 'module', module: 'fastp' })
    g.edges.push({ from: 'again.reads', to: 'trim.reads' }, { from: 'trim.reads', to: 'again.reads' })
  })
  assert.match(errors, /cycle/)
})

test('user text cannot inject code', () => {
  for (const args of ["-q 10'; rm -rf /", '-q $(id)', '-q `id`', '-q 1 | sh', '-q "x"', '-q 1\nprintln 1', '-q \\']) {
    assert.match(errorsAfter((g) => { node(g, 'trim').args = args }), /not allowed/, args)
  }
  assert.match(errorsAfter((g) => { g.name = "x'\n}" }), /pipeline name/)
  assert.match(errorsAfter((g) => { node(g, 'genome').param = 'outdir' }), /invalid parameter/)
  assert.match(errorsAfter((g) => { node(g, 'trim').module = '__proto__' }), /unknown module/)
})

// the description is shown in texts about the project; it must not reach code
test('a description cannot break out of generated code', () => {
  const graph = template('short_reads')
  graph.description = "'; } println 'x\"\"\""
  for (const manager of ['nextflow', 'snakemake'] as const) {
    for (const [path, content] of Object.entries(build(graph, manager))) {
      if (!/\.(nf|config|smk)$|Snakefile$/.test(path)) continue
      // the last line of the main file stores the whole graph, encoded
      assert.ok(!content.includes(graph.description), path)
    }
  }
})
