import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fingerprint } from '../src/generator/fingerprint.ts'
import { generate } from '../src/generator/generate.ts'
import type { Graph } from '../src/generator/types.ts'
import { loadCatalogue, loadSources, loadTestData, root } from '../src/load.ts'

const [catalogue, sources, data] = [loadCatalogue(), loadSources(), loadTestData()]
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', `${name}.json`), 'utf8'))
const print = (graph: Graph) => fingerprint(graph, catalogue, sources, data)

test('every template gets a test profile with a complete samplesheet from pinned URLs', () => {
  for (const name of ['short_reads', 'read_qc', 'assembly_qc']) {
    const { files } = generate(template(name), catalogue, sources, data)
    assert.match(files['nextflow.config'], /\n {4}test \{/, name)
    assert.match(files['README.md'], /-profile test,mamba/, name)
    const [header, ...rows] = files['assets/test_samplesheet.csv'].trim().split('\n').map((l) => l.split(','))
    for (const [i, column] of header.entries()) assert.ok(rows.some((row) => row[i]), `${name}: no data for ${column}`)
    for (const url of rows.flatMap((row) => row.slice(1)).filter(Boolean)) assert.match(url, /^https:\/\/.*\/[0-9a-f]{40}\//)
  }
  assert.match(generate(template('short_reads'), catalogue, sources, data).files['nextflow.config'], /params\.fasta +=/)
})

test('no test profile without data for every input', () => {
  const graph = template('short_reads')
  const { files } = generate(graph, catalogue, sources, { source: '', sets: data.sets.filter((s) => !s.references.fasta) })
  assert.doesNotMatch(files['nextflow.config'], /\n {4}test \{/)
  assert.equal(files['assets/test_samplesheet.csv'], undefined)
})

test('the fingerprint ignores name and layout, and changes with the code', () => {
  const graph = template('short_reads')
  assert.equal(print({ ...graph, name: 'other', description: 'x', layout: { trim: { x: 1, y: 2 } } }), print(graph))
  const nodes = graph.nodes.map((n) => (n.type === 'module' && n.id === 'trim' ? { ...n, options: { cut_tail: true } } : n))
  const changed = { ...graph, nodes }
  assert.notDeepEqual(generate(changed, catalogue, sources, data).files['conf/modules.config'], generate(graph, catalogue, sources, data).files['conf/modules.config'])
  assert.notEqual(print(changed), print(graph))
})
