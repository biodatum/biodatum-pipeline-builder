import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { generate } from '../src/generator/generate.ts'
import { validate } from '../src/generator/validate.ts'
import { loadCatalogue, loadSources, root } from '../src/load.ts'
import type { Graph } from '../src/generator/types.ts'

const catalogue = loadCatalogue()
const sources = loadSources()
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', `${name}.json`), 'utf8'))
const errorsAfter = (change: (g: Graph) => void) => {
  const graph = template('short_reads')
  change(graph)
  return validate(graph, catalogue).errors.join('\n')
}
const node = (g: Graph, id: string) => g.nodes.find((n) => n.id === id) as any

test('every template is valid and generates a project', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const project = generate(template(file.replace('.json', '')), catalogue, sources)
    assert.ok(project.files['main.nf'].includes('workflow {'), file)
    assert.ok(project.modules.length > 0, file)
  }
})

test('a module used twice is included under aliases', () => {
  const main = generate(template('read_qc'), catalogue, sources).files['main.nf']
  assert.match(main, /FASTQC as FASTQC_SHORT_QC/)
  assert.match(main, /FASTQC as FASTQC_TRIMMED_QC/)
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
    g.nodes.push({ id: 'again', type: 'module', module: 'nf-core/fastp' })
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

test('a description cannot break out of generated code', () => {
  const graph = template('short_reads')
  graph.description = "'; } println 'x"
  const { files } = generate(graph, catalogue, sources)
  for (const [path, content] of Object.entries(files)) {
    if (path.endsWith('.nf') || path.endsWith('.config')) assert.ok(!content.includes(graph.description), path)
  }
})

test('reference files are combined, not matched by id', () => {
  const graph: Graph = JSON.parse(readFileSync(join(root, 'tests', 'graphs', 'ref_inputs.json'), 'utf8'))
  const main = generate(graph, catalogue, sources).files['main.nf']
  assert.match(main, /in_markdup_2 = ch_fasta\n\s+\.combine\(ch_fai\.map/)
  assert.doesNotMatch(main, /ch_fasta\n\s+\.join/)
})

test('steps that share a module or fixed file names write distinct names', () => {
  const config = generate(template('read_qc'), catalogue, sources).files['conf/modules.config']
  for (const step of ['short_qc', 'trimmed_qc']) assert.ok(config.includes(`ext.prefix = { "\${meta.id}-${step}" }`), step)
  for (const step of ['long_qc', 'filtered_qc']) assert.ok(config.includes(`--prefix \${meta.id}-${step}_`), step)
})
