// Manager-independent part: tool definitions + graph -> the steps a workflow manager has to run.
import { argumentsOf, methodsOf } from '../options.ts'
import type { Catalogue, Column, Graph, GraphNode, OptionSpec } from '../types.ts'
import { validate, type Connection } from '../validate.ts'
import { testedSection } from '../versions.ts'

export interface ToolInput { id: string; accepts: string[]; files: 'one' | 'reads' | 'many' | 'directory'; optional?: boolean; says?: string }
export interface ToolOutput { id: string; type: string; path?: string; paired?: string[]; single?: string[]; directory?: boolean }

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

export type Source =
  | { kind: 'sample'; column: Column }
  | { kind: 'reference'; param: string }
  | { kind: 'step'; step: string; output: string }

export interface Step {
  id: string
  tool: Tool
  /** Run once per sample, or once over everything. */
  perSample: boolean
  inputs: { input: ToolInput; sources: Source[] }[]
  /** Settings and extra arguments, the content of $ARGS. */
  args: string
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
  steps: Step[]
  methods: string
}

/** The tool definitions in the shape the existing validation and settings code understand. */
export function asCatalogue(tools: Tools): Catalogue {
  return Object.fromEntries(Object.values(tools).map(({ spec, versions }) => [spec.id, {
    id: spec.id, label: spec.label, category: spec.category, summary: spec.summary,
    process: spec.id.toUpperCase(),
    args: [{ tuple: spec.inputs.map((i) => ({ port: i.id, accepts: i.accepts, optional: i.optional, collect: i.files === 'many' })) }],
    outputs: Object.fromEntries(spec.outputs.map((o) => [o.id, o.type])),
    userArgs: 'args' as const,
    options: spec.options,
    inputSays: Object.fromEntries(spec.inputs.filter((i) => i.says).map((i) => [i.id, i.says!])),
    version: '',
    methods: spec.methods.replace(/\{([a-z][a-z0-9_-]*)\}/g, (all, tool) => versions[tool] ?? all),
  }]))
}

export function plan(graph: Graph, tools: Tools): Plan {
  const catalogue = asCatalogue(tools)
  const { errors, order, connections } = validate(graph, catalogue)
  if (graph.nodes.some((n) => n.type === 'public')) errors.push('public data input is not supported by this generator yet')
  if (errors.length) throw new Error(`invalid graph:\n  ${errors.join('\n  ')}`)

  const paired = graph.readLayout !== 'single'
  const references = graph.nodes.filter((n) => n.type === 'reference').map((n) => ({ param: n.param, dataType: n.dataType }))
  const uses = new Map<string, number>()
  for (const n of order) uses.set(n.module, (uses.get(n.module) ?? 0) + 1)

  const source = (from: Connection['from']): Source => {
    const node: GraphNode = from.node
    if (node.type === 'samples') return { kind: 'sample', column: from.output as Column }
    if (node.type === 'reference') return { kind: 'reference', param: node.param }
    return { kind: 'step', step: node.id, output: from.output }
  }

  const steps: Step[] = []
  const methods: string[] = []
  for (const node of order) {
    const tool = tools[node.module]
    const inputs = tool.spec.inputs.map((input) => ({
      input,
      sources: connections.filter((c) => c.to.node.id === node.id && c.to.port === input.id).map((c) => source(c.from)),
    }))
    const perSample = inputs.some(({ input, sources }) => input.files !== 'many' &&
      sources.some((s) => s.kind === 'sample' || (s.kind === 'step' && steps.find((x) => x.id === s.step)!.perSample)))
    steps.push({
      id: node.id,
      tool,
      perSample,
      inputs,
      args: argumentsOf(catalogue[node.module], node),
      suffix: uses.get(node.module)! > 1 ? `-${node.id}` : '',
      outputs: tool.spec.outputs.map((o) => ({ id: o.id, names: o.path ? [o.path] : (paired ? o.paired! : o.single!), directory: o.directory ?? false })),
    })
    const connected = new Set(inputs.filter((i) => i.sources.length).map((i) => i.input.id))
    methods.push(methodsOf(catalogue[node.module], node, connected).map((p) => p.text).join(''))
  }

  const columns = [...new Set(connections.filter((c) => c.from.node.type === 'samples').map((c) => c.from.output as Column))]
  return { name: graph.name, description: graph.description ?? '', paired, columns, references, steps, methods: methods.join('\n\n') }
}

/** Samplesheet columns that the pipeline reads. */
export function headers(p: Plan): string[] {
  return (['reads', 'long_reads', 'assembly'] as const)
    .filter((c) => p.columns.includes(c))
    .flatMap((c) => (c === 'reads' ? (p.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [c]))
}

export function readme(p: Plan, manager: string, run: string, note = ''): string {
  return `# ${p.name}

${p.description}

${manager} pipeline generated by the Biodatum pipeline builder. Short reads: ${p.paired ? 'paired-end' : 'single-end'}.

## Run
Samplesheet columns: \`sample,${headers(p).join(',')}\`.
\`\`\`
${run}
\`\`\`
${note}
## Methods (draft)
${p.methods}

${testedSection('command line', manager)}`
}
