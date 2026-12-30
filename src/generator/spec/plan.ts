// Manager-independent part: tool definitions + graph -> the steps a workflow manager has to run.
import { argumentsOf, methodsOf } from '../options.ts'
import { DATASETS, REGION, SEED } from '../public.ts'
import { asCatalogue } from '../catalogue.ts'
import type { Column, Graph, GraphNode, OptionSpec, ToolInput, ToolOutput } from '../types.ts'
import { validate, type Connection } from '../validate.ts'
import { common, unique, type Condition } from '../flow.ts'
import { testedSection } from '../versions.ts'

export interface ToolSpec {
  schema: 1
  id: string
  label: string
  category: string
  summary: string
  resources: { threads: number; memory_gb: number }
  inputs: ToolInput[]
  outputs: ToolOutput[]
  report_versions: Record<string, string>
  methods: string
  extra_files?: string[]
  options?: OptionSpec[]
  /** How the tool is restricted to one item of a FOR box: this flag is added, followed by the item. */
  per_item?: { flag: string; not_with?: string }
}

/** A tool folder of spec/tools: the definition and the two files that are copied unchanged. */
export interface Tool {
  spec: ToolSpec
  script: string
  environment: string
  /** Pinned versions read from environment.yml. */
  versions: Record<string, string>
}
export type Tools = Record<string, Tool>

/** `when`: the branch of IF nodes this input comes through; it is empty otherwise. */
export type Source = (
  | { kind: 'sample'; column: Column }
  | { kind: 'reference'; param: string }
  | { kind: 'set'; set: string }
  | { kind: 'step'; step: string; output: string }
) & { when?: Condition[] }

export interface Step {
  id: string
  tool: Tool
  /** Run once per sample, or once over everything. */
  perSample: boolean
  /** What the step runs once for: "sample" and the ids of FOR boxes and file sets; empty = once. */
  units: string[]
  /** All of these must hold for the step to run. */
  when: Condition[]
  /** Set for a step inside a FOR box that is restricted to the item by a flag. */
  loop?: { id: string; flag: string }
  inputs: { input: ToolInput; sources: Source[] }[]
  /** Settings and extra arguments, the content of $ARGS. May hold {region}, {chromosome} and {keep_fraction}. */
  args: string
  /** Name of the result folder (usually the step's own name). */
  folder: string
  /** Samplesheet columns a sample needs for this step to run on it. */
  columns: Column[]
  /** Whether the step's reads are paired, which decides the names of its outputs. */
  paired: boolean
  /** Added after the sample name when a tool is used in several steps, so their files do not collide. */
  suffix: string
  /** Outputs with their file names for the chosen read layout; "{prefix}" is still to be filled in. */
  outputs: { id: string; names: string[]; directory: boolean }[]
}

export interface Plan {
  name: string
  description: string
  paired: boolean
  columns: Column[]
  references: { param: string; dataType: string }[]
  /** Values a user can change when starting the pipeline, apart from files. */
  params: { name: string; value: string; pattern: string }[]
  /** Samples that do not come from a samplesheet (public data). */
  fixedSamples: string[]
  /** FOR boxes, with the parameter of the same name that lists their items. */
  loops: string[]
  /** Sets of files: each file matching the pattern of `param` is one item. */
  sets: { id: string; param: string; dataType: string }[]
  /** Reference files that may be left out, which decides a branch of an IF. */
  optional: string[]
  steps: Step[]
  methods: string
}

/** `partial` also accepts a pipeline that is still being built (inputs not connected), to show its commands. */
export function plan(graph: Graph, tools: Tools, partial = false): Plan {
  const catalogue = asCatalogue(tools)
  const { errors, order, connections, units, conditions } = validate(graph, catalogue)
  const fatal = partial ? errors.filter((e) => !/ is not connected$|^the pipeline has no modules$/.test(e)) : errors
  if (fatal.length) throw new Error(`invalid graph:\n  ${fatal.join('\n  ')}`)
  const draft = order.find((n) => !Object.hasOwn(tools, n.module))
  if (draft) throw new Error(`draft tools have no code yet: ${draft.module}`)

  const fetched = graph.nodes.find((n) => n.type === 'public')
  // the public reads are always pairs
  const paired = !!fetched || graph.readLayout !== 'single'
  const references = graph.nodes.filter((n) => n.type === 'reference').map((n) => ({ param: n.param, dataType: n.dataType }))
  const uses = new Map<string, number>()
  for (const n of order) uses.set(n.module, (uses.get(n.module) ?? 0) + 1)

  const source = ({ from, conditions: branch }: Connection): Source => {
    const node: GraphNode = from.node
    const when = unique([...branch, ...(conditions[node.id] ?? [])])
    const found: Source = node.type === 'samples' ? { kind: 'sample', column: from.output as Column }
      : node.type === 'reference' ? { kind: 'reference', param: node.param }
      : node.type === 'files' ? { kind: 'set', set: node.id }
      : node.type === 'public' ? { kind: 'step', step: `${node.id}_${from.output}`, output: from.output }
      : { kind: 'step', step: node.id, output: from.output }
    return when.length ? { ...found, when } : found
  }
  const sets = graph.nodes.filter((n) => n.type === 'files').map((n) => ({ id: n.id, param: n.param, dataType: n.dataType }))

  const steps: Step[] = []
  const outputType = (s: { step: string; output: string }) =>
    steps.find((x) => x.id === s.step)!.tool.spec.outputs.find((o) => o.id === s.output)!.type
  const methods: string[] = []
  const params: Plan['params'] = []
  // the public data node stands for three downloads: reads, reference and benchmark
  if (fetched) {
    const data = DATASETS[fetched.dataset]
    params.push({ name: 'region', value: fetched.region, pattern: REGION.source },
      { name: 'keep_fraction', value: String(fetched.fraction), pattern: '^(1(\\.0+)?|0?\\.[0-9]+)$' })
    for (const [name, toolId, args, perSample] of [
      ['reference', 'giab_reference', `${data.fasta} {chromosome}`, false],
      ['reads', 'giab_reads', `${data.bam} {region} {keep_fraction} ${SEED}`, true],
      ['truth', 'giab_truth', `${data.truthVcf} ${data.truthBed} {region}`, true],
    ] as const) {
      const tool = tools[toolId]
      steps.push({
        id: `${fetched.id}_${name}`, tool, perSample, units: perSample ? ['sample'] : [], when: [], inputs: [], args, folder: fetched.id, columns: [], paired, suffix: '',
        outputs: tool.spec.outputs.map((o) => ({ id: o.id, names: o.path ? [o.path] : o.paired!, directory: false })),
      })
      methods.push(catalogue[toolId].methods)
    }
  }
  for (const node of order) {
    const tool = tools[node.module]
    const inputs = tool.spec.inputs.map((input) => ({
      input,
      sources: connections.filter((c) => c.to.node.id === node.id && c.to.port === input.id).map(source),
    }))
    // a step still waiting for its input is shown as one that runs on a sample
    const waiting = partial && inputs.some(({ input, sources }) => !input.optional && input.files !== 'many' && !sources.length)
    const runs = waiting && !units[node.id].includes('sample') ? ['sample', ...units[node.id]] : units[node.id]
    const perSample = runs.includes('sample')
    const perItem = tool.spec.per_item
    const loop = node.parent && perItem ? { id: node.parent, flag: perItem.flag } : undefined
    if (loop && perItem!.not_with && inputs.some((i) => i.input.id === perItem!.not_with && i.sources.length))
      throw new Error(`${node.id}: inside a FOR box ${perItem!.not_with} cannot be connected, because the box sets ${perItem!.flag}`)
    const needed = perSample ? inputs.filter(({ input }) => input.files !== 'many').flatMap(({ sources }) =>
      sources.flatMap((s) => (s.kind === 'sample' ? [s.column] : s.kind === 'step' ? steps.find((x) => x.id === s.step)!.columns : []))) : []
    // long reads are one file, so a step reading them names its outputs as for single reads
    const long = inputs.some(({ input, sources }) => input.files === 'reads' &&
      sources.some((s) => (s.kind === 'sample' && s.column === 'long_reads') || (s.kind === 'step' && outputType(s) === 'long_reads')))
    const stepPaired = paired && !long
    steps.push({
      id: node.id,
      tool,
      perSample,
      units: runs,
      when: conditions[node.id],
      loop,
      inputs,
      args: argumentsOf(catalogue[node.module], node),
      folder: node.id,
      columns: [...new Set(needed)],
      paired: stepPaired,
      suffix: uses.get(node.module)! > 1 ? `-${node.id}` : '',
      outputs: tool.spec.outputs.map((o) => ({ id: o.id, names: o.path ? [o.path] : (stepPaired ? o.paired! : o.single!), directory: o.directory ?? false })),
    })
    const connected = new Set(inputs.filter((i) => i.sources.length).map((i) => i.input.id))
    const flow = [
      ...(node.parent ? [`This step was run separately for each ${node.parent}.`] : []),
      ...runs.filter((u) => u !== 'sample' && u !== node.parent && sets.some((x) => x.id === u)).map((u) => `It was run for every file of ${u}.`),
      ...conditions[node.id].map((c) => `It was run only if ${c.param} was ${c.given ? 'provided' : 'not provided'}.`),
    ]
    methods.push([methodsOf(catalogue[node.module], node, connected).map((p) => p.text).join(''), ...flow].join(' '))
  }
  const loops = graph.nodes.filter((n) => n.type === 'for')
  for (const n of loops) {
    if (params.some((p) => p.name === n.id) || references.some((r) => r.param === n.id) || sets.some((x) => x.param === n.id)) throw new Error(`"${n.id}" is used as a parameter twice`)
    params.push({ name: n.id, value: n.items.join(','), pattern: '^[A-Za-z0-9_]+(,[A-Za-z0-9_]+)*$' })
  }
  // a file is optional if it decides a branch and nothing that always runs needs it
  const tested = new Set(graph.edges.filter((e) => graph.nodes.some((n) => n.type === 'if' && e.to === `${n.id}.given`)).map((e) => e.from.split('.')[0]))
  const optional = graph.nodes.flatMap((n) => (n.type === 'reference' && tested.has(n.id) &&
    steps.every((s) => s.when.some((c) => c.param === n.param && c.given) ||
      !s.inputs.some((i) => i.sources.some((x) => x.kind === 'reference' && x.param === n.param))) ? [n.param] : []))

  const columns = [...new Set(connections.filter((c) => c.from.node.type === 'samples').map((c) => c.from.output as Column))]
  return { name: graph.name, description: graph.description ?? '', paired, columns, references, params, fixedSamples: fetched ? [fetched.dataset] : [], loops: loops.map((n) => n.id), sets, optional, steps, methods: methods.join('\n\n') }
}

/** Samplesheet columns that the pipeline reads. */
export function headers(p: Plan): string[] {
  return (['reads', 'long_reads', 'assembly', 'gvcf', 'long_bam'] as const)
    .filter((c) => p.columns.includes(c))
    .flatMap((c) => (c === 'reads' ? (p.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [c]))
}

/** Steps that need several files of the same sample: a sample with only some of them stops the run at the start. */
export function together(p: Plan): { step: string; columns: string[] }[] {
  return p.steps.filter((s) => s.columns.length > 1).map((s) => ({ step: s.id, columns: s.columns.map((c) => (c === 'reads' ? 'fastq_1' : c)) }))
}

/** A samplesheet with one made-up sample, to show the form. */
const example = (p: Plan) => {
  const path: Record<string, string> = { fastq_1: p.paired ? '/path/s1_R1.fastq.gz' : '/path/s1.fastq.gz', fastq_2: p.paired ? '/path/s1_R2.fastq.gz' : '', long_reads: '/path/s1.long.fastq.gz', assembly: '/path/s1.fasta', gvcf: '/path/s1.g.vcf.gz', long_bam: '/path/s1.long.bam' }
  return `sample,${headers(p).join(',')}\ns1,${headers(p).map((h) => path[h] ?? `/path/s1.${h}`).join(',')}`
}

export function readme(p: Plan, manager: string, run: string, note = ''): string {
  return `# ${p.name}

${p.description}

${manager} pipeline generated by the Biodatum pipeline builder.${p.columns.includes('reads') || p.fixedSamples.length ? ` Short reads: ${p.paired ? 'paired-end' : 'single-end'}.` : ''}

## Run
${p.columns.length ? `Write a \`samplesheet.csv\` with one line per sample, with full paths to your files${p.columns.includes('reads') ? `; every sample must be ${p.paired ? 'paired-end' : 'single-end'}` : ''}:\n\`\`\`\n${example(p)}\n\`\`\`\n${p.columns.length > 1 ? `A sample may leave columns empty if the steps using them should not run on it.${together(p).length ? ' A step that uses several columns needs all of them or none.' : ''}\n` : ''}Then run:\n` : ''}${p.params.length ? `Settings that can be changed: ${p.params.map((x) => `\`${x.name}\` (${x.value})`).join(', ')}.\n` : ''}\`\`\`
${run}
\`\`\`
${note}
## Methods (draft)
${p.methods}

${testedSection('editor', manager)}`
}
