import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { assemble } from '../src/generator/assemble.ts'
import { script } from '../src/generator/commands.ts'
import { generate } from '../src/generator/generate.ts'
import { PUBLIC_MODULES, regionError } from '../src/generator/public.ts'
import type { Graph } from '../src/generator/types.ts'
import { validate } from '../src/generator/validate.ts'
import { loadCatalogue, loadModuleFiles, loadSources, loadTestData, root } from '../src/load.ts'
import { loadTools } from '../src/load-tools.ts'
import { addPublic, emptyGraph, parseGraph } from '../src/editor/model.ts'

const catalogue = loadCatalogue()
const tools = loadTools()
const graph: Graph = JSON.parse(readFileSync(join(root, 'templates', 'public_variants.json'), 'utf8'))
const publicNode = (change: object): Graph => ({ ...graph, nodes: graph.nodes.map((n) => (n.type === 'public' ? ({ ...n, ...change } as never) : n)) })

test('a pipeline on public data needs no files and carries the local modules', () => {
  const project = generate(graph, catalogue, loadSources(), loadTestData())
  assert.deepEqual(project.modules.slice(0, 3), PUBLIC_MODULES)
  assert.match(project.files['main.nf'], /GIAB_READS\(channel\.of\(\[ public_meta, 'https:\/\/giab\.s3\.amazonaws\.com\//)
  assert.match(project.files['nextflow.config'], /region {5}= 'chr20:10000000-10200000'/)
  assert.match(project.files['nextflow.config'], /test \{/)
  assert.doesNotMatch(project.files['nextflow.config'], /params\.input/)
  assert.equal(project.files['assets/test_samplesheet.csv'], undefined)
  assert.match(project.files['README.md'], /nextflow run main\.nf -profile test,mamba/)
  const files = assemble(project, loadModuleFiles(project.modules), { hash: '', date: '', modified: false })
  for (const id of PUBLIC_MODULES) assert.ok(files[`modules/${id}/main.nf`] && files[`modules/${id}/environment.yml`])
  assert.ok(files['modules/local/LICENSE'])
})

test('only a plain, limited region and fraction are accepted: they end up in commands', () => {
  for (const region of ["chr20:1-100'; rm -rf ~; '", 'chrX:1-100', 'chr20:100-1', 'chr20:1-2000001', '20:1-100', 'https://example.org/a.bam']) {
    assert.ok(regionError(region), region)
    assert.ok(validate(publicNode({ region }), catalogue).errors.length, region)
  }
  assert.equal(regionError('chr20:1-2000000'), undefined)
  for (const fraction of [0, 1.5, NaN]) assert.ok(validate(publicNode({ fraction }), catalogue).errors.length)
  assert.ok(validate(publicNode({ dataset: 'other' }), catalogue).errors.length)
  assert.throws(() => parseGraph(publicNode({ dataset: 'other' }), catalogue))
})

test('the command line fetches the data and then uses it', () => {
  const text = script(graph, tools)
  assert.match(text, /SAMPLES=\(HG002\)/)
  assert.match(text, /REGION='chr20:10000000-10200000'\nKEEP_FRACTION='0\.5'/)
  assert.match(text, /ARGS='https:\/\/[^\n]* '"\$REGION"' '"\$KEEP_FRACTION"' 7'/)
  assert.match(text, /IN_READS1="\$OUT\/public\/\$\{SAMPLE\}_R1\.fastq\.gz"/)
  assert.doesNotMatch(text, /'<public/)
})

test('the editor adds one public data step', () => {
  const once = addPublic(emptyGraph())
  assert.equal(once.nodes.length, 1)
  assert.equal(addPublic(once).nodes.length, 1)
  assert.deepEqual(parseGraph(once, catalogue).nodes, once.nodes)
})
