// The request issue made from a pipeline, and the examples the skill gives an agent without a terminal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseGraph } from '../src/editor/model.ts'
import { emailRequest, pipelineRequest } from '../src/editor/request.ts'
import { readShare } from '../src/editor/share.ts'
import { validate } from '../src/generator/validate.ts'
import type { Graph } from '../src/generator/types.ts'
import { loadCatalogue } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const catalogue = loadCatalogue()
const skill = readFileSync(join(root, 'skills', 'biodatum-pipeline', 'SKILL.md'), 'utf8')
const example = () => JSON.parse(skill.split('```json\n')[1].split('```')[0]) as Graph

test('the graph shown in the skill is valid and opens', () => {
  assert.deepEqual(validate(example(), catalogue).errors, [])
  assert.equal(parseGraph(example(), catalogue).edges.length, 5)
})

test('a request holds the steps, the missing tools and a link that opens the same pipeline', () => {
  const request = pipelineRequest(example(), catalogue)
  const body = new URL(request.url).searchParams.get('body')!
  assert.equal(body, request.body)
  assert.ok(request.linked)
  assert.match(body, /classify: kraken2 \(missing tool\)/)
  assert.match(body, /missing tools:\n {2}kraken2 \(Kraken 2\)/)
  const hash = body.match(/\((https:[^)]*)\)/)![1].split('.io/')[1]
  assert.equal(parseGraph(readShare(hash), catalogue).nodes.length, example().nodes.length)
})

test('typed text cannot leave its code block or notify anyone', () => {
  const body = pipelineRequest({ ...example(), description: 'a ``` b\n@someone' }, catalogue).body
  assert.equal(body.split('```').length, 3)
  assert.match(body.split('```')[1], /description: a ''' b @someone/)
})

test('a pipeline too large for the address is to be attached', () => {
  const graph = example()
  graph.description = Array.from({ length: 3000 }, (_, i) => (i * 7919).toString(36)).join(' ')
  const request = pipelineRequest(graph, catalogue)
  assert.equal(request.linked, false)
  assert.ok(request.url.length <= 7000)
})

test('an empty canvas gives the blank request', () => {
  assert.match(pipelineRequest({ version: 1, name: 'x', nodes: [], edges: [] }, catalogue).body, /Steps and tools/)
})

test('the email goes to info@biodatum.io and stays short enough for an email program', () => {
  const mail = emailRequest(example(), catalogue)
  assert.ok(mail.url.startsWith('mailto:info@biodatum.io?subject=Pipeline%20request%3A%20trim-classify&body='))
  assert.ok(mail.url.length <= 1900 && !mail.url.includes('+'))
  const hash = mail.body.split('builder:\n')[1].trim().split('.io/')[1]
  assert.equal(parseGraph(readShare(hash), catalogue).nodes.length, example().nodes.length)
  const large = example()
  large.description = Array.from({ length: 3000 }, (_, i) => (i * 7919).toString(36)).join(' ')
  const attach = emailRequest(large, catalogue)
  assert.ok(attach.attach && attach.url.length <= 1900)
  assert.match(emailRequest({ version: 1, name: 'x', nodes: [], edges: [] }, catalogue).body, /Steps and tools/)
})
