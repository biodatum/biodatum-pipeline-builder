import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { specProject } from '../src/generator/spec/project.ts'
import { loadResources } from '../src/load-tools.ts'
import { argumentsOf, builderValue, methodsOf, usesDefaults, valueError } from '../src/generator/options.ts'
import type { Graph, GraphNode } from '../src/generator/types.ts'
import { SAFE_ARGS, validate } from '../src/generator/validate.ts'
import * as model from '../src/editor/model.ts'
import { root } from '../src/load.ts'
import { loadCatalogue } from '../src/load-tools.ts'

const catalogue = loadCatalogue()
type ModuleNode = Extract<GraphNode, { type: 'module' }>
const step = (module: string, extra: Partial<ModuleNode> = {}): ModuleNode => ({ id: 'x', type: 'module', module, ...extra })
const args = (module: string, extra: Partial<ModuleNode> = {}) => argumentsOf(catalogue[module], step(module, extra))
const methods = (module: string, extra: Partial<ModuleNode> = {}) => methodsOf(catalogue[module], step(module, extra)).map((p) => p.text).join('')
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', name), 'utf8'))

test('catalogue settings are well formed', () => {
  for (const spec of Object.values(catalogue)) {
    const options = spec.options ?? []
    assert.equal(new Set(options.map((o) => o.key)).size, options.length, `${spec.id}: repeated key`)
    assert.equal(new Set(options.map((o) => o.flag)).size, options.length, `${spec.id}: repeated flag`)
    if (options.length) assert.ok(spec.userArgs, `${spec.id}: settings need userArgs`)
    for (const o of options) {
      assert.equal(valueError(o, o.default), null, `${spec.id} ${o.key} default`)
      assert.equal(valueError(o, builderValue(o)), null, `${spec.id} ${o.key} preset`)
      for (const text of [o.flag, o.also ?? '', o.value ?? '', ...(o.choices ?? [])]) assert.match(text, SAFE_ARGS)
      for (const other of o.onlyWith ?? []) assert.ok(options.some((x) => x.key === other), `${spec.id} ${o.key}`)
      if (o.says) assert.deepEqual(Object.keys(o.says).sort(), o.type === 'flag' ? ['false', 'true'] : [...o.choices!].sort())
    }
  }
})

test('only settings that differ from the tool defaults are passed', () => {
  assert.equal(args('fastp'), '')
  assert.equal(args('chopper'), '-q 10 -l 500')
  assert.equal(args('mosdepth'), '--no-per-base')
  assert.equal(args('craq'), '-x map-ont')
  assert.equal(args('fastp', { options: { length_required: 50, cut_tail: true, qualified_quality: 15 } }), '--length_required 50 --cut_tail')
  assert.equal(args('picard_markduplicates', { options: { remove: true } }), '--REMOVE_DUPLICATES true')
  assert.equal(args('mosdepth', { options: { no_per_base: false } }), '')
  assert.equal(args('chopper', { options: { headcrop: 5, tailcrop: 7 } }), '-q 10 -l 500 --headcrop 5 --tailcrop 7 --trim-approach fixed-crop')
  assert.equal(args('fastp', { options: { window_size: 8 } }), '', 'window size alone does nothing')
  assert.equal(args('fastp', { options: { length_required: 50 }, args: '--verbose' }), '--length_required 50 --verbose')
})

test('the default toggle keeps the settings but does not apply them', () => {
  const kept = { options: { quality: 20 }, args: '--contam x', useDefaults: true }
  assert.equal(args('chopper', kept), '-q 10 -l 500')
  assert.equal(usesDefaults(step('chopper')), true)
  assert.equal(usesDefaults(step('chopper', { options: { quality: 20 } })), false)
})

test('bad settings are refused', () => {
  const errors = (extra: Partial<ModuleNode>) => {
    const graph = template('short_reads.json')
    Object.assign(graph.nodes.find((n) => n.id === 'trim')!, extra)
    return validate(graph, catalogue).errors.join('\n')
  }
  assert.match(errors({ options: { nope: 1 } }), /unknown setting/)
  assert.match(errors({ options: { length_required: -1 } }), /between/)
  assert.match(errors({ options: { length_required: 1.5 } }), /whole number/)
  assert.match(errors({ options: { length_required: '5; rm -rf /' } }), /must be a number/)
  assert.match(errors({ options: { cut_tail: '$(id)' } }), /on or off/)
  assert.match(errors({ args: '--length_required 3' }), /with the field/)
  assert.match(errors({ args: '--length_required=3' }), /with the field/)
  assert.equal(errors({ options: { length_required: 30 } }), '')
  const graph = template('short_reads.json')
  graph.nodes.push({ id: 'regions', type: 'reference', dataType: 'bed', param: 'bed' })
  graph.edges.push({ from: 'regions.file', to: 'coverage.bed' })
  Object.assign(graph.nodes.find((n) => n.id === 'coverage')!, { options: { window: 500 } })
  assert.match(validate(graph, catalogue).errors.join('\n'), /while the bed input is connected/)
})

const settings = (graph: Graph) => specProject('nextflow', graph, loadResources(), { hash: '', date: '', modified: false })['conf/modules.config']

test('settings reach the configuration', () => {
  const graph = template('short_reads.json')
  const set = (id: string, extra: Partial<ModuleNode>) => Object.assign(graph.nodes.find((n) => n.id === id)!, extra)
  set('trim', { options: { length_required: 50 } })
  set('align', { options: { mark_secondary: true } })
  set('report', { options: { flat: true } })
  const config = settings(graph)
  assert.ok(config.includes("ext.args = '--length_required 50'"))
  assert.ok(config.includes("ext.args = '-M'"))
  assert.ok(config.includes("ext.args = '--flat'"))
  const plain = settings(template('short_reads.json'))
  assert.doesNotMatch(plain, /ext\.args = '(-M|--flat)/)
})

test('methods text follows the settings and marks what the author must fill in', () => {
  assert.match(methods('fastp'), /fastp v1\.4\.0.*shorter than 15 bp.*left at their defaults/s)
  assert.doesNotMatch(methods('fastp'), /longer than|window|polyX/)
  assert.match(methods('fastp', { options: { length_required: 50, cut_tail: true } }), /shorter than 50 bp.*3' end.*window was 4 bp.*Q20/s)
  assert.match(methods('chopper'), /below 10 were discarded.*shorter than 500 bp/s)
  assert.match(methods('gatk4_haplotypecaller', { options: { emit_confidence: 'GVCF' } }), /as a GVCF.*ploidy of 2/s)
  assert.match(methods('fastp'), /Adapters were trimmed/)
  assert.doesNotMatch(methods('fastp', { options: { no_adapter_trimming: true } }), /detected|Adapters were trimmed/)
  const gvcf = { options: { emit_confidence: 'GVCF', call_confidence: 10 } }
  assert.doesNotMatch(methods('gatk4_haplotypecaller', gvcf), /calling confidence/)
  assert.equal(args('gatk4_haplotypecaller', gvcf), '--emit-ref-confidence GVCF')
  assert.match(methods('fastqc', { args: '--quiet' }), /Additional arguments: --quiet\./)
  const blanks = methodsOf(catalogue['bwa_mem'], step('bwa_mem')).filter((p) => p.kind === 'blank')
  assert.deepEqual(blanks.map((p) => p.text), ['[reference name and version]'])
  for (const spec of Object.values(catalogue)) assert.doesNotMatch(methods(spec.id), /\{\w+\}/, spec.id)
})

test('settings survive saving and opening, and templates stay valid', () => {
  for (const file of readdirSync(join(root, 'templates'))) assert.deepEqual(validate(template(file), catalogue).errors, [], file)
  const graph = template('short_reads.json')
  Object.assign(graph.nodes.find((n) => n.id === 'trim')!, { options: { cut_tail: true }, useDefaults: true })
  const again = model.parseGraph(JSON.parse(JSON.stringify(graph)), catalogue)
  assert.deepEqual(again.nodes.find((n) => n.id === 'trim'), graph.nodes.find((n) => n.id === 'trim'))
  Object.assign(graph.nodes.find((n) => n.id === 'trim')!, { options: { cut_tail: { evil: 1 } } })
  assert.throws(() => model.parseGraph(graph, catalogue), /bad settings/)
})
