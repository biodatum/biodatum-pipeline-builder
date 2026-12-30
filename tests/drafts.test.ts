// Draft tools: tools a graph describes itself, which can be drawn and connected but never turned into code.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as model from '../src/editor/model.ts'
import { readDrafts, withDrafts } from '../src/generator/catalogue.ts'
import { commandsOf } from '../src/generator/commands.ts'
import { toSpecGraph } from '../src/generator/spec/convert.ts'
import { plan } from '../src/generator/spec/plan.ts'
import type { DraftTool, Graph } from '../src/generator/types.ts'
import { validate } from '../src/generator/validate.ts'
import { loadCatalogue, loadTools } from '../src/load-tools.ts'

const tools = loadTools()
const catalogue = loadCatalogue()
const draft: DraftTool = { id: 'mytool', label: 'My tool', summary: 'Does something', inputs: [{ id: 'reads', accepts: ['reads'], files: 'reads' }], outputs: [{ id: 'table', type: 'table' }] }
const graph: Graph = {
  version: 1, name: 'x', drafts: [draft],
  nodes: [{ id: 'samples', type: 'samples', columns: ['reads'] }, { id: 'mine', type: 'module', module: 'mytool' }],
  edges: [{ from: 'samples.reads', to: 'mine.reads' }],
}

test('a graph with a draft tool is valid and opens in the editor', () => {
  assert.deepEqual(validate(graph, catalogue).errors, [])
  const opened = model.parseGraph(JSON.parse(JSON.stringify(graph)), catalogue)
  assert.equal(opened.drafts?.[0].id, 'mytool')
  assert.equal(opened.edges.length, 1)
  assert.equal(withDrafts(catalogue, opened).mytool.draft, true)
  assert.equal(model.removeNode(opened, catalogue, 'mine').drafts?.length, 0)
})

test('no code is made from a draft tool', () => {
  const result = toSpecGraph(graph, tools)
  assert.ok('reason' in result && /draft/.test(result.reason))
  assert.throws(() => plan(graph, tools), /draft/)
  assert.throws(() => commandsOf(graph, tools), /draft/)
})

test('a released tool wins over a draft of the same name', () => {
  const shadow = { ...graph, drafts: [{ ...draft, id: 'fastp', label: 'Not fastp' }] }
  assert.equal(withDrafts(catalogue, shadow).fastp.label, 'fastp')
})

test('a draft cannot carry anything but names and connections', () => {
  for (const bad of [
    { ...draft, script: 'echo' }, { ...draft, options: [] }, { ...draft, id: '__proto__' }, { ...draft, label: 'a\u202eb' },
    { ...draft, outputs: [] }, { ...draft, inputs: [{ id: 'reads', accepts: ['<x>'], files: 'reads' }] },
  ]) {
    assert.ok(readDrafts([bad]).errors.length, JSON.stringify(bad))
    assert.throws(() => model.parseGraph({ ...graph, drafts: [bad] }, catalogue), /not a pipeline graph/)
  }
  assert.ok(readDrafts([draft, draft]).errors.length)
  assert.throws(() => model.parseGraph({ ...graph, drafts: undefined }, catalogue), /unknown module/)
})
