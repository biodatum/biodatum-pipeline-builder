import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { commandsOf, commandText, script } from '../src/generator/commands.ts'
import { loadTools } from '../src/load-tools.ts'
import { methodsOf, settingErrors } from '../src/generator/options.ts'
import type { Graph, GraphNode } from '../src/generator/types.ts'
import { loadCatalogue, root } from '../src/load.ts'

const catalogue = loadCatalogue()
type ModuleNode = Extract<GraphNode, { type: 'module' }>
const step = (module: string, extra: Partial<ModuleNode> = {}): ModuleNode => ({ id: 'x', type: 'module', module, ...extra })
const errors = (module: string, args: string) => settingErrors(catalogue[module], step(module, { args }), new Set()).join('\n')
const template = (name: string): Graph => JSON.parse(readFileSync(join(root, 'templates', name), 'utf8'))

test('a setting cannot be repeated under another spelling in the extra arguments', () => {
  for (const [module, args] of [
    ['nf-core/fastp', '-l 100'], ['nf-core/fastp', '-l100'], ['nf-core/fastp', '-5'], ['nf-core/chopper', '--minlength 100'],
    ['nf-core/bwa/mem', '-k31'], ['nf-core/yak/count', '-b37'], ['nf-core/mosdepth', '-n'], ['nf-core/gatk4/haplotypecaller', '-ERC GVCF'],
    ['nf-core/picard/markduplicates', 'REMOVE_DUPLICATES=true'], ['nf-core/picard/markduplicates', '-REMOVE_DUPLICATES true'], ['biodatum/craq', '-q 5'],
  ]) assert.match(errors(module, args), /with the field/, `${module} ${args}`)
  assert.equal(errors('nf-core/fastp', '--verbose -w 4'), '')
  assert.equal(errors('nf-core/gatk4/haplotypecaller', '-L chr1 -A Coverage'), '')
})

test('extra arguments cannot point outside the working folder', () => {
  for (const args of ['--failed_out /home/someone/file.gz', '--failed_out=/etc/x', '--failed_out ../x.gz', '--failed_out a/../../x', '-o/tmp/x', '--failed_out ..'])
    assert.match(errors('nf-core/fastp', args), /outside the working folder/, args)
  for (const args of ['--failed_out failed.gz', '--x sub/file', '--x 0..5', '--x 1.5']) assert.equal(errors('nf-core/fastp', args), '', args)
})

test('methods mention connected optional inputs only', () => {
  const text = (connected: string[]) => methodsOf(catalogue['nf-core/gatk4/haplotypecaller'], step('nf-core/gatk4/haplotypecaller'), new Set(connected)).map((p) => p.text).join('')
  assert.doesNotMatch(text([]), /dbSNP|interval/)
  assert.match(text(['dbsnp', 'intervals']), /\[interval file\][\s\S]*\[dbSNP version\]/)
})

const tools = loadTools()

test('the script of every template leaves no gaps, is valid bash and runs the projects\' scripts unchanged', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const graph = template(file)
    const text = script(graph, tools)
    assert.doesNotMatch(text, /'<|undefined|\{(region|chromosome|keep_fraction|prefix)\}/, file)
    execFileSync('bash', ['-n'], { input: text })
    for (const { step } of commandsOf(graph, tools)) assert.ok(text.includes(`<<'END_OF_STEP'\n${step.tool.script.trimEnd()}\nEND_OF_STEP\n`), `${file}: ${step.id}`)
  }
})

test('every variable a script reads is set for it', () => {
  for (const file of readdirSync(join(root, 'templates')))
    for (const { step, env } of commandsOf(template(file), tools)) {
      const read = new Set([...step.tool.script.matchAll(/\$\{?((?:IN_[A-Z0-9_]+)|SAMPLE|PREFIX|THREADS|MEMORY_MB|ARGS)/g)].map((m) => m[1]))
      for (const name of read) assert.ok(env.some(([n]) => n === name), `${file}: ${step.id} reads ${name}`)
    }
})

test('the script carries the settings and the names the pipeline would use', () => {
  const graph = template('short_reads.json')
  Object.assign(graph.nodes.find((n) => n.id === 'trim')!, { options: { length_required: 50 } })
  const text = script(graph, tools)
  assert.match(text, /ARGS='--length_required 50'[\s\S]*IN_READS1="\$READS_1"/)
  assert.match(text, /IN_BAM="\$OUT\/align\/\$\{SAMPLE\}\.bam"/)
  const qc = script(template('read_qc.json'), tools)
  assert.match(qc, /PREFIX="\$\{SAMPLE\}-short_qc"/)
  assert.match(qc, /PREFIX="\$\{SAMPLE\}-long_qc"/)
})

test('no two steps of a template write the same file', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const made = commandsOf(template(file), tools).flatMap(({ step }) => step.outputs.flatMap((o) => o.names.map((n) => `${step.folder}/${n.replace('{prefix}', step.perSample ? step.suffix : step.id)}`)))
    assert.equal(new Set(made).size, made.length, `${file}: ${made.join(' ')}`)
  }
})

test('an unconnected input shows as a gap', () => {
  const graph: Graph = { version: 1, name: 'x', nodes: [step('nf-core/bwa/mem')], edges: [] }
  const text = commandText(commandsOf(graph, tools)[0])
  assert.match(text, /IN_READS1='<x\.reads>'/)
  assert.match(text, /IN_INDEX='<x\.index>'/)
})
