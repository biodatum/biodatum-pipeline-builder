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
const COLUMN_FILES: Record<Column, string> = { reads: 'READS', long_reads: 'LONG_READS', assembly: 'ASSEMBLY', gvcf: 'GVCF', long_bam: 'LONG_BAM' }
const prefixOf = (step: Step) => (step.perSample ? `\${SAMPLE}${step.suffix}` : step.id)
const resultOf = (step: Step, name: string) => `"$OUT/${step.folder}/${name.replace('{prefix}', prefixOf(step))}"`

/** The files a source provides. */
function filesOf(source: Source, planned: Plan): string[] {
  if (source.kind === 'set') return [`"$${source.set.toUpperCase()}"`]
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
  const converted = toSpecGraph(graph, tools)
  if ('reason' in converted) throw new Error(converted.reason)
  const planned = plan(converted.graph, tools, true)
  if (planned.optional.length || planned.steps.some((s) => s.when.length || s.units.some((u) => u !== 'sample')))
    throw new Error('A single script has no loops or branches: use the Nextflow or Snakemake project.')
  return planned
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
  const linked = many.flatMap(({ input, sources }) => [`# in/${input.id} holds: ${sources.length ? sources.map((s) => (s.kind === 'step' ? `${s.step}.${s.output}` : s.kind === 'sample' ? s.column : s.kind === 'set' ? s.set : s.param)).join(', ') : 'nothing yet'}`])
  const versions = Object.entries(step.tool.versions).map(([tool, version]) => `${tool} ${version}`).join(', ')
  return [`# ${step.tool.spec.id}: ${versions}`, ...env.filter(([, value]) => value !== '"$SAMPLE"').map(([name, value]) => `${name}=${value}`), ...linked, '', body.trim()].join('\n')
}

/** Samplesheet column -> the array of the script that holds it, and the variable a step reads for one sample. */
const SHEET: Record<string, { array: string; variable: string }> = {
  fastq_1: { array: 'FASTQ_1', variable: 'READS_1' },
  fastq_2: { array: 'FASTQ_2', variable: 'READS_2' },
  long_reads: { array: 'LONG', variable: 'LONG_READS' },
  gvcf: { array: 'GVCFS', variable: 'GVCF' },
  long_bam: { array: 'LONG_BAMS', variable: 'LONG_BAM' },
  assembly: { array: 'ASM', variable: 'ASSEMBLY' },
}
const arrayOf = (column: Column) => SHEET[column === 'reads' ? 'fastq_1' : column].array
const indent = (lines: string[]) => lines.map((l) => `    ${l}`)

/** The samples a step runs on, as a bash command that lists them. */
const samplesOf = (columns: Column[]) => ['having', ...columns.map(arrayOf)].join(' ')

/** The assignments of the current sample's files, for those the step reads. */
function sampleFiles(sources: Source[], planned: Plan): string[] {
  const columns = sources.flatMap((s) => (s.kind !== 'sample' ? [] : s.column === 'reads' ? (planned.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [s.column]))
  return [...new Set(columns)].map((c) => `${SHEET[c].variable}=\${${SHEET[c].array}[$SAMPLE]-}`)
}

/** An input with many files is collected from all samples before the step runs. */
function collected(step: Step, planned: Plan): string[] {
  return step.inputs.filter((i) => i.input.files === 'many').flatMap(({ input, sources }) => {
    const list = `in_${input.id}`
    return [`${list}=()`, ...sources.flatMap((source) => {
      const add = `${list}+=(${filesOf(source, planned).join(' ')})`
      const from = source.kind === 'step' ? planned.steps.find((s) => s.id === source.step)! : undefined
      const columns = from ? (from.perSample ? from.columns : null) : source.kind === 'sample' ? [source.column] : null
      return columns ? [`for SAMPLE in $(${samplesOf(columns)}); do`, ...indent([...sampleFiles([source], planned), add]), 'done'] : [add]
    })]
  })
}

function block({ step, env }: StepCommand, planned: Plan): string {
  const work = step.perSample ? `"work/${step.id}/$SAMPLE"` : `work/${step.id}`
  const stage = step.inputs.filter((i) => i.input.files === 'many').map(({ input }) =>
    `n=0; for f in "\${in_${input.id}[@]}"; do n=$((n+1)); mkdir -p ${work}/in/${input.id}/$n; ln -s "$f" ${work}/in/${input.id}/$n/; done`)
  const made = step.outputs.flatMap((o) => o.names.map((n) => `mv ${work}/"${n.replace('{prefix}', prefixOf(step))}" results/${step.folder}/`))
  // files that only some settings produce are kept if they are there; the rest of the name stays a pattern
  const extra = (step.tool.spec.extra_files ?? []).map((n) =>
    `for f in ${work}/${n.replace('{prefix}', `"${prefixOf(step)}"`)}; do [[ ! -e $f ]] || mv "$f" results/${step.folder}/; done`)
  const run = [
    `mkdir -p ${work} results/${step.folder}`,
    ...stage,
    `cat > ${work}/run.sh <<'END_OF_STEP'`,
    step.tool.script.trimEnd(),
    'END_OF_STEP',
    `(cd ${work} && env ${env.map(([name, value]) => `${name}=${value}`).join(' \\\n    ')} \\\n    bash run.sh)`,
    ...made,
    ...extra,
  ]
  // the lines of a heredoc stay where they are, so the loop is not indented
  const body = step.perSample
    ? [`for SAMPLE in $(${samplesOf(step.columns)}); do`, `echo "== ${step.id}: $SAMPLE"`, ...sampleFiles(step.inputs.flatMap((i) => (i.input.files === 'many' ? [] : i.sources)), planned), ...run, 'done']
    : [`echo "== ${step.id}"`, ...run]
  return [`# ---- ${step.id}: ${step.tool.spec.id}`, ...collected(step, planned), ...body].join('\n')
}

/** File names a folder may hold, when the pipeline reads one kind of file. */
function fromFolder(planned: Plan): string | null {
  if (planned.columns.length !== 1) return null
  const [column] = planned.columns
  const pairs = column === 'reads' && planned.paired
  const endings = { reads: ['.fastq.gz', '.fq.gz'], long_reads: ['.fastq.gz', '.fq.gz'], assembly: ['.fasta.gz', '.fa.gz', '.fasta', '.fa'], gvcf: ['.g.vcf.gz'], long_bam: ['.bam'] }[column]
  const pattern = pairs ? '<sample>_R1.fastq.gz and <sample>_R2.fastq.gz' : `<sample>${endings[0]}`
  const take = pairs
    ? `        case $name in
            *_R1.fastq.gz) sample=\${name%_R1.fastq.gz}; add "$sample"; FASTQ_1[$sample]=$file
                [[ -e $INPUT/\${sample}_R2.fastq.gz ]] || stop "$name has no \${sample}_R2.fastq.gz"
                FASTQ_2[$sample]=$INPUT/\${sample}_R2.fastq.gz ;;
            *_R2.fastq.gz) [[ -e $INPUT/\${name%_R2.fastq.gz}_R1.fastq.gz ]] || stop "$name has no _R1 file" ;;
            *.fastq.gz|*.fq.gz) stop "$name is not named ${pattern}: rename it or use a samplesheet" ;;
        esac`
    : `        case $name in
${column === 'reads' ? `            *_R2.fastq.gz) stop "$name looks like the second file of a pair, but this pipeline is single-end" ;;\n` : ''}${endings.map((e) => `            *${e}) sample=\${name%${e}}; add "$sample"; ${arrayOf(column)}[$sample]=$file ;;`).join('\n')}
        esac`
  return `# a folder: files named ${pattern}
    for file in "$INPUT"/*; do
        name=\${file##*/}
${take}
    done`
}

/** Reads the samples from a folder or a samplesheet, with the checks of the generated pipelines. */
function readSamples(planned: Plan): string {
  const columns = planned.columns.flatMap((c) => (c === 'reads' ? (planned.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [c]))
  const folder = fromFolder(planned)
  // a step that needs several files of a sample stops the run if the sample has only some of them
  const together = [...new Set(planned.steps.filter((s) => s.columns.length > 1).map((s) => `${s.id} ${s.columns.map(arrayOf).join(' ')}`))]
  return `
add() {
    [[ $1 =~ ^[A-Za-z0-9._-]+$ ]] || stop "invalid sample name: '$1'"
    [[ -z \${SEEN[$1]-} ]] || stop "sample '$1' appears twice"
    SEEN[$1]=1; SAMPLES+=("$1")
}
# the steps run in other folders, so paths are made absolute
absolute() { [[ -f $1 ]] || stop "file not found: $1"; realpath "$1"; }

if [[ -d $INPUT ]]; then
    ${folder ? `INPUT=$(realpath "$INPUT")\n    ${folder}` : 'stop "this pipeline reads several kinds of files: give a samplesheet"'}
else
    [[ -f $INPUT ]] || stop "not found: $INPUT"
    header=
    while IFS= read -r line || [[ -n $line ]]; do
        line=\${line//[$' \\t\\r']/}
        [[ -n $line ]] || continue
        IFS=, read -r -a cells <<< "$line"
        if [[ -z $header ]]; then header=1; names=("\${cells[@]}"); continue; fi
        row=()
        for i in "\${!names[@]}"; do row[\${names[i]}]=\${cells[i]-}; done
        sample=\${row[sample]-}; add "$sample"
        found=
${columns.map((c) => `        if [[ -n \${row[${c}]-} ]]; then ${SHEET[c].array}[$sample]=$(absolute "\${row[${c}]}"); found=1; fi`).join('\n')}
${planned.columns.length === 1 ? columns.map((c) => `        [[ -n \${row[${c}]-} ]] || stop "$sample has no ${c}"`).join('\n') : `        [[ -n $found ]] || stop "$sample has no files"`}
${planned.columns.includes('reads') && planned.paired && planned.columns.length > 1 ? `        [[ -z \${FASTQ_1[$sample]-} && -z \${FASTQ_2[$sample]-} || -n \${FASTQ_1[$sample]-} && -n \${FASTQ_2[$sample]-} ]] || stop "$sample needs both fastq_1 and fastq_2"\n` : ''}${planned.columns.includes('reads') && !planned.paired ? `        [[ -z \${row[fastq_2]-} ]] || stop "$sample has fastq_2, but this pipeline is single-end"\n` : ''}    done < "$INPUT"
fi
(( \${#SAMPLES[@]} )) || stop "no samples in $INPUT"
${together.map((t) => {
    const [step, ...arrays] = t.split(' ')
    return `for s in "\${SAMPLES[@]}"; do
    n=0; for a in ${arrays.join(' ')}; do key="$a[$s]"; [[ -z \${!key-} ]] || n=$((n+1)); done
    (( n == 0 || n == ${arrays.length} )) || stop "$s: step ${step} needs ${arrays.length} kinds of files"
done\n`
  }).join('')}`
}

/** A shell script that runs the whole pipeline, one step after the other. */
export function script(graph: Graph, tools: Tools): string {
  const planned = planOf(graph, tools)
  const steps = commandsIn(planned, graph)
  const input = planned.columns.length > 0
  const references = planned.references.map((r) => r.param.toUpperCase())
  const variables = [
    ...(input ? [`INPUT=\${1:-/path/to/${fromFolder(planned) ? 'folder_or_samplesheet.csv' : 'samplesheet.csv'}}`] : []),
    ...planned.references.map((r) => `${r.param.toUpperCase()}=/path/to/${r.param}`),
    ...planned.params.map((p) => `${p.name.toUpperCase()}=${quote(p.value)}`),
  ]
  const used = [...new Set(planned.steps.map((s) => s.tool))]
  const versions = used.map((t) => `#   ${t.spec.id}: ${Object.entries(t.versions).map(([name, v]) => `${name} ${v}`).join(', ')}`)
  const sheet = planned.columns.flatMap((c) => (c === 'reads' ? (planned.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [c]))
  const folder = fromFolder(planned)
  const usage = input
    ? `# Usage: bash ${graph.name}.commands.sh <${folder ? 'folder or ' : ''}samplesheet.csv>
# Samplesheet columns: sample,${sheet.join(',')}
${folder ? `${folder.split('\n')[0].replace('# a folder:', '# Or a folder with')}\n` : ''}`
    : `# Usage: bash ${graph.name}.commands.sh\n`
  const references_ = references.length
    ? `\nfor v in ${references.join(' ')}; do
    [[ -e \${!v} ]] || stop "not found: $v=\${!v}"
    printf -v "$v" '%s' "$(realpath "\${!v}")"
done\n`
    : ''
  return `#!/usr/bin/env bash
# ${graph.name}: the pipeline without a workflow manager, written by the Biodatum pipeline builder.
# Each step runs the same script, with the same settings, as in the Nextflow and Snakemake projects,
# one after the other. ${planned.columns.includes('reads') ? `Short reads are ${planned.paired ? 'paired-end' : 'single-end'}. ` : ''}Run it in an empty folder; results go to results/.
#
${usage}${references.length ? '# Edit the reference files below first.\n' : ''}# Threads and memory are those of the projects with ${MAX_THREADS} CPUs and ${MAX_MEMORY_GB} GB.
#
# Tools (install them yourself, in these versions):
${versions.join('\n')}
set -euo pipefail

${variables.join('\n')}

stop() { echo "$*" >&2; exit 1; }
[[ ! -e work && ! -e results ]] || stop "work/ or results/ exists already: run in an empty folder"
OUT=$PWD/results
${references_}
SAMPLES=(${planned.fixedSamples.join(' ')})
declare -A SEEN=() row=() FASTQ_1=() FASTQ_2=() LONG=() ASM=()
# the samples that have all the named kinds of files
having() {
    local s a key ok
    for s in "\${SAMPLES[@]}"; do
        ok=1
        for a in "$@"; do key="$a[$s]"; [[ -n \${!key-} ]] || ok=; done
        [[ -z $ok ]] || echo "$s"
    done
}
${input ? readSamples(planned) : ''}
echo "samples: \${SAMPLES[*]}"

${steps.map((s) => block(s, planned)).join('\n\n')}
`
}
