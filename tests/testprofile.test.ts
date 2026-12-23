import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { projectFingerprint } from '../src/generator/fingerprint.ts'
import { specProject } from '../src/generator/spec/project.ts'
import type { Graph } from '../src/generator/types.ts'
import { loadResources } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const resources = loadResources()
const build = (graph: Graph, manager: 'nextflow' | 'snakemake' = 'nextflow') => specProject(manager, graph, resources, { hash: '', date: '', modified: false })
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', `${name}.json`), 'utf8'))
const print = (graph: Graph) => projectFingerprint(build({ ...graph, name: 'pipeline', description: '' }))

test('every template with test data gets a complete samplesheet from pinned URLs', () => {
  for (const name of ['short_reads', 'read_qc', 'assembly_qc']) {
    const files = build(template(name))
    assert.match(files['nextflow.config'], /\n {4}test \{/, name)
    assert.match(files['README.md'], /-profile test,mamba/, name)
    const [header, ...rows] = files['assets/test_samplesheet.csv'].trim().split('\n').map((l) => l.split(','))
    for (const [i, column] of header.entries()) assert.ok(rows.some((row) => row[i]), `${name}: no data for ${column}`)
    for (const url of rows.flatMap((row) => row.slice(1)).filter(Boolean)) assert.match(url, /^https:\/\/.*\/[0-9a-f]{40}\//)
  }
  assert.match(build(template('short_reads'))['nextflow.config'], /params\.fasta +=/)
})

test('no test profile without data for every input', () => {
  const data = resources.testData
  const files = specProject('nextflow', template('short_reads'), { ...resources, testData: { source: '', sets: data.sets.filter((s) => !s.references.fasta) } }, { hash: '', date: '', modified: false })
  assert.doesNotMatch(files['nextflow.config'], /\n {4}test \{/)
  assert.equal(files['assets/test_samplesheet.csv'], undefined)
})

test('the fingerprint ignores name and layout, and changes with the code', () => {
  const graph = template('short_reads')
  assert.equal(print({ ...graph, name: 'other', description: 'x', layout: { trim: { x: 1, y: 2 } } }), print(graph))
  const nodes = graph.nodes.map((n) => (n.type === 'module' && n.id === 'trim' ? { ...n, options: { cut_tail: true } } : n))
  assert.notEqual(print({ ...graph, nodes }), print(graph))
})
