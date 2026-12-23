import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { strToU8, zipSync } from 'fflate'
import { readPipeline } from '../src/editor/importFile.ts'
import { embeddedGraph, embedGraph, stripMarker } from '../src/generator/marker.ts'
import { specProject } from '../src/generator/spec/project.ts'
import { loadResources } from '../src/load-tools.ts'

const graph = JSON.parse(readFileSync(new URL('../templates/short_reads.json', import.meta.url), 'utf8'))
const project = (manager: 'nextflow' | 'snakemake') => specProject(manager, graph, loadResources(), { hash: '', date: '', modified: false })

test('a project zip gives the pipeline and its manager back', () => {
  for (const manager of ['nextflow', 'snakemake'] as const) {
    const files = project(manager)
    const zip = zipSync(Object.fromEntries(Object.entries(files).map(([p, t]) => [`x/${p}`, strToU8(t)])))
    const fromZip = readPipeline('x.zip', zip)
    assert.equal(fromZip.code!.manager, manager)
    assert.deepEqual((fromZip.data as typeof graph).nodes, graph.nodes)
  }
  assert.deepEqual((readPipeline('x.graph.json', strToU8(project('nextflow')['pipeline.graph.json'])).data as typeof graph).edges, graph.edges)
})

test('the marker line survives any text in the pipeline and can be removed again', () => {
  const nasty = { name: 'x', description: 'a\n*/ """ \\u000a ünï' }
  const out = embedGraph({ 'main.nf': 'workflow {}\n' }, JSON.stringify(nasty))['main.nf']
  assert.equal(out.split('\n').length, 3, 'one added line')
  assert.deepEqual(embeddedGraph(out), nasty)
  assert.equal(stripMarker(out), 'workflow {}\n')
})

test('other files are refused, the workflow files of a project too', () => {
  for (const [manager, main] of [['nextflow', 'main.nf'], ['snakemake', 'Snakefile']] as const)
    assert.throws(() => readPipeline(main, strToU8(project(manager)[main])), /\.zip.*\.graph\.json/)
  assert.throws(() => readPipeline('a.zip', zipSync({ 'a.txt': strToU8('a') })), /not a project/)
})
