// The pipeline without a workflow manager: each tool's run.sh of spec/tools, called with the variables the pipelines set.
import { toSpecGraph } from './spec/convert.ts'
import { plan, type Plan, type Source, type Step, type Tools } from './spec/plan.ts'
import type { Column, Graph, GraphNode } from './types.ts'

// the default limits of the generated pipelines
const MAX_THREADS = 8
const MAX_MEMORY_GB = 30

/** Nodes with every step after the steps that feed it. */
export function inOrder(graph: Graph): GraphNode[] {
  const out: GraphNode[] = []
  const seen = new Set<string>()
  const visit = (node: GraphNode) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    for (const e of graph.edges) if (e.to.startsWith(`${node.id}.`)) visit(graph.nodes.find((n) => e.from.startsWith(`${n.id}.`))!)
    out.push(node)
  }
  graph.nodes.forEach(visit)
  return out
}

export interface StepCommand {
  /** Node of the editor graph. */
  node: string
  step: Step
  /** The variables run.sh reads, as shell words. */
  env: [string, string][]
}

const quote = (s: string) => `'${s.replaceAll("'", "'\\''")}'`
const COLUMN_FILES: Record<Column, string> = { reads: 'READS', long_reads: 'LONG_READS', assembly: 'ASSEMBLY' }
const prefixOf = (step: Step) => (step.perSample ? `\${SAMPLE}${step.suffix}` : step.id)
const resultOf = (step: Step, name: string) => `"$OUT/${step.folder}/${name.replace('{prefix}', prefixOf(step))}"`

/** The files a source provides. */
function filesOf(source: Source, planned: Plan): string[] {
  if (source.kind === 'reference') return [`"$${source.param.toUpperCase()}"`]
  if (source.kind === 'sample') {
    const name = COLUMN_FILES[source.column]
    return source.column !== 'reads' ? [`"$${name}"`] : planned.paired ? [`"$${name}_1"`, `"$${name}_2"`] : [`"$${name}_1"`]
  }
  const step = planned.steps.find((s) => s.id === source.step)!
  return step.outputs.find((o) => o.id === source.output)!.names.map((n) => resultOf(step, n))
}

function variablesOf(step: Step, planned: Plan): [string, string][] {
  const { resources, inputs } = step.tool.spec
  const args = quote(step.args)
    .replaceAll('{region}', `'"$REGION"'`)
    .replaceAll('{chromosome}', `'"\${REGION%%:*}"'`)
    .replaceAll('{keep_fraction}', `'"$KEEP_FRACTION"'`)
  const env: [string, string][] = [
    ['SAMPLE', step.perSample ? '"$SAMPLE"' : "''"],
    ['PREFIX', `"${prefixOf(step)}"`],
    ['THREADS', String(Math.min(resources.threads, MAX_THREADS))],
    ['MEMORY_MB', String(Math.min(resources.memory_gb, MAX_MEMORY_GB) * 1000)],
    ['ARGS', args],
  ]
  for (const input of inputs) {
    const sources = step.inputs.find((i) => i.input.id === input.id)?.sources ?? []
    const name = `IN_${input.id.toUpperCase()}`
    const gap = input.optional ? [] : [`'<${step.id}.${input.id}>'`]
    const files = sources.length ? sources.flatMap((s) => filesOf(s, planned)) : gap
    if (input.files === 'many') env.push([name, `in/${input.id}`])
    else if (input.files === 'reads') env.push([`${name}1`, files[0] ?? "''"], [`${name}2`, files[1] ?? "''"])
    else env.push([name, files[0] ?? "''"])
  }
  return env
}

function planOf(graph: Graph, tools: Tools): Plan {
  const converted = toSpecGraph(graph)
  if ('reason' in converted) throw new Error(converted.reason)
  return plan(converted.graph, tools, true)
}

const commandsIn = (planned: Plan, graph: Graph): StepCommand[] => {
  const fetched = graph.nodes.find((n) => n.type === 'public')
  return planned.steps.map((step) => ({
    // the public data node stands for several steps
    node: fetched && !graph.nodes.some((n) => n.id === step.id) ? fetched.id : step.id,
    step,
    env: variablesOf(step, planned),
  }))
}

/** Every step, in an order in which they can run. A required input that is not connected shows as '<step.input>'. */
export function commandsOf(graph: Graph, tools: Tools): StepCommand[] {
  return commandsIn(planOf(graph, tools), graph)
}

/** What one step runs, for reading: its variables, then its script. */
export function commandText({ step, env }: StepCommand): string {
  const body = step.tool.script.replace(/^#!.*\n/, '').replace(/^set -euo pipefail\n/m, '')
  const many = step.inputs.filter((i) => i.input.files === 'many')
  const linked = many.flatMap(({ input, sources }) => [`# in/${input.id} holds: ${sources.length ? sources.map((s) => (s.kind === 'step' ? `${s.step}.${s.output}` : s.kind === 'sample' ? s.column : s.param)).join(', ') : 'nothing yet'}`])
  const versions = Object.entries(step.tool.versions).map(([tool, version]) => `${tool} ${version}`).join(', ')
  return [`# ${step.tool.spec.id}: ${versions}`, ...env.filter(([, value]) => value !== '"$SAMPLE"').map(([name, value]) => `${name}=${value}`), ...linked, '', body.trim()].join('\n')
}

function block({ step, env }: StepCommand, planned: Plan): string {
  const work = `work/${step.id}`
  const stage = step.inputs.filter((i) => i.input.files === 'many').map(({ input, sources }) => {
    const files = sources.flatMap((s) => filesOf(s, planned))
    return `n=0; for f in ${files.join(' ')}; do n=$((n+1)); mkdir -p ${work}/in/${input.id}/$n; ln -s "$f" ${work}/in/${input.id}/$n/; done`
  })
  const made = step.outputs.flatMap((o) => o.names.map((n) => `mv ${work}/"${n.replace('{prefix}', prefixOf(step))}" results/${step.folder}/`))
  // files that only some settings produce are kept if they are there; the rest of the name stays a pattern
  const extra = (step.tool.spec.extra_files ?? []).map((n) =>
    `for f in ${work}/${n.replace('{prefix}', `"${prefixOf(step)}"`)}; do [[ ! -e $f ]] || mv "$f" results/${step.folder}/; done`)
  return [
    `# ---- ${step.id}: ${step.tool.spec.id}`,
    `mkdir -p ${work} results/${step.folder}`,
    ...stage,
    `cat > ${work}/run.sh <<'END_OF_STEP'`,
    step.tool.script.trimEnd(),
    'END_OF_STEP',
    `(cd ${work} && env ${env.map(([name, value]) => `${name}=${value}`).join(' \\\n    ')} \\\n    bash run.sh)`,
    ...made,
    ...extra,
  ].join('\n')
}

/** A shell script that runs the whole pipeline for one sample. */
export function script(graph: Graph, tools: Tools): string {
  const planned = planOf(graph, tools)
  const steps = commandsIn(planned, graph)
  const files = [
    ...planned.columns.flatMap((c): [string, string][] => (c === 'reads'
      ? (planned.paired ? [1, 2] : [1]).map((n) => [`READS_${n}`, `/path/to/sample1_R${n}.fastq.gz`])
      : [[COLUMN_FILES[c], c === 'assembly' ? '/path/to/sample1.fasta.gz' : '/path/to/sample1_long.fastq.gz']])),
    ...planned.references.map((r): [string, string] => [r.param.toUpperCase(), `/path/to/${r.param}`]),
  ]
  const variables = [
    `SAMPLE=${planned.fixedSamples[0] ?? 'sample1'}`,
    ...files.map(([name, path]) => `${name}=${path}`),
    ...planned.params.map((p) => `${p.name.toUpperCase()}=${quote(p.value)}`),
  ]
  const tools_ = [...new Set(planned.steps.map((s) => s.tool))]
  const versions = tools_.map((t) => `#   ${t.spec.id}: ${Object.entries(t.versions).map(([name, v]) => `${name} ${v}`).join(', ')}`)
  const check = files.length
    ? `\n# the files have to exist; the steps run in other folders, so their paths are made absolute
for v in ${files.map(([name]) => name).join(' ')}; do
    [[ -e \${!v} ]] || { echo "not found: $v=\${!v}" >&2; exit 1; }
    printf -v "$v" '%s' "$(realpath "\${!v}")"
done\n`
    : ''
  return `#!/usr/bin/env bash
# ${graph.name}: the pipeline for one sample without a workflow manager, written by the Biodatum pipeline builder.
# Each step runs the same script, with the same settings, as in the Nextflow and Snakemake projects.
# Edit the variables below. ${planned.columns.includes('reads') ? `Short reads are ${planned.paired ? 'paired-end' : 'single-end'}. ` : ''}Run it in an empty folder; results go to results/.
# Threads and memory are those of the projects with ${MAX_THREADS} CPUs and ${MAX_MEMORY_GB} GB.
#
# Tools (install them yourself, in these versions):
${versions.join('\n')}
set -euo pipefail

${variables.join('\n')}

[[ ! -e work && ! -e results ]] || { echo "work/ or results/ exists already: run in an empty folder" >&2; exit 1; }
OUT=$PWD/results
${check}
${steps.map((s) => block(s, planned)).join('\n\n')}
`
}
