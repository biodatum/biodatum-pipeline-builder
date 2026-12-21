import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { commandsOf, hasCommand, MULTIQC_SETTINGS, script } from '../src/generator/commands.ts'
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

test('every tool has a command, and the templates leave no gaps', () => {
  for (const id of Object.keys(catalogue)) assert.ok(hasCommand(id), id)
  for (const file of readdirSync(join(root, 'templates'))) {
    const graph = template(file)
    const steps = commandsOf(graph, catalogue)
    assert.equal(steps.length, graph.nodes.filter((n) => n.type === 'module').length + (graph.nodes.some((n) => n.type === 'public') ? 1 : 0)) // the fetch of public data is one extra step
    assert.doesNotMatch(script(graph, catalogue), /<[a-z]|undefined/, file)
  }
})

test('commands use the ports and outputs the catalogue declares', () => {
  for (const spec of Object.values(catalogue)) {
    const ports = spec.args.flatMap((a) => ('tuple' in a ? a.tuple : []))
    const graph: Graph = {
      version: 1,
      name: 'x',
      nodes: [step(spec.id), ...ports.map((p, i): GraphNode => ({ id: `r${i}`, type: 'reference', dataType: p.accepts[0] ?? 'file', param: `input${i}` }))],
      edges: ports.map((p, i) => ({ from: `r${i}.file`, to: `x.${p.port}` })),
    }
    const text = commandsOf(graph, catalogue).at(-1)!.lines.join('\n') // an unknown port name throws
    assert.doesNotMatch(text, /<[a-z]|undefined/, spec.id)
    // each output of the module is made, so that later steps find their files
    for (const output of Object.keys(spec.outputs)) {
      const next: Graph = { ...graph, nodes: [...graph.nodes, { id: 'z', type: 'module', module: 'nf-core/multiqc' }], edges: [...graph.edges, { from: `x.${output}`, to: 'z.reports' }] }
      assert.doesNotMatch(commandsOf(next, catalogue).find((s) => s.node === 'z')!.lines.join('\n'), /<x\./, `${spec.id}.${output}`)
    }
  }
})

test('commands carry the settings and the names the pipeline would use', () => {
  const graph = template('short_reads.json')
  Object.assign(graph.nodes.find((n) => n.id === 'trim')!, { options: { length_required: 50 } })
  const text = script(graph, catalogue)
  assert.match(text, /fastp \\\n {4}--in1 "\$READS_1"[\s\S]*--length_required 50/)
  assert.match(text, /-R '@RG\\tID:'"\$SAMPLE"'\\tSM:'"\$SAMPLE"'\\tPL:ILLUMINA'/)
  assert.match(text, /--INPUT "\$\{SAMPLE\}\.bam"[\s\S]*--OUTPUT \$\{SAMPLE\}\.md\.bam/)
  const qc = script(template('read_qc.json'), catalogue)
  assert.match(qc, /\$\{SAMPLE\}-short_qc_1\.gz/)
  assert.match(qc, /--prefix \$\{SAMPLE\}-long_qc_/)
  // the report settings are the same in the script and in the pipeline
  const pipeline = catalogue['nf-core/multiqc'].config!.args!.replaceAll("\\'", "'")
  for (const setting of MULTIQC_SETTINGS) assert.ok(pipeline.includes(setting), setting)
})

test('no two steps of a template write the same folder or file name', () => {
  for (const file of readdirSync(join(root, 'templates'))) {
    const made = commandsOf(template(file), catalogue).flatMap((s) => [...s.lines.join('\n').matchAll(/(?:--out(?:put|1|2)?|-o|-D|--OUTPUT|>) (\$\{SAMPLE\}[^\s"]*)/g)].map((m) => m[1]))
    assert.equal(new Set(made).size, made.length, `${file}: ${made.join(' ')}`)
  }
})

test('an unconnected input shows as a gap', () => {
  const graph: Graph = { version: 1, name: 'x', nodes: [step('nf-core/bwa/mem')], edges: [] }
  assert.match(commandsOf(graph, catalogue)[0].lines.join('\n'), /<index>[\s\S]*"<reads_1>" "<reads_2>"/)
})
