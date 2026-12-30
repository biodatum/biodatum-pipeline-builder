import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { highlight, section } from '../src/editor/code.ts'
import * as model from '../src/editor/model.ts'
import { specProject } from '../src/generator/spec/project.ts'
import { loadResources } from '../src/load-tools.ts'
import { root } from '../src/load.ts'
import { loadCatalogue } from '../src/load-tools.ts'
import type { Graph } from '../src/generator/types.ts'

const catalogue = loadCatalogue()
const code = (graph: Graph) => specProject('nextflow', graph, loadResources(), { hash: '', date: '', modified: false })['main.nf']
const template = (f: string) => JSON.parse(readFileSync(join(root, 'templates', f), 'utf8'))

test('templates load into the editor and generate the same project', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const loaded = model.parseGraph(template(file), catalogue)
    assert.equal(code(loaded).split('\n// biodatum-pipeline')[0], code(template(file)).split('\n// biodatum-pipeline')[0], file)
    assert.equal(Object.keys(loaded.layout!).length, loaded.nodes.length)
  }
})

test('connections are refused with a reason', () => {
  let g: Graph = model.addModule(model.addSamples(model.emptyGraph()), 'fastp')
  g = model.addModule(g, 'fastp')
  assert.deepEqual(g.nodes.map((n) => n.id), ['samples', 'fastp', 'fastp_2'])
  g = model.connect(g, catalogue, 'samples.reads', 'fastp.reads')
  assert.match(model.connectionError(g, catalogue, 'samples.reads', 'fastp.reads')!, /already connected/)
  g = model.connect(g, catalogue, 'fastp.reads', 'fastp_2.reads')
  assert.match(model.connectionError(g, catalogue, 'fastp_2.reads', 'fastp.adapters')!, /cannot go into/)
  assert.match(model.connectionError(g, catalogue, 'samples.reads', 'fastp_2.reads')!, /already has/)
  g = model.disconnect(g, catalogue, 'samples.reads', 'fastp.reads')
  assert.match(model.connectionError(g, catalogue, 'fastp_2.reads', 'fastp.reads')!, /loop/)
})

test('renaming and removing keep the edges consistent', () => {
  const g = model.parseGraph(template('short_reads.json'), catalogue)
  const renamed = model.renameNode(g, 'trim', 'clean') as Graph
  assert.ok(renamed.edges.some((e) => e.from === 'clean.reads') && !renamed.edges.some((e) => e.from.startsWith('trim.')))
  assert.equal(typeof model.renameNode(g, 'trim', 'align'), 'string')
  assert.equal(typeof model.renameNode(g, 'trim', 'Bad name'), 'string')
  assert.ok(model.removeNode(g, catalogue, 'align').edges.every((e) => !e.from.startsWith('align.') && !e.to.startsWith('align.')))
})

test('removing a samplesheet column removes its connections', () => {
  const g = model.parseGraph(template('read_qc.json'), catalogue)
  const next = model.updateNode(g, catalogue, { id: 'samples', type: 'samples', columns: ['reads'] })
  assert.ok(next.edges.every((e) => e.from !== 'samples.long_reads'))
})

test('bad graph files are rejected', () => {
  const good = template('short_reads.json')
  for (const bad of [null, [], {}, { ...good, version: 2 }, { ...good, nodes: 'x' },
    { ...good, nodes: [{ id: '__proto__', type: 'module', module: 'fastp' }] },
    { ...good, nodes: [{ id: 'a', type: 'module', module: 'constructor' }] },
    { ...good, edges: [{ from: 'x.y', to: 'z.w' }] }]) {
    assert.throws(() => model.parseGraph(bad, catalogue), /not a pipeline graph/, JSON.stringify(bad)?.slice(0, 80))
  }
})

test('a new step is placed where it covers no other step', () => {
  let g: Graph = model.emptyGraph()
  const places: { x: number; y: number }[] = []
  for (let i = 0; i < 8; i++) {
    const at = model.freePlace(g, catalogue, { x: 100, y: 100 }, 300)
    for (const p of places) assert.ok(Math.abs(p.x - at.x) >= model.NODE_WIDTH || Math.abs(p.y - at.y) >= 106, `step ${i} covers another`)
    places.push(at)
    g = model.addModule(g, 'fastp', at)
  }
})

test('each node of every template has its section of main.nf', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const graph = model.parseGraph(template(file), catalogue)
    const text_ = code(graph)
    const lines = text_.split('\n')
    for (const node of graph.nodes) {
      const range = section(text_, node)
      assert.ok(range, `${file} ${node.id}`)
      const text = lines.slice(range[0], range[1] + 1).join('\n')
      if (node.type === 'module') assert.ok(text.startsWith(`    // ${node.id}: `) && /\n    [A-Z0-9_]+\(/.test(text), `${file} ${node.id}`)
      // the public data node stands for several steps; the others for one part
      if (node.type === 'public') assert.ok([...text.matchAll(/\n    \/\/ (\w+):/g)].every((m) => m[1].startsWith('public_')), `${file} only the fetching steps`)
      else assert.ok(!text.includes('\n\n    // '), `${file} ${node.id} stays within its part`)
      assert.ok(!text.includes('tool versions'), `${file} ${node.id} stays within its part`)
    }
  }
})

test('highlighting keeps every character and does not see comments inside strings', () => {
  const line = `    ch_x = channel.value('http://x') // "note" FASTP`
  const tokens = highlight(line)
  assert.equal(tokens.map((t) => t.text).join(''), line)
  assert.deepEqual(tokens.filter((t) => t.kind).map((t) => t.kind), ['channel', 'channel', 'method', 'string', 'comment'])
})
